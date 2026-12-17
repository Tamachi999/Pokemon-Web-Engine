// Operaciones puras sobre spritesheets (Fase 4, D-020 y D-021).
// Cualquier PNG del editor (hasta 512 px por lado) se puede dividir en una
// rejilla configurable de fotogramas; la hoja de personaje 48x64 (3x4
// fotogramas de 16x16, filas down/left/right/up) es la rejilla por defecto
// compatible con el motor y conserva su secuencia de caminar.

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

/** Máximo de fotogramas que se listan y editan en una hoja. */
export const MAX_SPRITE_FRAMES = 128;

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

/** Rejilla de una hoja de sprites: tamano de fotograma y numero de columnas/filas. */
export interface SpriteGrid {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly columns: number;
  readonly rows: number;
}

export const CHARACTER_SHEET_GRID: SpriteGrid = {
  frameWidth: SPRITE_FRAME_WIDTH,
  frameHeight: SPRITE_FRAME_HEIGHT,
  columns: SPRITE_SHEET_COLUMNS,
  rows: SPRITE_SHEET_ROWS,
};

/** Tamanios de fotograma que se prueban al sugerir una rejilla. */
const FRAME_SIZE_CANDIDATES: readonly number[] = [16, 8, 32, 4, 24, 12, 48, 64, 96, 128];

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/**
 * Rejilla valida para una hoja: el fotograma debe dividir exactamente ancho y
 * alto y el total de fotogramas no puede superar MAX_SPRITE_FRAMES.
 */
export function gridForSize(
  sheetWidth: number,
  sheetHeight: number,
  frameWidth: number,
  frameHeight: number,
): SpriteGrid | null {
  if (
    !Number.isInteger(sheetWidth) ||
    !Number.isInteger(sheetHeight) ||
    !Number.isInteger(frameWidth) ||
    !Number.isInteger(frameHeight)
  ) {
    return null;
  }
  if (sheetWidth <= 0 || sheetHeight <= 0 || frameWidth <= 0 || frameHeight <= 0) return null;
  if (frameWidth > sheetWidth || frameHeight > sheetHeight) return null;
  if (sheetWidth % frameWidth !== 0 || sheetHeight % frameHeight !== 0) return null;
  const columns = sheetWidth / frameWidth;
  const rows = sheetHeight / frameHeight;
  if (columns * rows > MAX_SPRITE_FRAMES) return null;
  return { frameWidth, frameHeight, columns, rows };
}

/** Motivo legible por el que una rejilla no es valida, o null si lo es. */
export function gridProblem(
  sheetWidth: number,
  sheetHeight: number,
  frameWidth: number,
  frameHeight: number,
): string | null {
  if (
    !Number.isInteger(frameWidth) ||
    !Number.isInteger(frameHeight) ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return 'El tamaño de fotograma debe ser un número entero mayor que 0.';
  }
  if (frameWidth > sheetWidth || frameHeight > sheetHeight) {
    return `El fotograma (${frameWidth}×${frameHeight}) es más grande que la hoja (${sheetWidth}×${sheetHeight} px).`;
  }
  if (sheetWidth % frameWidth !== 0 || sheetHeight % frameHeight !== 0) {
    return `La hoja de ${sheetWidth}×${sheetHeight} px no se divide exactamente en fotogramas de ${frameWidth}×${frameHeight} px.`;
  }
  const count = (sheetWidth / frameWidth) * (sheetHeight / frameHeight);
  if (count > MAX_SPRITE_FRAMES) {
    return `La rejilla tendría ${count} fotogramas y el máximo es ${MAX_SPRITE_FRAMES}; usa un fotograma más grande.`;
  }
  return null;
}

/**
 * Tamano de fotograma cuadrado sugerido para una hoja: prueba tamanios
 * habituales (16, 8, 32...) y, si ninguno encaja, busca el mayor divisor comun
 * que deje entre 2 y MAX_SPRITE_FRAMES fotogramas (o la hoja entera como
 * último recurso).
 */
export function suggestFrameSize(sheetWidth: number, sheetHeight: number): number | null {
  if (
    !Number.isInteger(sheetWidth) ||
    !Number.isInteger(sheetHeight) ||
    sheetWidth <= 0 ||
    sheetHeight <= 0
  ) {
    return null;
  }
  for (const candidate of FRAME_SIZE_CANDIDATES) {
    if (gridForSize(sheetWidth, sheetHeight, candidate, candidate)) return candidate;
  }
  const common = gcd(sheetWidth, sheetHeight);
  for (let size = common; size >= 1; size--) {
    if (common % size !== 0) continue;
    const grid = gridForSize(sheetWidth, sheetHeight, size, size);
    if (!grid) continue;
    if (grid.columns * grid.rows >= 2) return size;
  }
  return gridForSize(sheetWidth, sheetHeight, common, common) ? common : null;
}

/** Rejilla sugerida para una hoja, o null si no se puede dividir con el limite de fotogramas. */
export function suggestGridForSize(sheetWidth: number, sheetHeight: number): SpriteGrid | null {
  const size = suggestFrameSize(sheetWidth, sheetHeight);
  return size === null ? null : gridForSize(sheetWidth, sheetHeight, size, size);
}

