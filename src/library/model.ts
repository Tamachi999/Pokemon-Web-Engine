// Modelo de la biblioteca de recursos (Fase 2).
// Los recursos incluidos viven en el manifiesto (src/assets/library.ts); los
// importados se guardan como registro con su Blob en IndexedDB. Ambos se
// exponen a la UI y al motor con la forma comun LibraryItem.

import type {
  ResourceCategory,
  ResourceDimensions,
  ResourceFormat,
  ResourceLicense,
} from '../assets/library';

export const IMPORTED_RESOURCE_VERSION = '1.0.0' as const;

/** Registro persistido en IndexedDB para un recurso importado por el usuario. */
export interface ImportedResourceRecord {
  readonly origin: 'imported';
  readonly id: string;
  readonly name: string;
  readonly category: ResourceCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly format: ResourceFormat;
  readonly license: ResourceLicense;
  readonly attribution: string;
  readonly version: string;
  readonly dimensions?: ResourceDimensions;
  readonly durationSeconds?: number;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly importedAt: string;
  /** Miniatura 128x128 en data URL PNG (null si el navegador no pudo generarla). */
  readonly thumbnailDataUrl: string | null;
  readonly blob: Blob;
}

/** Vista comun de un recurso de la biblioteca (incluido o importado). */
export interface LibraryItem {
  readonly id: string;
  readonly name: string;
  readonly category: ResourceCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly format: ResourceFormat;
  readonly license: ResourceLicense;
  readonly attribution: string;
  readonly version: string;
  readonly dimensions?: ResourceDimensions;
  readonly durationSeconds?: number;
  readonly origin: 'builtin' | 'imported';
  readonly sizeBytes?: number;
  readonly sha256?: string;
  readonly importedAt?: string;
  /** URL de la miniatura ligera (ruta estatica o data URL); null si no hay. */
  readonly thumbnailUrl: string | null;
  /** URL que se carga solo al previsualizar o usar el recurso (ruta o blob URL). */
  readonly previewUrl: string;
}
