// Utilidades puras de cuadricula y direcciones. Sin dependencias de Phaser ni del DOM.

export type Direction = 'down' | 'left' | 'right' | 'up';

export const DIRECTIONS: readonly Direction[] = ['down', 'left', 'right', 'up'];

export const DIRECTION_VECTORS: Readonly<Record<Direction, { readonly x: number; readonly y: number }>> = {
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
};

export interface TilePoint {
  readonly x: number;
  readonly y: number;
}

export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

export function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && (DIRECTIONS as readonly string[]).includes(value);
}

/** Casilla situada delante de (tileX, tileY) segun la direccion indicada. */
export function facingTile(tileX: number, tileY: number, direction: Direction): TilePoint {
  const vector = DIRECTION_VECTORS[direction];
  return { x: tileX + vector.x, y: tileY + vector.y };
}

export function isInsideMap(tileX: number, tileY: number, mapWidth: number, mapHeight: number): boolean {
  return Number.isInteger(tileX) && Number.isInteger(tileY) && tileX >= 0 && tileY >= 0 && tileX < mapWidth && tileY < mapHeight;
}

/** Convierte coordenadas de pixel a la casilla que las contiene. */
export function pixelToTile(pixelX: number, pixelY: number, tileSize: number): TilePoint {
  if (!(tileSize > 0)) throw new RangeError('tileSize debe ser mayor que 0');
  return { x: Math.floor(pixelX / tileSize), y: Math.floor(pixelY / tileSize) };
}

/** Centro en pixeles de una casilla. */
export function tileToPixelCenter(tileX: number, tileY: number, tileSize: number): PixelPoint {
  if (!(tileSize > 0)) throw new RangeError('tileSize debe ser mayor que 0');
  return { x: tileX * tileSize + tileSize / 2, y: tileY * tileSize + tileSize / 2 };
}
