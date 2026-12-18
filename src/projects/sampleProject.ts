// Proyecto de ejemplo de la Fase 1: pradera de prueba con NPC y cartel.
// El mapa se define en ASCII para que sea legible y facil de editar.

import type { Direction } from '../shared/grid';
import { DIRECTIONS } from '../shared/grid';
import {
  PROJECT_FORMAT_VERSION,
  type AbilityDef,
  type AnimationDef,
  type CreatureDef,
  type ItemDef,
  type MapLayer,
  type MoveDef,
  type Project,
  type ProjectMap,
  type QuestDef,
  type TypeDef,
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
      {
        id: 'npc-tendera',
        name: 'Tendera Marta',
        tileX: 12,
        tileY: 6,
        direction: 'left',
        spriteResourceId: 'spritesheet-villager',
        idleFrame: 0,
        lines: [
          '¡Hola! Llevo la tienda del pueblo: esferas de captura, pociones y piedras de evolución.',
          'Los encuentros salvajes aparecen en la hierba alta. ¡Prueba suerte!',
        ],
        shopId: 'tienda-pueblo',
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
    encounters: [
      { speciesId: 'brote', minLevel: 2, maxLevel: 5, weight: 50 },
      { speciesId: 'llamita', minLevel: 3, maxLevel: 5, weight: 25 },
      { speciesId: 'charquito', minLevel: 2, maxLevel: 4, weight: 25 },
    ],
    playerSpawn: { tileX: 11, tileY: 11, direction: 'up' },
  };
}

