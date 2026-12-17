import { describe, expect, it } from 'vitest';
import { RESOURCE_LIBRARY } from '../../src/assets/library';
import { encodeWavPcm16 } from '../../src/editor/audioOps';
import { createPixelBuffer } from '../../src/editor/pixelOps';
import { encodePixelBufferPng } from '../../src/editor/pngCodec';
import { LibraryService } from '../../src/library/libraryService';
import { MemoryLibraryStore } from '../../src/library/stores';
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  createProjectBundle,
  decodeBase64,
  encodeBase64,
  parseProjectBundle,
  serializeProjectBundle,
  type BundleResourceDraft,
  type BundleParseOptions,
  type ProjectBundle,
} from '../../src/library/projectBundle';
import { sha256Hex } from '../../src/library/sha256';
import { STARTER_PROJECT_ID, createSampleProject } from '../../src/projects/sampleProject';
import type { Project } from '../../src/projects/model';

const BUILTIN_OPTIONS: BundleParseOptions = {
  builtinResources: RESOURCE_LIBRARY.map((resource) => ({
    id: resource.id,
    category: resource.category,
    ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
  })),
  builtinIds: new Set(RESOURCE_LIBRARY.map((resource) => resource.id)),
};

const EXPORTED_AT = '2026-12-17T10:00:00.000Z';
const IMPORTED_AT = '2026-12-16T09:00:00.000Z';

function audioDraft(id = 'imp-mi-musica', name = 'Mi música'): BundleResourceDraft {
  const wav = encodeWavPcm16([new Float32Array(800).fill(0.25)], 8000);
  if (!wav) throw new Error('No se pudo crear el WAV de prueba.');
  return {
    id,
    name,
    category: 'audio',
    description: 'Pista de prueba',
    tags: ['musica'],
    format: 'wav',
    version: '1.0.0',
    durationSeconds: 0.1,
    sizeBytes: wav.byteLength,
    sha256: sha256Hex(wav),
    importedAt: IMPORTED_AT,
    thumbnailDataUrl: null,
    bytes: wav,
  };
}

function pngDraft(id = 'imp-hero-2', name = 'Héroe nuevo'): BundleResourceDraft {
  const png = encodePixelBufferPng(createPixelBuffer(48, 64));
  return {
    id,
    name,
    category: 'spritesheet',
    description: '',
    tags: [],
    format: 'png',
    version: '1.0.0',
    dimensions: { width: 48, height: 64 },
    sizeBytes: png.byteLength,
    sha256: sha256Hex(png),
    importedAt: IMPORTED_AT,
    thumbnailDataUrl: null,
    bytes: png,
  };
}

function buildBundle(
  project: Project = createSampleProject(),
  resources: readonly BundleResourceDraft[] = [],
  overrides: ProjectBundle['overrides'] = {},
): ProjectBundle {
  return createProjectBundle({ project, overrides, resources, exportedAt: EXPORTED_AT });
}

describe('paquete de proyecto: base64', () => {
  it('codifica y decodifica bytes de cualquier longitud', () => {
    expect(encodeBase64(new Uint8Array())).toBe('');
    expect(decodeBase64('')).toEqual(new Uint8Array());
    for (const length of [1, 2, 3, 4, 5, 255]) {
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) bytes[i] = (i * 37 + 11) & 255;
      const encoded = encodeBase64(bytes);
      expect(decodeBase64(encoded)).toEqual(bytes);
    }
    expect(encodeBase64(new Uint8Array([72, 105]))).toBe('SGk=');
    expect(decodeBase64('SGk=')).toEqual(new Uint8Array([72, 105]));
  });

  it('rechaza base64 inválido', () => {
    expect(decodeBase64('abc')).toBeNull();
    expect(decodeBase64('!!!!')).toBeNull();
    expect(decodeBase64('SGk')).toBeNull();
    expect(decodeBase64('SG=k')).toBeNull();
    expect(decodeBase64('====')).toBeNull();
    expect(decodeBase64('A===')).toBeNull();
  });
});

