// Modelo de proyecto versionado (formato v1).
// Los datos del proyecto son independientes de Phaser: el adaptador del motor los consume.

import type { Direction } from '../shared/grid';

export const PROJECT_FORMAT_VERSION = 2 as const;

export interface TilesetDef {
  readonly id: string;
  readonly resourceId: string;
  readonly name: string;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly columns: number;
  readonly rows: number;
  /** Indices locales de tile (0..columns*rows-1) que bloquean el paso. */
  readonly collides: readonly number[];
}

export interface AnimationDef {
  readonly key: string;
  readonly resourceId: string;
  /** Fotogramas de la animacion. El primero se usa como fotograma en reposo. */
  readonly frames: readonly number[];
  readonly frameRate: number;
  /** -1 = bucle infinito. */
  readonly repeat: number;
}

export interface MapLayer {
  readonly id: string;
  readonly name: string;
  /** Filas x columnas con indices de tile; -1 = vacio. */
  readonly data: readonly (readonly number[])[];
}

export interface MapNpc {
  readonly id: string;
  readonly name: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly direction: Direction;
  readonly spriteResourceId: string;
  readonly idleFrame: number;
  readonly lines: readonly string[];
}

export interface MapSign {
  readonly id: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly text: string;
}

/** Transicion al salir del mapa por uno de sus bordes. */
export interface MapConnection {
  /** Borde del mapa actual que se cruza al salir. */
  readonly direction: Direction;
  readonly targetMapId: string;
  /** Casilla del mapa de destino donde aparece el jugador. Debe ser transitable. */
  readonly targetTileX: number;
  readonly targetTileY: number;
}

export interface PlayerDef {
  readonly spriteResourceId: string;
  readonly walkAnimations: Readonly<Record<Direction, string>>;
}

export interface ProjectMap {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly tilesetId: string;
  readonly layers: readonly MapLayer[];
  readonly npcs: readonly MapNpc[];
  readonly signs: readonly MapSign[];
  readonly connections: readonly MapConnection[];
  /** Musica propia del mapa (opcional); si falta se usa la musica global del proyecto. */
  readonly musicResourceId?: string;
  readonly playerSpawn: {
    readonly tileX: number;
    readonly tileY: number;
    readonly direction: Direction;
  };
}

export interface GameConfig {
  readonly title: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly zoom: number;
  readonly playerSpeed: number;
}

export interface AudioConfig {
  readonly musicResourceId: string;
  readonly musicVolume: number;
  readonly sfxInteractResourceId: string;
  readonly sfxSaveResourceId: string;
}

export interface Project {
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly projectId: string;
  readonly name: string;
  readonly game: GameConfig;
  readonly player: PlayerDef;
  /** IDs de recursos de la biblioteca utilizados por el proyecto. */
  readonly resources: readonly string[];
  readonly tilesets: readonly TilesetDef[];
  readonly animations: readonly AnimationDef[];
  readonly maps: readonly ProjectMap[];
  readonly startMapId: string;
  readonly audio: AudioConfig;
}
