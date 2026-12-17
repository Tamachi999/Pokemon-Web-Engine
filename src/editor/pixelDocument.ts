// Documento de pixel art con capas (Fase 4). Logica pura sin DOM: cada capa
// tiene su propio buffer RGBA y el documento se compone en orden (abajo arriba)
// para mostrar, guardar y exportar. El historial trabaja con instantaneas del
// documento completo.

import { createPixelBuffer, type PixelBuffer } from './pixelOps';

export const MAX_LAYERS = 8;

export interface PixelLayer {
  readonly id: string;
  name: string;
  visible: boolean;
  /** Pixeles RGBA de width * height * 4. */
  data: Uint8Array;
}

export interface PixelDocument {
  readonly width: number;
  readonly height: number;
  layers: PixelLayer[];
  activeIndex: number;
}

export interface PixelDocumentSnapshot {
  readonly width: number;
  readonly height: number;
  readonly layers: readonly { readonly name: string; readonly visible: boolean; readonly data: Uint8Array }[];
  readonly activeIndex: number;
}

let layerSequence = 0;

function nextLayerId(): string {
  layerSequence++;
  return `layer-${layerSequence}`;
}

/** Crea un documento de una capa a partir de un buffer inicial (o transparente). */
export function createPixelDocument(
  width: number,
  height: number,
  initial?: PixelBuffer,
  layerName = 'Capa 1',
): PixelDocument {
  const data = initial && initial.width === width && initial.height === height
    ? initial.data.slice()
    : new Uint8Array(width * height * 4);
  return {
    width,
    height,
    layers: [{ id: nextLayerId(), name: layerName, visible: true, data }],
    activeIndex: 0,
  };
}

/** Copia profunda del estado del documento para deshacer/rehacer. */
export function snapshotDocument(doc: PixelDocument): PixelDocumentSnapshot {
  return {
    width: doc.width,
    height: doc.height,
    layers: doc.layers.map((layer) => ({
      name: layer.name,
      visible: layer.visible,
      data: layer.data.slice(),
    })),
    activeIndex: doc.activeIndex,
  };
}

/** Restaura una instantanea sobre el mismo objeto documento (conserva su identidad). */
export function restoreDocument(doc: PixelDocument, snapshot: PixelDocumentSnapshot): void {
  doc.layers = snapshot.layers.map((layer) => ({
    id: nextLayerId(),
    name: layer.name,
    visible: layer.visible,
    data: layer.data.slice(),
  }));
  doc.activeIndex = Math.min(Math.max(0, snapshot.activeIndex), doc.layers.length - 1);
}

export function snapshotByteLength(snapshot: PixelDocumentSnapshot): number {
  return snapshot.layers.reduce((total, layer) => total + layer.data.byteLength, 0);
}

/** Buffer de la capa activa como vista mutable de su data (nunca null con documento valido). */
export function activeLayerBuffer(doc: PixelDocument): PixelBuffer | null {
  const layer = doc.layers[doc.activeIndex];
  if (!layer) return null;
  return { width: doc.width, height: doc.height, data: layer.data };
}

export function activeLayer(doc: PixelDocument): PixelLayer | null {
  return doc.layers[doc.activeIndex] ?? null;
}

function blendOver(dest: Uint8Array, destOffset: number, src: Uint8Array, srcOffset: number): void {
  const srcA = (src[srcOffset + 3] ?? 0) / 255;
  if (srcA <= 0) return;
  if (srcA >= 1) {
    dest[destOffset] = src[srcOffset] ?? 0;
    dest[destOffset + 1] = src[srcOffset + 1] ?? 0;
    dest[destOffset + 2] = src[srcOffset + 2] ?? 0;
    dest[destOffset + 3] = 255;
    return;
  }
  const destA = (dest[destOffset + 3] ?? 0) / 255;
  const outA = srcA + destA * (1 - srcA);
  if (outA <= 0) {
    dest[destOffset] = 0;
    dest[destOffset + 1] = 0;
    dest[destOffset + 2] = 0;
    dest[destOffset + 3] = 0;
    return;
  }
  const srcR = src[srcOffset] ?? 0;
  const srcG = src[srcOffset + 1] ?? 0;
  const srcB = src[srcOffset + 2] ?? 0;
  const destR = dest[destOffset] ?? 0;
  const destG = dest[destOffset + 1] ?? 0;
  const destB = dest[destOffset + 2] ?? 0;
  const keep = destA * (1 - srcA);
  dest[destOffset] = Math.round((srcR * srcA + destR * keep) / outA);
  dest[destOffset + 1] = Math.round((srcG * srcA + destG * keep) / outA);
  dest[destOffset + 2] = Math.round((srcB * srcA + destB * keep) / outA);
  dest[destOffset + 3] = Math.round(outA * 255);
}

