// Favoritos de la biblioteca: preferencia de la UI, no dato del proyecto.
// Se guarda en el almacen clave-valor del navegador (localStorage en produccion).

import type { KeyValueStorage } from '../storage/saveStore';

export const FAVORITES_STORAGE_KEY = 'pokemon-rpg-studio:library:favorites';

/** Lee una lista JSON de IDs; cualquier valor invalido se ignora. */
export function parseFavorites(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return new Set();
    return new Set(value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0));
  } catch {
    return new Set();
  }
}

export class FavoritesStore {
  constructor(private readonly storage: KeyValueStorage) {}

  load(): Set<string> {
    try {
      return parseFavorites(this.storage.getItem(FAVORITES_STORAGE_KEY));
    } catch {
      return new Set();
    }
  }

  save(ids: Iterable<string>): boolean {
    try {
      this.storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...new Set(ids)].sort()));
      return true;
    } catch {
      return false;
    }
  }
}
