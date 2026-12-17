// Operaciones puras del editor de animaciones (Fase 4, D-024).
// Las animaciones viven en el proyecto (AnimationDef) y referencian una hoja
// de spritesheets de la biblioteca mediante indices de fotograma de una rejilla.

import { DIRECTIONS, type Direction } from '../shared/grid';
import type { AnimationDef } from '../projects/model';
import { blitBuffer, createPixelBuffer, type PixelBuffer } from './pixelOps';
import { extractFrameInGrid, gridFrameCount, type SpriteGrid } from './spriteOps';

export const MAX_ANIMATION_FRAMES = 64;
export const MIN_FRAME_RATE = 1;
export const MAX_FRAME_RATE = 60;
/** Ancho maximo de la tira exportada para no generar PNG enormes. */
export const MAX_STRIP_WIDTH = 4096;

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export interface AnimationInput {
  readonly key: string;
  readonly resourceId: string;
  readonly frames: readonly number[];
  readonly frameRate: number;
  readonly repeat: number;
}

export type AnimationOpResult =
  | { readonly ok: true; readonly animations: readonly AnimationDef[]; readonly animation: AnimationDef }
  | { readonly ok: false; readonly error: string };

export type AnimationsResult =
  | { readonly ok: true; readonly animations: readonly AnimationDef[] }
  | { readonly ok: false; readonly error: string };

/** Motivo por el que una animacion no es valida, o null si lo es. */
export function animationProblem(input: AnimationInput, existingKeys: readonly string[] = []): string | null {
  const key = input.key.trim();
  if (key.length === 0) return 'La clave de la animación no puede estar vacía.';
  if (!KEY_PATTERN.test(key)) {
    return 'La clave solo puede usar letras, números, guiones y guiones bajos (sin espacios).';
  }
  if (existingKeys.includes(key)) return `Ya existe una animación con la clave «${key}».`;
  if (input.resourceId.trim().length === 0) return 'Elige un spritesheet para la animación.';
  if (!Array.isArray(input.frames) || input.frames.length === 0) {
    return 'La animación necesita al menos un fotograma.';
  }
  if (input.frames.length > MAX_ANIMATION_FRAMES) {
    return `La animación no puede tener más de ${MAX_ANIMATION_FRAMES} fotogramas.`;
  }
  for (const frame of input.frames) {
    if (!Number.isInteger(frame) || frame < 0) {
      return 'Los fotogramas deben ser índices enteros no negativos.';
    }
  }
  if (!Number.isFinite(input.frameRate) || input.frameRate < MIN_FRAME_RATE || input.frameRate > MAX_FRAME_RATE) {
    return `La velocidad debe estar entre ${MIN_FRAME_RATE} y ${MAX_FRAME_RATE} fotogramas por segundo.`;
  }
  if (input.repeat !== -1 && (!Number.isInteger(input.repeat) || input.repeat < 0)) {
    return 'La repetición debe ser -1 (bucle infinito) o un entero no negativo.';
  }
  return null;
}

function clampFrames(frames: readonly number[]): readonly number[] {
  return [...frames];
}

export function createAnimation(animations: readonly AnimationDef[], input: AnimationInput): AnimationOpResult {
  const normalized: AnimationInput = { ...input, key: input.key.trim(), frames: clampFrames(input.frames) };
  const problem = animationProblem(normalized, animations.map((item) => item.key));
  if (problem) return { ok: false, error: problem };
  const animation: AnimationDef = { ...normalized };
  return { ok: true, animations: [...animations, animation], animation };
}

export function updateAnimation(
  animations: readonly AnimationDef[],
  originalKey: string,
  input: AnimationInput,
): AnimationOpResult {
  const index = animations.findIndex((item) => item.key === originalKey);
  if (index < 0) return { ok: false, error: `La animación «${originalKey}» no existe.` };
  const normalized: AnimationInput = { ...input, key: input.key.trim(), frames: clampFrames(input.frames) };
  const otherKeys = animations.filter((item) => item.key !== originalKey).map((item) => item.key);
  const problem = animationProblem(normalized, otherKeys);
  if (problem) return { ok: false, error: problem };
  const animation: AnimationDef = { ...normalized };
  return {
    ok: true,
    animations: [...animations.slice(0, index), animation, ...animations.slice(index + 1)],
    animation,
  };
}

export function removeAnimation(animations: readonly AnimationDef[], key: string): AnimationsResult {
  if (!animations.some((item) => item.key === key)) {
    return { ok: false, error: `La animación «${key}» no existe.` };
  }
  return { ok: true, animations: animations.filter((item) => item.key !== key) };
}

/** Genera una clave unica a partir de una base (p. ej. "hero-walk-down-copia"). */
export function uniqueAnimationKey(animations: readonly AnimationDef[], base: string): string {
  const keys = new Set(animations.map((item) => item.key));
  const clean = base.trim().length > 0 && KEY_PATTERN.test(base.trim()) ? base.trim() : 'animacion';
  if (!keys.has(clean)) return clean;
  let suffix = 2;
  while (keys.has(`${clean}-${suffix}`)) suffix += 1;
  return `${clean}-${suffix}`;
}

