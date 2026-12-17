// Operaciones puras sobre spritesheets de personaje 48x64 (Fase 4, D-020):
// 4 direcciones (down, left, right, up) x 3 fotogramas de 16x16.
// El orden de filas coincide con el proyecto de ejemplo y el motor.

import {
  blitBuffer,
  clearRect,
  cropBuffer,
  type PixelBuffer,
  type PixelRect,
  type Rgba,
} from './pixelOps';

export const SPRITE_FRAME_WIDTH = 16;
export const SPRITE_FRAME_HEIGHT = 16;
export const SPRITE_SHEET_COLUMNS = 3;
export const SPRITE_SHEET_ROWS = 4;
export const SPRITE_FRAME_COUNT = SPRITE_SHEET_COLUMNS * SPRITE_SHEET_ROWS;
export const SPRITE_SHEET_WIDTH = SPRITE_FRAME_WIDTH * SPRITE_SHEET_COLUMNS;
export const SPRITE_SHEET_HEIGHT = SPRITE_FRAME_HEIGHT * SPRITE_SHEET_ROWS;

export type SpriteDirection = 'down' | 'left' | 'right' | 'up';

export const SPRITE_DIRECTIONS: readonly SpriteDirection[] = ['down', 'left', 'right', 'up'];

export const SPRITE_DIRECTION_LABELS: Readonly<Record<SpriteDirection, string>> = {
  down: 'Abajo',
  left: 'Izquierda',
  right: 'Derecha',
  up: 'Arriba',
};

/**
 * Pasos de la animacion de caminar dentro de una fila (reposo, paso A,
 * reposo, paso B). Es la misma secuencia que usan las animaciones del
 * proyecto de ejemplo para cada direccion.
 */
export const SPRITE_WALK_SEQUENCE: readonly number[] = [0, 1, 0, 2];

export function isCharacterSheetSize(width: number, height: number): boolean {
  return width === SPRITE_SHEET_WIDTH && height === SPRITE_SHEET_HEIGHT;
}

export function isCharacterSheet(buffer: PixelBuffer): boolean {
  return isCharacterSheetSize(buffer.width, buffer.height);
}

function isFrameIndex(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < SPRITE_FRAME_COUNT;
}

/** Indice absoluto (0..11) de un fotograma dentro de la hoja 3x4. */
export function frameIndexFor(direction: SpriteDirection, column: number): number {
  const row = SPRITE_DIRECTIONS.indexOf(direction);
  const safeColumn = Math.min(Math.max(Math.trunc(column), 0), SPRITE_SHEET_COLUMNS - 1);
  return row * SPRITE_SHEET_COLUMNS + safeColumn;
}

/** Direccion (fila) a la que pertenece un indice de fotograma. */
export function directionForFrame(index: number): SpriteDirection {
  const safe = Math.min(Math.max(Math.trunc(index), 0), SPRITE_FRAME_COUNT - 1);
  return SPRITE_DIRECTIONS[Math.floor(safe / SPRITE_SHEET_COLUMNS)] ?? 'down';
}

/** Columna (0..2) de un indice de fotograma dentro de su direccion. */
export function frameColumnForIndex(index: number): number {
  const safe = Math.min(Math.max(Math.trunc(index), 0), SPRITE_FRAME_COUNT - 1);
  return safe % SPRITE_SHEET_COLUMNS;
}

/** Etiqueta legible del fotograma, p. ej. "Abajo 1". */
export function frameLabel(index: number): string {
  return `${SPRITE_DIRECTION_LABELS[directionForFrame(index)]} ${frameColumnForIndex(index) + 1}`;
}

/** Rectangulo 16x16 del fotograma dentro de la hoja, o null si el indice no existe. */
export function frameRect(index: number): PixelRect | null {
  if (!isFrameIndex(index)) return null;
  const column = index % SPRITE_SHEET_COLUMNS;
  const row = Math.floor(index / SPRITE_SHEET_COLUMNS);
  return {
    x: column * SPRITE_FRAME_WIDTH,
    y: row * SPRITE_FRAME_HEIGHT,
    width: SPRITE_FRAME_WIDTH,
    height: SPRITE_FRAME_HEIGHT,
  };
}

/** Indice del fotograma que contiene la casilla (x, y), o null si esta fuera. */
export function frameAtCell(sheet: PixelBuffer, x: number, y: number): number | null {
  if (!isCharacterSheet(sheet)) return null;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= sheet.width || y >= sheet.height) return null;
  return (
    Math.floor(y / SPRITE_FRAME_HEIGHT) * SPRITE_SHEET_COLUMNS +
    Math.floor(x / SPRITE_FRAME_WIDTH)
  );
}