describe('paquete de proyecto: creación y lectura', () => {
  it('exporta y vuelve a leer el proyecto de ejemplo sin recursos extra', () => {
    const bundle = buildBundle();
    expect(bundle.format).toBe(BUNDLE_FORMAT);
    expect(bundle.version).toBe(BUNDLE_VERSION);
    expect(bundle.resources).toEqual([]);
    const text = serializeProjectBundle(bundle);
    const parsed = parseProjectBundle(JSON.parse(text), BUILTIN_OPTIONS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.project.projectId).toBe(STARTER_PROJECT_ID);
    expect(parsed.bundle.exportedAt).toBe(EXPORTED_AT);
    expect(parsed.bundle.overrides).toEqual({});
  });

  it('incluye recursos importados con sus bytes y valida el ajuste de música', () => {
    const draft = audioDraft();
    const bundle = buildBundle(createSampleProject(), [draft], { musicResourceId: 'imp-mi-musica' });
    expect(bundle.resources[0]?.sizeBytes).toBe(draft.bytes.byteLength);
    expect(decodeBase64(bundle.resources[0]?.dataBase64 ?? '')).toEqual(draft.bytes);
    const parsed = parseProjectBundle(JSON.parse(serializeProjectBundle(bundle)), BUILTIN_OPTIONS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.resources).toHaveLength(1);
    const resource = parsed.bundle.resources[0];
    expect(resource?.id).toBe('imp-mi-musica');
    expect(resource?.isBuiltin).toBe(false);
    expect(resource?.bytes).toEqual(draft.bytes);
    expect(resource?.durationSeconds).toBeCloseTo(0.1);
    expect(parsed.bundle.overrides).toEqual({ musicResourceId: 'imp-mi-musica' });
  });

  it('acepta un spritesheet PNG importado y recursos modificados de la biblioteca incluida', () => {
    const png = pngDraft();
    const builtinOverride: BundleResourceDraft = {
      ...audioDraft('audio-town-theme', 'Tema del pueblo (recorte)'),
      importedAt: IMPORTED_AT,
    };
    const bundle = buildBundle(createSampleProject(), [png, builtinOverride]);
    const parsed = parseProjectBundle(JSON.parse(serializeProjectBundle(bundle)), BUILTIN_OPTIONS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.resources.map((item) => item.isBuiltin)).toEqual([false, true]);
    expect(parsed.bundle.resources[0]?.dimensions).toEqual({ width: 48, height: 64 });
  });

  it('rechaza archivos que no son un paquete o con versión no soportada', () => {
    expect(parseProjectBundle(null, BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle({ hola: 1 }, BUILTIN_OPTIONS).ok).toBe(false);
    const bundle = buildBundle();
    expect(parseProjectBundle({ ...bundle, version: 2 }, BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle({ ...bundle, exportedAt: 'no-es-fecha' }, BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle({ ...bundle, resources: 'nada' }, BUILTIN_OPTIONS).ok).toBe(false);
  });

  it('rechaza recursos manipulados (base64, tamaño, formato, categoría, huella o duplicados)', () => {
    const base = buildBundle(createSampleProject(), [audioDraft()]);
    const raw = JSON.parse(serializeProjectBundle(base)) as {
      resources: Record<string, unknown>[];
    };
    const mutate = (changes: Record<string, unknown>): unknown => {
      const copy = structuredClone(raw);
      Object.assign(copy.resources[0]!, changes);
      return copy;
    };
    expect(parseProjectBundle(mutate({ dataBase64: '@@@' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ sizeBytes: 1 }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ format: 'png' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ category: 'spritesheet' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ sha256: 'abc' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ id: 'id con espacio' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ thumbnailDataUrl: 'javascript:alert(1)' }), BUILTIN_OPTIONS).ok).toBe(false);
    expect(parseProjectBundle(mutate({ durationSeconds: 500 }), BUILTIN_OPTIONS).ok).toBe(false);

    const duplicated = structuredClone(raw);
    duplicated.resources.push(structuredClone(raw.resources[0]!));
    expect(parseProjectBundle(duplicated, BUILTIN_OPTIONS).ok).toBe(false);

    const corruptedPng = pngDraft();
    const pngBundle = buildBundle(createSampleProject(), [corruptedPng]);
    const rawPng = JSON.parse(serializeProjectBundle(pngBundle)) as {
      resources: { dataBase64: string }[];
    };
    const bytes = decodeBase64(rawPng.resources[0]!.dataBase64);
    expect(bytes).not.toBeNull();
    if (!bytes) return;
    bytes[1] = (bytes[1] ?? 0) ^ 0xff; // rompe la firma PNG
    rawPng.resources[0]!.dataBase64 = encodeBase64(bytes);
    expect(parseProjectBundle(rawPng, BUILTIN_OPTIONS).ok).toBe(false);
  });

  it('rechaza un recurso incluido modificado con otra categoría', () => {
    const wrongCategory: BundleResourceDraft = {
      ...audioDraft('tileset-overworld', 'Tileset con audio'),
    };
    const bundle = buildBundle(createSampleProject(), [wrongCategory]);
    const result = parseProjectBundle(JSON.parse(serializeProjectBundle(bundle)), BUILTIN_OPTIONS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/categoría/);
  });

  it('rechaza ajustes que apuntan a recursos ausentes o incompatibles', () => {
    const missing = buildBundle(createSampleProject(), [], { musicResourceId: 'imp-no-existe' });
    const missingResult = parseProjectBundle(JSON.parse(serializeProjectBundle(missing)), BUILTIN_OPTIONS);
    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok) expect(missingResult.errors.join(' ')).toMatch(/musicResourceId/);

    const incompatible = buildBundle(createSampleProject(), [audioDraft()], {
      playerSpriteResourceId: 'imp-mi-musica',
    });
    const incompatibleResult = parseProjectBundle(
      JSON.parse(serializeProjectBundle(incompatible)),
      BUILTIN_OPTIONS,
    );
    expect(incompatibleResult.ok).toBe(false);
    if (!incompatibleResult.ok) expect(incompatibleResult.errors.join(' ')).toMatch(/compatible/);

    const badShape = buildBundle(createSampleProject(), [pngDraft()], {
      tilesetResourceId: 'imp-hero-2',
    });
    expect(parseProjectBundle(JSON.parse(serializeProjectBundle(badShape)), BUILTIN_OPTIONS).ok).toBe(false);

    const weirdOverrides = { ...buildBundle(), overrides: { musicResourceId: 42 } };
    expect(parseProjectBundle(JSON.parse(JSON.stringify(weirdOverrides)), BUILTIN_OPTIONS).ok).toBe(false);
  });

  it('rechaza proyectos inválidos o que usan recursos no incluidos en el paquete', () => {
    const project = structuredClone(createSampleProject()) as Project & { startMapId: string };
    project.startMapId = 'mapa-inexistente';
    const invalid = parseProjectBundle(JSON.parse(serializeProjectBundle(buildBundle(project))), BUILTIN_OPTIONS);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.errors.join(' ')).toMatch(/Proyecto:/);

    const withMissing = structuredClone(createSampleProject()) as Project & {
      audio: { musicResourceId: string };
    };
    withMissing.audio.musicResourceId = 'imp-falta';
    const missing = parseProjectBundle(
      JSON.parse(serializeProjectBundle(buildBundle(withMissing))),
      BUILTIN_OPTIONS,
    );
    expect(missing.ok).toBe(false);
  });
});