export function isCharacterGrid(grid: SpriteGrid): boolean {
  return (
    grid.frameWidth === SPRITE_FRAME_WIDTH &&
    grid.frameHeight === SPRITE_FRAME_HEIGHT &&
    grid.columns === SPRITE_SHEET_COLUMNS &&
    grid.rows === SPRITE_SHEET_ROWS
  );
}

export function gridFrameCount(grid: SpriteGrid): number {
  return grid.columns * grid.rows;
}

export function sheetMatchesGrid(sheet: PixelBuffer, grid: SpriteGrid): boolean {
  return (
    sheet.width === grid.frameWidth * grid.columns &&
    sheet.height === grid.frameHeight * grid.rows
  );
}

export type GridUnit = 'fotogramas' | 'tiles';

export function gridLabelWithUnit(grid: SpriteGrid, unit: GridUnit): string {
  return `${grid.frameWidth}×${grid.frameHeight} px · ${grid.columns}×${grid.rows} (${gridFrameCount(grid)} ${unit})`;
}

export function gridLabel(grid: SpriteGrid): string {
  return gridLabelWithUnit(grid, 'fotogramas');
}

export function isCharacterSheetSize(width: number, height: number): boolean {
  return width === SPRITE_SHEET_WIDTH && height === SPRITE_SHEET_HEIGHT;
}

export function isCharacterSheet(buffer: PixelBuffer): boolean {
  return isCharacterSheetSize(buffer.width, buffer.height);
}

// ---------------------------------------------------------------------------
// Rejilla generica
// ---------------------------------------------------------------------------

function isFrameIndexInGrid(grid: SpriteGrid, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < grid.columns * grid.rows;
}

/** Rectangulo del fotograma dentro de la hoja, o null si el indice no existe. */
export function frameRectInGrid(grid: SpriteGrid, index: number): PixelRect | null {
  if (!isFrameIndexInGrid(grid, index)) return null;
  const column = index % grid.columns;
  const row = Math.floor(index / grid.columns);
  return {
    x: column * grid.frameWidth,
    y: row * grid.frameHeight,
    width: grid.frameWidth,
    height: grid.frameHeight,
  };
}

/** Indice del fotograma que contiene la casilla (x, y), o null si esta fuera. */
export function frameAtCellInGrid(grid: SpriteGrid, x: number, y: number): number | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  const sheetWidth = grid.columns * grid.frameWidth;
  const sheetHeight = grid.rows * grid.frameHeight;
  if (x < 0 || y < 0 || x >= sheetWidth || y >= sheetHeight) return null;
  return Math.floor(y / grid.frameHeight) * grid.columns + Math.floor(x / grid.frameWidth);
}

/** Etiqueta legible del fotograma (direccion + columna en hoja de personaje, o numero). */
export function frameLabelInGrid(grid: SpriteGrid, index: number): string {
  if (isCharacterGrid(grid)) {
    const safe = Math.min(Math.max(Math.trunc(index), 0), SPRITE_FRAME_COUNT - 1);
    const direction = SPRITE_DIRECTIONS[Math.floor(safe / SPRITE_SHEET_COLUMNS)] ?? 'down';
    return `${SPRITE_DIRECTION_LABELS[direction]} ${(safe % SPRITE_SHEET_COLUMNS) + 1}`;
  }
  const safe = Math.min(Math.max(Math.trunc(index), 0), Math.max(1, gridFrameCount(grid)) - 1);
  return `Fotograma ${safe + 1}`;
}

/** Copia los pixeles de un fotograma de la rejilla a un buffer nuevo. */
export function extractFrameInGrid(
  sheet: PixelBuffer,
  grid: SpriteGrid,
  index: number,
): PixelBuffer | null {
  if (!sheetMatchesGrid(sheet, grid)) return null;
  const rect = frameRectInGrid(grid, index);
  if (!rect) return null;
  return cropBuffer(sheet, rect);
}

/** Escribe un fotograma en la hoja (reemplaza tambien sus transparentes). */
export function writeFrameInGrid(
  sheet: PixelBuffer,
  grid: SpriteGrid,
  index: number,
  frame: PixelBuffer,
): boolean {
  if (!sheetMatchesGrid(sheet, grid)) return false;
  if (frame.width !== grid.frameWidth || frame.height !== grid.frameHeight) return false;
  const rect = frameRectInGrid(grid, index);
  if (!rect) return false;
  return blitBuffer(sheet, frame, rect.x, rect.y, { skipTransparent: false });
}

/** Deja transparente un fotograma. Devuelve true si la hoja cambio. */
export function clearFrameInGrid(sheet: PixelBuffer, grid: SpriteGrid, index: number): boolean {
  if (!sheetMatchesGrid(sheet, grid)) return false;
  const rect = frameRectInGrid(grid, index);
  if (!rect) return false;
  return clearRect(sheet, rect);
}

