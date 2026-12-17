import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findResource } from '../../src/assets/library';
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
    license: 'CC-BY-4.0',
    attribution: 'Creado por mí',
    rightsConfirmed: true,
    ...overrides,
  };
}

function patched(bytes: Uint8Array, edits: Record<number, number>): Uint8Array {
  const copy = new Uint8Array(bytes);
  for (const [offset, value] of Object.entries(edits)) copy[Number(offset)] = value;
  return copy;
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

    const huge = new Uint8Array(2 * 1024 * 1024 + 1);
    const tooBig = inspectResourceFile(huge, 'enorme.png');
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toMatch(/supera el límite de 2 MB/);

    const gif = inspectResourceFile(new TextEncoder().encode('GIF89a contenido'), 'animacion.gif');
    expect(gif.ok).toBe(false);
    if (!gif.ok) expect(gif.error).toMatch(/solo se pueden importar archivos PNG y WAV/);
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

  it('rechaza WAV que no sean PCM de 16 bits con uno o dos canales', () => {
    // encabezado WAV: fmt en offset 12, datos en body=20; audioFormat en 20, canales en 22, bits en 34
    const floatWav = patched(WAV_BYTES, { 20: 3 });
    const notPcm = inspectResourceFile(floatWav, 'float.wav');
    expect(notPcm.ok).toBe(false);
    if (!notPcm.ok) expect(notPcm.error).toMatch(/PCM sin comprimir/);

    const eightBits = patched(WAV_BYTES, { 34: 8 });
    const not16 = inspectResourceFile(eightBits, '8bits.wav');
    expect(not16.ok).toBe(false);
    if (!not16.ok) expect(not16.error).toMatch(/16 bits/);

    const manyChannels = patched(WAV_BYTES, { 22: 6 });
    const badChannels = inspectResourceFile(manyChannels, 'canales.wav');
    expect(badChannels.ok).toBe(false);
    if (!badChannels.ok) expect(badChannels.error).toMatch(/uno o dos canales/);

    const truncated = inspectResourceFile(WAV_BYTES.subarray(0, 30), 'corto.wav');
    expect(truncated.ok).toBe(false);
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
      validMetadata({ name: '  Mi héroe  ', description: '  propio ', attribution: '  Yo  ', tagsInput: 'a, A, b' }),
      heroInfo,
    );
    expect(result).toEqual({
      ok: true,
      metadata: {
        name: 'Mi héroe',
        description: 'propio',
        category: 'spritesheet',
        tags: ['a', 'b'],
        license: 'CC-BY-4.0',
        attribution: 'Yo',
      },
    });
  });

  it('exige nombre, licencia, atribucion y confirmacion de derechos', () => {
    const result = validateImportMetadata(
      validMetadata({ name: '   ', license: '', attribution: '', rightsConfirmed: false }),
      heroInfo,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual(
      expect.arrayContaining([
        'El nombre es obligatorio.',
        'Selecciona una licencia para el recurso.',
        'Indica la autoría o procedencia del recurso.',
        'Debes confirmar que tienes permiso para usar y redistribuir el archivo.',
      ]),
    );
    expect(result.errors).toHaveLength(4);
  });

  it('rechaza combinaciones de formato y categoria incoherentes', () => {
    const wavAsSprite = validateImportMetadata(validMetadata({ category: 'spritesheet', name: 'Tema' }), wavInfo);
    expect(wavAsSprite.ok).toBe(false);
    if (!wavAsSprite.ok) expect(wavAsSprite.errors).toContain('Los archivos WAV deben pertenecer a la categoría Audio.');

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
        attribution: 'z'.repeat(121),
      }),
      heroInfo,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      'El nombre no puede superar 60 caracteres.',
      'La descripción no puede superar 240 caracteres.',
      'Se admiten como máximo 8 etiquetas.',
      'La atribución no puede superar 120 caracteres.',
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
    license: 'MIT',
    attribution: 'Yo',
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

  it('rechaza registros manipulados o incompletos', () => {
    expect(parseImportedRecord(null)).toBeNull();
    expect(parseImportedRecord('texto')).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), origin: 'builtin' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), id: '' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), category: 'otra' })).toBeNull();
    expect(parseImportedRecord({ ...baseRecord(), license: 'PIRATA' })).toBeNull();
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
    expect(outcome.item.license).toBe('CC-BY-4.0');
    expect(outcome.item.tags).toEqual(['propio', 'héroe']);
    expect(outcome.item.dimensions?.frameCount).toBe(12);
    expect(service.items).toHaveLength(before + 1);
    expect(service.findItem('imp-heroe-azul')?.name).toBe('Héroe azul');

    const stored = await store.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.blob.size).toBe(HERO_BYTES.byteLength);
    expect(stored[0]?.format).toBe('png');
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
      metadata: validMetadata({ category: 'tileset', license: '' }),
      thumbnailDataUrl: null,
    })).ok).toBe(false);
  });

  it('rechaza la importacion si los metadatos no son validos sin tocar el almacen', async () => {
    const { store, service } = createService();
    await service.init();
    const outcome = await service.importResource({
      bytes: HERO_BYTES,
      fileName: 'heroe.png',
      metadata: validMetadata({ license: '', rightsConfirmed: false }),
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
});
