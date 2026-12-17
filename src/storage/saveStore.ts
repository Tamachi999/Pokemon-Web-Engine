// Almacen de partidas sobre un almacen clave-valor inyectable (localStorage en el navegador).
// No depende de la UI ni del motor.

import { parseSave, serializeSave, type GameSave } from './saveCodec';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_KEY_PREFIX = 'pokemon-rpg-studio:save:';

export function saveKeyFor(projectId: string): string {
  return `${SAVE_KEY_PREFIX}${projectId}`;
}

export class SaveStore {
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly projectId: string,
  ) {}

  save(save: GameSave): boolean {
    if (save.projectId !== this.projectId) return false;
    try {
      this.storage.setItem(saveKeyFor(this.projectId), serializeSave(save));
      return true;
    } catch {
      // Cuota agotada o almacenamiento no disponible.
      return false;
    }
  }

  load(): GameSave | null {
    try {
      const raw = this.storage.getItem(saveKeyFor(this.projectId));
      if (raw === null) return null;
      const save = parseSave(raw);
      if (!save || save.projectId !== this.projectId) return null;
      return save;
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      this.storage.removeItem(saveKeyFor(this.projectId));
    } catch {
      // Nada que hacer: el guardado ya no es accesible.
    }
  }
}

/** Devuelve localStorage si esta disponible y es escribible; si no, null. */
export function getBrowserStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probeKey = 'pokemon-rpg-studio:probe';
    localStorage.setItem(probeKey, '1');
    localStorage.removeItem(probeKey);
    return localStorage;
  } catch {
    return null;
  }
}
