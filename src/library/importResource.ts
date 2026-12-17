// Inspeccion y validacion de archivos importados a la biblioteca (logica pura,
// sin DOM): detecta formato por firma binaria, extrae dimensiones/duracion,
// valida metadatos y licencias, y valida registros leidos de IndexedDB.

import type { ResourceCategory, ResourceDimensions, ResourceFormat, ResourceLicense } from '../assets/library';
import { IMPORTED_RESOURCE_VERSION, type ImportedResourceRecord } from './model';
import { parseTagInput } from './query';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1024;
export const MAX_WAV_SECONDS = 120;
export const MAX_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 240;
export const MAX_ATTRIBUTION_LENGTH = 120;
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 24;

export const RESOURCE_LICENSES: readonly ResourceLicense[] = ['MIT', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0'];

export const LICENSE_OPTIONS: readonly { readonly value: ResourceLicense; readonly label: string }[] = [
  { value: 'MIT', label: 'MIT' },
  { value: 'CC0-1.0', label: 'CC0 1.0 (dominio público)' },
  { value: 'CC-BY-4.0', label: 'CC BY 4.0 (con atribución)' },
  { value: 'CC-BY-SA-4.0', label: 'CC BY-SA 4.0 (atribución, compartir igual)' },
];

export const MAX_IMPORT_BYTES_LABEL = '2 MB';
export const ACCEPTED_IMPORT_ACCEPT = '.png,.wav,image/png,audio/wav';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function isResourceCategory(value: unknown): value is ResourceCategory {
  return value === 'tileset' || value === 'spritesheet' || value === 'audio';
}

export function isResourceFormat(value: unknown): value is ResourceFormat {
  return value === 'png' || value === 'wav';
}

export function isResourceLicense(value: unknown): value is ResourceLicense {
  return typeof value === 'string' && (RESOURCE_LICENSES as readonly string[]).includes(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb.toFixed(kb < 100 ? 1 : 0).replace('.', ',')} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

/** Nombre legible a partir del nombre de archivo, sin extension. */
export function nameFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return 'Recurso importado';
  const capitalized = base.charAt(0).toUpperCase() + base.slice(1);
  return capitalized.length > MAX_NAME_LENGTH ? capitalized.slice(0, MAX_NAME_LENGTH).trim() : capitalized;
}

export interface FileInspection {
  readonly format: ResourceFormat;
  readonly sizeBytes: number;
  readonly defaultCategory: ResourceCategory;
  readonly displayName: string;
  readonly dimensions?: ResourceDimensions;
  readonly durationSeconds?: number;
}

export type InspectionResult =
  | { readonly ok: true; readonly info: FileInspection }
  | { readonly ok: false; readonly error: string };

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) text += String.fromCharCode(bytes[offset + i] ?? 0);
  return text;
}

export function isPngSignature(bytes: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value);
}

export function isWavSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE';
}

function inspectPng(bytes: Uint8Array, sizeBytes: number, fileName: string): InspectionResult {
  if (bytes.length < 33 || readAscii(bytes, 12, 4) !== 'IHDR') {
    return { ok: false, error: 'El PNG está incompleto o dañado (falta la cabecera IHDR).' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width === 0 || height === 0) {
    return { ok: false, error: 'El PNG no declara dimensiones válidas.' };
  }
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) {
    return {
      ok: false,
      error: `La imagen mide ${width}×${height} px y supera el máximo de ${MAX_IMAGE_SIDE}×${MAX_IMAGE_SIDE} px.`,
    };
  }
  const displayName = nameFromFileName(fileName);

  // Spritesheet de personaje compatible con el motor: 3x4 fotogramas de 16x16.
  if (width === 48 && height === 64) {
    return {
      ok: true,
      info: {
        format: 'png',
        sizeBytes,
        defaultCategory: 'spritesheet',
        displayName,
        dimensions: { width, height, frameWidth: 16, frameHeight: 16, frameCount: 12 },
      },
    };
  }
  // Tileset compatible con el motor: 4x2 tiles de 16x16.
  if (width === 64 && height === 32) {
    return {
      ok: true,
      info: {
        format: 'png',
        sizeBytes,
        defaultCategory: 'tileset',
        displayName,
        dimensions: { width, height, tileWidth: 16, tileHeight: 16 },
      },
    };
  }
  return {
    ok: true,
    info: { format: 'png', sizeBytes, defaultCategory: 'spritesheet', displayName, dimensions: { width, height } },
  };
}