/** Tipos, movimientos, criaturas, objetos, tienda, mision y economia de ejemplo (Fase 5). */
function createSampleRpgData(): {
  creatureTypes: TypeDef[];
  moves: MoveDef[];
  creatures: CreatureDef[];
  items: ItemDef[];
  shops: Project['shops'];
  quests: QuestDef[];
  economy: Project['economy'];
  abilities: AbilityDef[];
} {
  const creatureTypes: TypeDef[] = [
    { id: 'normal', name: 'Normal', strongAgainst: [], weakAgainst: [] },
    { id: 'fire', name: 'Fuego', strongAgainst: ['grass'], weakAgainst: ['water'] },
    { id: 'water', name: 'Agua', strongAgainst: ['fire'], weakAgainst: ['grass'] },
    { id: 'grass', name: 'Planta', strongAgainst: ['water'], weakAgainst: ['fire'] },
  ];

  const moves: MoveDef[] = [
    {
      id: 'placaje',
      name: 'Placaje',
      typeId: 'normal',
      power: 40,
      accuracy: 100,
      pp: 35,
      description: 'Embestida sencilla de fuerza normal.',
      category: 'physical',
    },
    {
      id: 'golpe-fuerte',
      name: 'Golpe fuerte',
      typeId: 'normal',
      power: 60,
      accuracy: 95,
      pp: 15,
      description: 'Golpe seco con bastante potencia.',
      category: 'physical',
    },
    {
      id: 'ascua',
      name: 'Ascua',
      typeId: 'fire',
      power: 40,
      accuracy: 100,
      pp: 25,
      description: 'Lanza una pequena chispa ardiente.',
      category: 'special',
      status: { status: 'burn', chance: 20, target: 'target' },
    },
    {
      id: 'llamarada',
      name: 'Llamarada',
      typeId: 'fire',
      power: 70,
      accuracy: 90,
      pp: 10,
      description: 'Una llamarada intensa que puede fallar.',
      category: 'special',
    },
    {
      id: 'burbuja',
      name: 'Burbuja',
      typeId: 'water',
      power: 40,
      accuracy: 100,
      pp: 25,
      description: 'Dispara burbujas a presion.',
      category: 'special',
    },
    {
      id: 'chorro-agua',
      name: 'Chorro de agua',
      typeId: 'water',
      power: 65,
      accuracy: 95,
      pp: 15,
      description: 'Un chorro de agua concentrado.',
      category: 'special',
    },
    {
      id: 'latigo-verde',
      name: 'Latigo verde',
      typeId: 'grass',
      power: 40,
      accuracy: 100,
      pp: 25,
      description: 'Golpea con un tallo flexible.',
      category: 'special',
    },
    {
      id: 'hoja-afilada',
      name: 'Hoja afilada',
      typeId: 'grass',
      power: 55,
      accuracy: 95,
      pp: 20,
      description: 'Corta con una hoja muy afilada.',
      category: 'special',
    },
    {
      id: 'polvo-sonifero',
      name: 'Polvo somnífero',
      typeId: 'grass',
      power: 0,
      accuracy: 80,
      pp: 15,
      description: 'Esparce un polvo que deja dormida a la criatura rival.',
      category: 'status',
      status: { status: 'sleep', chance: 100, target: 'target' },
    },
  ];

  const abilities: AbilityDef[] = [
    {
      id: 'hoja-viva',
      name: 'Hoja viva',
      description: 'Potencia un 50 % los movimientos de tipo Planta.',
      effect: { kind: 'type-boost', typeId: 'grass', percent: 150 },
    },
    {
      id: 'piel-ignea',
      name: 'Piel ígnea',
      description: 'Potencia un 50 % los movimientos de tipo Fuego.',
      effect: { kind: 'type-boost', typeId: 'fire', percent: 150 },
    },
    {
      id: 'concha-hermetica',
      name: 'Concha hermética',
      description: 'Impide sufrir veneno.',
      effect: { kind: 'status-immunity', status: 'poison' },
    },
  ];

  const baseBreeding = (eggGroups: string[]) => ({ eggGroups, cycles: 20 });
  const creatures: CreatureDef[] = [
    {
      id: 'brote',
      name: 'Brote',
      description: 'Criatura tranquila que brota en la hierba y absorbe rocio al amanecer.',
      typeIds: ['grass'],
      baseStats: { hp: 45, attack: 45, defense: 49, specialAttack: 65, specialDefense: 50, speed: 45 },
      catchRate: 190,
      baseExperience: 64,
      growthCurve: 'medium',
      learnset: [
        { level: 1, moveId: 'latigo-verde' },
        { level: 7, moveId: 'hoja-afilada' },
        { level: 9, moveId: 'polvo-sonifero' },
      ],
      evolutions: [{ toId: 'frondoso', level: 16 }],
      breeding: baseBreeding(['planta']),
      rarity: 'common',
      habitat: 'Pradera',
      abilityId: 'hoja-viva',
    },
    {
      id: 'frondoso',
      name: 'Frondoso',
      description: 'Al crecer le brotan hojas resistentes que usa para protegerse del viento.',
      typeIds: ['grass'],
      baseStats: { hp: 60, attack: 62, defense: 63, specialAttack: 80, specialDefense: 65, speed: 60 },
      catchRate: 90,
      baseExperience: 142,
      growthCurve: 'medium',
      learnset: [
        { level: 1, moveId: 'latigo-verde' },
        { level: 7, moveId: 'hoja-afilada' },
        { level: 9, moveId: 'polvo-sonifero' },
        { level: 16, moveId: 'golpe-fuerte' },
      ],
      evolutions: [],
      breeding: baseBreeding(['planta']),
      rarity: 'uncommon',
      habitat: 'Bosque',
      abilityId: 'hoja-viva',
    },
    {
      id: 'llamita',
      name: 'Llamita',
      description: 'Curiosa y juguetona; la llama de su cola crece cuando se emociona.',
      typeIds: ['fire'],
      baseStats: { hp: 39, attack: 52, defense: 43, specialAttack: 60, specialDefense: 50, speed: 65 },
      catchRate: 45,
      baseExperience: 62,
      growthCurve: 'fast',
      learnset: [
        { level: 1, moveId: 'ascua' },
        { level: 7, moveId: 'golpe-fuerte' },
        { level: 12, moveId: 'llamarada' },
      ],
      evolutions: [],
      breeding: baseBreeding(['llama']),
      rarity: 'uncommon',
      habitat: 'Sendero',
      abilityId: 'piel-ignea',
    },
    {
      id: 'charquito',
      name: 'Charquito',
      description: 'Vive en aguas poco profundas y salta cuando detecta movimiento cerca.',
      typeIds: ['water'],
      baseStats: { hp: 44, attack: 48, defense: 65, specialAttack: 50, specialDefense: 64, speed: 43 },
      catchRate: 45,
      baseExperience: 63,
      growthCurve: 'slow',
      learnset: [
        { level: 1, moveId: 'burbuja' },
        { level: 7, moveId: 'placaje' },
        { level: 13, moveId: 'chorro-agua' },
      ],
      evolutions: [],
      breeding: baseBreeding(['agua']),
      rarity: 'common',
      habitat: 'Estanque',
      abilityId: 'concha-hermetica',
    },
  ];

  const items: ItemDef[] = [
    {
      id: 'esfera-captura',
      name: 'Esfera de captura',
      description: 'Permite capturar criaturas salvajes debilitadas.',
      category: 'capture',
      effect: { kind: 'capture', bonus: 1 },
      price: 200,
    },
    {
      id: 'pocion',
      name: 'Pocion',
      description: 'Restaura 20 puntos de salud a una criatura.',
      category: 'healing',
      effect: { kind: 'heal', amount: 20 },
      price: 300,
    },
    {
      id: 'piedra-evolucion',
      name: 'Piedra de evolucion',
      description: 'Desencadena la evolucion de una criatura preparada.',
      category: 'evolution',
      effect: { kind: 'evolve' },
      price: 3000,
    },
  ];

  const shops: Project['shops'] = [
    {
      id: 'tienda-pueblo',
      name: 'Tienda del pueblo',
      itemIds: ['esfera-captura', 'pocion', 'piedra-evolucion'],
    },
  ];

  const quests: QuestDef[] = [
    {
      id: 'primer-equipo',
      name: 'Primer equipo',
      description: 'Explora la pradera y consigue tu primera criatura.',
      objectives: [
        { id: 'captura-brote', kind: 'capture', speciesId: 'brote', count: 1 },
        { id: 'visita-pradera', kind: 'visit-map', mapId: STARTER_MAP_ID },
      ],
      rewards: {
        money: 500,
        items: [{ itemId: 'esfera-captura', quantity: 3 }],
      },
    },
  ];

  return {
    creatureTypes,
    moves,
    creatures,
    items,
    shops,
    quests,
    economy: { startingMoney: 1000, currencyName: 'monedas' },
    abilities,
  };
}

