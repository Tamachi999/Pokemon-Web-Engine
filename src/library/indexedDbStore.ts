// Almacen persistente de la biblioteca sobre IndexedDB (sin dependencias).
// Base de datos "pokemon-rpg-studio" v1 con dos almacenes:
//   - resources: recursos importados (metadatos + Blob), clave "id".
//   - project-overrides: ajustes de proyecto (musica/sprite/tileset), clave "projectId".
// Todo dato leido se valida antes de usarse.

import { parseProjectOverrides, type ProjectOverrides } from '../projects/overrides';
import { parseImportedRecord } from './importResource';
import type { ImportedResourceRecord } from './model';
import type { LibraryStore } from './stores';

export const LIBRARY_DB_NAME = 'pokemon-rpg-studio';
export const LIBRARY_DB_VERSION = 1;
export const RESOURCES_STORE = 'resources';
export const PROJECT_OVERRIDES_STORE = 'project-overrides';

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de IndexedDB'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Error de IndexedDB'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Transaccion cancelada'));
  });
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

interface StoredProjectOverrides {
  readonly projectId: string;
  readonly overrides: ProjectOverrides;
  readonly updatedAt: string;
}

export class IndexedDbLibraryStore implements LibraryStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = this.factory.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(RESOURCES_STORE)) {
            db.createObjectStore(RESOURCES_STORE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(PROJECT_OVERRIDES_STORE)) {
            db.createObjectStore(PROJECT_OVERRIDES_STORE, { keyPath: 'projectId' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB'));
        request.onblocked = () => reject(new Error('IndexedDB está bloqueada por otra pestaña'));
      });
      // Si la apertura falla, permitir reintentos posteriores.
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  async list(): Promise<ImportedResourceRecord[]> {
    const db = await this.open();
    const transaction = db.transaction(RESOURCES_STORE, 'readonly');
    const raw: unknown[] = await requestToPromise(transaction.objectStore(RESOURCES_STORE).getAll());
    const records: ImportedResourceRecord[] = [];
    for (const value of raw) {
      const record = parseImportedRecord(value);
      if (record) records.push(record);
    }
    return records;
  }

  async put(record: ImportedResourceRecord): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(RESOURCES_STORE, 'readwrite');
    transaction.objectStore(RESOURCES_STORE).put(record);
    await transactionDone(transaction);
  }

  async remove(id: string): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(RESOURCES_STORE, 'readwrite');
    transaction.objectStore(RESOURCES_STORE).delete(id);
    await transactionDone(transaction);
  }

  async get(projectId: string): Promise<ProjectOverrides | null> {
    const db = await this.open();
    const transaction = db.transaction(PROJECT_OVERRIDES_STORE, 'readonly');
    const raw: unknown = await requestToPromise(transaction.objectStore(PROJECT_OVERRIDES_STORE).get(projectId));
    if (typeof raw !== 'object' || raw === null) return null;
    const stored = raw as Partial<StoredProjectOverrides>;
    return parseProjectOverrides(stored.overrides);
  }

  async set(projectId: string, overrides: ProjectOverrides): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(PROJECT_OVERRIDES_STORE, 'readwrite');
    const stored: StoredProjectOverrides = { projectId, overrides, updatedAt: new Date().toISOString() };
    transaction.objectStore(PROJECT_OVERRIDES_STORE).put(stored);
    await transactionDone(transaction);
  }

  async clear(projectId: string): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(PROJECT_OVERRIDES_STORE, 'readwrite');
    transaction.objectStore(PROJECT_OVERRIDES_STORE).delete(projectId);
    await transactionDone(transaction);
  }
}
