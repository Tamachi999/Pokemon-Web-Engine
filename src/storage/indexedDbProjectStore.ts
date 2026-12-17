// Persistencia de proyectos editados sobre IndexedDB (almacen "projects", v2).
// Todo lo leido se migra y valida con parseProject antes de devolverse.

import type { Project } from '../projects/model';
import type { ProjectStore } from '../projects/projectStore';
import { parseProject, type KnownProjectResource } from '../projects/validate';
import {
  PROJECTS_STORE,
  openStudioDatabase,
  requestToPromise,
  transactionDone,
} from './studioDb';

interface StoredProject {
  readonly projectId: string;
  readonly project: unknown;
  readonly updatedAt: string;
}

export class IndexedDbProjectStore implements ProjectStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openStudioDatabase(this.factory);
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  async load(projectId: string, knownResources: readonly KnownProjectResource[]): Promise<Project | null> {
    const db = await this.open();
    const transaction = db.transaction(PROJECTS_STORE, 'readonly');
    const raw: unknown = await requestToPromise(transaction.objectStore(PROJECTS_STORE).get(projectId));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const stored = raw as Partial<StoredProject>;
    if (stored.projectId !== projectId) return null;
    const result = parseProject(stored.project, knownResources);
    if (!result.ok || result.project.projectId !== projectId) return null;
    return result.project;
  }

  async save(project: Project): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(PROJECTS_STORE, 'readwrite');
    const record: StoredProject = {
      projectId: project.projectId,
      project,
      updatedAt: new Date().toISOString(),
    };
    transaction.objectStore(PROJECTS_STORE).put(record);
    await transactionDone(transaction);
  }

  async clear(projectId: string): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(PROJECTS_STORE, 'readwrite');
    transaction.objectStore(PROJECTS_STORE).delete(projectId);
    await transactionDone(transaction);
  }
}
