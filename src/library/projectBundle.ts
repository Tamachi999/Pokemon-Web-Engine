// Paquete portable de proyecto (Fase 4, D-026): reúne el proyecto, los ajustes
// de la biblioteca y los recursos importados/modificados que necesita, con sus
// bytes en base64. Módulo puro (sin DOM): la lectura valida todo el contenido
// como no confiable antes de que la aplicación lo aplique.

import type { ResourceCategory, ResourceDimensions, ResourceFormat } from '../assets/library';
import { isAudioFormat } from '../assets/library';
import type { Project } from '../projects/model';
import {
  PROJECT_SLOTS,
  SLOT_OVERRIDE_KEY,
  parseProjectOverrides,
  slotShapeIncompatibility,
  type ProjectOverrides,
} from '../projects/overrides';
import { migrateProject, validateProject, type KnownProjectResource } from '../projects/validate';
import {
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  MAX_IMAGE_BYTES,
  inspectResourceFile,
} from './importResource';

export const BUNDLE_FORMAT = 'pokemon-rpg-studio-project-bundle' as const;
export const BUNDLE_VERSION = 1 as const;
export const MAX_BUNDLE_RESOURCES = 256;
export const MAX_BUNDLE_RESOURCE_BYTES = MAX_AUDIO_BYTES;
export const MAX_BUNDLE_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_THUMBNAIL_CHARS = 300_000;
const MAX_NAME_LENGTH = 60;
const MAX_DESCRIPTION_LENGTH = 240;
const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 24;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const THUMBNAIL_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const CATEGORIES: readonly ResourceCategory[] = ['spritesheet', 'tileset', 'audio'];
const FORMATS: readonly ResourceFormat[] = ['png', 'wav', 'mp3', 'ogg', 'm4a', 'flac'];

export interface BundleResourceDraft {
  readonly id: string;
  readonly name: string;
  readonly category: ResourceCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly format: ResourceFormat;
  readonly version: string;
  readonly dimensions?: ResourceDimensions;
  readonly durationSeconds?: number;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly importedAt: string;
  readonly thumbnailDataUrl: string | null;
  readonly bytes: Uint8Array;
}

export interface BundleResource extends Omit<BundleResourceDraft, 'bytes'> {
  readonly dataBase64: string;
}

export interface ProjectBundle {
  readonly format: typeof BUNDLE_FORMAT;
  readonly version: typeof BUNDLE_VERSION;
  readonly exportedAt: string;
  readonly project: Project;
  readonly overrides: ProjectOverrides;
  readonly resources: readonly BundleResource[];
}

export interface ParsedBundleResource {
  readonly id: string;
  readonly name: string;
  readonly category: ResourceCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly format: ResourceFormat;
  readonly version: string;
  readonly dimensions?: ResourceDimensions;
  readonly durationSeconds?: number;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly importedAt: string;
  readonly thumbnailDataUrl: string | null;
  readonly bytes: Uint8Array;
  readonly isBuiltin: boolean;
}

export interface ParsedProjectBundle {
  readonly exportedAt: string;
  readonly project: Project;
  readonly overrides: ProjectOverrides;
  readonly resources: readonly ParsedBundleResource[];
}

export type BundleParseResult =
  | { readonly ok: true; readonly bundle: ParsedProjectBundle }
  | { readonly ok: false; readonly errors: readonly string[] };

export interface BundleParseOptions {
  readonly builtinResources: readonly KnownProjectResource[];
  readonly builtinIds: ReadonlySet<string>;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Codifica bytes en base64 estándar (sin saltos de línea). */
export function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index] ?? 0;
    const has1 = index + 1 < bytes.length;
    const has2 = index + 2 < bytes.length;
    const b1 = bytes[index + 1] ?? 0;
    const b2 = bytes[index + 2] ?? 0;
    out += B64.charAt(b0 >> 2);
    out += B64.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += has1 ? B64.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
    out += has2 ? B64.charAt(b2 & 63) : '=';
  }
  return out;
}