/** Compone las capas visibles de abajo arriba en un buffer RGBA nuevo. */
export function compositeDocument(doc: PixelDocument): PixelBuffer {
  const out = createPixelBuffer(doc.width, doc.height);
  const total = doc.width * doc.height * 4;
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (let offset = 0; offset < total; offset += 4) {
      blendOver(out.data, offset, layer.data, offset);
    }
  }
  return out;
}

function uniqueLayerName(doc: PixelDocument, base: string): string {
  const names = new Set(doc.layers.map((layer) => layer.name));
  if (!names.has(base)) return base;
  let index = 2;
  while (names.has(`${base} ${index}`)) index++;
  return `${base} ${index}`;
}

/** Anade una capa vacia encima de la activa y la selecciona. */
export function addLayer(doc: PixelDocument, name?: string): boolean {
  if (doc.layers.length >= MAX_LAYERS) return false;
  const label = name ?? uniqueLayerName(doc, `Capa ${doc.layers.length + 1}`);
  const layer: PixelLayer = {
    id: nextLayerId(),
    name: label,
    visible: true,
    data: new Uint8Array(doc.width * doc.height * 4),
  };
  const insertAt = doc.activeIndex + 1;
  doc.layers.splice(insertAt, 0, layer);
  doc.activeIndex = insertAt;
  return true;
}

/** Duplica la capa activa encima de ella y selecciona la copia. */
export function duplicateActiveLayer(doc: PixelDocument, name?: string): boolean {
  if (doc.layers.length >= MAX_LAYERS) return false;
  const current = doc.layers[doc.activeIndex];
  if (!current) return false;
  const label = name ?? uniqueLayerName(doc, `${current.name} copia`);
  const copy: PixelLayer = {
    id: nextLayerId(),
    name: label,
    visible: current.visible,
    data: current.data.slice(),
  };
  const insertAt = doc.activeIndex + 1;
  doc.layers.splice(insertAt, 0, copy);
  doc.activeIndex = insertAt;
  return true;
}

/** Elimina la capa activa si queda al menos otra. */
export function deleteActiveLayer(doc: PixelDocument): boolean {
  if (doc.layers.length <= 1) return false;
  doc.layers.splice(doc.activeIndex, 1);
  doc.activeIndex = Math.min(doc.activeIndex, doc.layers.length - 1);
  return true;
}

/** Mueve la capa activa una posicion (-1 abajo, +1 arriba). */
export function moveActiveLayer(doc: PixelDocument, delta: -1 | 1): boolean {
  const target = doc.activeIndex + delta;
  if (target < 0 || target >= doc.layers.length) return false;
  const current = doc.layers[doc.activeIndex];
  const other = doc.layers[target];
  if (!current || !other) return false;
  doc.layers[doc.activeIndex] = other;
  doc.layers[target] = current;
  doc.activeIndex = target;
  return true;
}

export function toggleLayerVisibility(doc: PixelDocument, index: number): boolean {
  const layer = doc.layers[index];
  if (!layer) return false;
  layer.visible = !layer.visible;
  return true;
}

export function setActiveLayer(doc: PixelDocument, index: number): boolean {
  if (index < 0 || index >= doc.layers.length) return false;
  doc.activeIndex = index;
  return true;
}

