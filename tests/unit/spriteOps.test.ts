import { describe, expect, it } from 'vitest';
import {
  SPRITE_DIRECTIONS,
  SPRITE_FRAME_COUNT,
  SPRITE_FRAME_HEIGHT,
  SPRITE_FRAME_WIDTH,
  SPRITE_SHEET_COLUMNS,
  SPRITE_SHEET_HEIGHT,
  SPRITE_SHEET_WIDTH,
  clearFrame,
  copyFrame,
  directionForFrame,
  extractFrame,
  flipFrameHorizontal,
  flipFrameVertical,
  frameAtCell,
  frameAtStep,
  frameColumnForIndex,
  frameIndexFor,
  frameLabel,
  frameOpaquePixels,
  frameRect,
  isCharacterSheet,
  isCharacterSheetSize,
  walkSequenceForDirection,
  writeFrame,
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