export function duplicateAnimation(animations: readonly AnimationDef[], key: string): AnimationOpResult {
  const source = animations.find((item) => item.key === key);
  if (!source) return { ok: false, error: `La animación «${key}» no existe.` };
  const animation: AnimationDef = {
    ...source,
    key: uniqueAnimationKey(animations, `${key}-copia`),
    frames: [...source.frames],
  };
  return { ok: true, animations: [...animations, animation], animation };
}

export function animationDurationMs(animation: AnimationDef): number {
  return Math.round((animation.frames.length / animation.frameRate) * 1000);
}

// ---------------------------------------------------------------------------
// Línea de tiempo (fotogramas de una animación)
// ---------------------------------------------------------------------------

export function addAnimationFrame(
  animation: AnimationDef,
  frameIndex: number,
  atIndex?: number,
): AnimationOpResult {
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    return { ok: false, error: 'El fotograma debe ser un índice entero no negativo.' };
  }
  if (animation.frames.length >= MAX_ANIMATION_FRAMES) {
    return { ok: false, error: `La animación no puede tener más de ${MAX_ANIMATION_FRAMES} fotogramas.` };
  }
  const at =
    atIndex === undefined
      ? animation.frames.length
      : Math.min(animation.frames.length, Math.max(0, Math.trunc(atIndex)));
  const frames = [...animation.frames.slice(0, at), frameIndex, ...animation.frames.slice(at)];
  const next: AnimationDef = { ...animation, frames };
  return { ok: true, animations: [next], animation: next };
}

export function removeAnimationFrame(animation: AnimationDef, index: number): AnimationOpResult {
  if (animation.frames.length <= 1) {
    return { ok: false, error: 'La animación debe conservar al menos un fotograma.' };
  }
  if (!Number.isInteger(index) || index < 0 || index >= animation.frames.length) {
    return { ok: false, error: 'Fotograma fuera de la línea de tiempo.' };
  }
  const frames = animation.frames.filter((_, position) => position !== index);
  const next: AnimationDef = { ...animation, frames };
  return { ok: true, animations: [next], animation: next };
}

export function moveAnimationFrame(animation: AnimationDef, from: number, to: number): AnimationOpResult {
  const last = animation.frames.length - 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > last || to < 0 || to > last) {
    return { ok: false, error: 'Movimiento de fotograma fuera de rango.' };
  }
  if (from === to) return { ok: true, animations: [animation], animation };
  const frames = [...animation.frames];
  const [moved] = frames.splice(from, 1);
  if (moved === undefined) return { ok: false, error: 'Fotograma fuera de la línea de tiempo.' };
  frames.splice(to, 0, moved);
  const next: AnimationDef = { ...animation, frames };
  return { ok: true, animations: [next], animation: next };
}

export function setAnimationFrameAt(
  animation: AnimationDef,
  index: number,
  frameIndex: number,
): AnimationOpResult {
  if (!Number.isInteger(index) || index < 0 || index >= animation.frames.length) {
    return { ok: false, error: 'Fotograma fuera de la línea de tiempo.' };
  }
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    return { ok: false, error: 'El fotograma debe ser un índice entero no negativo.' };
  }
  const frames = animation.frames.map((frame, position) => (position === index ? frameIndex : frame));
  const next: AnimationDef = { ...animation, frames };
  return { ok: true, animations: [next], animation: next };
}

/**
 * Sustituye una animación de la lista (identificada por su clave original) por
 * la versión editada de la línea de tiempo.
 */
export function replaceAnimation(
  animations: readonly AnimationDef[],
  updated: AnimationDef,
): AnimationsResult {
  const index = animations.findIndex((item) => item.key === updated.key);
  if (index < 0) return { ok: false, error: `La animación «${updated.key}» no existe.` };
  return {
    ok: true,
    animations: [...animations.slice(0, index), updated, ...animations.slice(index + 1)],
  };
}

// ---------------------------------------------------------------------------
// Cuatro direcciones (hoja 3×4 o rejilla con al menos 3 columnas y 4 filas)
// ---------------------------------------------------------------------------

export function animationKeyPrefix(key: string): string {
  const trimmed = key.trim();
  const walkSuffix = DIRECTIONS.map((direction) => `-walk-${direction}`);
  for (const suffix of walkSuffix) {
    if (trimmed.toLowerCase().endsWith(suffix) && trimmed.length > suffix.length) {
      return trimmed.slice(0, trimmed.length - suffix.length);
    }
  }
  const dirSuffix = DIRECTIONS.map((direction) => `-${direction}`);
  for (const suffix of dirSuffix) {
    if (trimmed.toLowerCase().endsWith(suffix) && trimmed.length > suffix.length) {
      return trimmed.slice(0, trimmed.length - suffix.length);
    }
  }
  return trimmed;
}

