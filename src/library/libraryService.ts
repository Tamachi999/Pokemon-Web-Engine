// Servicio de la biblioteca: reune recursos incluidos e importados, valida y
// guarda importaciones, detecta duplicados por SHA-256 y persiste los ajustes
// del proyecto (musica, sprite del protagonista, tileset).

import { RESOURCE_LIBRARY, formatMimeType, isAudioFormat } from '../assets/library';
import {
  EMPTY_OVERRIDES,
  isEmptyOverrides,
  sanitizeProjectOverrides,
  type ProjectOverrides,
} from '../projects/overrides';
import { builtinLibraryItems, toBuiltinOverrideItem, toImportedItem } from './catalog';
import type { BundleResourceDraft, ParsedBundleResource } from './projectBundle';
import { IMPORTED_RESOURCE_VERSION, type ImportedResourceRecord, type LibraryItem } from './model';
import {
  MAX_AUDIO_SECONDS,
  createImportedId,
  inspectResourceFile,
  validateImportMetadata,
  type ImportMetadataInput,
} from './importResource';
import { sha256Hex } from './sha256';
import type { LibraryStore } from './stores';

export interface ImportRequest {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly metadata: ImportMetadataInput;
  /** Miniatura 128x128 en data URL PNG generada por la capa de navegador. */
  readonly thumbnailDataUrl: string | null;
  /** Duracion medida por el navegador para audios comprimidos (WAV la calcula el inspector). */
  readonly durationSeconds?: number;
  /** Fecha ISO de importacion (inyectable en pruebas). */
  readonly now?: string;
}

export interface UpdateImportedRequest {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly metadata: ImportMetadataInput;
  /** Miniatura 128x128 en data URL PNG generada por la capa de navegador. */
  readonly thumbnailDataUrl: string | null;
}

export type ImportOutcome =
  | { readonly ok: true; readonly item: LibraryItem }
  | { readonly ok: false; readonly errors: readonly string[] };

export type DeleteOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface LibraryServiceOptions {
  readonly store: LibraryStore;
  readonly projectId: string;
  readonly createObjectUrl?: (blob: Blob) => string;
  /** Devuelve los bytes de un recurso incluido para detectar duplicados; null si no se puede leer. */
  readonly readBuiltinBytes?: (path: string) => Promise<Uint8Array | null>;
  /** Almacen en memoria que sustituye al principal si falla al abrirse (sesion actual). */
  readonly fallbackStore?: LibraryStore;
}



export class LibraryService {
  private store: LibraryStore;
  private readonly fallbackStore: LibraryStore | null;
  private readonly projectId: string;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly readBuiltinBytes: ((path: string) => Promise<Uint8Array | null>) | null;
  private readonly builtinHashes = new Map<string, string | null>();
  private importedItems: LibraryItem[] = [];
  /** Versiones modificadas de recursos incluidos, indexadas por el ID incluido. */
  private builtinOverrides = new Map<string, LibraryItem>();
  private overrides: ProjectOverrides = EMPTY_OVERRIDES;
  private persistent = true;

  constructor(options: LibraryServiceOptions) {
    this.store = options.store;
    this.fallbackStore = options.fallbackStore ?? null;
    this.projectId = options.projectId;
    this.createObjectUrl = options.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
    this.readBuiltinBytes = options.readBuiltinBytes ?? null;
  }

  /**
   * Recursos incluidos (con su version modificada si existe) seguidos de los
   * importados (mas recientes primero). Editar un incluido no crea otro recurso.
   */
  get items(): readonly LibraryItem[] {
    const builtins = builtinLibraryItems().map((item) => this.builtinOverrides.get(item.id) ?? item);
    return [...builtins, ...this.importedItems];
  }

  getOverrides(): ProjectOverrides {
    return this.overrides;
  }

  /** false si el almacenamiento persistente fallo al abrirse (se usa respaldo en memoria). */
  hasPersistentStorage(): boolean {
    return this.persistent;
  }

