import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { findResource, formatMimeType, isAudioFormat } from '../../src/assets/library';
import { createPixelBuffer, type Rgba } from '../../src/editor/pixelOps';
import { encodePixelBufferPng } from '../../src/editor/pngCodec';
import { LibraryService } from '../../src/library/libraryService';
import type { ImportedResourceRecord } from '../../src/library/model';
import {
  createImportedId,
  formatBytes,
  inspectResourceFile,
  nameFromFileName,
  parseImportedRecord,
  slugifyResourceName,
  validateImportMetadata,
  type ImportMetadataInput,
} from '../../src/library/importResource';
import { MemoryLibraryStore } from '../../src/library/stores';

const PUBLIC_DIR = resolve(process.cwd(), 'public');

function assetBytes(relativePath: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(PUBLIC_DIR, relativePath)));
}

const TILESET_BYTES = assetBytes('assets/tileset-overworld.png');
const HERO_BYTES = assetBytes('assets/spritesheet-hero.png');
const THUMB_BYTES = assetBytes('assets/thumbs/tileset-overworld.png');
const WAV_BYTES = assetBytes('assets/audio-town-theme.wav');

function validMetadata(overrides: Partial<ImportMetadataInput> = {}): ImportMetadataInput {
  return {
    name: 'Mi héroe',
    description: 'Sprite propio',
    category: 'spritesheet',
    tagsInput: 'propio, héroe',
    ...overrides,
  };
}

function patched(bytes: Uint8Array, edits: Record<number, number>): Uint8Array {
  const copy = new Uint8Array(bytes);
  for (const [offset, value] of Object.entries(edits)) copy[Number(offset)] = value;
  return copy;
}

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function mp4Box(type: string, ...payload: readonly Uint8Array[]): Uint8Array {
  const body = concatBytes(...payload);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length, false);
  out.set(ascii(type), 4);
  out.set(body, 8);
  return out;
}

function mp4AudioFile(handlers: readonly string[]): Uint8Array {
  const tracks = handlers.map((handler) => {
    const hdlr = new Uint8Array(20);
    hdlr.set(ascii(handler), 8);
    return mp4Box('trak', mp4Box('mdia', mp4Box('hdlr', hdlr)));
  });
  const ftyp = new Uint8Array(12);
  ftyp.set(ascii('M4A '), 0);
  return concatBytes(mp4Box('ftyp', ftyp), mp4Box('moov', ...tracks));
}

function mp3Frame(): Uint8Array {
  const frame = new Uint8Array(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  return frame;
}

function extensibleWav(bitsPerSample: number, sampleRate: number): Uint8Array {
  const dataBytes = 4000;
  const out = new Uint8Array(68 + dataBytes);
  const view = new DataView(out.buffer);
  out.set(ascii('RIFF'), 0);
  view.setUint32(4, 60 + dataBytes, true);
  out.set(ascii('WAVE'), 8);
  out.set(ascii('fmt '), 12);
  view.setUint32(16, 40, true);
  view.setUint16(20, 0xfffe, true); // WAVE_FORMAT_EXTENSIBLE
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, bitsPerSample, true);
  view.setUint16(36, 22, true); // cbSize
  view.setUint16(38, bitsPerSample, true);
  view.setUint32(40, 0, true);
  view.setUint16(44, 1, true); // subformato PCM
  out.set(ascii('data'), 60);
  view.setUint32(64, dataBytes, true);
  return out;
}

