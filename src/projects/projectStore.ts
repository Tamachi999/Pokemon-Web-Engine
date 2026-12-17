// Contrato de persistencia de proyectos editados y respaldo en memoria.
// Los datos leidos se migran y validan siempre (parseProject) antes de usarse.

import type { Project } from './model';
import { parseProject, type KnownProjectResource } from './validate';

export interface ProjectStore {
  /** Devuelve el proyecto guardado si existe y es valido; si no, null. */
  load(projectId: string, knownResources: readonly KnownProjectResource[]): Promise<Project | null>;
  save(project: Project): Promise<void>;
  clear(projectId: string): Promise<void>;
}

/** Respaldo en memoria (pruebas o navegador sin IndexedDB): no persiste al recargar. */
export class MemoryProjectStore implements ProjectStore {
  private readonly records = new Map<string, unknown>();

  async load(projectId: string, knownResources: readonly KnownProjectResource[]): Promise<Project | null> {
    const raw = this.records.get(projectId);
    if (raw === undefined) return null;
    const result = parseProject(structuredClone(raw), knownResources);
    if (!result.ok || result.project.projectId !== projectId) return null;
    return result.project;
  }

  async save(project: Project): Promise<void> {
    this.records.set(project.projectId, structuredClone(project));
  }

  async clear(projectId: string): Promise<void> {
    this.records.delete(projectId);
  }
}