  async init(): Promise<void> {
    let records: ImportedResourceRecord[] = [];
    let stored: ProjectOverrides | null = null;
    try {
      records = await this.store.list();
      stored = await this.store.get(this.projectId);
    } catch {
      this.persistent = false;
      records = [];
      stored = null;
      // Si el almacen principal no abre (p. ej. IndexedDB bloqueada), la sesion
      // sigue funcionando en memoria y se avisa en la interfaz.
      if (this.fallbackStore) this.store = this.fallbackStore;
    }

    const builtinIds = new Set(builtinLibraryItems().map((item) => item.id));
    const imported: LibraryItem[] = [];
    const overrides = new Map<string, LibraryItem>();
    for (const record of records) {
      if (builtinIds.has(record.id)) {
        const item = this.toBuiltinOverrideItem(record);
        if (item) overrides.set(record.id, item);
      } else {
        imported.push(this.toItem(record));
      }
    }
    this.builtinOverrides = overrides;
    this.importedItems = imported.sort((a, b) =>
      (b.importedAt ?? '').localeCompare(a.importedAt ?? ''),
    );
    this.overrides = stored
      ? sanitizeProjectOverrides(stored, (resourceId) => this.findItem(resourceId) !== undefined)
      : EMPTY_OVERRIDES;
  }

  findItem(id: string): LibraryItem | undefined {
    return this.items.find((item) => item.id === id);
  }

  async importResource(request: ImportRequest): Promise<ImportOutcome> {
    const inspection = inspectResourceFile(request.bytes, request.fileName);
    if (!inspection.ok) return { ok: false, errors: [inspection.error] };

    const metadataResult = validateImportMetadata(request.metadata, inspection.info);
    if (!metadataResult.ok) return { ok: false, errors: metadataResult.errors };
    const metadata = metadataResult.metadata;

    let durationSeconds = inspection.info.durationSeconds;
    if (durationSeconds === undefined && isAudioFormat(inspection.info.format)) {
      const measured = request.durationSeconds;
      if (measured !== undefined) {
        if (typeof measured !== 'number' || !Number.isFinite(measured) || measured <= 0) {
          return { ok: false, errors: ['La duración del audio no es válida.'] };
        }
        if (measured > MAX_AUDIO_SECONDS) {
          return {
            ok: false,
            errors: [`El audio dura ${measured.toFixed(1)} s y supera el máximo de ${MAX_AUDIO_SECONDS} s.`],
          };
        }
        durationSeconds = Math.round(measured * 100) / 100;
      }
    }

    const sha256 = sha256Hex(request.bytes);
    const duplicate = await this.findDuplicate(sha256);
    if (duplicate) {
      return { ok: false, errors: [`Este archivo ya existe en la biblioteca como «${duplicate.name}».`] };
    }

    const existingIds = new Set(this.items.map((item) => item.id));
    const importedAt = request.now ?? new Date().toISOString();
    // Copia sobre un ArrayBuffer propio para que el Blob sea valido tambien con bytes de otra vista.
    const blobBytes = new Uint8Array(request.bytes.byteLength);
    blobBytes.set(request.bytes);
    const record: ImportedResourceRecord = {
      origin: 'imported',
      id: createImportedId(metadata.name, existingIds),
      name: metadata.name,
      category: metadata.category,
      description: metadata.description,
      tags: metadata.tags,
      format: inspection.info.format,
      version: IMPORTED_RESOURCE_VERSION,
      ...(inspection.info.dimensions ? { dimensions: inspection.info.dimensions } : {}),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      sizeBytes: request.bytes.byteLength,
      sha256,
      importedAt,
      thumbnailDataUrl: request.thumbnailDataUrl,
      blob: new Blob([blobBytes], { type: formatMimeType(inspection.info.format) }),
    };

    try {
      await this.store.put(record);
    } catch {
      return {
        ok: false,
        errors: ['No se pudo guardar el recurso en el almacenamiento local del navegador.'],
      };
    }

    const item = this.toItem(record);
    this.importedItems = [item, ...this.importedItems];
    return { ok: true, item };
  }

