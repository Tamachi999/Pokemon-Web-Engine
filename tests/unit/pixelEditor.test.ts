import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PALETTE,
  MAX_EDITOR_SIDE,
  TRANSPARENT,
  colorToCss,
  colorToHex,
  countOpaquePixels,
  createPixelBuffer,
  drawBrushLine,
  drawBrushPoint,
  drawRect,
  extractPalette,
  floodFill,
  getPixel,
  linePoints,
  parseHexColor,
  pixelsEqual,
  setPixel,
  type PixelBuffer,
  type Rgba,
} from '../../src/editor/pixelOps';
import { encodePng, encodePixelBufferPng } from '../../src/editor/pngCodec';
import { inspectResourceFile } from '../../src/library/importResource';

const RED: Rgba = { r: 220, g: 38, b: 38, a: 255 };
const BLUE: Rgba = { r: 29, g: 78, b: 216, a: 255 };

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

interface PngChunk {
  readonly type: string;
  readonly data: Uint8Array;
}

function parseChunks(png: Uint8Array): PngChunk[] {
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = readUint32BE(png, offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    const data = png.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data });
    offset += 12 + length;
  }
  return chunks;
}

function pixelsOf(buffer: PixelBuffer, coordinates: readonly (readonly [number, number])[]): (Rgba | null)[] {
  return coordinates.map(([x, y]) => getPixel(buffer, x, y));
}