/**
 * Crea las cuatro animaciones de caminar (`<prefijo>-walk-<direccion>`) con la
 * secuencia [reposo, paso A, reposo, paso B] usando las cuatro primeras filas
 * de la hoja. Requiere al menos 3 columnas y 4 filas en la rejilla.
 */
export function createWalkDirectionAnimations(
  animations: readonly AnimationDef[],
  prefix: string,
  resourceId: string,
  frameRate: number,
  repeat: number,
  grid: SpriteGrid,
): AnimationsResult {
  const cleanPrefix = prefix.trim();
  if (cleanPrefix.length === 0 || !KEY_PATTERN.test(cleanPrefix)) {
    return {
      ok: false,
      error: 'El prefijo solo puede usar letras, números, guiones y guiones bajos.',
    };
  }
  if (grid.columns < 3 || grid.rows < 4) {
    return { ok: false, error: 'La hoja necesita al menos 3 columnas y 4 filas para las cuatro direcciones.' };
  }
  if (!Number.isFinite(frameRate) || frameRate < MIN_FRAME_RATE || frameRate > MAX_FRAME_RATE) {
    return { ok: false, error: `La velocidad debe estar entre ${MIN_FRAME_RATE} y ${MAX_FRAME_RATE}.` };
  }
  if (repeat !== -1 && (!Number.isInteger(repeat) || repeat < 0)) {
    return { ok: false, error: 'La repetición debe ser -1 o un entero no positivo.' };
  }
  const created: AnimationDef[] = [];
  const keys = new Set(animations.map((item) => item.key));
  for (let row = 0; row < DIRECTIONS.length; row += 1) {
    const direction = DIRECTIONS[row] as Direction;
    const key = `${cleanPrefix}-walk-${direction}`;
    if (keys.has(key)) {
      return { ok: false, error: `Ya existe una animación con la clave «${key}».` };
    }
    const base = row * grid.columns;
    const frames = [base, base + 1, base, base + 2];
    created.push({ key, resourceId, frames, frameRate, repeat });
  }
  return { ok: true, animations: [...animations, ...created] };
}

/**
 * Si la clave termina en `-down`, `-left`, `-right` o `-up` y existen las
 * cuatro variantes con el mismo prefijo, devuelve el mapa dirección → clave.
 */
export function directionSiblingsForAnimation(
  animations: readonly AnimationDef[],
  key: string,
): Readonly<Record<Direction, string>> | null {
  const lower = key.toLowerCase();
  const suffix = DIRECTIONS.map((direction) => `-${direction}`).find((candidate) =>
    lower.endsWith(candidate),
  );
  if (!suffix) return null;
  const prefix = key.slice(0, key.length - suffix.length);
  const keys = new Set(animations.map((item) => item.key));
  const map = {} as Record<Direction, string>;
  for (const direction of DIRECTIONS) {
    const candidate = `${prefix}-${direction}`;
    if (!keys.has(candidate)) return null;
    map[direction] = candidate;
  }
  return map;
}

// ---------------------------------------------------------------------------
// Exportación: tira de spritesheet y metadatos
// ---------------------------------------------------------------------------

/** Compone los fotogramas de una animación en una tira horizontal (columnas = fotogramas). */
export function composeAnimationStrip(
  sheet: PixelBuffer,
  grid: SpriteGrid,
  frames: readonly number[],
): PixelBuffer | null {
  if (frames.length === 0) return null;
  const count = gridFrameCount(grid);
  if (frames.some((frame) => !Number.isInteger(frame) || frame < 0 || frame >= count)) return null;
  const width = grid.frameWidth * frames.length;
  if (width > MAX_STRIP_WIDTH) return null;
  const strip = createPixelBuffer(width, grid.frameHeight);
  for (let column = 0; column < frames.length; column += 1) {
    const frameIndex = frames[column];
    if (frameIndex === undefined) return null;
    const frame = extractFrameInGrid(sheet, grid, frameIndex);
    if (!frame) return null;
    blitBuffer(strip, frame, column * grid.frameWidth, 0);
  }
  return strip;
}

export interface AnimationMetadata {
  readonly key: string;
  readonly resourceId: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly frames: readonly number[];
  readonly frameRate: number;
  readonly repeat: number;
  readonly durationMs: number;
}

export function animationMetadata(animation: AnimationDef, grid: SpriteGrid): AnimationMetadata {
  return {
    key: animation.key,
    resourceId: animation.resourceId,
    frameWidth: grid.frameWidth,
    frameHeight: grid.frameHeight,
    columns: animation.frames.length,
    rows: 1,
    frames: [...animation.frames],
    frameRate: animation.frameRate,
    repeat: animation.repeat,
    durationMs: animationDurationMs(animation),
  };
}
