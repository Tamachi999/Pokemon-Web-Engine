// Operaciones de dibujo sobre un buffer RGBA para el editor de pixel art
// (Fase 4). Logica pura sin DOM: el buffer se muta en su lugar y el editor
// guarda copias para deshacer. Las coordenadas fuera de limites se ignoran.

export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface PixelBuffer {
  readonly width: number;
  readonly height: number;
  /** Pixeles RGBA en orden de filas: índice = (y * width + x) * 4. */
  readonly data: Uint8Array;
}

export interface MirrorOptions {
  readonly mirrorX?: boolean;
  readonly mirrorY?: boolean;
}

/** Rectangulo en casillas (x, y) con tamano width x height. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const TRANSPARENT: Rgba = Object.freeze({ r: 0, g: 0, b: 0, a: 0 });
export const MAX_BRUSH_SIZE = 4;

/** Limite del editor para que un PNG RGBA sin comprimir quepa en el maximo de importacion. */
export const MAX_EDITOR_SIDE = 512;

/** Paleta inicial de 16 colores para dibujar sin seleccionar color a mano. */
export const DEFAULT_PALETTE: readonly string[] = [
  '#0b1016',
  '#1b263b',
  '#33415c',
  '#5c6b8a',
  '#9aa7c7',
  '#ffffff',
  '#7f1d1d',
  '#dc2626',
  '#f97316',
  '#facc15',
  '#4ade80',
  '#166534',
  '#0ea5e9',
  '#1d4ed8',
  '#7c3aed',
  '#f472b6',
];

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function writeColorAt(data: Uint8Array, offset: number, color: Rgba): void {
  data[offset] = color.r;
  data[offset + 1] = color.g;
  data[offset + 2] = color.b;
  data[offset + 3] = color.a;
}

/** Crea un buffer RGBA vacio (transparente) o relleno de un color. */
export function createPixelBuffer(width: number, height: number, fill?: Rgba): PixelBuffer {
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) {
    throw new RangeError('Las dimensiones del lienzo deben ser enteros positivos.');
  }
  const data = new Uint8Array(width * height * 4);
  if (fill) {
    for (let offset = 0; offset < data.length; offset += 4) writeColorAt(data, offset, fill);
  }
  return { width, height, data };
}

/** Copia profunda del buffer (para deshacer/rehacer y previsualizaciones). */
export function clonePixelBuffer(buffer: PixelBuffer): PixelBuffer {
  return { width: buffer.width, height: buffer.height, data: buffer.data.slice() };
}

export function pixelsEqual(a: PixelBuffer, b: PixelBuffer): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
  for (let index = 0; index < a.data.length; index++) {
    if (a.data[index] !== b.data[index]) return false;
  }
  return true;
}

export function sameColor(a: Rgba, b: Rgba): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}

/** Color en una coordenada o null si cae fuera del lienzo. */
export function getPixel(buffer: PixelBuffer, x: number, y: number): Rgba | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return null;
  const offset = (y * buffer.width + x) * 4;
  return {
    r: buffer.data[offset] ?? 0,
    g: buffer.data[offset + 1] ?? 0,
    b: buffer.data[offset + 2] ?? 0,
    a: buffer.data[offset + 3] ?? 0,
  };
}

/**
 * Pinta una casilla y sus reflejos opcionales (simetria horizontal/vertical).
 * Devuelve true si la casilla original estaba dentro del lienzo.
 */
export function setPixel(
  buffer: PixelBuffer,
  x: number,
  y: number,
  color: Rgba,
  mirror: MirrorOptions = {},
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return false;
  const { width, height, data } = buffer;
  const mirroredX = width - 1 - x;
  const mirroredY = height - 1 - y;

  writeColorAt(data, (y * width + x) * 4, color);
  if (mirror.mirrorX && mirroredX !== x) writeColorAt(data, (y * width + mirroredX) * 4, color);
  if (mirror.mirrorY && mirroredY !== y) writeColorAt(data, (mirroredY * width + x) * 4, color);
  if (mirror.mirrorX && mirror.mirrorY && mirroredX !== x && mirroredY !== y) {
    writeColorAt(data, (mirroredY * width + mirroredX) * 4, color);
  }
  return true;
}

/** Pinta un cuadrado de tamano `size` centrado en (x, y), con simetria opcional. */
export function drawBrushPoint(
  buffer: PixelBuffer,
  x: number,
  y: number,
  color: Rgba,
  size = 1,
  mirror: MirrorOptions = {},
): boolean {
  const brush = clamp(Math.round(size), 1, MAX_BRUSH_SIZE);
  const start = -Math.floor((brush - 1) / 2);
  let painted = false;
  for (let dy = 0; dy < brush; dy++) {
    for (let dx = 0; dx < brush; dx++) {
      if (setPixel(buffer, x + start + dx, y + start + dy, color, mirror)) painted = true;
    }
  }
  return painted;
}