/** Copia el contenido de un fotograma en otro. */
export function copyFrameInGrid(
  sheet: PixelBuffer,
  grid: SpriteGrid,
  fromIndex: number,
  toIndex: number,
): boolean {
  if (!sheetMatchesGrid(sheet, grid) || fromIndex === toIndex) return false;
  const frame = extractFrameInGrid(sheet, grid, fromIndex);
  if (!frame) return false;
  return writeFrameInGrid(sheet, grid, toIndex, frame);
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

function flipFrameInGrid(grid: SpriteGrid, sheet: PixelBuffer, index: number, horizontal: boolean): boolean {
  if (!sheetMatchesGrid(sheet, grid)) return false;
  const frame = extractFrameInGrid(sheet, grid, index);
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
  return writeFrameInGrid(sheet, grid, index, frame);
}

/** Voltea un fotograma de la rejilla horizontalmente (espejo izquierda-derecha). */
export function flipFrameHorizontalInGrid(sheet: PixelBuffer, grid: SpriteGrid, index: number): boolean {
  return flipFrameInGrid(grid, sheet, index, true);
}

/** Voltea un fotograma de la rejilla verticalmente (espejo arriba-abajo). */
export function flipFrameVerticalInGrid(sheet: PixelBuffer, grid: SpriteGrid, index: number): boolean {
  return flipFrameInGrid(grid, sheet, index, false);
}

/** Indices de todos los fotogramas de la misma fila que index, de izquierda a derecha. */
export function rowFrameIndices(grid: SpriteGrid, index: number): number[] {
  const safe = Math.min(Math.max(Math.trunc(index), 0), Math.max(1, gridFrameCount(grid)) - 1);
  const row = Math.floor(safe / grid.columns);
  const indices: number[] = [];
  for (let column = 0; column < grid.columns; column++) indices.push(row * grid.columns + column);
  return indices;
}

/** Numero de pixeles con alfa distinto de cero en un fotograma de la rejilla. */
export function frameOpaquePixelsInGrid(sheet: PixelBuffer, grid: SpriteGrid, index: number): number {
  const frame = extractFrameInGrid(sheet, grid, index);
  if (!frame) return 0;
  let count = 0;
  for (let offset = 3; offset < frame.data.length; offset += 4) {
    if ((frame.data[offset] ?? 0) !== 0) count++;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Hoja de personaje 48x64 (compatibilidad con el motor y el proyecto)
// ---------------------------------------------------------------------------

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
  return frameLabelInGrid(CHARACTER_SHEET_GRID, index);
}

/** Rectangulo 16x16 del fotograma dentro de la hoja, o null si el indice no existe. */
export function frameRect(index: number): PixelRect | null {
  return frameRectInGrid(CHARACTER_SHEET_GRID, index);
}

/** Indice del fotograma que contiene la casilla (x, y), o null si esta fuera. */
export function frameAtCell(sheet: PixelBuffer, x: number, y: number): number | null {
  if (!isCharacterSheet(sheet)) return null;
  return frameAtCellInGrid(CHARACTER_SHEET_GRID, x, y);
}

/** Copia los 16x16 pixeles de un fotograma a un buffer nuevo. */
export function extractFrame(sheet: PixelBuffer, index: number): PixelBuffer | null {
  if (!isCharacterSheet(sheet)) return null;
  return extractFrameInGrid(sheet, CHARACTER_SHEET_GRID, index);
}

/** Escribe un fotograma 16x16 en la hoja (reemplaza tambien sus transparentes). */
export function writeFrame(sheet: PixelBuffer, index: number, frame: PixelBuffer): boolean {
  if (!isCharacterSheet(sheet)) return false;
  return writeFrameInGrid(sheet, CHARACTER_SHEET_GRID, index, frame);
}

/** Deja transparente un fotograma. Devuelve true si la hoja cambio. */
export function clearFrame(sheet: PixelBuffer, index: number): boolean {
  if (!isCharacterSheet(sheet)) return false;
  return clearFrameInGrid(sheet, CHARACTER_SHEET_GRID, index);
}

/** Copia el contenido de un fotograma en otro. */
export function copyFrame(sheet: PixelBuffer, fromIndex: number, toIndex: number): boolean {
  if (!isCharacterSheet(sheet)) return false;
  return copyFrameInGrid(sheet, CHARACTER_SHEET_GRID, fromIndex, toIndex);
}

/** Voltea el fotograma horizontalmente (espejo izquierda-derecha). */
export function flipFrameHorizontal(sheet: PixelBuffer, index: number): boolean {
  if (!isCharacterSheet(sheet)) return false;
  return flipFrameHorizontalInGrid(sheet, CHARACTER_SHEET_GRID, index);
}

/** Voltea el fotograma verticalmente (espejo arriba-abajo). */
export function flipFrameVertical(sheet: PixelBuffer, index: number): boolean {
  if (!isCharacterSheet(sheet)) return false;
  return flipFrameVerticalInGrid(sheet, CHARACTER_SHEET_GRID, index);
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
  if (!isCharacterSheet(sheet)) return 0;
  return frameOpaquePixelsInGrid(sheet, CHARACTER_SHEET_GRID, index);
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