describe('inspectResourceFile', () => {
  it('reconoce el tileset 64x32 como PNG de categoria tileset', () => {
    const result = inspectResourceFile(TILESET_BYTES, 'tileset_nuevo.png');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.format).toBe('png');
    expect(result.info.defaultCategory).toBe('tileset');
    expect(result.info.sizeBytes).toBe(TILESET_BYTES.byteLength);
    expect(result.info.displayName).toBe('Tileset nuevo');
    expect(result.info.dimensions).toEqual({ width: 64, height: 32, tileWidth: 16, tileHeight: 16 });
  });

  it('reconoce un spritesheet 48x64 con 12 fotogramas de 16x16', () => {
    const result = inspectResourceFile(HERO_BYTES, 'heroe-azul.PNG');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.defaultCategory).toBe('spritesheet');
    expect(result.info.displayName).toBe('Heroe azul');
    expect(result.info.dimensions).toEqual({ width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 });
  });

  it('acepta otras imagenes PNG dentro del limite sin metadatos de frames', () => {
    const result = inspectResourceFile(THUMB_BYTES, 'fondo.png');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.defaultCategory).toBe('spritesheet');
    expect(result.info.dimensions).toEqual({ width: 128, height: 128 });
  });

  it('reconoce un WAV PCM 16 bits y calcula su duracion', () => {
    const result = inspectResourceFile(WAV_BYTES, 'tema.wav');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.format).toBe('wav');
    expect(result.info.defaultCategory).toBe('audio');
    expect(result.info.dimensions).toBeUndefined();
    expect(result.info.durationSeconds).toBeCloseTo(8, 1);
  });

  it('rechaza archivos vacios, demasiado grandes o de formato desconocido', () => {
    expect(inspectResourceFile(new Uint8Array(0), 'vacio.png')).toEqual({
      ok: false,
      error: 'El archivo está vacío.',
    });

    const hugePng = new Uint8Array(2 * 1024 * 1024 + 1);
    hugePng.set(THUMB_BYTES.subarray(0, 33));
    const tooBig = inspectResourceFile(hugePng, 'enorme.png');
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toMatch(/supera el límite de 2 MB/);

    const hugeAudio = new Uint8Array(24 * 1024 * 1024 + 1);
    hugeAudio.set(mp3Frame().subarray(0, 4));
    const tooBigAudio = inspectResourceFile(hugeAudio, 'enorme.mp3');
    expect(tooBigAudio.ok).toBe(false);
    if (!tooBigAudio.ok) expect(tooBigAudio.error).toMatch(/supera el límite de 24 MB/);

    const gif = inspectResourceFile(new TextEncoder().encode('GIF89a contenido'), 'animacion.gif');
    expect(gif.ok).toBe(false);
    if (!gif.ok) expect(gif.error).toMatch(/Se pueden importar imágenes PNG y audio WAV, MP3, OGG, M4A o FLAC/);
  });

  it('rechaza PNG corruptos o con dimensiones excesivas', () => {
    const truncated = inspectResourceFile(HERO_BYTES.subarray(0, 20), 'roto.png');
    expect(truncated.ok).toBe(false);

    const hugePng = new Uint8Array(THUMB_BYTES);
    new DataView(hugePng.buffer).setUint32(16, 2000);
    const result = inspectResourceFile(hugePng, 'grande.png');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/supera el máximo de 1024×1024/);

    const zeroPng = new Uint8Array(THUMB_BYTES);
    new DataView(zeroPng.buffer).setUint32(20, 0);
    expect(inspectResourceFile(zeroPng, 'cero.png').ok).toBe(false);
  });

  it('acepta WAV PCM de 8, 16, 24 y 32 bits, coma flotante y WAVE_FORMAT_EXTENSIBLE', () => {
    // encabezado WAV: fmt en offset 12, datos en body=20; audioFormat en 20, canales en 22, bits en 34
    for (const bits of [8, 24, 32]) {
      const result = inspectResourceFile(patched(WAV_BYTES, { 34: bits }), `${bits}bits.wav`);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.info.format).toBe('wav');
    }
    const float32 = inspectResourceFile(patched(WAV_BYTES, { 20: 3, 34: 32 }), 'float.wav');
    expect(float32.ok).toBe(true);
    if (float32.ok) expect(float32.info.durationSeconds).toBeCloseTo(4, 1);

    const extensible = inspectResourceFile(extensibleWav(16, 8000), 'extensible.wav');
    expect(extensible.ok).toBe(true);
    if (extensible.ok) expect(extensible.info.format).toBe('wav');
  });

  it('rechaza WAV comprimidos, con canales no admitidos, profundidad rara o truncados', () => {
    const compressed = patched(WAV_BYTES, { 20: 2 });
    const notPcm = inspectResourceFile(compressed, 'adpcm.wav');
    expect(notPcm.ok).toBe(false);
    if (!notPcm.ok) expect(notPcm.error).toMatch(/PCM o de coma flotante/);

    const float16 = patched(WAV_BYTES, { 20: 3 });
    const notFloat32 = inspectResourceFile(float16, 'float16.wav');
    expect(notFloat32.ok).toBe(false);
    if (!notFloat32.ok) expect(notFloat32.error).toMatch(/Profundidad no admitida/);

    const twelveBits = patched(WAV_BYTES, { 34: 12 });
    expect(inspectResourceFile(twelveBits, '12bits.wav').ok).toBe(false);

    const manyChannels = patched(WAV_BYTES, { 22: 6 });
    const badChannels = inspectResourceFile(manyChannels, 'canales.wav');
    expect(badChannels.ok).toBe(false);
    if (!badChannels.ok) expect(badChannels.error).toMatch(/uno o dos canales/);

    const truncated = inspectResourceFile(WAV_BYTES.subarray(0, 30), 'corto.wav');
    expect(truncated.ok).toBe(false);
  });

  it('reconoce MP3 con y sin etiqueta ID3', () => {
    const plain = inspectResourceFile(mp3Frame(), 'tono.mp3');
    expect(plain.ok).toBe(true);
    if (plain.ok) {
      expect(plain.info.format).toBe('mp3');
      expect(plain.info.defaultCategory).toBe('audio');
      expect(plain.info.durationSeconds).toBeUndefined();
      expect(plain.info.displayName).toBe('Tono');
    }

    const tagged = new Uint8Array(10 + 10 + 417);
    tagged.set(ascii('ID3'), 0);
    tagged[3] = 3;
    tagged[9] = 10; // tamano synchsafe 10
    tagged.set(mp3Frame(), 20);
    const withTag = inspectResourceFile(tagged, 'con-etiqueta.mp3');
    expect(withTag.ok).toBe(true);
    if (withTag.ok) expect(withTag.info.format).toBe('mp3');

    const id3Only = new Uint8Array(20);
    id3Only.set(ascii('ID3'), 0);
    expect(inspectResourceFile(id3Only, 'roto.mp3').ok).toBe(false);
  });

  it('reconoce OGG Vorbis/Opus, FLAC y M4A de solo audio', () => {
    const ogg = new Uint8Array(64);
    ogg.set(ascii('OggS'), 0);
    ogg.set(ascii('vorbis'), 29);
    const vorbis = inspectResourceFile(ogg, 'tema.ogg');
    expect(vorbis.ok).toBe(true);
    if (vorbis.ok) expect(vorbis.info.format).toBe('ogg');

    const opus = new Uint8Array(64);
    opus.set(ascii('OggS'), 0);
    opus.set(ascii('OpusHead'), 28);
    const opusResult = inspectResourceFile(opus, 'voz.opus');
    expect(opusResult.ok).toBe(true);
    if (opusResult.ok) expect(opusResult.info.format).toBe('ogg');

    const oggVideo = new Uint8Array(64);
    oggVideo.set(ascii('OggS'), 0);
    oggVideo.set(ascii('theora'), 29);
    expect(inspectResourceFile(oggVideo, 'video.ogv').ok).toBe(false);

    const flac = new Uint8Array(42);
    flac.set(ascii('fLaC'), 0);
    flac[4] = 0x80;
    flac[7] = 34;
    const flacResult = inspectResourceFile(flac, 'tema.flac');
    expect(flacResult.ok).toBe(true);
    if (flacResult.ok) expect(flacResult.info.format).toBe('flac');

    const m4a = inspectResourceFile(mp4AudioFile(['soun']), 'tema.m4a');
    expect(m4a.ok).toBe(true);
    if (m4a.ok) expect(m4a.info.format).toBe('m4a');

    const videoWithAudio = inspectResourceFile(mp4AudioFile(['vide', 'soun']), 'video.mp4');
    expect(videoWithAudio.ok).toBe(false);
    const noAudio = inspectResourceFile(mp4AudioFile([]), 'vacio.m4a');
    expect(noAudio.ok).toBe(false);
    const truncatedM4a = inspectResourceFile(mp4AudioFile(['soun']).subarray(0, 20), 'roto.m4a');
    expect(truncatedM4a.ok).toBe(false);
  });

  it('clasifica formatos de audio y asigna su tipo MIME', () => {
    expect(isAudioFormat('png')).toBe(false);
    expect(isAudioFormat('mp3')).toBe(true);
    expect(formatMimeType('png')).toBe('image/png');
    expect(formatMimeType('mp3')).toBe('audio/mpeg');
    expect(formatMimeType('ogg')).toBe('audio/ogg');
    expect(formatMimeType('m4a')).toBe('audio/mp4');
    expect(formatMimeType('flac')).toBe('audio/flac');
  });

  it('rechaza WAV con duracion superior a 120 s', () => {
    // WAV PCM 8000 Hz mono 16 bits con 125 s de datos (2.000.000 bytes < 2 MB).
    const dataBytes = 2_000_000;
    const longWav = new Uint8Array(44 + dataBytes);
    const view = new DataView(longWav.buffer);
    longWav.set(new TextEncoder().encode('RIFF'), 0);
    view.setUint32(4, 36 + dataBytes, true);
    longWav.set(new TextEncoder().encode('WAVE'), 8);
    longWav.set(new TextEncoder().encode('fmt '), 12);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 8000, true);
    view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    longWav.set(new TextEncoder().encode('data'), 36);
    view.setUint32(40, dataBytes, true);
    const result = inspectResourceFile(longWav, 'largo.wav');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/supera el máximo de 120 s/);
  });
});