/** Puntos de una linea de Bresenham entre dos casillas (incluye ambos extremos). */
export function linePoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { readonly x: number; readonly y: number }[] {
  const points: { x: number; y: number }[] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const stepX = x0 < x1 ? 1 : -1;
  const stepY = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    points.push({ x, y });
    if (x === x1 && y === y1) break;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
  return points;
}

/** Traza una linea estampando el pincel en cada punto. */
export function drawBrushLine(
  buffer: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: Rgba,
  size = 1,
  mirror: MirrorOptions = {},
): boolean {
  let painted = false;
  for (const point of linePoints(x0, y0, x1, y1)) {
    if (drawBrushPoint(buffer, point.x, point.y, color, size, mirror)) painted = true;
  }
  return painted;
}

/** Dibuja un rectangulo (contorno o relleno) con las esquinas dentro del lienzo. */
export function drawRect(
  buffer: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: Rgba,
  filled = false,
  mirror: MirrorOptions = {},
): boolean {
  const { width, height } = buffer;
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  if (maxX < 0 || maxY < 0 || minX >= width || minY >= height) return false;

  const left = clamp(minX, 0, width - 1);
  const right = clamp(maxX, 0, width - 1);
  const top = clamp(minY, 0, height - 1);
  const bottom = clamp(maxY, 0, height - 1);

  if (filled) {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) setPixel(buffer, x, y, color, mirror);
    }
    return true;
  }
  for (let x = left; x <= right; x++) {
    setPixel(buffer, x, top, color, mirror);
    setPixel(buffer, x, bottom, color, mirror);
  }
  for (let y = top + 1; y < bottom; y++) {
    setPixel(buffer, left, y, color, mirror);
    setPixel(buffer, right, y, color, mirror);
  }
  return true;
}

function enqueueFillTarget(
  queue: Int32Array,
  tail: number,
  buffer: PixelBuffer,
  x: number,
  y: number,
  target: Rgba,
  color: Rgba,
  left: number,
  top: number,
  right: number,
  bottom: number,
): number {
  if (x < left || y < top || x >= right || y >= bottom) return tail;
  const index = y * buffer.width + x;
  const offset = index * 4;
  const { data } = buffer;
  if (
    data[offset] !== target.r ||
    data[offset + 1] !== target.g ||
    data[offset + 2] !== target.b ||
    data[offset + 3] !== target.a
  ) {
    return tail;
  }
  writeColorAt(data, offset, color);
  queue[tail] = index;
  return tail + 1;
}

/**
 * Rellena por contigüidad (4 vecinos) la zona del color pulsado.
 * Con bounds opcional el relleno no sale de ese rectangulo (p. ej. un fotograma).
 */
export function floodFill(
  buffer: PixelBuffer,
  x: number,
  y: number,
  color: Rgba,
  bounds?: PixelRect,
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return false;
  const { width, height } = buffer;
  let left = 0;
  let top = 0;
  let right = width;
  let bottom = height;
  if (bounds) {
    const clipped = clampRect(bounds, width, height);
    if (!clipped) return false;
    left = clipped.x;
    top = clipped.y;
    right = clipped.x + clipped.width;
    bottom = clipped.y + clipped.height;
    if (x < left || y < top || x >= right || y >= bottom) return false;
  }
  const target = getPixel(buffer, x, y);
  if (!target || sameColor(target, color)) return false;
  const fillColor: Rgba = { r: color.r, g: color.g, b: color.b, a: color.a };
  const queue = new Int32Array((right - left) * (bottom - top));
  let tail = enqueueFillTarget(queue, 0, buffer, x, y, target, fillColor, left, top, right, bottom);
  let head = 0;
  while (head < tail) {
    const index = queue[head++] ?? 0;
    const cx = index % width;
    const cy = (index - cx) / width;
    tail = enqueueFillTarget(queue, tail, buffer, cx - 1, cy, target, fillColor, left, top, right, bottom);
    tail = enqueueFillTarget(queue, tail, buffer, cx + 1, cy, target, fillColor, left, top, right, bottom);
    tail = enqueueFillTarget(queue, tail, buffer, cx, cy - 1, target, fillColor, left, top, right, bottom);
    tail = enqueueFillTarget(queue, tail, buffer, cx, cy + 1, target, fillColor, left, top, right, bottom);
  }
  return true;
}

/** Colores opacos (o con algo de alfa) mas usados, en orden de frecuencia. */
export function extractPalette(buffer: PixelBuffer, maxColors = 16): Rgba[] {
  const counts = new Map<number, { color: Rgba; count: number }>();
  const { data } = buffer;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3] ?? 0;
    if (alpha === 0) continue;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;
    const key = ((r * 256 + g) * 256 + b) * 256 + alpha;
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { color: { r, g, b, a: alpha }, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, Math.max(0, maxColors))
    .map((entry) => entry.color);
}

/** Numero de pixeles con alfa distinto de cero. */
export function countOpaquePixels(buffer: PixelBuffer): number {
  let count = 0;
  for (let offset = 3; offset < buffer.data.length; offset += 4) {
    if (buffer.data[offset] !== 0) count++;
  }
  return count;
}