function inspectWav(bytes: Uint8Array, sizeBytes: number, fileName: string): InspectionResult {
  if (bytes.length < 44) {
    return { ok: false, error: 'El WAV está incompleto o dañado.' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let audioFormat = -1;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataBytes = -1;

  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || body + 16 > bytes.length) {
        return { ok: false, error: 'La cabecera fmt del WAV está incompleta.' };
      }
      audioFormat = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
    } else if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, bytes.length - body);
      break;
    }
    offset = body + chunkSize + (chunkSize % 2);
  }

  if (audioFormat < 0 || dataBytes < 0) {
    return { ok: false, error: 'Al WAV le falta la cabecera fmt o el bloque de datos.' };
  }
  if (audioFormat !== 1) {
    return { ok: false, error: 'Solo se admite WAV PCM sin comprimir.' };
  }
  if (channels !== 1 && channels !== 2) {
    return { ok: false, error: 'El WAV debe tener uno o dos canales.' };
  }
  if (sampleRate < 8000 || sampleRate > 48000) {
    return { ok: false, error: 'Frecuencia de muestreo no admitida (se admite de 8000 a 48000 Hz).' };
  }
  if (bitsPerSample !== 16) {
    return { ok: false, error: 'Solo se admite WAV PCM de 16 bits.' };
  }
  if (dataBytes <= 0) {
    return { ok: false, error: 'El WAV no contiene audio.' };
  }
  const duration = dataBytes / (sampleRate * channels * (bitsPerSample / 8));
  if (duration > MAX_WAV_SECONDS) {
    return {
      ok: false,
      error: `El audio dura ${duration.toFixed(1)} s y supera el máximo de ${MAX_WAV_SECONDS} s.`,
    };
  }
  return {
    ok: true,
    info: {
      format: 'wav',
      sizeBytes,
      defaultCategory: 'audio',
      displayName: nameFromFileName(fileName),
      durationSeconds: Math.round(duration * 100) / 100,
    },
  };
}

/** Comprueba formato, tamano y estructura basica del archivo antes de importarlo. */
export function inspectResourceFile(bytes: Uint8Array, fileName: string): InspectionResult {
  if (bytes.length === 0) {
    return { ok: false, error: 'El archivo está vacío.' };
  }
  if (bytes.length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: `El archivo pesa ${formatBytes(bytes.length)} y supera el límite de ${MAX_IMPORT_BYTES_LABEL}.`,
    };
  }
  if (isPngSignature(bytes)) return inspectPng(bytes, bytes.length, fileName);
  if (isWavSignature(bytes)) return inspectWav(bytes, bytes.length, fileName);
  return {
    ok: false,
    error: 'Formato no admitido. Por ahora solo se pueden importar archivos PNG y WAV.',
  };
}

export interface ImportMetadataInput {
  readonly name: string;
  readonly description: string;
  readonly category: ResourceCategory;
  readonly tagsInput: string;
  readonly license: ResourceLicense | '';
  readonly attribution: string;
  readonly rightsConfirmed: boolean;
}

export interface ValidImportMetadata {
  readonly name: string;
  readonly description: string;
  readonly category: ResourceCategory;
  readonly tags: readonly string[];
  readonly license: ResourceLicense;
  readonly attribution: string;
}

export type MetadataResult =
  | { readonly ok: true; readonly metadata: ValidImportMetadata }
  | { readonly ok: false; readonly errors: readonly string[] };