describe('utilidades de nombres y tamanos', () => {
  it('nameFromFileName limpia separadores y extension', () => {
    expect(nameFromFileName('mi_heroe-azul.PNG')).toBe('Mi heroe azul');
    expect(nameFromFileName('---.png')).toBe('Recurso importado');
    expect(nameFromFileName(`${'x'.repeat(80)}.png`)).toHaveLength(60);
  });

  it('formatBytes usa unidades legibles', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(200 * 1024)).toBe('200 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2,00 MB');
  });

  it('slugifyResourceName y createImportedId generan IDs unicos', () => {
    expect(slugifyResourceName('Héroe Azul Nº1')).toBe('heroe-azul-n-1');
    expect(slugifyResourceName('***')).toBe('recurso');
    expect(createImportedId('Héroe Azul', new Set())).toBe('imp-heroe-azul');
    expect(createImportedId('Héroe Azul', new Set(['imp-heroe-azul']))).toBe('imp-heroe-azul-2');
    expect(createImportedId('Héroe Azul', new Set(['imp-heroe-azul', 'imp-heroe-azul-2']))).toBe('imp-heroe-azul-3');
  });
});

describe('validateImportMetadata', () => {
  const heroInfo = (() => {
    const result = inspectResourceFile(HERO_BYTES, 'heroe.png');
    if (!result.ok) throw new Error('el recurso de prueba deberia ser valido');
    return result.info;
  })();
  const wavInfo = (() => {
    const result = inspectResourceFile(WAV_BYTES, 'tema.wav');
    if (!result.ok) throw new Error('el recurso de prueba deberia ser valido');
    return result.info;
  })();

  it('acepta metadatos completos y normaliza espacios y etiquetas', () => {
    const result = validateImportMetadata(
      validMetadata({ name: '  Mi héroe  ', description: '  propio ', tagsInput: 'a, A, b' }),
      heroInfo,
    );
    expect(result).toEqual({
      ok: true,
      metadata: {
        name: 'Mi héroe',
        description: 'propio',
        category: 'spritesheet',
        tags: ['a', 'b'],
      },
    });
  });

  it('exige un nombre no vacio', () => {
    const result = validateImportMetadata(validMetadata({ name: '   ' }), heroInfo);
    expect(result).toEqual({ ok: false, errors: ['El nombre es obligatorio.'] });
  });

  it('rechaza combinaciones de formato y categoria incoherentes', () => {
    const wavAsSprite = validateImportMetadata(validMetadata({ category: 'spritesheet', name: 'Tema' }), wavInfo);
    expect(wavAsSprite.ok).toBe(false);
    if (!wavAsSprite.ok) expect(wavAsSprite.errors).toContain('Los archivos de audio deben pertenecer a la categoría Audio.');

    const mp3Info = (() => {
      const result = inspectResourceFile(mp3Frame(), 'tono.mp3');
      if (!result.ok) throw new Error('el mp3 de prueba deberia ser valido');
      return result.info;
    })();
    const mp3AsSprite = validateImportMetadata(validMetadata({ category: 'spritesheet', name: 'Tono' }), mp3Info);
    expect(mp3AsSprite.ok).toBe(false);
    if (!mp3AsSprite.ok) expect(mp3AsSprite.errors).toContain('Los archivos de audio deben pertenecer a la categoría Audio.');

    const pngAsAudio = validateImportMetadata(validMetadata({ category: 'audio' }), heroInfo);
    expect(pngAsAudio.ok).toBe(false);
    if (!pngAsAudio.ok) expect(pngAsAudio.errors).toContain('Los archivos PNG deben pertenecer a Personajes o Tilesets.');
  });

  it('limita numero y longitud de etiquetas y longitud de textos', () => {
    const result = validateImportMetadata(
      validMetadata({
        name: 'x'.repeat(61),
        description: 'y'.repeat(241),
        tagsInput: Array.from({ length: 9 }, (_, index) => `tag${index}`).join(','),
      }),
      heroInfo,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      'El nombre no puede superar 60 caracteres.',
      'La descripción no puede superar 240 caracteres.',
      'Se admiten como máximo 8 etiquetas.',
    ]);

    const longTag = validateImportMetadata(validMetadata({ tagsInput: 'a'.repeat(25) }), heroInfo);
    expect(longTag.ok).toBe(false);
    if (!longTag.ok) expect(longTag.errors).toContain('Cada etiqueta puede tener como máximo 24 caracteres.');

    const longName = validateImportMetadata(validMetadata({ name: 'x'.repeat(61) }), heroInfo);
    expect(longName.ok).toBe(false);
    if (!longName.ok) expect(longName.errors).toEqual(['El nombre no puede superar 60 caracteres.']);
  });
});

