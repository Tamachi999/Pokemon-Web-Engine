// Almacen persistente de la biblioteca sobre IndexedDB (sin dependencias).
// Base de datos "pokemon-rpg-studio" v2 con almacenes:
//   - resources: recursos importados (metadatos + Blob), clave "id".
//   - project-overrides: ajustes de proyecto (musica/sprite/tileset), clave "projectId".
//   - projects: proyectos editados (lo usa IndexedDbProjectStore), clave "projectId".
// Todo dato leido se valida antes de usarse.

import { parseProjectOverrides, type ProjectOverrides } from '../projects/overrides';
import {
  PROJECT_OVERRIDES_STORE,
  RESOURCES_STORE,
  isIndexedDbAvailable,
  openStudioDatabase,
  requestToPromise,
  transactionDone,
} from '../storage/studioDb';
import { parseImportedRecord } from './importResource';
import type { ImportedResourceRecord } from './model';
import type { LibraryStore } from './stores';

export {
  STUDIO_DB_NAME as LIBRARY_DB_NAME,
  STUDIO_DB_VERSION as LIBRARY_DB_VERSION,
  RESOURCES_STORE,
  PROJECT_OVERRIDES_STORE,
} from '../storage/studioDb';
export { isIndexedDbAvailable };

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
      this.dbPromise = openStudioDatabase(this.factory);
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