/** Interpreta #rgb, #rrggbb o #rrggbbaa; null si no es un color valido. */
export function parseHexColor(value: string): Rgba | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1] ?? '';
  if (hex.length === 3) {
    const r = Number.parseInt((hex[0] ?? '0').repeat(2), 16);
    const g = Number.parseInt((hex[1] ?? '0').repeat(2), 16);
    const b = Number.parseInt((hex[2] ?? '0').repeat(2), 16);
    return { r, g, b, a: 255 };
  }
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255;
  return { r, g, b, a };
}

function hexByte(value: number): string {
  return clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0');
}

/** Color RGB (sin alfa) para <input type="color">. */
export function colorToHex(color: Rgba): string {
  return `#${hexByte(color.r)}${hexByte(color.g)}${hexByte(color.b)}`;
}

/** Color CSS rgba() para fondos de muestras. */
export function colorToCss(color: Rgba): string {
  if (color.a === 255) return colorToHex(color);
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${Math.round((color.a / 255) * 1000) / 1000})`;
}


// -------------------------------------------------------------------------
// Seleccion y portapapeles
// -------------------------------------------------------------------------

/** Normaliza dos casillas inclusivas (arrastre) a un rectangulo dentro del lienzo. */
export function normalizeCellRect(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  canvasWidth: number,
  canvasHeight: number,
): PixelRect | null {
  if (canvasWidth <= 0 || canvasHeight <= 0) return null;
  const left = clamp(Math.min(startX, endX), 0, canvasWidth - 1);
  const right = clamp(Math.max(startX, endX), 0, canvasWidth - 1);
  const top = clamp(Math.min(startY, endY), 0, canvasHeight - 1);
  const bottom = clamp(Math.max(startY, endY), 0, canvasHeight - 1);
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Recorta un rectangulo a los limites del lienzo; null si no queda interseccion. */
export function clampRect(rect: PixelRect, canvasWidth: number, canvasHeight: number): PixelRect | null {
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(canvasWidth, rect.x + rect.width);
  const bottom = Math.min(canvasHeight, rect.y + rect.height);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function rectContains(rect: PixelRect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

/** Copia los pixeles de un rectangulo (recortado a limites) a un buffer nuevo. */
export function cropBuffer(buffer: PixelBuffer, rect: PixelRect): PixelBuffer | null {
  const clipped = clampRect(rect, buffer.width, buffer.height);
  if (!clipped) return null;
  const out = createPixelBuffer(clipped.width, clipped.height);
  for (let row = 0; row < clipped.height; row++) {
    const sourceStart = ((clipped.y + row) * buffer.width + clipped.x) * 4;
    const destStart = row * clipped.width * 4;
    out.data.set(buffer.data.subarray(sourceStart, sourceStart + clipped.width * 4), destStart);
  }
  return out;
}

/**
 * Dibuja un buffer sobre otro en (destX, destY), recortando lo que salga.
 * Con skipTransparent (por defecto true) las casillas transparentes del origen
 * se ignoran, de modo que pegar o mover una figura no borra lo que hay debajo.
 */
export function blitBuffer(
  dest: PixelBuffer,
  src: PixelBuffer,
  destX: number,
  destY: number,
  options: { readonly skipTransparent?: boolean } = {},
): boolean {
  const x = Math.trunc(destX);
  const y = Math.trunc(destY);
  const skipTransparent = options.skipTransparent ?? true;
  let changed = false;
  for (let sy = 0; sy < src.height; sy++) {
    const dy = y + sy;
    if (dy < 0 || dy >= dest.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = x + sx;
      if (dx < 0 || dx >= dest.width) continue;
      const srcOffset = (sy * src.width + sx) * 4;
      const alpha = src.data[srcOffset + 3] ?? 0;
      if (skipTransparent && alpha === 0) continue;
      const destOffset = (dy * dest.width + dx) * 4;
      dest.data[destOffset] = src.data[srcOffset] ?? 0;
      dest.data[destOffset + 1] = src.data[srcOffset + 1] ?? 0;
      dest.data[destOffset + 2] = src.data[srcOffset + 2] ?? 0;
      dest.data[destOffset + 3] = alpha;
      changed = true;
    }
  }
  return changed;
}

/** Rellena un rectangulo con transparente (recortado a limites). */
export function clearRect(buffer: PixelBuffer, rect: PixelRect): boolean {
  const clipped = clampRect(rect, buffer.width, buffer.height);
  if (!clipped) return false;
  let changed = false;
  for (let row = 0; row < clipped.height; row++) {
    const start = ((clipped.y + row) * buffer.width + clipped.x) * 4;
    const end = start + clipped.width * 4;
    for (let offset = start; offset < end; offset += 4) {
      if (
        buffer.data[offset] !== 0 ||
        buffer.data[offset + 1] !== 0 ||
        buffer.data[offset + 2] !== 0 ||
        buffer.data[offset + 3] !== 0
      ) {
        changed = true;
      }
      writeColorAt(buffer.data, offset, TRANSPARENT);
    }
  }
  return changed;
}
