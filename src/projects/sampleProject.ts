// Proyecto de ejemplo de la Fase 1: pradera de prueba con NPC y cartel.
// El mapa se define en ASCII para que sea legible y facil de editar.

import type { Direction } from '../shared/grid';
import { DIRECTIONS } from '../shared/grid';
import {
  PROJECT_FORMAT_VERSION,
  type AnimationDef,
  type MapLayer,
  type Project,
  type ProjectMap,
} from './model';
import { assertValidProject } from './validate';

export const STARTER_PROJECT_ID = 'starter-pradera';
export const STARTER_MAP_ID = 'pradera';
export const STARTER_TILESET_ID = 'overworld';

/** Leyenda del mapa ASCII -> indice local de tile en el tileset. */
export const TILE_LEGEND: Readonly<Record<string, number>> = {
  G: 0, // hierba
  '.': 1, // camino
  W: 2, // agua
  T: 3, // arbol
  H: 4, // muro
  F: 5, // flores
  R: 6, // roca
  S: 7, // cartel
};

export const MAP_ROWS: readonly string[] = [
  'TTTTTTTTTTTTTTTTTTTT',
  'TGGGGGGGGGGGGGGGGGGT',
  'TGGFFGGGGGGHHHHGGGGT',
  'TGGGGGGGGGGHHHHGGGGT',
  'TGGGGGGGGGGGGGSGGGGT',
  'TGGGGGGGGGG.GGGGGGGT',
  'TGGGGGGGGGG.GGGGGGGT',
  'TGGGGGGGGGG.GGRGGGGT',
  'TGGG..........GGGGGT',
  'TGGGGGGGGGG.GGGGGGGT',
  'TGGGGGGGGGG.GGGGGGGT',
  'TGWWWGGGGGG.GGGGGGGT',
  'TGWWWWGGGGG.GGGGGGGT',
  'TGGGGGGGGGGGGGGGGGGT',
  'TTTTTTTTTTTTTTTTTTTT',
];

/** Orden de filas del spritesheet de personajes: down, left, right, up. */
const DIRECTION_ROW: Readonly<Record<Direction, number>> = { down: 0, left: 1, right: 2, up: 3 };
const FRAMES_PER_DIRECTION = 3;

export function parseAsciiMap(rows: readonly string[]): number[][] {
  return rows.map((row, rowIndex) => {
    const tiles: number[] = [];
    for (const char of row) {
      const tile = TILE_LEGEND[char];
      if (tile === undefined) {
        throw new Error(`Caracter desconocido "${char}" en la fila ${rowIndex} del mapa.`);
      }
      tiles.push(tile);
    }
    return tiles;
  });
}

function createWalkAnimations(prefix: string, resourceId: string, frameRate: number): AnimationDef[] {
  return DIRECTIONS.map((direction) => {
    const row = DIRECTION_ROW[direction];
    const idle = row * FRAMES_PER_DIRECTION;
    return {
      key: `${prefix}-walk-${direction}`,
      resourceId,
      // [reposo, paso A, reposo, paso B]: el primer fotograma es el de reposo.
      frames: [idle, idle + 1, idle, idle + 2],
      frameRate,
      repeat: -1,
    };
  });
}

export function createStarterMap(): ProjectMap {
  const data = parseAsciiMap(MAP_ROWS);
  const height = data.length;
  const width = data[0]?.length ?? 0;
  const ground: MapLayer = { id: 'ground', name: 'Terreno', data };

  return {
    id: STARTER_MAP_ID,
    name: 'Pradera de prueba',
    width,
    height,
    tilesetId: STARTER_TILESET_ID,
    layers: [ground],
    npcs: [
      {
        id: 'npc-guia',
        name: 'Guia Bruno',
        tileX: 11,
        tileY: 6,
        direction: 'down',
        spriteResourceId: 'spritesheet-villager',
        idleFrame: 0,
        lines: [
          'Hola, soy Bruno. Bienvenido a la pradera de prueba.',
          'Muévete con WASD o las flechas y pulsa E o ESPACIO para interactuar.',
          'Pulsa Guardar arriba para conservar tu posición. Al volver, seguirás aquí.',
        ],
      },
    ],
    signs: [
      {
        id: 'sign-house',
        tileX: 14,
        tileY: 4,
        text: 'Casa del laboratorio. El interior se añadirá en una fase posterior.',
      },
    ],
    connections: [],
    playerSpawn: { tileX: 11, tileY: 11, direction: 'up' },
  };
}

export function createSampleProject(): Project {
  const map = createStarterMap();

  const project: Project = {
    formatVersion: PROJECT_FORMAT_VERSION,
    projectId: STARTER_PROJECT_ID,
    name: 'Pradera de Prueba',
    game: {
      title: 'Pradera de Prueba',
      viewportWidth: 640,
      viewportHeight: 480,
      zoom: 3,
      playerSpeed: 80,
    },
    player: {
      spriteResourceId: 'spritesheet-hero',
      walkAnimations: {
        down: 'hero-walk-down',
        left: 'hero-walk-left',
        right: 'hero-walk-right',
        up: 'hero-walk-up',
      },
    },
    resources: [
      'tileset-overworld',
      'spritesheet-hero',
      'spritesheet-villager',
      'audio-town-theme',
      'audio-interact',
      'audio-save',
    ],
    tilesets: [
      {
        id: STARTER_TILESET_ID,
        resourceId: 'tileset-overworld',
        name: 'Overworld',
        tileWidth: 16,
        tileHeight: 16,
        columns: 4,
        rows: 2,
        // agua(2), arbol(3), muro(4), roca(6), cartel(7)
        collides: [2, 3, 4, 6, 7],
      },
    ],
    animations: [
      ...createWalkAnimations('hero', 'spritesheet-hero', 8),
      ...createWalkAnimations('villager', 'spritesheet-villager', 6),
    ],
    maps: [map],
    startMapId: STARTER_MAP_ID,
    audio: {
      musicResourceId: 'audio-town-theme',
      musicVolume: 0.35,
      sfxInteractResourceId: 'audio-interact',
      sfxSaveResourceId: 'audio-save',
    },
  };

  // El proyecto de ejemplo debe cumplir siempre el propio validador.
  return assertValidProject(project);
}
