import { describe, expect, it } from 'vitest';
import {
  DIRECTION_VECTORS,
  DIRECTIONS,
  facingTile,
  isDirection,
  isInsideMap,
  pixelToTile,
  tileToPixelCenter,
} from '../../src/shared/grid';

describe('cuadricula y direcciones', () => {
  it('define vectores unitarios para las cuatro direcciones', () => {
    expect(DIRECTIONS).toEqual(['down', 'left', 'right', 'up']);
    expect(DIRECTION_VECTORS.down).toEqual({ x: 0, y: 1 });
    expect(DIRECTION_VECTORS.left).toEqual({ x: -1, y: 0 });
    expect(DIRECTION_VECTORS.right).toEqual({ x: 1, y: 0 });
    expect(DIRECTION_VECTORS.up).toEqual({ x: 0, y: -1 });
  });

  it('reconoce solo direcciones validas', () => {
    expect(isDirection('up')).toBe(true);
    expect(isDirection('north')).toBe(false);
    expect(isDirection(42)).toBe(false);
    expect(isDirection(null)).toBe(false);
  });

  it('calcula la casilla situada delante', () => {
    expect(facingTile(5, 5, 'up')).toEqual({ x: 5, y: 4 });
    expect(facingTile(5, 5, 'down')).toEqual({ x: 5, y: 6 });
    expect(facingTile(5, 5, 'left')).toEqual({ x: 4, y: 5 });
    expect(facingTile(5, 5, 'right')).toEqual({ x: 6, y: 5 });
  });

  it('comprueba limites del mapa', () => {
    expect(isInsideMap(0, 0, 20, 15)).toBe(true);
    expect(isInsideMap(19, 14, 20, 15)).toBe(true);
    expect(isInsideMap(20, 0, 20, 15)).toBe(false);
    expect(isInsideMap(0, 15, 20, 15)).toBe(false);
    expect(isInsideMap(-1, 0, 20, 15)).toBe(false);
    expect(isInsideMap(1.5, 0, 20, 15)).toBe(false);
  });

  it('convierte pixeles a casilla y centro de casilla', () => {
    expect(pixelToTile(0, 0, 16)).toEqual({ x: 0, y: 0 });
    expect(pixelToTile(15.9, 16, 16)).toEqual({ x: 0, y: 1 });
    expect(tileToPixelCenter(0, 0, 16)).toEqual({ x: 8, y: 8 });
    expect(tileToPixelCenter(3, 2, 16)).toEqual({ x: 56, y: 40 });
    const center = tileToPixelCenter(7, 4, 16);
    expect(pixelToTile(center.x, center.y, 16)).toEqual({ x: 7, y: 4 });
  });

  it('rechaza tamanos de tile no positivos', () => {
    expect(() => pixelToTile(0, 0, 0)).toThrow(RangeError);
    expect(() => tileToPixelCenter(0, 0, -16)).toThrow(RangeError);
  });
});
