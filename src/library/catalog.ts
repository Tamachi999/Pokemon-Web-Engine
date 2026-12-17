// Catalogo comun de la biblioteca: recursos incluidos + importados.

import { RESOURCE_LIBRARY, type LibraryResource, type ResourceCategory } from '../assets/library';
import type { ImportedResourceRecord, LibraryItem } from './model';

export const CATEGORY_LABELS: Readonly<Record<ResourceCategory, string>> = {
  tileset: 'Tilesets',
  spritesheet: 'Personajes',
  audio: 'Audio',
};

export function categoryLabel(category: ResourceCategory): string {
  return CATEGORY_LABELS[category];
}

export function toBuiltinItem(resource: LibraryResource): LibraryItem {
  return {
    id: resource.id,
    name: resource.name,
    category: resource.category,
    description: resource.description,
    tags: [...resource.tags],
    format: resource.format,
    version: resource.version,
    ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
    ...(resource.durationSeconds !== undefined ? { durationSeconds: resource.durationSeconds } : {}),
    origin: 'builtin',
    thumbnailUrl: resource.thumbnailPath,
    previewUrl: resource.path,
  };
}

/** Recurso incluido con una version modificada guardada en la biblioteca (mismo ID). */
export function toBuiltinOverrideItem(
  record: ImportedResourceRecord,
  previewUrl: string,
  base: LibraryItem,
): LibraryItem {
  return {
    ...base,
    name: record.name,
    category: record.category,
    description: record.description,
    tags: [...record.tags],
    format: record.format,
    version: record.version,
    ...(record.dimensions ? { dimensions: record.dimensions } : {}),
    ...(record.durationSeconds !== undefined ? { durationSeconds: record.durationSeconds } : {}),
    origin: 'builtin',
    modified: true,
    sizeBytes: record.sizeBytes,
    sha256: record.sha256,
    importedAt: record.importedAt,
    thumbnailUrl: record.thumbnailDataUrl,
    previewUrl,
  };
}

export function toImportedItem(record: ImportedResourceRecord, previewUrl: string): LibraryItem {
  return {
    id: record.id,
    name: record.name,
    category: record.category,
    description: record.description,
    tags: [...record.tags],
    format: record.format,
    version: record.version,
    ...(record.dimensions ? { dimensions: record.dimensions } : {}),
    ...(record.durationSeconds !== undefined ? { durationSeconds: record.durationSeconds } : {}),
    origin: 'imported',
    sizeBytes: record.sizeBytes,
    sha256: record.sha256,
    importedAt: record.importedAt,
    thumbnailUrl: record.thumbnailDataUrl,
    previewUrl,
  };
}

/** Recursos incluidos, en el orden del manifiesto. */
export function builtinLibraryItems(): LibraryItem[] {
  return RESOURCE_LIBRARY.map(toBuiltinItem);
}
