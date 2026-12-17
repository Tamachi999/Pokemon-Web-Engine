// Modelo de proyecto versionado (formato v3: mapa + sistemas RPG de la Fase 5).
// Los datos del proyecto son independientes de Phaser: el adaptador del motor los consume.

import type { Direction } from '../shared/grid';

export const PROJECT_FORMAT_VERSION = 3 as const;

/** Limites del modelo RPG (Fase 5, D-027). */
export const RPG_ID_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const RPG_NAME_MAX = 60;
export const RPG_DESCRIPTION_MAX = 300;
export const RPG_MIN_LEVEL = 1;
export const RPG_MAX_LEVEL = 100;
export const RPG_MAX_STAT = 255;
export const RPG_MAX_MONEY = 9_999_999;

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
  /** Tienda que abre el NPC al hablarle (opcional, Fase 5). */
  readonly shopId?: string;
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

export interface MapEncounter {
  readonly speciesId: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly weight: number;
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
  /** Encuentros salvajes del mapa (opcional). */
  readonly encounters?: readonly MapEncounter[];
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

// --- Sistemas RPG (Fase 5, D-027) ---

export interface TypeDef {
  readonly id: string;
  readonly name: string;
  readonly strongAgainst: readonly string[];
  readonly weakAgainst: readonly string[];
}

export interface MoveDef {
  readonly id: string;
  readonly name: string;
  readonly typeId: string;
  /** 0 = movimiento de estado sin dano. */
  readonly power: number;
  readonly accuracy: number;
  readonly pp: number;
  readonly description: string;
}

export type GrowthCurve = 'fast' | 'medium' | 'slow';

export interface CreatureStats {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
  readonly specialAttack: number;
  readonly specialDefense: number;
  readonly speed: number;
}

export interface CreatureLearnsetEntry {
  readonly level: number;
  readonly moveId: string;
}

export interface CreatureEvolution {
  readonly toId: string;
  readonly level: number;
}

export interface CreatureBreeding {
  readonly eggGroups: readonly string[];
  readonly cycles: number;
}

export type CreatureRarity = 'common' | 'uncommon' | 'rare' | 'legendary';

export interface CreatureDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** 1 o 2 tipos existentes. */
  readonly typeIds: readonly string[];
  readonly baseStats: CreatureStats;
  readonly catchRate: number;
  readonly baseExperience: number;
  readonly growthCurve: GrowthCurve;
  readonly learnset: readonly CreatureLearnsetEntry[];
  readonly evolutions: readonly CreatureEvolution[];
  readonly breeding: CreatureBreeding;
  readonly rarity: CreatureRarity;
  readonly habitat: string;
  /** Spritesheet de la criatura (opcional). */
  readonly spriteResourceId?: string;
  /** Sonido de la criatura (opcional). */
  readonly cryResourceId?: string;
}

export type ItemCategory = 'capture' | 'healing' | 'evolution' | 'none';

export type ItemEffect =
  | { readonly kind: 'capture'; readonly bonus: number }
  | { readonly kind: 'heal'; readonly amount: number }
  | { readonly kind: 'evolve' }
  | { readonly kind: 'none' };

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ItemCategory;
  readonly effect: ItemEffect;
  readonly price: number;
  readonly spriteResourceId?: string;
}

export interface ShopDef {
  readonly id: string;
  readonly name: string;
  readonly itemIds: readonly string[];
}

export type QuestObjective =
  | { readonly id: string; readonly kind: 'talk'; readonly mapId: string; readonly npcId: string; readonly count: number }
  | { readonly id: string; readonly kind: 'capture'; readonly speciesId: string; readonly count: number }
  | { readonly id: string; readonly kind: 'visit-map'; readonly mapId: string }
  | { readonly id: string; readonly kind: 'item'; readonly itemId: string; readonly count: number };

export interface QuestRewardItem {
  readonly itemId: string;
  readonly quantity: number;
}

export interface QuestDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly objectives: readonly QuestObjective[];
  readonly rewards: {
    readonly money: number;
    readonly items: readonly QuestRewardItem[];
  };
}

export interface EconomyConfig {
  readonly startingMoney: number;
  readonly currencyName: string;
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
  readonly creatureTypes: readonly TypeDef[];
  readonly moves: readonly MoveDef[];
  readonly creatures: readonly CreatureDef[];
  readonly items: readonly ItemDef[];
  readonly shops: readonly ShopDef[];
  readonly quests: readonly QuestDef[];
  readonly economy: EconomyConfig;
}