/** Copia los 16x16 pixeles de un fotograma a un buffer nuevo. */
export function extractFrame(sheet: PixelBuffer, index: number): PixelBuffer | null {
  if (!isCharacterSheet(sheet)) return null;
  const rect = frameRect(index);
  if (!rect) return null;
  return cropBuffer(sheet, rect);
}

/** Escribe un fotograma 16x16 en la hoja (reemplaza tambien sus transparentes). */
export function writeFrame(sheet: PixelBuffer, index: number, frame: PixelBuffer): boolean {
  if (!isCharacterSheet(sheet)) return false;
  if (frame.width !== SPRITE_FRAME_WIDTH || frame.height !== SPRITE_FRAME_HEIGHT) return false;
  const rect = frameRect(index);
  if (!rect) return false;
  return blitBuffer(sheet, frame, rect.x, rect.y, { skipTransparent: false });
}

/** Deja transparente un fotograma. Devuelve true si la hoja cambio. */
export function clearFrame(sheet: PixelBuffer, index: number): boolean {
  if (!isCharacterSheet(sheet)) return false;
  const rect = frameRect(index);
  if (!rect) return false;
  return clearRect(sheet, rect);
}

/** Copia el contenido de un fotograma en otro. */
export function copyFrame(sheet: PixelBuffer, fromIndex: number, toIndex: number): boolean {
  if (!isCharacterSheet(sheet) || fromIndex === toIndex) return false;
  const frame = extractFrame(sheet, fromIndex);
  if (!frame) return false;
  return writeFrame(sheet, toIndex, frame);
}

function swapPixels(frame: PixelBuffer, ax: number, ay: number, bx: number, by: number): void {
  const a = (ay * frame.width + ax) * 4;
  const b = (by * frame.width + bx) * 4;
  for (let channel = 0; channel < 4; channel++) {
    const temp = frame.data[a + channel] ?? 0;
    frame.data[a + channel] = frame.data[b + channel] ?? 0;
    frame.data[b + channel] = temp;
  }
}

function flipFrame(sheet: PixelBuffer, index: number, horizontal: boolean): boolean {
  if (!isCharacterSheet(sheet)) return false;
  const frame = extractFrame(sheet, index);
  if (!frame) return false;
  if (horizontal) {
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < Math.floor(frame.width / 2); x++) {
        swapPixels(frame, x, y, frame.width - 1 - x, y);
      }
    }
  } else {
    for (let y = 0; y < Math.floor(frame.height / 2); y++) {
      for (let x = 0; x < frame.width; x++) {
        swapPixels(frame, x, y, x, frame.height - 1 - y);
      }
    }
  }
  return writeFrame(sheet, index, frame);
}

/** Voltea el fotograma horizontalmente (espejo izquierda-derecha). */
export function flipFrameHorizontal(sheet: PixelBuffer, index: number): boolean {
  return flipFrame(sheet, index, true);
}

/** Voltea el fotograma verticalmente (espejo arriba-abajo). */
export function flipFrameVertical(sheet: PixelBuffer, index: number): boolean {
  return flipFrame(sheet, index, false);
}

/** Secuencia de fotogramas absolutos de la animacion de caminar de una direccion. */
export function walkSequenceForDirection(direction: SpriteDirection): number[] {
  const base = SPRITE_DIRECTIONS.indexOf(direction) * SPRITE_SHEET_COLUMNS;
  return SPRITE_WALK_SEQUENCE.map((offset) => base + offset);
}

/** Fotograma absoluto que toca en un paso (modulo 4) de la animacion de caminar. */
export function frameAtStep(direction: SpriteDirection, step: number): number {
  const length = SPRITE_WALK_SEQUENCE.length;
  const normalized = ((Math.trunc(step) % length) + length) % length;
  const base = SPRITE_DIRECTIONS.indexOf(direction) * SPRITE_SHEET_COLUMNS;
  return base + (SPRITE_WALK_SEQUENCE[normalized] ?? 0);
}

/** Numero de pixeles con alfa distinto de cero en un fotograma. */
export function frameOpaquePixels(sheet: PixelBuffer, index: number): number {
  const frame = extractFrame(sheet, index);
  if (!frame) return 0;
  let count = 0;
  for (let offset = 3; offset < frame.data.length; offset += 4) {
    if ((frame.data[offset] ?? 0) !== 0) count++;
  }
  return count;
}

/** Firma auxiliar para operaciones que aceptan color (util en pruebas y UI). */
export function frameColorAt(
  sheet: PixelBuffer,
  index: number,
  x: number,
  y: number,
): Rgba | null {
  const frame = extractFrame(sheet, index);
  if (!frame || x < 0 || y < 0 || x >= frame.width || y >= frame.height) return null;
  const offset = (y * frame.width + x) * 4;
  return {
    r: frame.data[offset] ?? 0,
    g: frame.data[offset + 1] ?? 0,
    b: frame.data[offset + 2] ?? 0,
    a: frame.data[offset + 3] ?? 0,
  };
}
