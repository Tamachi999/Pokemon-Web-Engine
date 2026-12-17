import { describe, expect, it } from 'vitest';
import type { LibraryResource } from '../../src/assets/library';
import { builtinLibraryItems, categoryLabel, toBuiltinItem, toImportedItem } from '../../src/library/catalog';
import type { ImportedResourceRecord, LibraryItem } from '../../src/library/model';
import {
  DEFAULT_LIBRARY_FILTER,
  collectTags,
  filterLibraryItems,
  normalizeSearchText,
  parseTagInput,
} from '../../src/library/query';
import { RESOURCE_LIBRARY } from '../../src/assets/library';

function makeItem(overrides: Partial<LibraryItem> & { id: string; name: string }): LibraryItem {
  return {
    category: 'spritesheet',
    description: '',
    tags: [],
    format: 'png',
    license: 'MIT',
    attribution: 'Prueba',
    version: '1.0.0',
    origin: 'imported',
    thumbnailUrl: null,
    previewUrl: `blob:${overrides.id}`,
    ...overrides,
  };
}

const ITEMS: readonly LibraryItem[] = [
  makeItem({
    id: 'imp-heroe',
    name: 'Héroe azul',
    description: 'Personaje con capa',
    category: 'spritesheet',
    tags: ['Personaje', 'Héroe'],
    dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
  }),
  makeItem({
    id: 'imp-npc',
    name: 'Aldeano',
    description: 'Vecino del pueblo',
    category: 'spritesheet',
    tags: ['personaje', 'npc'],
    license: 'CC0-1.0',
  }),
  makeItem({
    id: 'imp-tema',
    name: 'Tema épico',
    description: 'Música de batalla',
    category: 'audio',
    format: 'wav',
    tags: ['música'],
    durationSeconds: 12.5,
  }),
  makeItem({
    id: 'tileset-overworld',
    name: 'Tileset de pradera',
    description: 'Ocho tiles 16x16',
    category: 'tileset',
    tags: ['pradera', 'exterior'],
    origin: 'builtin',
    thumbnailUrl: 'assets/thumbs/tileset-overworld.png',
    previewUrl: 'assets/tileset-overworld.png',
    dimensions: { width: 64, height: 32, tileWidth: 16, tileHeight: 16 },
  }),
];

describe('normalizacion y etiquetas', () => {
  it('normaliza mayusculas, tildes y espacios', () => {
    expect(normalizeSearchText('  Héroe   ÑANDÚ  ')).toBe('heroe nandu');
  });

  it('parseTagInput limpia comas, #, vacios y duplicados sin distinguir tildes', () => {
    expect(parseTagInput(' Héroe, héroe ,#NPC,, 16x16 , ')).toEqual(['Héroe', 'NPC', '16x16']);
    expect(parseTagInput('')).toEqual([]);
    expect(parseTagInput(', ,')).toEqual([]);
  });

  it('collectTags devuelve etiquetas unicas ordenadas', () => {
    const tags = collectTags(ITEMS);
    expect(tags).toEqual(['exterior', 'Héroe', 'música', 'npc', 'Personaje', 'pradera']);
    expect(new Set(tags.map(normalizeSearchText)).size).toBe(tags.length);
  });
});