  /**
   * Actualiza un recurso importado existente (p. ej. tras editarlo en el editor
   * de pixel art): conserva su ID y su fecha de importacion, valida el PNG y los
   * metadatos, evita duplicados con otros recursos y sustituye el registro.
   */
  async updateImported(id: string, request: UpdateImportedRequest): Promise<ImportOutcome> {
    const index = this.importedItems.findIndex((item) => item.id === id);
    if (index < 0) {
      return { ok: false, errors: ['El recurso ya no existe como importado en la biblioteca.'] };
    }
    const existing = this.importedItems[index];
    if (!existing) return { ok: false, errors: ['El recurso ya no existe como importado en la biblioteca.'] };

    const validated = await this.buildUpdatedRecord(existing, id, request, {
      importedId: id,
    });
    if (!validated.ok) return { ok: false, errors: validated.errors };
    const record = validated.record;

    try {
      await this.store.put(record);
    } catch {
      return {
        ok: false,
        errors: ['No se pudo guardar el recurso en el almacenamiento local del navegador.'],
      };
    }

    const item = this.toItem(record);
    this.importedItems = [...this.importedItems.slice(0, index), item, ...this.importedItems.slice(index + 1)];
    if (existing.previewUrl !== item.previewUrl) this.releasePreviewUrl(existing.previewUrl);
    return { ok: true, item };
  }

  /**
   * Guarda una version modificada de un recurso incluido con su mismo ID: en la
   * biblioteca y en el proyecto sustituye al incluido hasta que se restaure.
   */
  async updateBuiltin(id: string, request: UpdateImportedRequest): Promise<ImportOutcome> {
    const base = builtinLibraryItems().find((item) => item.id === id);
    if (!base) {
      return { ok: false, errors: ['El recurso no existe como incluido en la biblioteca.'] };
    }
    const existing = this.builtinOverrides.get(id) ?? base;
    const validated = await this.buildUpdatedRecord(existing, id, request, {
      builtinId: id,
    });
    if (!validated.ok) return { ok: false, errors: validated.errors };
    const record = validated.record;

    try {
      await this.store.put(record);
    } catch {
      return {
        ok: false,
        errors: ['No se pudo guardar el recurso en el almacenamiento local del navegador.'],
      };
    }

    const previous = this.builtinOverrides.get(id);
    const item = this.toBuiltinOverrideItem(record);
    if (!item) {
      return { ok: false, errors: ['No se pudo preparar la version modificada del recurso.'] };
    }
    this.builtinOverrides.set(id, item);
    if (previous?.previewUrl && previous.previewUrl !== item.previewUrl) {
      this.releasePreviewUrl(previous.previewUrl);
    }
    return { ok: true, item };
  }

  /** Descarta la version modificada de un recurso incluido y devuelve el original. */
  async restoreBuiltin(id: string): Promise<ImportOutcome> {
    const base = builtinLibraryItems().find((item) => item.id === id);
    if (!base) {
      return { ok: false, errors: ['El recurso no existe como incluido en la biblioteca.'] };
    }
    const previous = this.builtinOverrides.get(id);
    if (!previous) {
      return { ok: false, errors: ['El recurso incluido no tiene cambios guardados.'] };
    }

    try {
      await this.store.remove(id);
    } catch {
      return {
        ok: false,
        errors: ['No se pudo restaurar el recurso en el almacenamiento local del navegador.'],
      };
    }

    this.builtinOverrides.delete(id);
    this.releasePreviewUrl(previous.previewUrl);
    return { ok: true, item: base };
  }

