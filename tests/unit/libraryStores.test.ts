import { describe, expect, it } from 'vitest';
import { builtinResourceResolver, type EngineResourceSource } from '../../src/engine/resourceSource';
import { FAVORITES_STORAGE_KEY, FavoritesStore, parseFavorites } from '../../src/library/favorites';
import { isIndexedDbAvailable } from '../../src/library/indexedDbStore';
import type { ImportedResourceRecord } from '../../src/library/model';
import { MemoryLibraryStore } from '../../src/library/stores';
import type { KeyValueStorage } from '../../src/storage/saveStore';

function createMemoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function sampleRecord(id: string): ImportedResourceRecord {
  return {
    origin: 'imported',
    id,
    name: `Recurso ${id}`,
    category: 'audio',
    description: '',
    tags: ['prueba'],
    format: 'wav',
    license: 'CC0-1.0',
    attribution: 'Pruebas',
    version: '1.0.0',
    durationSeconds: 1,
    sizeBytes: 4,
    sha256: 'c'.repeat(64),
    importedAt: '2026-12-16T10:00:00.000Z',
    thumbnailDataUrl: null,
    blob: new Blob([new Uint8Array([1, 2, 3, 4])]),
  };
}

describe('favoritos de la biblioteca', () => {
  it('parseFavorites tolera JSON invalido y valores no textuales', () => {
    expect([...parseFavorites(null)]).toEqual([]);
    expect([...parseFavorites('{roto')]).toEqual([]);
    expect([...parseFavorites('{"a":1}')]).toEqual([]);
    expect([...parseFavorites('["a", 3, "", "  ", "b", "a"]')]).toEqual(['a', 'b']);
  });

  it('FavoritesStore guarda, carga y elimina favoritos en el almacen', () => {
    const storage = createMemoryStorage();
    const store = new FavoritesStore(storage);
    expect([...store.load()]).toEqual([]);

    expect(store.save(new Set(['tileset-overworld', 'audio-save', 'tileset-overworld']))).toBe(true);
    expect(storage.data.get(FAVORITES_STORAGE_KEY)).toBe('["audio-save","tileset-overworld"]');
    expect([...store.load()]).toEqual(['audio-save', 'tileset-overworld']);

    expect(store.save([])).toBe(true);
    expect([...store.load()]).toEqual([]);
  });

  it('FavoritesStore no lanza si el almacen falla', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('cuota');
      },
      removeItem: () => {
        throw new Error('bloqueado');
      },
    };
    const store = new FavoritesStore(broken);
    expect([...store.load()]).toEqual([]);
    expect(store.save(['a'])).toBe(false);
  });
});

describe('MemoryLibraryStore', () => {
  it('guarda, lista y elimina recursos importados', async () => {
    const store = new MemoryLibraryStore();
    expect(await store.list()).toEqual([]);
    const first = sampleRecord('imp-a');
    const second = sampleRecord('imp-b');
    await store.put(first);
    await store.put(second);
    await store.put({ ...first, name: 'Actualizado' });
    const listed = await store.list();
    expect(listed).toHaveLength(2);
    expect(listed.find((record) => record.id === 'imp-a')?.name).toBe('Actualizado');
    await store.remove('imp-a');
    expect((await store.list()).map((record) => record.id)).toEqual(['imp-b']);
  });

  it('guarda y limpia ajustes por proyecto sin compartir referencias', async () => {
    const store = new MemoryLibraryStore();
    expect(await store.get('starter-pradera')).toBeNull();
    const overrides = { musicResourceId: 'imp-a' };
    await store.set('starter-pradera', overrides);
    const loaded = await store.get('starter-pradera');
    expect(loaded).toEqual(overrides);
    expect(loaded).not.toBe(overrides);
    expect(await store.get('otro-proyecto')).toBeNull();
    await store.clear('starter-pradera');
    expect(await store.get('starter-pradera')).toBeNull();
  });
});

describe('deteccion de IndexedDB', () => {
  it('devuelve false en un entorno sin indexedDB (Node)', () => {
    expect(isIndexedDbAvailable()).toBe(false);
  });
});

describe('builtinResourceResolver', () => {
  it('resuelve recursos incluidos con ruta y dimensiones de fotograma', () => {
    const hero: EngineResourceSource | null = builtinResourceResolver('spritesheet-hero');
    expect(hero).toEqual({
      id: 'spritesheet-hero',
      category: 'spritesheet',
      url: 'assets/spritesheet-hero.png',
      frameWidth: 16,
      frameHeight: 16,
    });

    const tileset = builtinResourceResolver('tileset-overworld');
    expect(tileset).toEqual({
      id: 'tileset-overworld',
      category: 'tileset',
      url: 'assets/tileset-overworld.png',
    });

    const music = builtinResourceResolver('audio-town-theme');
    expect(music).toEqual({
      id: 'audio-town-theme',
      category: 'audio',
      url: 'assets/audio-town-theme.wav',
    });

    expect(builtinResourceResolver('imp-desconocido')).toBeNull();
  });
});