/** Valida los metadatos del formulario de importacion (incluida la licencia). */
export function validateImportMetadata(input: ImportMetadataInput, info: FileInspection): MetadataResult {
  const errors: string[] = [];

  const name = input.name.trim();
  if (name.length === 0) errors.push('El nombre es obligatorio.');
  else if (name.length > MAX_NAME_LENGTH) errors.push(`El nombre no puede superar ${MAX_NAME_LENGTH} caracteres.`);

  const description = input.description.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push(`La descripción no puede superar ${MAX_DESCRIPTION_LENGTH} caracteres.`);
  }

  if (input.category !== 'audio' && input.category !== 'spritesheet' && input.category !== 'tileset') {
    errors.push('La categoría no es válida.');
  } else if (info.format === 'wav' && input.category !== 'audio') {
    errors.push('Los archivos WAV deben pertenecer a la categoría Audio.');
  } else if (info.format === 'png' && input.category === 'audio') {
    errors.push('Los archivos PNG deben pertenecer a Personajes o Tilesets.');
  }

  const tags = parseTagInput(input.tagsInput);
  if (tags.length > MAX_TAGS) errors.push(`Se admiten como máximo ${MAX_TAGS} etiquetas.`);
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    errors.push(`Cada etiqueta puede tener como máximo ${MAX_TAG_LENGTH} caracteres.`);
  }

  if (!isResourceLicense(input.license)) {
    errors.push('Selecciona una licencia para el recurso.');
  }

  const attribution = input.attribution.trim();
  if (attribution.length === 0) errors.push('Indica la autoría o procedencia del recurso.');
  else if (attribution.length > MAX_ATTRIBUTION_LENGTH) {
    errors.push(`La atribución no puede superar ${MAX_ATTRIBUTION_LENGTH} caracteres.`);
  }

  if (!input.rightsConfirmed) {
    errors.push('Debes confirmar que tienes permiso para usar y redistribuir el archivo.');
  }

  if (errors.length > 0 || !isResourceLicense(input.license)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    metadata: {
      name,
      description,
      category: input.category,
      tags,
      license: input.license,
      attribution,
    },
  };
}

/** Slug ASCII estable a partir del nombre (sin tildes ni simbolos). */
export function slugifyResourceName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'recurso';
}

/** Genera un ID unico "imp-<slug>" (con sufijo -2, -3... si ya existe). */
export function createImportedId(name: string, existingIds: ReadonlySet<string>): string {
  const base = `imp-${slugifyResourceName(name)}`;
  let candidate = base;
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix++;
  }
  return candidate;
}

function parseDimensions(value: unknown): ResourceDimensions | null {
  if (!isRecord(value) || !isPositiveInt(value.width) || !isPositiveInt(value.height)) return null;
  const dimensions: {
    width: number;
    height: number;
    tileWidth?: number;
    tileHeight?: number;
    frameWidth?: number;
    frameHeight?: number;
    frameCount?: number;
  } = { width: value.width, height: value.height };
  for (const key of ['tileWidth', 'tileHeight', 'frameWidth', 'frameHeight', 'frameCount'] as const) {
    const raw = value[key];
    if (raw === undefined) continue;
    if (!isPositiveInt(raw)) return null;
    dimensions[key] = raw;
  }
  return dimensions;
}

/** Valida un registro leido de IndexedDB antes de confiar en el. */
export function parseImportedRecord(value: unknown): ImportedResourceRecord | null {
  if (!isRecord(value) || value.origin !== 'imported') return null;
  const {
    id,
    name,
    category,
    description,
    tags,
    format,
    license,
    attribution,
    version,
    sizeBytes,
    sha256,
    importedAt,
    thumbnailDataUrl,
    blob,
    dimensions,
    durationSeconds,
  } = value;

  if (!isNonEmptyString(id) || !isNonEmptyString(name) || !isNonEmptyString(attribution) || !isNonEmptyString(version)) {
    return null;
  }
  if (description !== undefined && typeof description !== 'string') return null;
  if (!isResourceCategory(category) || !isResourceFormat(format) || !isResourceLicense(license)) return null;
  if (!Array.isArray(tags) || !tags.every((tag): tag is string => typeof tag === 'string')) return null;
  if (!isPositiveInt(sizeBytes)) return null;
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (typeof importedAt !== 'string' || Number.isNaN(Date.parse(importedAt))) return null;
  if (thumbnailDataUrl !== null && typeof thumbnailDataUrl !== 'string') return null;

  const isBlob = typeof Blob !== 'undefined' && blob instanceof Blob;
  if (!isBlob || blob.size !== sizeBytes) return null;

  const parsedDimensions = dimensions === undefined ? undefined : parseDimensions(dimensions);
  if (dimensions !== undefined && !parsedDimensions) return null;
  if (format === 'png' && !parsedDimensions) return null;

  if (
    durationSeconds !== undefined &&
    (!isPositiveFiniteNumber(durationSeconds) || durationSeconds > MAX_WAV_SECONDS)
  ) {
    return null;
  }

  return {
    origin: 'imported',
    id,
    name,
    category,
    description: typeof description === 'string' ? description : '',
    tags: [...tags],
    format,
    license,
    attribution,
    version,
    ...(parsedDimensions ? { dimensions: parsedDimensions } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    sizeBytes,
    sha256,
    importedAt,
    thumbnailDataUrl: thumbnailDataUrl ?? null,
    blob,
  };
}

export { IMPORTED_RESOURCE_VERSION };
