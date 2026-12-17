import { describe, expect, it } from 'vitest';
import {
  WAV_HEADER_BYTES,
  audioDurationSeconds,
  encodeWavPcm16,
  isFullSelection,
  pcm16WavDurationSeconds,
  peakEnvelope,
  scaleAudioSamples,
  trimAudioSamples,
} from '../../src/editor/audioOps';

describe('editor de audio: muestras y recorte', () => {
  it('calcula la duración y recorta canales', () => {
    const mono = { sampleRate: 1000, channels: [new Float32Array([0, 0.25, 0.5, 0.75, 1])] };
    expect(audioDurationSeconds(mono)).toBeCloseTo(0.005);
    const trimmed = trimAudioSamples(mono, 1, 4);
    expect(trimmed).not.toBeNull();
    expect(Array.from(trimmed?.channels[0] ?? [])).toEqual([0.25, 0.5, 0.75]);
    expect(trimAudioSamples(mono, 3, 3)).toBeNull();
    expect(trimAudioSamples(mono, -5, 99)?.channels[0]?.length).toBe(5);
    const stereo = {
      sampleRate: 1000,
      channels: [new Float32Array([0.1, 0.2, 0.3]), new Float32Array([-0.1, -0.2, -0.3])],
    };
    const stereoTrim = trimAudioSamples(stereo, 1, 3);
    const trimmedRight = Array.from(stereoTrim?.channels[1] ?? []);
    expect(trimmedRight).toHaveLength(2);
    expect(trimmedRight[0]).toBeCloseTo(-0.2);
    expect(trimmedRight[1]).toBeCloseTo(-0.3);
  });

  it('escala el volumen con saturación y limita el factor', () => {
    const samples = { sampleRate: 1000, channels: [new Float32Array([0.5, -0.5, 0.9])] };
    const louder = scaleAudioSamples(samples, 2);
    expect(louder.channels[0]?.[0]).toBeCloseTo(1);
    expect(louder.channels[0]?.[2]).toBeCloseTo(1);
    const silent = scaleAudioSamples(samples, 0);
    expect(Array.from(silent.channels[0] ?? []).every((value) => value === 0)).toBe(true);
    const invalid = scaleAudioSamples(samples, Number.NaN);
    expect(invalid.channels[0]?.[0]).toBeCloseTo(0.5);
    const high = scaleAudioSamples(samples, 50);
    expect(high.channels[0]?.[0]).toBeCloseTo(1);
  });

  it('detecta selección completa y calcula la envolvente de picos', () => {
    const samples = {
      sampleRate: 4,
      channels: [new Float32Array([0, 0.5, -0.8, 0.2, 0.1, -0.4, 0.9, 0])],
    };
    expect(isFullSelection(samples, 0, 8)).toBe(true);
    expect(isFullSelection(samples, 1, 8)).toBe(false);
    const envelope = peakEnvelope(samples, 4);
    expect(envelope.length).toBe(4);
    expect(Array.from(envelope).map((value) => Number(value.toFixed(2)))).toEqual([0.5, 0.8, 0.4, 0.9]);
    const stereo = {
      sampleRate: 4,
      channels: [new Float32Array([0.1, 0.1, 0.1, 0.1]), new Float32Array([0.9, 0.2, -0.7, 0.3])],
    };
    expect(Array.from(peakEnvelope(stereo, 2)).map((value) => Number(value.toFixed(2)))).toEqual([0.9, 0.7]);
    expect(peakEnvelope({ sampleRate: 1000, channels: [new Float32Array()] }, 4).length).toBe(4);
  });
});

describe('editor de audio: WAV PCM 16 bits', () => {
  it('codifica un WAV mono válido con cabecera y datos', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.99999, -1]);
    const wav = encodeWavPcm16([samples], 8000);
    expect(wav).not.toBeNull();
    if (!wav) return;
    expect(wav.byteLength).toBe(WAV_HEADER_BYTES + samples.length * 2);
    const text = (offset: number, length: number): string =>
      String.fromCharCode(...wav.slice(offset, offset + length));
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(text(12, 4)).toBe('fmt ');
    expect(text(36, 4)).toBe('data');
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint32(4, true)).toBe(wav.byteLength - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getUint32(28, true)).toBe(16000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(view.getInt16(WAV_HEADER_BYTES, true)).toBe(0);
    expect(view.getInt16(WAV_HEADER_BYTES + 2, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(view.getInt16(WAV_HEADER_BYTES + 4, true)).toBe(Math.round(-0.5 * 0x8000));
    expect(view.getInt16(WAV_HEADER_BYTES + 6, true)).toBe(32767);
    expect(view.getInt16(WAV_HEADER_BYTES + 8, true)).toBe(-32768);
    expect(pcm16WavDurationSeconds(wav)).toBeCloseTo(samples.length / 8000);
  });

  it('codifica estéreo entrelazado y rechaza entradas inválidas', () => {
    const left = new Float32Array([0.25, 0.5]);
    const right = new Float32Array([-0.25, -0.5]);
    const wav = encodeWavPcm16([left, right], 1000);
    expect(wav).not.toBeNull();
    if (!wav) return;
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(28, true)).toBe(4000);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getInt16(WAV_HEADER_BYTES + 2, true)).toBe(Math.round(-0.25 * 0x8000));
    expect(view.getInt16(WAV_HEADER_BYTES + 4, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(encodeWavPcm16([], 8000)).toBeNull();
    expect(encodeWavPcm16([new Float32Array()], 8000)).toBeNull();
    expect(encodeWavPcm16([new Float32Array(4)], 0)).toBeNull();
    expect(encodeWavPcm16([new Float32Array(4)], 44100.5)).toBeNull();
    expect(
      encodeWavPcm16(
        [new Float32Array(2), new Float32Array(3)],
        8000,
      ),
    ).toBeNull();
    const tooMany = Array.from({ length: 3 }, () => new Float32Array(4));
    expect(encodeWavPcm16(tooMany, 8000)).toBeNull();
    expect(pcm16WavDurationSeconds(new Uint8Array(10))).toBeNull();
  });

  it('sanea muestras no finitas y acota el límite de tamaño', () => {
    const wav = encodeWavPcm16([new Float32Array([Number.NaN, Number.POSITIVE_INFINITY, 0.25])], 8000);
    expect(wav).not.toBeNull();
    if (!wav) return;
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getInt16(WAV_HEADER_BYTES, true)).toBe(0);
    expect(view.getInt16(WAV_HEADER_BYTES + 2, true)).toBe(0);
    expect(view.getInt16(WAV_HEADER_BYTES + 4, true)).toBe(Math.round(0.25 * 0x7fff));
  });
});