export function createSampleProject(): Project {
  const map: ProjectMap = {
    ...createStarterMap(),
    events: [
      {
        id: 'bienvenida',
        name: 'Bienvenida a la pradera',
        trigger: { kind: 'map-start' },
        conditions: [],
        actions: [{ kind: 'run-script', scriptId: 'saludo-pradera' }],
        once: true,
      },
      {
        id: 'reto-ana',
        name: 'Reto de la entrenadora Ana',
        trigger: { kind: 'interact', tileX: 10, tileY: 8 },
        conditions: [],
        actions: [{ kind: 'start-battle', battleId: 'entrenador-ana' }],
        once: false,
      },
    ],
  };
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
    battles: [
      {
        id: 'entrenador-ana',
        name: 'Entrenadora Ana',
        kind: 'single',
        enemies: [
          { speciesId: 'charquito', level: 4 },
          { speciesId: 'llamita', level: 4 },
        ],
        rewardMoney: 300,
        intro: 'Ana te reta a un combate de entrenadores.',
        victoryText: '¡Has ganado el combate de Ana!',
        defeatText: 'Ana gana el combate. ¡Entrena y vuelve a intentarlo!',
      },
    ],
    scripts: [
      {
        id: 'saludo-pradera',
        name: 'Saludo de la pradera',
        code: [
          'say "Bienvenido a la pradera de prueba."',
          'if quest-completed primer-equipo',
          '  say "Ya tienes tu primer equipo. ¡Buen trabajo!"',
          'else',
          '  say "Habla con Bruno y explora la hierba alta."',
          'endif',
          'add veces-saludo 1',
        ].join('\n'),
      },
    ],
    audio: {
      musicResourceId: 'audio-town-theme',
      musicVolume: 0.35,
      sfxInteractResourceId: 'audio-interact',
      sfxSaveResourceId: 'audio-save',
    },
    ...createSampleRpgData(),
  };

  // El proyecto de ejemplo debe cumplir siempre el propio validador.
  return assertValidProject(project);
}
