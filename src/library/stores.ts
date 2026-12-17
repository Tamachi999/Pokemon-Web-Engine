// Contratos de almacenamiento de la biblioteca (recursos importados y ajustes
// de proyecto) y una implementacion en memoria para respaldo y pruebas.

import type { ProjectOverrides } from '../projects/overrides';
import type { ImportedResourceRecord } from './model';

export interface ImportedResourceStore {
  list(): Promise<ImportedResourceRecord[]>;
  put(record: ImportedResourceRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface ProjectOverridesStore {
  get(projectId: string): Promise<ProjectOverrides | null>;
  set(projectId: string, overrides: ProjectOverrides): Promise<void>;
  clear(projectId: string): Promise<void>;
}

export interface LibraryStore extends ImportedResourceStore, ProjectOverridesStore {}

/** Respaldo en memoria cuando IndexedDB no esta disponible (no persiste al recargar). */
export class MemoryLibraryStore implements LibraryStore {
  private readonly resources = new Map<string, ImportedResourceRecord>();
  private readonly overrides = new Map<string, ProjectOverrides>();

  async list(): Promise<ImportedResourceRecord[]> {
    return [...this.resources.values()];
  }

  async put(record: ImportedResourceRecord): Promise<void> {
    this.resources.set(record.id, record);
  }

  async remove(id: string): Promise<void> {
    this.resources.delete(id);
  }

  async get(projectId: string): Promise<ProjectOverrides | null> {
    return this.overrides.get(projectId) ?? null;
  }

  async set(projectId: string, overrides: ProjectOverrides): Promise<void> {
    this.overrides.set(projectId, { ...overrides });
  }

  async clear(projectId: string): Promise<void> {
    this.overrides.delete(projectId);
  }
}