describe('pixelOps: buffer y dibujo', () => {
  it('crea buffers transparentes o rellenos y rechaza dimensiones invalidas', () => {
    const empty = createPixelBuffer(4, 3);
    expect(empty.data.length).toBe(4 * 3 * 4);
    expect(countOpaquePixels(empty)).toBe(0);
    expect(getPixel(empty, 0, 0)).toEqual(TRANSPARENT);
    expect(getPixel(empty, 4, 0)).toBeNull();
    expect(getPixel(empty, -1, 0)).toBeNull();
    expect(getPixel(empty, 0.5, 0)).toBeNull();

    const filled = createPixelBuffer(2, 2, RED);
    expect(countOpaquePixels(filled)).toBe(4);
    expect(getPixel(filled, 1, 1)).toEqual(RED);

    expect(() => createPixelBuffer(0, 4)).toThrow(RangeError);
    expect(() => createPixelBuffer(4, -2)).toThrow(RangeError);
    expect(() => createPixelBuffer(2.5, 4)).toThrow(RangeError);
  });

  it('copia, compara e ignora escrituras fuera de limites', () => {
    const original = createPixelBuffer(3, 3);
    setPixel(original, 1, 1, RED);
    const copy = { ...original, data: original.data.slice() };
    expect(pixelsEqual(original, copy)).toBe(true);
    setPixel(copy, 1, 1, BLUE);
    expect(pixelsEqual(original, copy)).toBe(false);

    const outside = createPixelBuffer(3, 3);
    expect(setPixel(outside, -1, 0, RED)).toBe(false);
    expect(setPixel(outside, 0, 3, RED)).toBe(false);
    expect(drawBrushPoint(outside, 5, 5, RED)).toBe(false);
    expect(countOpaquePixels(outside)).toBe(0);
  });

  it('aplica simetría horizontal, vertical y en ambos ejes', () => {
    const horizontal = createPixelBuffer(5, 3);
    setPixel(horizontal, 1, 0, RED, { mirrorX: true });
    expect(pixelsOf(horizontal, [[1, 0], [3, 0]])).toEqual([RED, RED]);
    // La columna central no se duplica y el resto sigue transparente.
    expect(countOpaquePixels(horizontal)).toBe(2);

    const vertical = createPixelBuffer(3, 5);
    setPixel(vertical, 0, 1, BLUE, { mirrorY: true });
    expect(pixelsOf(vertical, [[0, 1], [0, 3]])).toEqual([BLUE, BLUE]);
    // La fila central se pinta una sola vez.
    expect(countOpaquePixels(vertical)).toBe(2);

    const both = createPixelBuffer(4, 4);
    setPixel(both, 0, 0, RED, { mirrorX: true, mirrorY: true });
    expect(countOpaquePixels(both)).toBe(4);
    expect(pixelsOf(both, [[0, 0], [3, 0], [0, 3], [3, 3]])).toEqual([RED, RED, RED, RED]);
  });

  it('dibuja pinceles de tamaño variable centrados en la casilla', () => {
    const single = createPixelBuffer(5, 5);
    drawBrushPoint(single, 2, 2, RED, 1);
    expect(countOpaquePixels(single)).toBe(1);

    const two = createPixelBuffer(5, 5);
    drawBrushPoint(two, 2, 2, RED, 2);
    expect(countOpaquePixels(two)).toBe(4);
    expect(pixelsOf(two, [[2, 2], [3, 2], [2, 3], [3, 3]])).toEqual([RED, RED, RED, RED]);

    const three = createPixelBuffer(5, 5);
    drawBrushPoint(three, 2, 2, RED, 3);
    expect(countOpaquePixels(three)).toBe(9);
    expect(getPixel(three, 2, 2)).toEqual(RED);

    // El tamaño se limita al máximo y no desborda el lienzo.
    const clamped = createPixelBuffer(4, 4);
    expect(drawBrushPoint(clamped, 0, 0, RED, 99)).toBe(true);
    expect(countOpaquePixels(clamped)).toBeLessThanOrEqual(16);
  });

  it('traza líneas Bresenham y respeta la simetría en cada punto', () => {
    expect(linePoints(0, 0, 3, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]);
    const diagonal = linePoints(0, 0, 3, 3);
    expect(diagonal).toHaveLength(4);
    expect(diagonal[3]).toEqual({ x: 3, y: 3 });

    const buffer = createPixelBuffer(6, 6);
    drawBrushLine(buffer, 0, 0, 2, 2, RED);
    expect(pixelsOf(buffer, [[0, 0], [1, 1], [2, 2], [3, 3]])).toEqual([RED, RED, RED, TRANSPARENT]);

    const erased = createPixelBuffer(4, 1, RED);
    drawBrushLine(erased, 0, 0, 3, 0, TRANSPARENT);
    expect(countOpaquePixels(erased)).toBe(0);
  });

  it('dibuja rectángulos rellenos y de contorno', () => {
    const outline = createPixelBuffer(6, 5);
    drawRect(outline, 1, 1, 4, 3, RED);
    expect(countOpaquePixels(outline)).toBe(10);
    expect(getPixel(outline, 2, 2)).toEqual(TRANSPARENT);
    expect(getPixel(outline, 1, 1)).toEqual(RED);
    expect(getPixel(outline, 4, 3)).toEqual(RED);

    const filled = createPixelBuffer(6, 5);
    drawRect(filled, 4, 3, 1, 1, BLUE, true);
    expect(countOpaquePixels(filled)).toBe(12);
    expect(getPixel(filled, 2, 2)).toEqual(BLUE);

    const clipped = createPixelBuffer(4, 4);
    expect(drawRect(clipped, -2, -2, 1, 1, RED, true)).toBe(true);
    expect(countOpaquePixels(clipped)).toBe(4);
    expect(drawRect(clipped, 5, 5, 8, 8, RED, true)).toBe(false);
  });

  it('rellena zonas contiguas por los cuatro vecinos', () => {
    const buffer = createPixelBuffer(5, 5);
    // Muro vertical que separa dos zonas.
    for (let y = 0; y < 5; y++) setPixel(buffer, 2, y, BLUE);

    expect(floodFill(buffer, 0, 0, RED)).toBe(true);
    expect(getPixel(buffer, 0, 0)).toEqual(RED);
    expect(getPixel(buffer, 1, 4)).toEqual(RED);
    expect(getPixel(buffer, 2, 2)).toEqual(BLUE);
    expect(getPixel(buffer, 3, 0)).toEqual(TRANSPARENT);
    expect(floodFill(buffer, 0, 0, RED)).toBe(false);
    expect(floodFill(buffer, 9, 0, RED)).toBe(false);

    // Rellenar la otra zona no atraviesa el muro.
    expect(floodFill(buffer, 4, 4, RED)).toBe(true);
    expect(getPixel(buffer, 3, 0)).toEqual(RED);
    expect(getPixel(buffer, 4, 4)).toEqual(RED);
    expect(countOpaquePixels(buffer)).toBe(25);
  });

  it('extrae la paleta más usada sin contar transparentes', () => {
    const buffer = createPixelBuffer(4, 2);
    setPixel(buffer, 0, 0, RED);
    setPixel(buffer, 1, 0, RED);
    setPixel(buffer, 2, 0, RED);
    setPixel(buffer, 0, 1, BLUE);
    setPixel(buffer, 1, 1, BLUE);
    setPixel(buffer, 2, 1, { r: 10, g: 20, b: 30, a: 128 });

    expect(extractPalette(buffer)).toEqual([RED, BLUE, { r: 10, g: 20, b: 30, a: 128 }]);
    expect(extractPalette(buffer, 1)).toEqual([RED]);
    expect(extractPalette(createPixelBuffer(2, 2))).toEqual([]);
  });

  it('convierte colores hex y CSS correctamente', () => {
    expect(parseHexColor('#f80')).toEqual({ r: 255, g: 136, b: 0, a: 255 });
    expect(parseHexColor('4ade80')).toEqual({ r: 74, g: 222, b: 128, a: 255 });
    expect(parseHexColor('#11223380')).toEqual({ r: 17, g: 34, b: 51, a: 128 });
    expect(parseHexColor('rojo')).toBeNull();
    expect(parseHexColor('#12345')).toBeNull();

    expect(colorToHex(RED)).toBe('#dc2626');
    expect(colorToCss(RED)).toBe('#dc2626');
    expect(colorToCss({ r: 10, g: 20, b: 30, a: 128 })).toBe('rgba(10, 20, 30, 0.502)');
    expect(DEFAULT_PALETTE.length).toBeGreaterThanOrEqual(12);
    expect(MAX_EDITOR_SIDE).toBe(512);
  });
});