describe('parseImportedRecord', () => {
  const baseRecord = (): ImportedResourceRecord => ({
    origin: 'imported',
    id: 'imp-heroe',
    name: 'Héroe',
    category: 'spritesheet',
    description: 'Sprite',
    tags: ['propio'],
    format: 'png',
    version: '1.0.0',
    dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
    sizeBytes: 3,
    sha256: 'b'.repeat(64),
    importedAt: '2026-12-16T10:00:00.000Z',
    thumbnailDataUrl: null,
    blob: new Blob([new Uint8Array([1, 2, 3])]),
  });

  it('acepta un registro valido y devuelve una copia con etiquetas propias', () => {
    const record = baseRecord();
    const parsed = parseImportedRecord(record);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('imp-heroe');
    expect(parsed?.tags).toEqual(['propio']);
    expect(parsed?.tags).not.toBe(record.tags);
    expect(parsed?.blob.size).toBe(3);
  });

  it('ignora campos extra de registros guardados por versiones anteriores', () => {
    const legacy = { ...baseRecord(), license: 'MIT', attribution: 'Anterior' };
    const parsed = parseImportedRecord(legacy);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('imp-heroe');
    expect('license' in (parsed ?? {})).toBe(false);
    expect('attribution' in (parsed ?? {})).toBe(false);
  });

  it('acepta registros de audio importado sin dimensiones', () => {
    const record: ImportedResourceRecord = {
      ...baseRecord(),
      category: 'audio',
      format: 'mp3',
      dimensions: undefined,
      durationSeconds: 3,
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }),
    };
    const parsed = parseImportedRecord(record);
    expect(parsed).not.toBeNull();
    expect(parsed?.format).toBe('mp3');
    expect(parsed?.durationSeconds).toBe(3);
    expect(parsed?.dimensions).toBeUndefined();
  });

  it('rechaza registros manipulados o incompletos', () => {
    expect(parseImportedRecord(null)).toBeNull();
    expect(parseImportedRecord('texto')).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), origin: 'builtin' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), id: '' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), category: 'otra' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), sha256: 'no-es-hash' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), importedAt: 'ayer' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), tags: ['ok', 3] })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), sizeBytes: 99 })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), blob: 'no-blob' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), thumbnailDataUrl: 7 })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), dimensions: undefined })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), dimensions: { width: -1, height: 5 } })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), format: 'wav', durationSeconds: 200 })).toBeNull();
  });
});

