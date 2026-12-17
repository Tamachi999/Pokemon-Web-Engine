// Inspeccion y validacion de archivos importados a la biblioteca (logica pura,
// sin DOM): detecta formato por firma binaria, extrae dimensiones/duracion,
// valida los metadatos y valida registros leidos de IndexedDB.

import { isAudioFormat, type AudioFormat, type ResourceCategory, type ResourceDimensions, type ResourceFormat } from '../assets/library';
import { IMPORTED_RESOURCE_VERSION, type ImportedResourceRecord } from './model';
import { parseTagInput } from './query';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** 120 s de WAV estéreo a 48 kHz y 16 bits ocupan unos 23 MB. */
export const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1024;
export const MAX_AUDIO_SECONDS = 120;
export const MAX_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 240;
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 24;

export const MAX_IMAGE_BYTES_LABEL = '2 MB';
export const MAX_AUDIO_BYTES_LABEL = '24 MB';
/** Formatos que se muestran en el selector de archivos (la validación decide después). */
export const ACCEPTED_IMPORT_ACCEPT = 'image/png,audio/*,.png,.wav,.mp3,.ogg,.oga,.opus,.m4a,.flac';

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
  return (
    value === 'png' ||
    value === 'wav' ||
    value === 'mp3' ||
    value === 'ogg' ||
    value === 'm4a' ||
    value === 'flac'
  );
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
      // WAVE_FORMAT_EXTENSIBLE: el formato real está en los primeros 2 bytes del GUID.
      if (audioFormat === 0xfffe && chunkSize >= 40 && body + 40 <= bytes.length) {
        audioFormat = view.getUint16(body + 24, true);
      }
    } else if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, bytes.length - body);
      break;
    }
    offset = body + chunkSize + (chunkSize % 2);
  }

  if (audioFormat < 0 || dataBytes < 0) {
    return { ok: false, error: 'Al WAV le falta la cabecera fmt o el bloque de datos.' };
  }
  if (audioFormat !== 1 && audioFormat !== 3) {
    return { ok: false, error: 'Solo se admite WAV PCM o de coma flotante sin comprimir.' };
  }
  if (channels !== 1 && channels !== 2) {
    return { ok: false, error: 'El WAV debe tener uno o dos canales.' };
  }
  if (sampleRate < 8000 || sampleRate > 96000) {
    return { ok: false, error: 'Frecuencia de muestreo no admitida (se admite de 8000 a 96000 Hz).' };
  }
  const validBits =
    audioFormat === 1
      ? bitsPerSample === 8 || bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32
      : bitsPerSample === 32;
  if (!validBits) {
    return {
      ok: false,
      error: 'Profundidad no admitida (WAV PCM de 8, 16, 24 o 32 bits, o coma flotante de 32 bits).',
    };
  }
  if (dataBytes <= 0) {
    return { ok: false, error: 'El WAV no contiene audio.' };
  }
  const duration = dataBytes / (sampleRate * channels * (bitsPerSample / 8));
  if (duration > MAX_AUDIO_SECONDS) {
    return {
      ok: false,
      error: `El audio dura ${duration.toFixed(1)} s y supera el máximo de ${MAX_AUDIO_SECONDS} s.`,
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

function mp3FrameAt(bytes: Uint8Array, offset: number): boolean {
  if (offset + 4 > bytes.length) return false;
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
  const version = (b1 >> 3) & 0x03;
  const layer = (b1 >> 1) & 0x03;
  const bitrateIndex = (b2 >> 4) & 0x0f;
  const sampleRateIndex = (b2 >> 2) & 0x03;
  return version !== 1 && layer !== 0 && bitrateIndex !== 0 && bitrateIndex !== 15 && sampleRateIndex !== 3;
}

function looksLikeMp3(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (mp3FrameAt(bytes, 0)) return true;
  if (readAscii(bytes, 0, 3) !== 'ID3' || bytes.length < 10) return false;
  // Tamano synchsafe del tag ID3v2.
  const tagSize =
    ((bytes[6] ?? 0) & 0x7f) * 0x200000 +
    ((bytes[7] ?? 0) & 0x7f) * 0x4000 +
    ((bytes[8] ?? 0) & 0x7f) * 0x80 +
    ((bytes[9] ?? 0) & 0x7f);
  const searchStart = 10 + tagSize;
  if (searchStart + 4 > bytes.length) return false;
  const searchEnd = Math.min(searchStart + 2048, bytes.length - 4);
  for (let offset = searchStart; offset <= searchEnd; offset++) {
    if (mp3FrameAt(bytes, offset)) return true;
  }
  return false;
}

function containsAscii(bytes: Uint8Array, needle: string, limit: number): boolean {
  if (needle.length === 0) return true;
  const end = Math.min(bytes.length, limit) - needle.length;
  for (let offset = 0; offset <= end; offset++) {
    let matches = true;
    for (let index = 0; index < needle.length; index++) {
      if ((bytes[offset + index] ?? 0) !== needle.charCodeAt(index)) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}

function looksLikeOggAudio(bytes: Uint8Array): boolean {
  if (bytes.length < 27 || readAscii(bytes, 0, 4) !== 'OggS') return false;
  // Solo Vorbis y Opus son decodificables por los navegadores habituales.
  return containsAscii(bytes, 'vorbis', 1024) || containsAscii(bytes, 'OpusHead', 1024);
}

function looksLikeFlac(bytes: Uint8Array): boolean {
  if (bytes.length < 42 || readAscii(bytes, 0, 4) !== 'fLaC') return false;
  // Primer bloque de metadatos: debe ser STREAMINFO (tipo 0, longitud 34).
  return (
    ((bytes[4] ?? 0) & 0x7f) === 0 &&
    (bytes[5] ?? 0) === 0 &&
    (bytes[6] ?? 0) === 0 &&
    (bytes[7] ?? 0) === 34
  );
}

interface Mp4Box {
  readonly type: string;
  readonly payloadStart: number;
  readonly end: number;
}

function readMp4Box(bytes: Uint8Array, view: DataView, offset: number, limit: number): Mp4Box | null {
  if (offset + 8 > limit) return null;
  let size = view.getUint32(offset, false);
  const type = readAscii(bytes, offset + 4, 4);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > limit) return null;
    const high = view.getUint32(offset + 8, false);
    const low = view.getUint32(offset + 12, false);
    if (high !== 0) return null;
    size = low;
    headerSize = 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < headerSize || offset + size > limit) return null;
  return { type, payloadStart: offset + headerSize, end: offset + size };
}

function forEachMp4Box(
  bytes: Uint8Array,
  view: DataView,
  start: number,
  end: number,
  visit: (box: Mp4Box) => void,
): boolean {
  let offset = start;
  while (offset + 8 <= end) {
    const box = readMp4Box(bytes, view, offset, end);
    if (!box) return false;
    visit(box);
    offset = box.end;
  }
  return offset === end;
}

/** M4A/MP4 de solo audio: contiene pista de sonido y ninguna de vídeo. */
function looksLikeM4aAudio(bytes: Uint8Array): boolean {
  if (bytes.length < 24 || readAscii(bytes, 4, 4) !== 'ftyp') return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let hasAudioTrack = false;
  let hasVideoTrack = false;
  let hasMoov = false;

  const visitHandler = (box: Mp4Box): void => {
    if (box.type !== 'hdlr' || box.payloadStart + 12 > box.end) return;
    const handler = readAscii(bytes, box.payloadStart + 8, 4);
    if (handler === 'soun') hasAudioTrack = true;
    if (handler === 'vide') hasVideoTrack = true;
  };

  const visitMedia = (box: Mp4Box): void => {
    if (box.type !== 'mdia') return;
    forEachMp4Box(bytes, view, box.payloadStart, box.end, visitHandler);
  };

  const visitTrack = (box: Mp4Box): void => {
    if (box.type !== 'trak') return;
    forEachMp4Box(bytes, view, box.payloadStart, box.end, visitMedia);
  };

  const visitMoov = (box: Mp4Box): void => {
    if (box.type !== 'moov') return;
    hasMoov = true;
    forEachMp4Box(bytes, view, box.payloadStart, box.end, visitTrack);
  };

  if (!forEachMp4Box(bytes, view, 0, bytes.length, visitMoov)) return false;
  return hasMoov && hasAudioTrack && !hasVideoTrack;
}

function detectAudioFormat(bytes: Uint8Array): AudioFormat | null {
  if (looksLikeFlac(bytes)) return 'flac';
  if (looksLikeOggAudio(bytes)) return 'ogg';
  if (looksLikeM4aAudio(bytes)) return 'm4a';
  if (looksLikeMp3(bytes)) return 'mp3';
  return null;
}

function inspectCompressedAudio(format: AudioFormat, sizeBytes: number, fileName: string): InspectionResult {
  return {
    ok: true,
    info: {
      format,
      sizeBytes,
      defaultCategory: 'audio',
      displayName: nameFromFileName(fileName),
    },
  };
}

function fileTooBig(sizeBytes: number, limitLabel: string): InspectionResult {
  return {
    ok: false,
    error: `El archivo pesa ${formatBytes(sizeBytes)} y supera el límite de ${limitLabel}.`,
  };
}

/** Comprueba formato, tamano y estructura basica del archivo antes de importarlo. */
export function inspectResourceFile(bytes: Uint8Array, fileName: string): InspectionResult {
  if (bytes.length === 0) {
    return { ok: false, error: 'El archivo está vacío.' };
  }
  if (isPngSignature(bytes)) {
    if (bytes.length > MAX_IMAGE_BYTES) return fileTooBig(bytes.length, MAX_IMAGE_BYTES_LABEL);
    return inspectPng(bytes, bytes.length, fileName);
  }
  if (isWavSignature(bytes)) {
    if (bytes.length > MAX_AUDIO_BYTES) return fileTooBig(bytes.length, MAX_AUDIO_BYTES_LABEL);
    return inspectWav(bytes, bytes.length, fileName);
  }
  const audioFormat = detectAudioFormat(bytes);
  if (audioFormat) {
    if (bytes.length > MAX_AUDIO_BYTES) return fileTooBig(bytes.length, MAX_AUDIO_BYTES_LABEL);
    return inspectCompressedAudio(audioFormat, bytes.length, fileName);
  }
  return {
    ok: false,
    error: 'Formato no admitido. Se pueden importar imágenes PNG y audio WAV, MP3, OGG, M4A o FLAC.',
  };
}

export interface ImportMetadataInput {
  readonly name: string;
  readonly description: string;
  readonly category: ResourceCategory;
  readonly tagsInput: string;
}

export interface ValidImportMetadata {
  readonly name: string;
  readonly description: string;
  readonly category: ResourceCategory;
  readonly tags: readonly string[];
}

export type MetadataResult =
  | { readonly ok: true; readonly metadata: ValidImportMetadata }
  | { readonly ok: false; readonly errors: readonly string[] };

/** Valida los metadatos del formulario de importacion. */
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
  } else if (isAudioFormat(info.format) && input.category !== 'audio') {
    errors.push('Los archivos de audio deben pertenecer a la categoría Audio.');
  } else if (info.format === 'png' && input.category === 'audio') {
    errors.push('Los archivos PNG deben pertenecer a Personajes o Tilesets.');
  }

  const tags = parseTagInput(input.tagsInput);
  if (tags.length > MAX_TAGS) errors.push(`Se admiten como máximo ${MAX_TAGS} etiquetas.`);
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    errors.push(`Cada etiqueta puede tener como máximo ${MAX_TAG_LENGTH} caracteres.`);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    metadata: {
      name,
      description,
      category: input.category,
      tags,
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
    version,
    sizeBytes,
    sha256,
    importedAt,
    thumbnailDataUrl,
    blob,
    dimensions,
    durationSeconds,
  } = value;

  if (!isNonEmptyString(id) || !isNonEmptyString(name) || !isNonEmptyString(version)) {
    return null;
  }
  if (description !== undefined && typeof description !== 'string') return null;
  if (!isResourceCategory(category) || !isResourceFormat(format)) return null;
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
    (!isPositiveFiniteNumber(durationSeconds) || durationSeconds > MAX_AUDIO_SECONDS)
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
