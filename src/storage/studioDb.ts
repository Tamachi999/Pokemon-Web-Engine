// Apertura compartida de la base IndexedDB del estudio ("pokemon-rpg-studio").
// Version 2: anade el almacen "projects" para proyectos editados, conservando
// "resources" (importados) y "project-overrides" de la version 1.

export const STUDIO_DB_NAME = 'pokemon-rpg-studio';
export const STUDIO_DB_VERSION = 2;
export const RESOURCES_STORE = 'resources';
export const PROJECT_OVERRIDES_STORE = 'project-overrides';
export const PROJECTS_STORE = 'projects';

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de IndexedDB'));
  });
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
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

function ensureStores(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(RESOURCES_STORE)) {
    db.createObjectStore(RESOURCES_STORE, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(PROJECT_OVERRIDES_STORE)) {
    db.createObjectStore(PROJECT_OVERRIDES_STORE, { keyPath: 'projectId' });
  }
  if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
    db.createObjectStore(PROJECTS_STORE, { keyPath: 'projectId' });
  }
}

export function openStudioDatabase(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(STUDIO_DB_NAME, STUDIO_DB_VERSION);
    request.onupgradeneeded = () => {
      ensureStores(request.result);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB está bloqueada por otra pestaña'));
  });
}
