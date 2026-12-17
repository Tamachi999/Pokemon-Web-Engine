// Operaciones puras de audio del editor (Fase 4, D-025).
// Trabajan con muestras decodificadas (Float32 por canal, rango [-1, 1]) y
// codifican WAV PCM 16 bits para guardar recortes en la biblioteca.

export interface AudioSamples {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
}

export const WAV_HEADER_BYTES = 44;
/** Limite del inspector de audio de la biblioteca: 24 MB. */
export const MAX_WAV_BYTES = 24 * 1024 * 1024;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

export function audioDurationSeconds(samples: AudioSamples): number {
  const first = samples.channels[0];
  if (!first || samples.sampleRate <= 0) return 0;
  return first.length / samples.sampleRate;
}

/** Duracion exacta de un WAV PCM 16 bits a partir de su cabecera, o null si no es valido. */
export function pcm16WavDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < WAV_HEADER_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleRate = view.getUint32(24, true);
  const byteRate = view.getUint32(28, true);
  const dataBytes = view.getUint32(40, true);
  if (sampleRate <= 0 || byteRate <= 0 || dataBytes === 0) return null;
  return dataBytes / byteRate;
}

/**
 * Codifica canales Float32 (1 o 2 canales) como WAV PCM 16 bits little-endian.
 * Devuelve null si los canales no son validos o el archivo supera 24 MB.
 */
export function encodeWavPcm16(channels: readonly Float32Array[], sampleRate: number): Uint8Array | null {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) return null;
  if (channels.length < 1 || channels.length > 2) return null;
  const frames = channels[0]?.length ?? 0;
  if (frames <= 0 || channels.some((channel) => channel.length !== frames)) return null;
  const dataBytes = frames * channels.length * 2;
  const totalBytes = WAV_HEADER_BYTES + dataBytes;
  if (totalBytes > MAX_WAV_BYTES) return null;
  const bytes = new Uint8Array(totalBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, totalBytes - 8, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels.length * 2, true);
  view.setUint16(32, channels.length * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  let offset = WAV_HEADER_BYTES;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels.length; channel += 1) {
      const raw = channels[channel]?.[frame] ?? 0;
      const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      const value = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, Math.max(-32768, Math.min(32767, value)), true);
      offset += 2;
    }
  }
  return bytes;
}

/** Recorta las muestras entre dos indices (start inclusive, end exclusivo). */
export function trimAudioSamples(
  samples: AudioSamples,
  startSample: number,
  endSample: number,
): AudioSamples | null {
  const first = samples.channels[0];
  if (!first || samples.channels.length === 0) return null;
  const length = first.length;
  const start = Math.max(0, Math.min(length, Math.trunc(startSample)));
  const end = Math.max(0, Math.min(length, Math.trunc(endSample)));
  if (end <= start) return null;
  return {
    sampleRate: samples.sampleRate,
    channels: samples.channels.map((channel) => channel.slice(start, end)),
  };
}

/** Escala la amplitud de todas las muestras (volumen 0–2, con saturacion a [-1, 1]). */
export function scaleAudioSamples(samples: AudioSamples, gain: number): AudioSamples {
  const factor = Number.isFinite(gain) ? Math.max(0, Math.min(2, gain)) : 1;
  return {
    sampleRate: samples.sampleRate,
    channels: samples.channels.map((channel) => {
      const output = new Float32Array(channel.length);
      for (let index = 0; index < channel.length; index += 1) {
        const value = (channel[index] ?? 0) * factor;
        output[index] = Math.max(-1, Math.min(1, value));
      }
      return output;
    }),
  };
}

/** Picos (valor absoluto maximo entre canales) por cubeta para dibujar la forma de onda. */
export function peakEnvelope(samples: AudioSamples, buckets: number): Float32Array {
  const count = Math.max(1, Math.min(4096, Math.trunc(buckets)));
  const result = new Float32Array(count);
  const first = samples.channels[0];
  const length = first?.length ?? 0;
  if (length === 0 || samples.channels.length === 0) return result;
  for (let bucket = 0; bucket < count; bucket += 1) {
    const from = Math.floor((bucket * length) / count);
    const to = Math.max(from + 1, Math.floor(((bucket + 1) * length) / count));
    let peak = 0;
    for (let index = from; index < to && index < length; index += 1) {
      for (const channel of samples.channels) {
        const magnitude = Math.abs(channel[index] ?? 0);
        if (magnitude > peak) peak = magnitude;
      }
    }
    result[bucket] = peak;
  }
  return result;
}

/** Indica si el recorte cubre toda la pista (sin cambios respecto al original). */
export function isFullSelection(samples: AudioSamples, startSample: number, endSample: number): boolean {
  const length = samples.channels[0]?.length ?? 0;
  return Math.trunc(startSample) <= 0 && Math.trunc(endSample) >= length;
}