/** Decodifica base64 estricto; devuelve null si el texto no es base64 válido. */
export function decodeBase64(text: string): Uint8Array | null {
  if (typeof text !== 'string') return null;
  const clean = text.replace(/\s+/g, '');
  if (clean.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let offset = 0;
  for (let index = 0; index < clean.length; index += 4) {
    const c0 = B64.indexOf(clean.charAt(index));
    const c1 = B64.indexOf(clean.charAt(index + 1));
    const ch2 = clean.charAt(index + 2);
    const ch3 = clean.charAt(index + 3);
    const c2 = ch2 === '=' ? 0 : B64.indexOf(ch2);
    const c3 = ch3 === '=' ? 0 : B64.indexOf(ch3);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (offset < out.length) out[offset++] = (triple >> 16) & 255;
    if (offset < out.length) out[offset++] = (triple >> 8) & 255;
    if (offset < out.length) out[offset++] = triple & 255;
  }
  return out;
}

export interface CreateBundleInput {
  readonly project: Project;
  readonly overrides: ProjectOverrides;
  readonly resources: readonly BundleResourceDraft[];
  readonly exportedAt: string;
}

/** Construye un paquete portable con los recursos indicados en base64. */
export function createProjectBundle(input: CreateBundleInput): ProjectBundle {
  if (input.resources.length > MAX_BUNDLE_RESOURCES) {
    throw new RangeError(`El paquete supera el máximo de ${MAX_BUNDLE_RESOURCES} recursos.`);
  }
  let total = 0;
  const resources: BundleResource[] = input.resources.map((draft) => {
    if (draft.bytes.byteLength > MAX_BUNDLE_RESOURCE_BYTES) {
      throw new RangeError(`El recurso «${draft.name}» supera el tamaño máximo permitido.`);
    }
    total += draft.bytes.byteLength;
    if (total > MAX_BUNDLE_TOTAL_BYTES) {
      throw new RangeError('El proyecto supera el tamaño máximo de 64 MB de recursos.');
    }
    const { bytes, ...metadata } = draft;
    return {
      ...metadata,
      sizeBytes: bytes.byteLength,
      dataBase64: encodeBase64(bytes),
    };
  });
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: input.exportedAt,
    project: input.project,
    overrides: input.overrides,
    resources,
  };
}

