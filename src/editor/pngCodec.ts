// Codificador PNG minimo en TypeScript puro (sin DOM ni dependencias): PNG de
// 8 bits RGBA con bloques deflate almacenados (sin compresion) y CRC32/Adler32
// propios. Producido para guardar los lienzos del editor de pixel art en la
// biblioteca como bytes PNG validos y deterministas (probables en Node).

import type { PixelBuffer } from './pixelOps';

const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_STORED_BLOCK = 0xffff;

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32(bytes: Uint8Array, start: number, end: number): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let index = start; index < end; index++) {
    crc = (table[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let index = 0; index < bytes.length; index++) {
    a = (a + (bytes[index] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  for (let index = 0; index < 4; index++) chunk[4 + index] = type.charCodeAt(index);
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, crc32(chunk, 4, 8 + data.length));
  return chunk;
}

/** Envuelve datos crudos en un flujo zlib valido usando bloques almacenados. */
function zlibStored(raw: Uint8Array): Uint8Array {
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_STORED_BLOCK));
  const output = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  output[0] = 0x78;
  output[1] = 0x01;
  let offset = 2;
  let position = 0;
  do {
    const remaining = raw.length - position;
    const size = Math.min(MAX_STORED_BLOCK, remaining);
    const finalBlock = position + size >= raw.length;
    output[offset++] = finalBlock ? 1 : 0;
    output[offset++] = size & 0xff;
    output[offset++] = (size >>> 8) & 0xff;
    output[offset++] = ~size & 0xff;
    output[offset++] = (~size >>> 8) & 0xff;
    output.set(raw.subarray(position, position + size), offset);
    offset += size;
    position += size;
  } while (position < raw.length);
  writeUint32BE(output, offset, adler32(raw));
  return output;
}

/** Codifica un buffer RGBA como PNG de 8 bits con canal alfa. */
export function encodePixelBufferPng(buffer: PixelBuffer): Uint8Array {
  return encodePng(buffer.width, buffer.height, buffer.data);
}

/** Codifica pixeles RGBA (longitud = ancho * alto * 4) como PNG. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('Las dimensiones del PNG deben ser enteros positivos.');
  }
  if (rgba.length !== width * height * 4) {
    throw new RangeError('El numero de bytes RGBA no coincide con las dimensiones del PNG.');
  }

  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    // Filtro 0 (None) por fila: el primer byte de cada fila es el tipo de filtro.
    raw[y * stride] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // profundidad de bit
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compresion deflate
  ihdr[11] = 0; // filtro estandar
  ihdr[12] = 0; // sin entrelazado

  return concatBytes([
    new Uint8Array(PNG_SIGNATURE),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlibStored(raw)),
    makeChunk('IEND', new Uint8Array(0)),
  ]);
}