describe('LibraryService', () => {
  function createService(overrides: { store?: MemoryLibraryStore; builtin?: Record<string, Uint8Array> } = {}) {
    const store = overrides.store ?? new MemoryLibraryStore();
    const service = new LibraryService({
      store,
      projectId: 'starter-pradera',
      createObjectUrl: (blob) => `blob:test-${blob.size}`,
      ...(overrides.builtin
        ? { readBuiltinBytes: async (path: string) => overrides.builtin?.[path] ?? null }
        : {}),
    });
    return { store, service };
  }

  it('importa un recurso valido, lo guarda y lo expone en la biblioteca', async () => {
    const { store, service } = createService();
    await service.init();
    const before = service.items.length;

    const outcome = await service.importResource({
      bytes: HERO_BYTES,
      fileName: 'heroe_azul.png',
      metadata: validMetadata({ name: 'Héroe azul' }),
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      now: '2026-12-16T12:00:00.000Z',
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.item.id).toBe('imp-heroe-azul');
    expect(outcome.item.origin).toBe('imported');
    expect(outcome.item.previewUrl).toBe(`blob:test-${HERO_BYTES.byteLength}`);
    expect(outcome.item.thumbnailUrl).toBe('data:image/png;base64,AAAA');
    expect(outcome.item.tags).toEqual(['propio', 'héroe']);
    expect(outcome.item.dimensions?.frameCount).toBe(12);
    expect(service.items).toHaveLength(before + 1);
    expect(service.findItem('imp-heroe-azul')?.name).toBe('Héroe azul');

    const stored = await store.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.blob.size).toBe(HERO_BYTES.byteLength);
    expect(stored[0]?.format).toBe('png');
  });

  it('importa audio comprimido con la duracion medida por el navegador', async () => {
    const { store, service } = createService();
    await service.init();

    const outcome = await service.importResource({
      bytes: mp3Frame(),
      fileName: 'tono.mp3',
      metadata: validMetadata({ name: 'Tono', category: 'audio', tagsInput: 'efecto' }),
      thumbnailDataUrl: null,
      durationSeconds: 1.256,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.item.format).toBe('mp3');
    expect(outcome.item.category).toBe('audio');
    expect(outcome.item.durationSeconds).toBe(1.26);
    expect(outcome.item.dimensions).toBeUndefined();
    const stored = await store.list();
    expect(stored[0]?.blob.type).toBe('audio/mpeg');
    expect(stored[0]?.durationSeconds).toBe(1.26);

    const tooLong = await service.importResource({
      bytes: mp4AudioFile(['soun']),
      fileName: 'largo.m4a',
      metadata: validMetadata({ name: 'Largo', category: 'audio' }),
      thumbnailDataUrl: null,
      durationSeconds: 121,
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.errors[0]).toMatch(/supera el máximo de 120 s/);

    const invalidDuration = await service.importResource({
      bytes: (() => {
        const flac = new Uint8Array(42);
        flac.set(ascii('fLaC'), 0);
        flac[4] = 0x80;
        flac[7] = 34;
        return flac;
      })(),
      fileName: 'raro.flac',
      metadata: validMetadata({ name: 'Raro', category: 'audio' }),
      thumbnailDataUrl: null,
      durationSeconds: 0,
    });
    expect(invalidDuration.ok).toBe(false);
    if (!invalidDuration.ok) expect(invalidDuration.errors).toEqual(['La duración del audio no es válida.']);
  });

  it('rechaza duplicados importados y duplicados de recursos incluidos', async () => {
    const heroPath = findResource('spritesheet-hero')?.path ?? 'assets/spritesheet-hero.png';
    const { service } = createService({ builtin: { [heroPath]: HERO_BYTES } });
    await service.init();

    const first = await service.importResource({
      bytes: TILESET_BYTES,
      fileName: 'tileset.png',
      metadata: validMetadata({ name: 'Tileset propio', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(first.ok).toBe(true);

    const duplicatedImported = await service.importResource({
      bytes: TILESET_BYTES,
      fileName: 'tileset-copia.png',
      metadata: validMetadata({ name: 'Otro nombre', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(duplicatedImported.ok).toBe(false);
    if (!duplicatedImported.ok) expect(duplicatedImported.errors[0]).toMatch(/ya existe en la biblioteca como «Tileset propio»/);

    const duplicatedBuiltin = await service.importResource({
      bytes: HERO_BYTES,
      fileName: 'heroe.png',
      metadata: validMetadata({ name: 'Mi héroe' }),
      thumbnailDataUrl: null,
    });
    expect(duplicatedBuiltin.ok).toBe(false);
    if (!duplicatedBuiltin.ok) expect(duplicatedBuiltin.errors[0]).toMatch(/«Heroe \(spritesheet\)»/);

    expect((await service.importResource({
      bytes: TILESET_BYTES,
      fileName: 'x.txt',
      metadata: validMetadata({ category: 'tileset', name: '' }),
      thumbnailDataUrl: null,
    })).ok).toBe(false);
  });

  it('rechaza la importacion si los metadatos no son validos sin tocar el almacen', async () => {
    const { store, service } = createService();
    await service.init();
    const outcome = await service.importResource({
      bytes: HERO_BYTES,
      fileName: 'heroe.png',
      metadata: validMetadata({ name: '', tagsInput: Array.from({ length: 9 }, (_, index) => `tag${index}`).join(',') }),
      thumbnailDataUrl: null,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.length).toBe(2);
    expect(await store.list()).toHaveLength(0);
  });

  it('persiste ajustes de proyecto y bloquea borrar recursos en uso', async () => {
    const { store, service } = createService();
    await service.init();

    const imported = await service.importResource({
      bytes: WAV_BYTES,
      fileName: 'tema.wav',
      metadata: validMetadata({ name: 'Tema propio', category: 'audio', tagsInput: 'musica' }),
      thumbnailDataUrl: null,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(await service.setOverride({ musicResourceId: imported.item.id })).toBe(true);
    expect(service.getOverrides()).toEqual({ musicResourceId: imported.item.id });
    expect(await store.get('starter-pradera')).toEqual({ musicResourceId: imported.item.id });

    const blocked = await service.deleteImported(imported.item.id);
    expect(blocked).toEqual({
      ok: false,
      error: 'El recurso está en uso en el proyecto. Restaura el proyecto original antes de eliminarlo.',
    });

    expect(await service.setOverride({})).toBe(true);
    expect(await store.get('starter-pradera')).toBeNull();

    const deleted = await service.deleteImported(imported.item.id);
    expect(deleted).toEqual({ ok: true });
    expect(service.findItem(imported.item.id)).toBeUndefined();
    expect(await store.list()).toHaveLength(0);
    expect(await service.deleteImported(imported.item.id)).toEqual({
      ok: false,
      error: 'El recurso no existe o no es importado.',
    });
  });

  it('init carga recursos y ajustes persistidos, y descarta ajustes huerfanos', async () => {
    const store = new MemoryLibraryStore();
    const first = createService({ store });
    await first.service.init();
    const imported = await first.service.importResource({
      bytes: WAV_BYTES,
      fileName: 'tema.wav',
      metadata: validMetadata({ name: 'Tema persistido', category: 'audio' }),
      thumbnailDataUrl: null,
      now: '2026-12-16T12:00:00.000Z',
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    await store.set('starter-pradera', { musicResourceId: imported.item.id, tilesetResourceId: 'imp-desaparecido' });

    const second = createService({ store });
    await second.service.init();
    expect(second.service.findItem(imported.item.id)?.name).toBe('Tema persistido');
    expect(second.service.getOverrides()).toEqual({ musicResourceId: imported.item.id });
    expect(second.service.hasPersistentStorage()).toBe(true);
    expect(second.service.items[0]?.origin).toBe('builtin');
    expect(second.service.items[second.service.items.length - 1]?.origin).toBe('imported');
  });

  it('usa el almacen de respaldo si el principal no abre al iniciar', async () => {
    const brokenStore = new MemoryLibraryStore();
    brokenStore.list = async () => {
      throw new Error('IndexedDB bloqueada');
    };
    const fallbackStore = new MemoryLibraryStore();
    const service = new LibraryService({
      store: brokenStore,
      fallbackStore,
      projectId: 'starter-pradera',
      createObjectUrl: (blob) => `blob:test-${blob.size}`,
    });
    await service.init();
    expect(service.hasPersistentStorage()).toBe(false);
    expect(service.items.every((item) => item.origin === 'builtin')).toBe(true);

    const outcome = await service.importResource({
      bytes: WAV_BYTES,
      fileName: 'tema.wav',
      metadata: validMetadata({ name: 'Tema de sesion', category: 'audio' }),
      thumbnailDataUrl: null,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(await fallbackStore.list()).toHaveLength(1);
    expect(await service.setOverride({ musicResourceId: outcome.item.id })).toBe(true);
    expect(await fallbackStore.get('starter-pradera')).toEqual({ musicResourceId: outcome.item.id });
    expect(service.getOverrides()).toEqual({ musicResourceId: outcome.item.id });
  });

  it('informa de fallos de almacenamiento sin romper la biblioteca incluida', async () => {
    const brokenStore = new MemoryLibraryStore();
    brokenStore.list = async () => {
      throw new Error('IndexedDB bloqueada');
    };
    brokenStore.put = async () => {
      throw new Error('Cuota agotada');
    };
    brokenStore.set = async () => {
      throw new Error('Cuota agotada');
    };
    brokenStore.clear = async () => {
      throw new Error('Cuota agotada');
    };
    const service = new LibraryService({
      store: brokenStore,
      projectId: 'starter-pradera',
      createObjectUrl: (blob) => `blob:test-${blob.size}`,
    });
    await service.init();
    expect(service.hasPersistentStorage()).toBe(false);
    expect(service.items.length).toBeGreaterThanOrEqual(6);
    expect(await service.setOverride({ musicResourceId: 'audio-save' })).toBe(false);

    const outcome = await service.importResource({
      bytes: HERO_BYTES,
      fileName: 'heroe.png',
      metadata: validMetadata({ name: 'Héroe' }),
      thumbnailDataUrl: null,
    });
    expect(outcome).toEqual({
      ok: false,
      errors: ['No se pudo guardar el recurso en el almacenamiento local del navegador.'],
    });
  });
  it('updateImported conserva ID y fecha, sustituye PNG/metadatos y persiste el registro', async () => {
    const { store, service } = createService();
    await service.init();
    const red: Rgba = { r: 220, g: 38, b: 38, a: 255 };
    const blue: Rgba = { r: 29, g: 78, b: 216, a: 255 };
    const pngA = encodePixelBufferPng(createPixelBuffer(64, 32, red));
    const pngB = encodePixelBufferPng(createPixelBuffer(64, 32, blue));

    const imported = await service.importResource({
      bytes: pngA,
      fileName: 'pasto.png',
      metadata: validMetadata({ name: 'Pasto base', description: 'Original', category: 'tileset', tagsInput: 'pasto' }),
      thumbnailDataUrl: 'data:image/png;base64,AAA',
      now: '2026-12-16T12:00:00.000Z',
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const before = service.items.map((item) => item.id);
    expect(imported.item.sha256).not.toBeNull();

    const updated = await service.updateImported(imported.item.id, {
      bytes: pngB,
      fileName: 'pasto_editado.png',
      metadata: validMetadata({
        name: 'Pasto editado',
        description: 'Retocado en pixel art',
        category: 'tileset',
        tagsInput: 'pasto, retocado',
      }),
      thumbnailDataUrl: 'data:image/png;base64,BBB',
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.item.id).toBe(imported.item.id);
    expect(updated.item.name).toBe('Pasto editado');
    expect(updated.item.description).toBe('Retocado en pixel art');
    expect(updated.item.tags).toEqual(['pasto', 'retocado']);
    expect(updated.item.thumbnailUrl).toBe('data:image/png;base64,BBB');
    expect(updated.item.importedAt).toBe('2026-12-16T12:00:00.000Z');
    expect(updated.item.sha256).not.toBe(imported.item.sha256);
    expect(updated.item.sizeBytes).toBe(pngB.byteLength);
    expect(updated.item.dimensions).toMatchObject({ width: 64, height: 32 });
    expect(updated.item.previewUrl).toBe(`blob:test-${pngB.byteLength}`);

    expect(service.items.map((item) => item.id)).toEqual(before);
    expect(service.items).toHaveLength(before.length);
    expect(service.findItem(imported.item.id)?.name).toBe('Pasto editado');
    const stored = await store.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.name).toBe('Pasto editado');
    expect(stored[0]?.thumbnailDataUrl).toBe('data:image/png;base64,BBB');
    const storedBytes = new Uint8Array(await stored[0]!.blob.arrayBuffer());
    expect(storedBytes).toEqual(pngB);
  });

  it('updateImported ignora el propio recurso al comprobar duplicados', async () => {
    const { store, service } = createService();
    await service.init();
    const png = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 1, g: 2, b: 3, a: 255 }));
    const other = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 4, g: 5, b: 6, a: 255 }));

    const first = await service.importResource({
      bytes: png,
      fileName: 'uno.png',
      metadata: validMetadata({ name: 'Uno', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Guardar sin cambios (mismo hash y mismo ID) debe funcionar.
    const same = await service.updateImported(first.item.id, {
      bytes: png,
      fileName: 'uno.png',
      metadata: validMetadata({ name: 'Uno renombrado', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(same.ok).toBe(true);
    if (same.ok) expect(same.item.name).toBe('Uno renombrado');

    const second = await service.importResource({
      bytes: other,
      fileName: 'dos.png',
      metadata: validMetadata({ name: 'Dos', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const conflict = await service.updateImported(first.item.id, {
      bytes: other,
      fileName: 'dos-copia.png',
      metadata: validMetadata({ name: 'Copia', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.errors[0]).toMatch(/ya existe en la biblioteca como «Dos»/);
    expect(service.findItem(first.item.id)?.name).toBe('Uno renombrado');
    expect(await store.list()).toHaveLength(2);
  });

  it('updateImported rechaza IDs desconocidos, metadatos o PNG inválidos sin tocar el almacén', async () => {
    const { store, service } = createService();
    await service.init();
    const png = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 9, g: 8, b: 7, a: 255 }));
    const imported = await service.importResource({
      bytes: png,
      fileName: 'base.png',
      metadata: validMetadata({ name: 'Base', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const unknown = await service.updateImported('imp-no-existe', {
      bytes: png,
      fileName: 'x.png',
      metadata: validMetadata({ name: 'X', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]).toMatch(/ya no existe/);

    const badMetadata = await service.updateImported(imported.item.id, {
      bytes: png,
      fileName: 'base.png',
      metadata: validMetadata({ name: '', category: 'audio', tagsInput: 'a,b,c,d,e,f,g,h,i' }),
      thumbnailDataUrl: null,
    });
    expect(badMetadata.ok).toBe(false);

    const badPng = await service.updateImported(imported.item.id, {
      bytes: ascii('no es un png'),
      fileName: 'base.png',
      metadata: validMetadata({ name: 'Base', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(badPng.ok).toBe(false);

    const audioBytes = await service.updateImported(imported.item.id, {
      bytes: WAV_BYTES,
      fileName: 'sonido.wav',
      metadata: validMetadata({ name: 'Sonido', category: 'audio' }),
      thumbnailDataUrl: null,
    });
    expect(audioBytes.ok).toBe(false);
    if (!audioBytes.ok) expect(audioBytes.errors[0]).toMatch(/solo puede guardar recursos PNG/);

    expect(service.findItem(imported.item.id)?.name).toBe('Base');
    const storedAfterInvalid = await store.list();
    expect(storedAfterInvalid).toHaveLength(1);
    expect(storedAfterInvalid[0]?.name).toBe('Base');

    const brokenStore = new MemoryLibraryStore();
    const brokenService = new LibraryService({
      store: brokenStore,
      projectId: 'starter-pradera',
      createObjectUrl: (blob) => `blob:test-${blob.size}`,
    });
    await brokenService.init();
    const ok = await brokenService.importResource({
      bytes: png,
      fileName: 'base.png',
      metadata: validMetadata({ name: 'Base', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    brokenStore.put = async () => {
      throw new Error('Cuota agotada');
    };
    const failed = await brokenService.updateImported(ok.item.id, {
      bytes: png,
      fileName: 'base.png',
      metadata: validMetadata({ name: 'Base 2', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(failed.ok).toBe(false);
    expect(brokenService.findItem(ok.item.id)?.name).toBe('Base');
  });

  it('updateImported libera la URL de vista previa anterior cuando cambia el PNG', async () => {
    const { service } = createService();
    await service.init();
    const small = encodePixelBufferPng(createPixelBuffer(48, 64, { r: 10, g: 20, b: 30, a: 255 }));
    const large = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 40, g: 50, b: 60, a: 255 }));
    expect(small.byteLength).not.toBe(large.byteLength);

    const imported = await service.importResource({
      bytes: small,
      fileName: 'heroe.png',
      metadata: validMetadata({ name: 'Héroe', category: 'spritesheet' }),
      thumbnailDataUrl: null,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const oldUrl = imported.item.previewUrl;
    expect(oldUrl).toBe(`blob:test-${small.byteLength}`);

    const revoke = vi.fn();
    const originalRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true, writable: true });
    try {
      const updated = await service.updateImported(imported.item.id, {
        bytes: large,
        fileName: 'heroe.png',
        metadata: validMetadata({ name: 'Héroe', category: 'tileset' }),
        thumbnailDataUrl: null,
      });
      expect(updated.ok).toBe(true);
      if (!updated.ok) return;
      expect(updated.item.previewUrl).toBe(`blob:test-${large.byteLength}`);
      expect(updated.item.dimensions).toMatchObject({ width: 64, height: 32 });
      expect(revoke).toHaveBeenCalledWith(oldUrl);
    } finally {
      Object.defineProperty(URL, 'revokeObjectURL', {
        value: originalRevoke,
        configurable: true,
        writable: true,
      });
    }
  });



  it('updateBuiltin guarda una versión modificada con el mismo ID y restoreBuiltin recupera el original', async () => {
    const { store, service } = createService();
    await service.init();
    const base = service.findItem('tileset-overworld');
    expect(base?.origin).toBe('builtin');
    expect(base?.modified).toBeUndefined();
    const beforeIds = service.items.map((item) => item.id);

    const png = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 11, g: 22, b: 33, a: 255 }));
    const updated = await service.updateBuiltin('tileset-overworld', {
      bytes: png,
      fileName: 'tileset-overworld.png',
      metadata: validMetadata({ name: 'Pradera retocada', category: 'tileset', tagsInput: 'pasto' }),
      thumbnailDataUrl: 'data:image/png;base64,ZZZ',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.item.id).toBe('tileset-overworld');
    expect(updated.item.origin).toBe('builtin');
    expect(updated.item.modified).toBe(true);
    expect(updated.item.name).toBe('Pradera retocada');
    expect(updated.item.thumbnailUrl).toBe('data:image/png;base64,ZZZ');
    expect(updated.item.sha256).toBeTruthy();
    expect(service.items.map((item) => item.id)).toEqual(beforeIds);
    expect(service.findItem('tileset-overworld')?.name).toBe('Pradera retocada');

    const stored = await store.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe('tileset-overworld');

    // Un servicio nuevo sobre el mismo almacén mantiene la versión modificada.
    const reloaded = new LibraryService({
      store,
      projectId: 'starter-pradera',
      createObjectUrl: (blob) => `blob:test-${blob.size}`,
    });
    await reloaded.init();
    expect(reloaded.findItem('tileset-overworld')?.modified).toBe(true);
    expect(reloaded.findItem('tileset-overworld')?.name).toBe('Pradera retocada');
    expect(reloaded.items).toHaveLength(beforeIds.length);

    const restored = await reloaded.restoreBuiltin('tileset-overworld');
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.item.id).toBe('tileset-overworld');
    expect(restored.item.name).not.toBe('Pradera retocada');
    expect(restored.item.modified).toBeUndefined();
    expect(await store.list()).toHaveLength(0);

    const again = await reloaded.restoreBuiltin('tileset-overworld');
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.errors[0]).toMatch(/no tiene cambios guardados/);
  });

  it('updateBuiltin y restoreBuiltin rechazan recursos desconocidos o PNG duplicados', async () => {
    const { store, service } = createService();
    await service.init();
    const unknown = await service.updateBuiltin('tileset-no-existe', {
      bytes: TILESET_BYTES,
      fileName: 'x.png',
      metadata: validMetadata({ name: 'X', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]).toMatch(/no existe como incluido/);

    const noChanges = await service.restoreBuiltin('tileset-overworld');
    expect(noChanges.ok).toBe(false);

    const png = encodePixelBufferPng(createPixelBuffer(64, 32, { r: 7, g: 8, b: 9, a: 255 }));
    const imported = await service.importResource({
      bytes: png,
      fileName: 'propio.png',
      metadata: validMetadata({ name: 'Propio', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const duplicate = await service.updateBuiltin('tileset-overworld', {
      bytes: png,
      fileName: 'choque.png',
      metadata: validMetadata({ name: 'Choque', category: 'tileset' }),
      thumbnailDataUrl: null,
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.errors[0]).toMatch(/ya existe en la biblioteca como «Propio»/);
    expect(service.findItem('tileset-overworld')?.modified).toBeUndefined();
    expect((await store.list()).map((record) => record.id)).toEqual([imported.item.id]);
  });
});
