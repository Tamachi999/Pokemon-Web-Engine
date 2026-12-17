import { describe, expect, it } from 'vitest';
import {
  CHARACTER_SHEET_GRID,
  MAX_SPRITE_FRAMES,
  SPRITE_DIRECTIONS,
  SPRITE_FRAME_COUNT,
  SPRITE_FRAME_HEIGHT,
  SPRITE_FRAME_WIDTH,
  SPRITE_SHEET_COLUMNS,
  SPRITE_SHEET_HEIGHT,
  SPRITE_SHEET_WIDTH,
  clearFrame,
  clearFrameInGrid,
  copyFrame,
  copyFrameInGrid,
  directionForFrame,
  extractFrame,
  extractFrameInGrid,
  flipFrameHorizontal,
  flipFrameHorizontalInGrid,
  flipFrameVertical,
  flipFrameVerticalInGrid,
  frameAtCell,
  frameAtCellInGrid,
  frameAtStep,
  frameColumnForIndex,
  frameIndexFor,
  frameLabel,
  frameLabelInGrid,
  frameOpaquePixels,
  frameOpaquePixelsInGrid,
  frameRect,
  frameRectInGrid,
  gridForSize,
  gridFrameCount,
  gridLabel,
  gridLabelWithUnit,
  gridProblem,
  isCharacterGrid,
  isCharacterSheet,
  isCharacterSheetSize,
  rowFrameIndices,
  sheetMatchesGrid,
  suggestFrameSize,
  suggestGridForSize,
  walkSequenceForDirection,
  writeFrame,
  writeFrameInGrid,
  type SpriteGrid,
} from '../../src/editor/spriteOps';
import {
  TRANSPARENT,
  countOpaquePixels,
  createPixelBuffer,
  floodFill,
  getPixel,
  setPixel,
  type PixelBuffer,
  type Rgba,
} from '../../src/editor/pixelOps';

const RED: Rgba = { r: 220, g: 38, b: 38, a: 255 };
const BLUE: Rgba = { r: 29, g: 78, b: 216, a: 255 };
const GREEN: Rgba = { r: 34, g: 197, b: 94, a: 255 };

function createSheet(): PixelBuffer {
  return createPixelBuffer(SPRITE_SHEET_WIDTH, SPRITE_SHEET_HEIGHT);
}

describe('spritesheet de personaje 48×64', () => {
  it('define la cuadrícula 3×4 de fotogramas de 16×16', () => {
    expect(SPRITE_FRAME_WIDTH).toBe(16);
    expect(SPRITE_FRAME_HEIGHT).toBe(16);
    expect(SPRITE_SHEET_COLUMNS).toBe(3);
    expect(SPRITE_FRAME_COUNT).toBe(12);
    expect(SPRITE_SHEET_WIDTH).toBe(48);
    expect(SPRITE_SHEET_HEIGHT).toBe(64);
    expect(isCharacterSheetSize(48, 64)).toBe(true);
    expect(isCharacterSheetSize(64, 32)).toBe(false);
    expect(isCharacterSheetSize(48, 63)).toBe(false);
    expect(isCharacterSheet(createSheet())).toBe(true);
    expect(isCharacterSheet(createPixelBuffer(16, 16))).toBe(false);
    expect(SPRITE_DIRECTIONS).toEqual(['down', 'left', 'right', 'up']);
  });

  it('mapea filas, columnas, etiquetas y rectángulos', () => {
    expect(frameIndexFor('down', 0)).toBe(0);
    expect(frameIndexFor('left', 1)).toBe(4);
    expect(frameIndexFor('right', 2)).toBe(8);
    expect(frameIndexFor('up', 2)).toBe(11);
    // Columnas fuera de rango se recortan.
    expect(frameIndexFor('up', 9)).toBe(11);
    expect(frameIndexFor('down', -3)).toBe(0);

    expect(directionForFrame(0)).toBe('down');
    expect(directionForFrame(2)).toBe('down');
    expect(directionForFrame(3)).toBe('left');
    expect(directionForFrame(6)).toBe('right');
    expect(directionForFrame(11)).toBe('up');

    expect(frameColumnForIndex(0)).toBe(0);
    expect(frameColumnForIndex(4)).toBe(1);
    expect(frameColumnForIndex(11)).toBe(2);

    expect(frameLabel(0)).toBe('Abajo 1');
    expect(frameLabel(4)).toBe('Izquierda 2');
    expect(frameLabel(8)).toBe('Derecha 3');
    expect(frameLabel(11)).toBe('Arriba 3');

    expect(frameRect(0)).toEqual({ x: 0, y: 0, width: 16, height: 16 });
    expect(frameRect(5)).toEqual({ x: 32, y: 16, width: 16, height: 16 });
    expect(frameRect(11)).toEqual({ x: 32, y: 48, width: 16, height: 16 });
    expect(frameRect(-1)).toBeNull();
    expect(frameRect(12)).toBeNull();
    expect(frameRect(1.5)).toBeNull();
  });

  it('localiza el fotograma de una casilla dentro de la hoja', () => {
    const sheet = createSheet();
    expect(frameAtCell(sheet, 0, 0)).toBe(0);
    expect(frameAtCell(sheet, 15, 15)).toBe(0);
    expect(frameAtCell(sheet, 16, 0)).toBe(1);
    expect(frameAtCell(sheet, 47, 63)).toBe(11);
    expect(frameAtCell(sheet, 47, 31)).toBe(5);
    expect(frameAtCell(sheet, -1, 0)).toBeNull();
    expect(frameAtCell(sheet, 48, 0)).toBeNull();
    expect(frameAtCell(sheet, 0, 64)).toBeNull();
    expect(frameAtCell(createPixelBuffer(10, 10), 0, 0)).toBeNull();
  });
});