  private async buildUpdatedRecord(
    existing: LibraryItem,
    id: string,
    request: UpdateImportedRequest,
    ignore: { readonly importedId?: string; readonly builtinId?: string },
  ): Promise<
    | { readonly ok: true; readonly record: ImportedResourceRecord }
    | { readonly ok: false; readonly errors: readonly string[] }
  > {
    const inspection = inspectResourceFile(request.bytes, request.fileName);
    if (!inspection.ok) return { ok: false, errors: [inspection.error] };
    if (inspection.info.format !== 'png') {
      return { ok: false, errors: ['El editor de pixel art solo puede guardar recursos PNG.'] };
    }

    const metadataResult = validateImportMetadata(request.metadata, inspection.info);
    if (!metadataResult.ok) return { ok: false, errors: metadataResult.errors };
    const metadata = metadataResult.metadata;

    const sha256 = sha256Hex(request.bytes);
    // Se ignora el propio recurso para poder guardar sin cambios (mismo hash).
    const duplicate = await this.findDuplicate(sha256, ignore);
    if (duplicate) {
      return { ok: false, errors: [`Este archivo ya existe en la biblioteca como «${duplicate.name}».`] };
    }

    // Copia sobre un ArrayBuffer propio para que el Blob sea valido tambien con bytes de otra vista.
    const blobBytes = new Uint8Array(request.bytes.byteLength);
    blobBytes.set(request.bytes);
    return {
      ok: true,
      record: {
        origin: 'imported',
        id,
        name: metadata.name,
        category: metadata.category,
        description: metadata.description,
        tags: metadata.tags,
        format: inspection.info.format,
        version: existing.version,
        ...(inspection.info.dimensions ? { dimensions: inspection.info.dimensions } : {}),
        sizeBytes: request.bytes.byteLength,
        sha256,
        importedAt: existing.importedAt ?? new Date().toISOString(),
        thumbnailDataUrl: request.thumbnailDataUrl,
        blob: new Blob([blobBytes], { type: formatMimeType(inspection.info.format) }),
      },
    };
  }

  async deleteImported(id: string): Promise<DeleteOutcome> {
    const item = this.importedItems.find((candidate) => candidate.id === id);
    if (!item) return { ok: false, error: 'El recurso no existe o no es importado.' };

    const inUse = Object.values(this.overrides).some((resourceId) => resourceId === id);
    if (inUse) {
      return {
        ok: false,
        error: 'El recurso está en uso en el proyecto. Restaura el proyecto original antes de eliminarlo.',
      };
    }

    try {
      await this.store.remove(id);
    } catch {
      return { ok: false, error: 'No se pudo eliminar el recurso del almacenamiento local.' };
    }

    this.importedItems = this.importedItems.filter((candidate) => candidate.id !== id);
    this.releasePreviewUrl(item.previewUrl);
    return { ok: true };
  }