describe('pngCodec: PNG RGBA sin dependencias', () => {
  it('produce un PNG válido que inspecciona la biblioteca como tileset 64x32', () => {
    const buffer = createPixelBuffer(64, 32);
    drawRect(buffer, 0, 0, 15, 15, RED, true);
    setPixel(buffer, 63, 31, BLUE);

    const png = encodePixelBufferPng(buffer);
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const inspection = inspectResourceFile(png, 'tileset_pixel.png');
    expect(inspection.ok).toBe(true);
    if (!inspection.ok) return;
    expect(inspection.info.format).toBe('png');
    expect(inspection.info.defaultCategory).toBe('tileset');
    expect(inspection.info.dimensions).toEqual({ width: 64, height: 32, tileWidth: 16, tileHeight: 16 });
  });

  it('produce un spritesheet 48x64 reconocido con 12 fotogramas', () => {
    const png = encodePixelBufferPng(createPixelBuffer(48, 64, RED));
    const inspection = inspectResourceFile(png, 'heroe_pixel.png');
    expect(inspection.ok).toBe(true);
    if (!inspection.ok) return;
    expect(inspection.info.defaultCategory).toBe('spritesheet');
    expect(inspection.info.dimensions).toEqual({
      width: 48,
      height: 64,
      frameWidth: 16,
      frameHeight: 16,
      frameCount: 12,
    });
  });

  it('codifica IHDR, IDAT e IEND con CRC correctos y pixeles recuperables', () => {
    const buffer = createPixelBuffer(3, 2);
    setPixel(buffer, 0, 0, RED);
    setPixel(buffer, 2, 1, BLUE);
    const png = encodePixelBufferPng(buffer);
    const chunks = parseChunks(png);
    expect(chunks.map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(chunks[2]?.data.length).toBe(0);

    const ihdr = chunks[0]?.data;
    expect(ihdr).toBeDefined();
    expect(readUint32BE(ihdr ?? new Uint8Array(), 0)).toBe(3);
    expect(readUint32BE(ihdr ?? new Uint8Array(), 4)).toBe(2);
    expect(Array.from(ihdr?.subarray(8, 13) ?? [])).toEqual([8, 6, 0, 0, 0]);

    const raw = inflateSync(Buffer.from(chunks[1]?.data ?? []));
    const stride = 3 * 4 + 1;
    expect(raw.length).toBe(stride * 2);
    expect(raw[0]).toBe(0);
    expect(raw[stride]).toBe(0);
    // Fila 0: píxel 0 rojo, resto transparente.
    expect(Array.from(raw.subarray(1, 5))).toEqual([220, 38, 38, 255]);
    expect(Array.from(raw.subarray(5, 9))).toEqual([0, 0, 0, 0]);
    // Fila 1: píxel 2 azul.
    expect(Array.from(raw.subarray(stride + 1 + 8, stride + 1 + 12))).toEqual([29, 78, 216, 255]);
  });

  it('coincide con el CRC conocido del IHDR de un PNG 1x1', () => {
    const png = encodePng(1, 1, new Uint8Array([0, 0, 0, 0]));
    // Chunk IHDR: longitud (4) + tipo (4) + datos (13) + CRC (4) tras la firma.
    expect(readUint32BE(png, 8 + 4 + 4 + 13)).toBe(0x1f15c489);
  });

  it('soporta bloques almacenados de más de 65535 bytes y rechaza entradas inválidas', () => {
    const width = 200;
    const height = 180; // 200*180*4+180 = 144180 bytes crudos -> 3 bloques almacenados
    const buffer = createPixelBuffer(width, height, { r: 1, g: 2, b: 3, a: 4 });
    const png = encodePixelBufferPng(buffer);
    const chunks = parseChunks(png);
    const raw = inflateSync(Buffer.from(chunks[1]?.data ?? []));
    expect(raw.length).toBe((width * 4 + 1) * height);
    expect(Array.from(raw.subarray(1, 5))).toEqual([1, 2, 3, 4]);

    expect(() => encodePng(0, 1, new Uint8Array(0))).toThrow(RangeError);
    expect(() => encodePng(2, 2, new Uint8Array(3))).toThrow(RangeError);
  });

  it('un lienzo máximo de 512x512 cabe en el límite de tamaño de importación', () => {
    const png = encodePixelBufferPng(createPixelBuffer(MAX_EDITOR_SIDE, MAX_EDITOR_SIDE, RED));
    expect(png.byteLength).toBeLessThan(2 * 1024 * 1024);
    const inspection = inspectResourceFile(png, 'maximo.png');
    expect(inspection.ok).toBe(true);
  });
});