describe('operaciones de fotogramas', () => {
  it('extrae y escribe fotogramas sin tocar los vecinos', () => {
    const sheet = createSheet();
    setPixel(sheet, 1, 1, RED);
    setPixel(sheet, 17, 1, BLUE); // fotograma 1, casilla (1, 1)
    setPixel(sheet, 16, 0, GREEN);

    const frame = extractFrame(sheet, 0);
    expect(frame).not.toBeNull();
    if (!frame) return;
    expect(frame.width).toBe(16);
    expect(frame.height).toBe(16);
    expect(getPixel(frame, 1, 1)).toEqual(RED);

    // Modificar el fotograma extraído no altera la hoja hasta writeFrame.
    setPixel(frame, 5, 5, BLUE);
    expect(getPixel(sheet, 5, 5)).toEqual(TRANSPARENT);
    expect(writeFrame(sheet, 0, frame)).toBe(true);
    expect(getPixel(sheet, 5, 5)).toEqual(BLUE);
    expect(getPixel(sheet, 1, 1)).toEqual(RED);

    // Reemplazar el fotograma 1 copia también sus transparentes.
    const blank = createPixelBuffer(16, 16);
    expect(writeFrame(sheet, 1, blank)).toBe(true);
    expect(getPixel(sheet, 17, 1)).toEqual(TRANSPARENT);
    expect(getPixel(sheet, 16, 0)).toEqual(TRANSPARENT);
    expect(getPixel(sheet, 5, 5)).toEqual(BLUE);

    // Fotograma de tamaño incorrecto o índice inválido: se rechaza.
    expect(writeFrame(sheet, 2, createPixelBuffer(8, 8))).toBe(false);
    expect(writeFrame(sheet, 12, blank)).toBe(false);
    expect(extractFrame(sheet, -1)).toBeNull();
    expect(extractFrame(createPixelBuffer(16, 16), 0)).toBeNull();
  });

  it('vacía, copia y voltea fotogramas', () => {
    const sheet = createSheet();
    // Fotograma 0: rojo arriba-izquierda, azul arriba-derecha, verde abajo-izquierda.
    setPixel(sheet, 0, 0, RED);
    setPixel(sheet, 15, 0, BLUE);
    setPixel(sheet, 0, 15, GREEN);
    expect(frameOpaquePixels(sheet, 0)).toBe(3);

    expect(copyFrame(sheet, 0, 3)).toBe(true);
    expect(frameOpaquePixels(sheet, 3)).toBe(3);
    // El fotograma 3 es "Izquierda 1" y empieza en x = 0, y = 16.
    expect(getPixel(sheet, 0, 16)).toEqual(RED);
    expect(getPixel(sheet, 15, 16)).toEqual(BLUE);
    expect(getPixel(sheet, 0, 31)).toEqual(GREEN);
    expect(copyFrame(sheet, 0, 0)).toBe(false);

    expect(flipFrameHorizontal(sheet, 3)).toBe(true);
    expect(getPixel(sheet, 15, 16)).toEqual(RED);
    expect(getPixel(sheet, 0, 16)).toEqual(BLUE);
    expect(getPixel(sheet, 15, 31)).toEqual(GREEN);

    expect(flipFrameVertical(sheet, 3)).toBe(true);
    expect(getPixel(sheet, 15, 31)).toEqual(RED);
    expect(getPixel(sheet, 0, 31)).toEqual(BLUE);
    expect(getPixel(sheet, 15, 16)).toEqual(GREEN);

    // Voltear no afecta al fotograma original.
    expect(getPixel(sheet, 0, 0)).toEqual(RED);
    expect(getPixel(sheet, 15, 0)).toEqual(BLUE);
    expect(getPixel(sheet, 0, 15)).toEqual(GREEN);

    expect(clearFrame(sheet, 0)).toBe(true);
    expect(countOpaquePixels(sheet)).toBe(3);
    expect(frameOpaquePixels(sheet, 0)).toBe(0);
    expect(clearFrame(sheet, 0)).toBe(false);
    expect(flipFrameHorizontal(createPixelBuffer(8, 8), 0)).toBe(false);
  });

  it('calcula la secuencia de caminar y el fotograma de cada paso', () => {
    expect(walkSequenceForDirection('down')).toEqual([0, 1, 0, 2]);
    expect(walkSequenceForDirection('left')).toEqual([3, 4, 3, 5]);
    expect(walkSequenceForDirection('right')).toEqual([6, 7, 6, 8]);
    expect(walkSequenceForDirection('up')).toEqual([9, 10, 9, 11]);

    expect(frameAtStep('down', 0)).toBe(0);
    expect(frameAtStep('down', 1)).toBe(1);
    expect(frameAtStep('down', 2)).toBe(0);
    expect(frameAtStep('down', 3)).toBe(2);
    expect(frameAtStep('down', 4)).toBe(0);
    expect(frameAtStep('up', 5)).toBe(10);
    expect(frameAtStep('right', -1)).toBe(8);
  });

  it('limita el relleno a un rectángulo (fotograma activo)', () => {
    const sheet = createSheet();
    // Dos fotogramas contiguos vacíos: sin límites el relleno pasaría de uno a otro.
    const frame0 = frameRect(0);
    expect(frame0).not.toBeNull();
    if (!frame0) return;
    expect(floodFill(sheet, 2, 2, RED, frame0)).toBe(true);
    expect(countOpaquePixels(sheet)).toBe(16 * 16);
    expect(getPixel(sheet, 15, 15)).toEqual(RED);
    // La casilla (16, 0) pertenece al fotograma 1 y debe seguir transparente.
    expect(getPixel(sheet, 16, 0)).toEqual(TRANSPARENT);
    expect(getPixel(sheet, 32, 15)).toEqual(TRANSPARENT);

    // Un punto fuera de los límites no rellena nada.
    expect(floodFill(sheet, 17, 1, BLUE, frameRect(0) ?? undefined)).toBe(false);
    const frame1 = frameRect(1);
    if (!frame1) return;
    expect(floodFill(sheet, 17, 1, BLUE, frame1)).toBe(true);
    expect(getPixel(sheet, 17, 1)).toEqual(BLUE);
    expect(getPixel(sheet, 31, 15)).toEqual(BLUE);
    expect(getPixel(sheet, 32, 0)).toEqual(TRANSPARENT);

    // Límites sin intersección con la hoja: no hace nada.
    expect(floodFill(sheet, 0, 0, GREEN, { x: 100, y: 100, width: 5, height: 5 })).toBe(false);
    // Sin límites el relleno sigue funcionando en todo el buffer.
    const other = createPixelBuffer(4, 4);
    expect(floodFill(other, 0, 0, GREEN)).toBe(true);
    expect(countOpaquePixels(other)).toBe(16);
  });
});