export function serializeProjectBundle(bundle: ProjectBundle): string {
  return JSON.stringify(bundle);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDimensions(value: unknown, context: string, errors: string[]): ResourceDimensions | null {
  if (value === undefined) return null;
  if (!isRecord(value)) {
    errors.push(`${context}: dimensions debe ser un objeto.`);
    return null;
  }
  const isPositiveInt = (raw: unknown): raw is number =>
    typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= 100000;
  if (!isPositiveInt(value.width) || !isPositiveInt(value.height)) {
    errors.push(`${context}: dimensions necesita width y height enteros positivos.`);
    return null;
  }
  const result: {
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
    if (!isPositiveInt(raw)) {
      errors.push(`${context}: dimensions.${key} debe ser un entero positivo.`);
      return null;
    }
    result[key] = raw;
  }
  return result;
}

function parseResource(
  raw: unknown,
  index: number,
  seenIds: Set<string>,
  builtinCategories: Map<string, ResourceCategory>,
  errors: string[],
): { resource: ParsedBundleResource; known: KnownProjectResource } | null {
  const context = `resources[${index}]`;
  if (!isRecord(raw)) {
    errors.push(`${context}: debe ser un objeto.`);
    return null;
  }
  const before = errors.length;
  const id = raw.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    errors.push(`${context}: id no válido.`);
  } else if (seenIds.has(id)) {
    errors.push(`${context}: id duplicado "${id}".`);
  }
  if (typeof id === 'string') seenIds.add(id);

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    errors.push(`${context}: name debe tener entre 1 y ${MAX_NAME_LENGTH} caracteres.`);
  }
  const category = raw.category;
  if (typeof category !== 'string' || !(CATEGORIES as readonly string[]).includes(category)) {
    errors.push(`${context}: categoría no válida.`);
  }
  const description = raw.description;
  if (typeof description !== 'string' || description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push(`${context}: description no válida.`);
  }
  const tags = raw.tags;
  const tagsValid =
    Array.isArray(tags) &&
    tags.length <= MAX_TAGS &&
    tags.every((tag) => typeof tag === 'string' && tag.length > 0 && tag.length <= MAX_TAG_LENGTH);
  if (!tagsValid) {
    errors.push(`${context}: tags debe ser una lista de hasta ${MAX_TAGS} etiquetas cortas.`);
  }
  const format = raw.format;
  if (typeof format !== 'string' || !(FORMATS as readonly string[]).includes(format)) {
    errors.push(`${context}: formato no válido.`);
  }
  const version = typeof raw.version === 'string' && raw.version.trim().length > 0 ? raw.version : '';
  if (version.length === 0 || version.length > 24) {
    errors.push(`${context}: version no válida.`);
  }
  const sha256 = typeof raw.sha256 === 'string' && SHA256_PATTERN.test(raw.sha256) ? raw.sha256 : '';
  if (sha256.length === 0) errors.push(`${context}: sha256 no válido.`);
  const importedAt = raw.importedAt;
  if (typeof importedAt !== 'string' || Number.isNaN(Date.parse(importedAt))) {
    errors.push(`${context}: importedAt no es una fecha válida.`);
  }
  const thumbnail = raw.thumbnailDataUrl;
  if (
    thumbnail !== null &&
    (typeof thumbnail !== 'string' ||
      thumbnail.length > MAX_THUMBNAIL_CHARS ||
      !THUMBNAIL_PATTERN.test(thumbnail))
  ) {
    errors.push(`${context}: miniatura no válida.`);
  }
  const dimensions = parseDimensions(raw.dimensions, context, errors);
  const declaredSize = raw.sizeBytes;
  if (typeof declaredSize !== 'number' || !Number.isInteger(declaredSize) || declaredSize <= 0) {
    errors.push(`${context}: sizeBytes no válido.`);
  }
  const durationSeconds = raw.durationSeconds;
  if (durationSeconds !== undefined) {
    if (
      typeof durationSeconds !== 'number' ||
      !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0 ||
      durationSeconds > MAX_AUDIO_SECONDS
    ) {
      errors.push(`${context}: durationSeconds no válida.`);
    }
  }
  const dataBase64 = raw.dataBase64;
  let bytes: Uint8Array | null = null;
  if (typeof dataBase64 !== 'string') {
    errors.push(`${context}: falta dataBase64.`);
  } else {
    bytes = decodeBase64(dataBase64);
    if (!bytes) errors.push(`${context}: dataBase64 no es base64 válido.`);
  }
  if (errors.length > before || !bytes) return null;

  const builtinCategory = builtinCategories.get(id as string);
  const isBuiltin = builtinCategory !== undefined;
  if (builtinCategory !== undefined && builtinCategory !== category) {
    errors.push(`${context}: un recurso incluido modificado debe conservar su categoría.`);
    return null;
  }
  if (typeof format !== 'string' || !(FORMATS as readonly string[]).includes(format)) return null;
  const resourceFormat = format as ResourceFormat;
  const resourceCategory = category as ResourceCategory;
  const audio = isAudioFormat(resourceFormat);
  if (audio && resourceCategory !== 'audio') {
    errors.push(`${context}: un audio debe pertenecer a la categoría Audio.`);
    return null;
  }
  if (!audio && resourceCategory === 'audio') {
    errors.push(`${context}: un PNG debe pertenecer a Personajes o Tilesets.`);
    return null;
  }
  const limit = audio ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
  if (bytes.byteLength > limit) {
    errors.push(`${context}: el archivo supera el tamaño máximo permitido.`);
    return null;
  }
  if (bytes.byteLength !== declaredSize) {
    errors.push(`${context}: sizeBytes no coincide con el contenido.`);
    return null;
  }
  const inspection = inspectResourceFile(bytes, `${String(id)}.${resourceFormat}`);
  if (!inspection.ok) {
    errors.push(`${context}: ${inspection.error}`);
    return null;
  }
  if (inspection.info.format !== resourceFormat) {
    errors.push(`${context}: el contenido no coincide con el formato declarado.`);
    return null;
  }
  const inspectedDimensions = inspection.info.dimensions;
  if (
    dimensions &&
    inspectedDimensions &&
    (dimensions.width !== inspectedDimensions.width || dimensions.height !== inspectedDimensions.height)
  ) {
    errors.push(`${context}: las dimensiones declaradas no coinciden con el archivo.`);
    return null;
  }
  const finalDimensions = dimensions ?? inspectedDimensions;
  const finalDuration = audio
    ? (typeof durationSeconds === 'number' ? durationSeconds : inspection.info.durationSeconds)
    : undefined;
  const resource: ParsedBundleResource = {
    id: id as string,
    name,
    category: resourceCategory,
    description: description as string,
    tags: [...(tags as string[])],
    format: resourceFormat,
    version,
    ...(finalDimensions ? { dimensions: finalDimensions } : {}),
    ...(finalDuration !== undefined ? { durationSeconds: finalDuration } : {}),
    sizeBytes: bytes.byteLength,
    sha256,
    importedAt: importedAt as string,
    thumbnailDataUrl: (thumbnail as string | null) ?? null,
    bytes,
    isBuiltin,
  };
  const known: KnownProjectResource = {
    id: resource.id,
    category: resource.category,
    ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
  };
  return { resource, known };
}

