// Logica pura de conexiones entre mapas: que borde se cruza y a donde lleva.

import type { Direction } from '../shared/grid';
import type { MapConnection, ProjectMap } from './model';

export type MapEdgeSource = Pick<ProjectMap, 'width' | 'height' | 'connections'>;

/**
 * Devuelve la conexion del mapa que se activa al estar en (tileX, tileY)
 * avanzando en la direccion indicada, o null si no hay conexion en ese borde.
 */
export function connectionForExit(
  map: MapEdgeSource,
  tileX: number,
  tileY: number,
  direction: Direction,
): MapConnection | null {
  const connection = map.connections.find((item) => item.direction === direction);
  if (!connection) return null;
  const atEdge =
    (direction === 'left' && tileX === 0) ||
    (direction === 'right' && tileX === map.width - 1) ||
    (direction === 'up' && tileY === 0) ||
    (direction === 'down' && tileY === map.height - 1);
  return atEdge ? connection : null;
}