describe('filterLibraryItems', () => {
  it('sin filtros devuelve todos los recursos en orden', () => {
    expect(filterLibraryItems(ITEMS, DEFAULT_LIBRARY_FILTER, new Set()).map((item) => item.id)).toEqual(
      ITEMS.map((item) => item.id),
    );
  });

  it('busca sin distinguir mayusculas ni tildes en nombre, descripcion y etiquetas', () => {
    const byName = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, query: 'HEROE' }, new Set());
    expect(byName.map((item) => item.id)).toEqual(['imp-heroe']);

    const byDescription = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, query: 'pueblo' }, new Set());
    expect(byDescription.map((item) => item.id)).toEqual(['imp-npc']);

    const byTag = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, query: 'musica' }, new Set());
    expect(byTag.map((item) => item.id)).toEqual(['imp-tema']);
  });

  it('exige que todos los terminos de la busqueda coincidan', () => {
    const result = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, query: 'personaje capa' }, new Set());
    expect(result.map((item) => item.id)).toEqual(['imp-heroe']);

    expect(filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, query: 'personaje capa roja' }, new Set())).toEqual(
      [],
    );
  });

  it('filtra por categoria', () => {
    const audio = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, category: 'audio' }, new Set());
    expect(audio.map((item) => item.id)).toEqual(['imp-tema']);

    const sheets = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, category: 'spritesheet' }, new Set());
    expect(sheets.map((item) => item.id)).toEqual(['imp-heroe', 'imp-npc']);
  });

  it('filtra por etiqueta de forma tolerante a mayusculas y tildes', () => {
    const result = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, tag: 'personaje' }, new Set());
    expect(result.map((item) => item.id)).toEqual(['imp-heroe', 'imp-npc']);

    const heroe = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, tag: 'HEROE' }, new Set());
    expect(heroe.map((item) => item.id)).toEqual(['imp-heroe']);
  });

  it('filtra solo favoritos y combina filtros', () => {
    const favorites = new Set(['imp-npc', 'imp-tema']);
    const onlyFavs = filterLibraryItems(ITEMS, { ...DEFAULT_LIBRARY_FILTER, favoritesOnly: true }, favorites);
    expect(onlyFavs.map((item) => item.id)).toEqual(['imp-npc', 'imp-tema']);

    const combined = filterLibraryItems(
      ITEMS,
      { query: 'personaje', category: 'spritesheet', tag: 'npc', favoritesOnly: true },
      favorites,
    );
    expect(combined.map((item) => item.id)).toEqual(['imp-npc']);
  });
});

describe('catalog', () => {
  it('expone etiquetas legibles de categoria', () => {
    expect(categoryLabel('spritesheet')).toBe('Personajes');
    expect(categoryLabel('tileset')).toBe('Tilesets');
    expect(categoryLabel('audio')).toBe('Audio');
  });

  it('convierte recursos incluidos en LibraryItem con miniatura y vista previa', () => {
    const items = builtinLibraryItems();
    expect(items).toHaveLength(RESOURCE_LIBRARY.length);
    for (const item of items) {
      expect(item.origin).toBe('builtin');
      expect(item.thumbnailUrl).toBe(`assets/thumbs/${item.id.replace(/^(tileset|spritesheet|audio)-/, (m) => m)}.png`);
      expect(item.previewUrl.startsWith('assets/')).toBe(true);
    }
    const tileset = items.find((item) => item.id === 'tileset-overworld');
    expect(tileset?.thumbnailUrl).toBe('assets/thumbs/tileset-overworld.png');
    expect(tileset?.previewUrl).toBe('assets/tileset-overworld.png');
    expect(tileset?.dimensions).toEqual({ width: 64, height: 32, tileWidth: 16, tileHeight: 16 });
  });

  it('toBuiltinItem no comparte el array de etiquetas con el manifiesto', () => {
    const resource: LibraryResource = RESOURCE_LIBRARY[0]!;
    const item = toBuiltinItem(resource);
    expect(item.tags).toEqual(resource.tags);
    expect(item.tags).not.toBe(resource.tags);
  });

  it('toImportedItem conserva metadatos y usa la URL de vista previa indicada', () => {
    const record: ImportedResourceRecord = {
      origin: 'imported',
      id: 'imp-sprite',
      name: 'Sprite propio',
      category: 'spritesheet',
      description: 'Creado a mano',
      tags: ['propio'],
      format: 'png',
      license: 'CC-BY-4.0',
      attribution: 'Autoría propia',
      version: '1.0.0',
      dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
      sizeBytes: 3,
      sha256: 'a'.repeat(64),
      importedAt: '2026-12-16T10:00:00.000Z',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      blob: new Blob([new Uint8Array([1, 2, 3])]),
    };
    const item = toImportedItem(record, 'blob:http://localhost/abc');
    expect(item.origin).toBe('imported');
    expect(item.previewUrl).toBe('blob:http://localhost/abc');
    expect(item.thumbnailUrl).toBe('data:image/png;base64,AAAA');
    expect(item.sizeBytes).toBe(3);
    expect(item.sha256).toBe('a'.repeat(64));
    expect(item.importedAt).toBe('2026-12-16T10:00:00.000Z');
    expect(item.dimensions?.frameCount).toBe(12);
    expect(item.tags).not.toBe(record.tags);
  });
});