/** Valida un paquete de proyecto no confiable (JSON ya parseado). */
export function parseProjectBundle(value: unknown, options: BundleParseOptions): BundleParseResult {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ['El archivo no contiene un paquete de proyecto válido.'] };
  }
  if (value.format !== BUNDLE_FORMAT) {
    errors.push('El archivo no es un paquete de proyecto de Pokémon RPG Studio.');
  }
  if (value.version !== BUNDLE_VERSION) {
    errors.push(`Versión de paquete no soportada: se esperaba ${BUNDLE_VERSION}.`);
  }
  const exportedAt = value.exportedAt;
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
    errors.push('exportedAt no es una fecha válida.');
  }
  const rawResources = value.resources;
  if (!Array.isArray(rawResources)) {
    errors.push('resources debe ser una lista.');
  } else if (rawResources.length > MAX_BUNDLE_RESOURCES) {
    errors.push(`El paquete supera el máximo de ${MAX_BUNDLE_RESOURCES} recursos.`);
  }

  const builtinCategories = new Map<string, ResourceCategory>();
  const effectiveKnown = new Map<string, KnownProjectResource>();
  for (const resource of options.builtinResources) {
    builtinCategories.set(resource.id, resource.category);
    effectiveKnown.set(resource.id, resource);
  }

  const resources: ParsedBundleResource[] = [];
  if (Array.isArray(rawResources) && rawResources.length <= MAX_BUNDLE_RESOURCES) {
    const seenIds = new Set<string>();
    let totalBytes = 0;
    rawResources.forEach((raw, index) => {
      const parsed = parseResource(raw, index, seenIds, builtinCategories, errors);
      if (!parsed) return;
      totalBytes += parsed.resource.bytes.byteLength;
      if (totalBytes > MAX_BUNDLE_TOTAL_BYTES) {
        errors.push('El paquete supera el tamaño máximo de 64 MB de recursos.');
        return;
      }
      resources.push(parsed.resource);
      effectiveKnown.set(parsed.known.id, parsed.known);
    });
  }

  let overrides: ProjectOverrides = {};
  const parsedOverrides = parseProjectOverrides(value.overrides);
  if (!parsedOverrides) {
    errors.push('Los ajustes del proyecto (overrides) no son válidos.');
  } else {
    for (const slot of PROJECT_SLOTS) {
      const key = SLOT_OVERRIDE_KEY[slot];
      const resourceId = parsedOverrides[key];
      if (resourceId === undefined) continue;
      const known = effectiveKnown.get(resourceId);
      if (!known) {
        errors.push(`El ajuste ${key} referencia un recurso que no está en el paquete ni en la biblioteca incluida.`);
        continue;
      }
      const incompatibility = slotShapeIncompatibility(known.category, known.dimensions, slot);
      if (incompatibility) errors.push(`El ajuste ${key} no es compatible: ${incompatibility}`);
    }
    overrides = parsedOverrides;
  }

  let project: Project | null = null;
  const validation = validateProject(migrateProject(value.project), [...effectiveKnown.values()]);
  if (!validation.ok) {
    for (const error of validation.errors.slice(0, 10)) errors.push(`Proyecto: ${error}`);
  } else {
    project = validation.project;
  }

  if (errors.length > 0 || !project) {
    return { ok: false, errors: errors.length > 0 ? [...new Set(errors)] : ['Paquete de proyecto inválido.'] };
  }
  return {
    ok: true,
    bundle: {
      exportedAt: exportedAt as string,
      project,
      overrides,
      resources,
    },
  };
}