describe('biblioteca: exportar y restaurar recursos de un paquete', () => {
  it('restaura conservando IDs, verifica SHA-256 y exporta de vuelta los bytes', async () => {
    const store = new MemoryLibraryStore();
    const service = new LibraryService({ store, projectId: STARTER_PROJECT_ID });
    await service.init();
    const draft = audioDraft();
    const bundle = buildBundle(createSampleProject(), [draft], { musicResourceId: draft.id });
    const parsed = parseProjectBundle(JSON.parse(serializeProjectBundle(bundle)), BUILTIN_OPTIONS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const tampered = {
      ...parsed.bundle.resources[0]!,
      sha256: '0'.repeat(64),
    };
    const tamperedResult = await service.restoreBundleResources([tampered]);
    expect(tamperedResult.ok).toBe(false);
    expect(service.findItem(draft.id)).toBeUndefined();

    const restored = await service.restoreBundleResources(parsed.bundle.resources);
    expect(restored.ok).toBe(true);
    const item = service.findItem(draft.id);
    expect(item?.name).toBe('Mi música');
    expect(item?.category).toBe('audio');
    expect(item?.format).toBe('wav');
    expect(item?.durationSeconds).toBeCloseTo(0.1);

    const exported = await service.exportBundleResources();
    expect(exported).toHaveLength(1);
    expect(exported[0]?.id).toBe(draft.id);
    expect(exported[0]?.sha256).toBe(draft.sha256);
    expect(exported[0]?.bytes).toEqual(draft.bytes);
  });
});