  /**
   * Registros guardados (importados y recursos incluidos modificados) con sus
   * bytes, para exportar un paquete de proyecto. Si el almacen falla devuelve [].
   */
  async exportBundleResources(): Promise<BundleResourceDraft[]> {
    let records: ImportedResourceRecord[];
    try {
      records = await this.store.list();
    } catch {
      return [];
    }
    const drafts: BundleResourceDraft[] = [];
    for (const record of records) {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await record.blob.arrayBuffer());
      } catch {
        continue;
      }
      drafts.push({
        id: record.id,
        name: record.name,
        category: record.category,
        description: record.description,
        tags: [...record.tags],
        format: record.format,
        version: record.version,
        ...(record.dimensions ? { dimensions: record.dimensions } : {}),
        ...(record.durationSeconds !== undefined ? { durationSeconds: record.durationSeconds } : {}),
        sizeBytes: bytes.byteLength,
        sha256: record.sha256,
        importedAt: record.importedAt,
        thumbnailDataUrl: record.thumbnailDataUrl,
        bytes,
      });
    }
    return drafts;
  }

  /**
   * Restaura recursos de un paquete validado conservando sus IDs (sustituye los
   * existentes con el mismo ID). Verifica el SHA-256 de cada archivo antes de
   * guardarlo y recarga la biblioteca en memoria.
   */
  async restoreBundleResources(
    resources: readonly ParsedBundleResource[],
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
    for (const resource of resources) {
      if (sha256Hex(resource.bytes) !== resource.sha256) {
        return {
          ok: false,
          error: `El recurso «${resource.name}» no coincide con su huella SHA-256.`,
        };
      }
    }
    for (const resource of resources) {
      const copy = new Uint8Array(resource.bytes.byteLength);
      copy.set(resource.bytes);
      const record: ImportedResourceRecord = {
        origin: 'imported',
        id: resource.id,
        name: resource.name,
        category: resource.category,
        description: resource.description,
        tags: [...resource.tags],
        format: resource.format,
        version: resource.version,
        ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
        ...(resource.durationSeconds !== undefined ? { durationSeconds: resource.durationSeconds } : {}),
        sizeBytes: copy.byteLength,
        sha256: resource.sha256,
        importedAt: resource.importedAt,
        thumbnailDataUrl: resource.thumbnailDataUrl,
        blob: new Blob([copy], { type: formatMimeType(resource.format) }),
      };
      try {
        await this.store.put(record);
      } catch {
        return {
          ok: false,
          error: `No se pudo guardar el recurso «${resource.name}» en este navegador.`,
        };
      }
    }
    await this.init();
    return { ok: true };
  }

  /** Persiste los ajustes del proyecto; si quedan vacios borra el registro. */
  async setOverride(overrides: ProjectOverrides): Promise<boolean> {
    try {
      if (isEmptyOverrides(overrides)) await this.store.clear(this.projectId);
      else await this.store.set(this.projectId, overrides);
      this.overrides = overrides;
      return true;
    } catch {
      return false;
    }
  }

  private toItem(record: ImportedResourceRecord): LibraryItem {
    let url = '';
    try {
      url = this.createObjectUrl(record.blob);
    } catch {
      url = '';
    }
    return toImportedItem(record, url);
  }

  private toBuiltinOverrideItem(record: ImportedResourceRecord): LibraryItem | null {
    const base = builtinLibraryItems().find((item) => item.id === record.id);
    if (!base) return null;
    return toBuiltinOverrideItem(record, this.toPreviewUrl(record), base);
  }

  private toPreviewUrl(record: ImportedResourceRecord): string {
    try {
      return this.createObjectUrl(record.blob);
    } catch {
      return '';
    }
  }

  private releasePreviewUrl(url: string): void {
    if (!url.startsWith('blob:') || typeof URL.revokeObjectURL !== 'function') return;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // La URL temporal ya no es valida; no afecta a los datos guardados.
    }
  }

  private async findDuplicate(
    sha256: string,
    ignore: { readonly importedId?: string; readonly builtinId?: string } = {},
  ): Promise<{ name: string } | null> {
    for (const item of this.importedItems) {
      if (item.id === ignore.importedId) continue;
      if (item.sha256 === sha256) return { name: item.name };
    }
    for (const item of this.builtinOverrides.values()) {
      if (item.id === ignore.builtinId) continue;
      if (item.sha256 === sha256) return { name: item.name };
    }
    if (!this.readBuiltinBytes) return null;

    for (const resource of RESOURCE_LIBRARY) {
      if (resource.id === ignore.builtinId) continue;
      let hash = this.builtinHashes.get(resource.path);
      if (hash === undefined) {
        try {
          const bytes = await this.readBuiltinBytes(resource.path);
          hash = bytes ? sha256Hex(bytes) : null;
        } catch {
          hash = null;
        }
        this.builtinHashes.set(resource.path, hash);
      }
      if (hash === sha256) return { name: resource.name };
    }
    return null;
  }
}