describe('rejilla configurable para hojas de cualquier tamaño', () => {
  it('valida rejillas y explica los problemas', () => {
    expect(gridForSize(48, 64, 16, 16)).toEqual(CHARACTER_SHEET_GRID);
    expect(gridForSize(128, 128, 16, 16)).toEqual({
      frameWidth: 16,
      frameHeight: 16,
      columns: 8,
      rows: 8,
    });
    expect(gridForSize(96, 64, 32, 32)).toEqual({
      frameWidth: 32,
      frameHeight: 32,
      columns: 3,
      rows: 2,
    });
    expect(gridForSize(64, 32, 8, 16)).toEqual({
      frameWidth: 8,
      frameHeight: 16,
      columns: 8,
      rows: 2,
    });

    expect(gridForSize(50, 50, 16, 16)).toBeNull();
    expect(gridForSize(512, 512, 16, 16)).toBeNull(); // 1024 fotogramas > 128
    expect(gridForSize(48, 64, 0, 16)).toBeNull();
    expect(gridForSize(48, 64, 16.5, 16)).toBeNull();
    expect(gridForSize(48, 64, 64, 16)).toBeNull();
    expect(gridForSize(48, 64, -16, 16)).toBeNull();
    expect(gridForSize(48, 64, 16, 16)).not.toBeNull();

    expect(gridProblem(48, 64, 16, 16)).toBeNull();
    expect(gridProblem(48, 64, 0, 16)).toContain('entero mayor que 0');
    expect(gridProblem(48, 64, 64, 16)).toContain('más grande que la hoja');
    expect(gridProblem(50, 50, 16, 16)).toContain('no se divide exactamente');
    expect(gridProblem(512, 512, 16, 16)).toContain('máximo es 128');
    expect(MAX_SPRITE_FRAMES).toBe(128);
  });

  it('sugiere una rejilla razonable para hojas habituales y difíciles', () => {
    expect(suggestFrameSize(48, 64)).toBe(16);
    expect(suggestGridForSize(48, 64)).toEqual(CHARACTER_SHEET_GRID);
    expect(suggestGridForSize(64, 32)).toEqual({
      frameWidth: 16,
      frameHeight: 16,
      columns: 4,
      rows: 2,
    });
    expect(suggestGridForSize(128, 128)).toEqual({
      frameWidth: 16,
      frameHeight: 16,
      columns: 8,
      rows: 8,
    });
    expect(suggestGridForSize(16, 16)).toEqual({
      frameWidth: 16,
      frameHeight: 16,
      columns: 1,
      rows: 1,
    });
    // 512×512: 16×16 daría 1024 fotogramas; se prueba 32 (256), 64 (64 válido).
    expect(suggestGridForSize(512, 512)).toEqual({
      frameWidth: 64,
      frameHeight: 64,
      columns: 8,
      rows: 8,
    });
    // 300×200: ningún tamaño habitual divide ambos lados; divisor común 100 -> 3×2.
    const odd = suggestGridForSize(300, 200);
    expect(odd).not.toBeNull();
    if (odd) {
      expect(odd.frameWidth % 1).toBe(0);
      expect(odd.frameWidth).toBe(100);
      expect(gridFrameCount(odd)).toBeLessThanOrEqual(MAX_SPRITE_FRAMES);
      expect(gridFrameCount(odd)).toBeGreaterThanOrEqual(2);
    }
    // 30×40: divisor común 10 -> 3×4.
    expect(suggestGridForSize(30, 40)).toEqual({
      frameWidth: 10,
      frameHeight: 10,
      columns: 3,
      rows: 4,
    });
    // 509×503 primos: no hay rejilla con <= 128 fotogramas.
    expect(suggestGridForSize(509, 503)).toBeNull();
    expect(suggestFrameSize(0, 64)).toBeNull();
    expect(suggestFrameSize(48.5, 64)).toBeNull();
    expect(suggestGridForSize(131, 131)).toEqual({
      frameWidth: 131,
      frameHeight: 131,
      columns: 1,
      rows: 1,
    });
  });

  it('extrae, escribe, copia, vacía y voltea fotogramas en una rejilla 4×2 de 32×32', () => {
    const grid: SpriteGrid = { frameWidth: 32, frameHeight: 32, columns: 4, rows: 2 };
    const sheet = createPixelBuffer(128, 64);
    expect(sheetMatchesGrid(sheet, grid)).toBe(true);
    expect(sheetMatchesGrid(createPixelBuffer(48, 64), grid)).toBe(false);
    expect(isCharacterGrid(grid)).toBe(false);
    expect(isCharacterGrid(CHARACTER_SHEET_GRID)).toBe(true);
    expect(gridFrameCount(grid)).toBe(8);
    expect(gridLabel(grid)).toBe('32×32 px · 4×2 (8 fotogramas)');
    expect(gridLabelWithUnit(grid, 'tiles')).toBe('32×32 px · 4×2 (8 tiles)');
    expect(frameLabelInGrid(grid, 0)).toBe('Fotograma 1');
    expect(frameLabelInGrid(grid, 7)).toBe('Fotograma 8');
    expect(frameLabelInGrid(grid, 99)).toBe('Fotograma 8');
    expect(frameLabelInGrid(CHARACTER_SHEET_GRID, 4)).toBe('Izquierda 2');

    // El fotograma 5 está en la columna 1 de la fila 1: x = 32, y = 32.
    expect(frameRectInGrid(grid, 5)).toEqual({ x: 32, y: 32, width: 32, height: 32 });
    expect(frameRectInGrid(grid, 8)).toBeNull();
    expect(frameAtCellInGrid(grid, 32, 32)).toBe(5);
    expect(frameAtCellInGrid(grid, 127, 63)).toBe(7);
    expect(frameAtCellInGrid(grid, 128, 0)).toBeNull();
    expect(frameAtCellInGrid(grid, -1, 0)).toBeNull();

    // Pintar en una esquina del fotograma 5 no afecta a los vecinos.
    setPixel(sheet, 32, 32, RED);
    setPixel(sheet, 63, 63, BLUE);
    setPixel(sheet, 64, 32, GREEN); // fotograma 6
    const frame = extractFrameInGrid(sheet, grid, 5);
    expect(frame).not.toBeNull();
    if (!frame) return;
    expect(frame.width).toBe(32);
    expect(frame.height).toBe(32);
    expect(getPixel(frame, 0, 0)).toEqual(RED);
    expect(frameOpaquePixelsInGrid(sheet, grid, 5)).toBe(2);
    expect(frameOpaquePixelsInGrid(sheet, grid, 6)).toBe(1);

    // Modificar la copia y escribirla en el fotograma 7 (x = 96, y = 32).
    setPixel(frame, 4, 4, GREEN);
    expect(writeFrameInGrid(sheet, grid, 7, frame)).toBe(true);
    expect(getPixel(sheet, 96, 32)).toEqual(RED);
    expect(getPixel(sheet, 100, 36)).toEqual(GREEN);
    expect(getPixel(sheet, 32, 32)).toEqual(RED); // el original sigue igual

    // Un fotograma de otro tamaño o un índice inválido se rechaza.
    expect(writeFrameInGrid(sheet, grid, 0, createPixelBuffer(16, 16))).toBe(false);
    expect(writeFrameInGrid(sheet, grid, 8, frame)).toBe(false);
    expect(extractFrameInGrid(sheet, grid, -1)).toBeNull();
    expect(extractFrameInGrid(createPixelBuffer(48, 64), grid, 0)).toBeNull();

    // Copiar reemplaza todo el destino, incluida su transparencia: el verde
    // de la esquina del fotograma 6 desaparece y pasa el rojo del fotograma 5.
    expect(copyFrameInGrid(sheet, grid, 5, 6)).toBe(true);
    expect(getPixel(sheet, 64, 32)).toEqual(RED);
    expect(getPixel(sheet, 95, 63)).toEqual(BLUE);
    expect(frameOpaquePixelsInGrid(sheet, grid, 6)).toBe(2);

    // Voltear horizontalmente el fotograma 5: (0,0) rojo pasa a (31,0).
    expect(flipFrameHorizontalInGrid(sheet, grid, 5)).toBe(true);
    expect(getPixel(sheet, 63, 32)).toEqual(RED);
    expect(getPixel(sheet, 32, 63)).toEqual(BLUE);
    // El fotograma 6 no se ve afectado.
    expect(getPixel(sheet, 64, 32)).toEqual(RED);
    expect(getPixel(sheet, 95, 63)).toEqual(BLUE);
    expect(flipFrameVerticalInGrid(sheet, grid, 5)).toBe(true);
    expect(getPixel(sheet, 63, 63)).toEqual(RED);
    expect(getPixel(sheet, 32, 32)).toEqual(BLUE);

    // Vaciar deja el fotograma transparente sin tocar los demás.
    expect(clearFrameInGrid(sheet, grid, 5)).toBe(true);
    expect(frameOpaquePixelsInGrid(sheet, grid, 5)).toBe(0);
    expect(frameOpaquePixelsInGrid(sheet, grid, 6)).toBe(2);
    expect(frameOpaquePixelsInGrid(sheet, grid, 7)).toBe(3);
    expect(clearFrameInGrid(sheet, grid, 5)).toBe(false);
  });

  it('lista los fotogramas de una fila para la vista previa genérica', () => {
    const grid: SpriteGrid = { frameWidth: 16, frameHeight: 16, columns: 5, rows: 3 };
    expect(rowFrameIndices(grid, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(rowFrameIndices(grid, 7)).toEqual([5, 6, 7, 8, 9]);
    expect(rowFrameIndices(grid, 14)).toEqual([10, 11, 12, 13, 14]);
    expect(rowFrameIndices(grid, 99)).toEqual([10, 11, 12, 13, 14]);
    expect(rowFrameIndices(CHARACTER_SHEET_GRID, 5)).toEqual([3, 4, 5]);
  });
});
