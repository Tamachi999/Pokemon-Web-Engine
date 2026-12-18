// Codec puro del guardado local. Sin DOM ni Phaser: todo se puede probar con Vitest.

import {
  EVENT_VARIABLE_MAX,
  EVENT_VARIABLE_PATTERN,
  MAX_EVENT_VARIABLES,
  RPG_MAX_LEVEL,
  RPG_MAX_MONEY,
  RPG_MIN_LEVEL,
} from '../projects/model';
import { MAX_EGGS, type EggState } from '../rpg/breeding';
import { MAX_KNOWN_MOVES, PARTY_MAX, type CreatureInstance, type CreatureMoveSlot } from '../rpg/creatureLogic';
import { emptyRpgState, type RpgState } from '../rpg/gameState';
import { MAX_ITEM_QUANTITY, type Bag, type BagItem } from '../rpg/inventory';
import type { QuestProgress, QuestState } from '../rpg/quests';
import { isDirection, type Direction } from '../shared/grid';

export const SAVE_FORMAT_VERSION = 3 as const;
const MAX_COMPLETED_EVENTS = 1000;

const MAX_BOX_CREATURES = 600;
const MAX_BAG_ITEMS = 200;
const MAX_QUESTS = 200;
const MAX_OBJECTIVES = 50;
const MAX_VISITED_MAPS = 500;
const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed'] as const;

export interface GameFlags {
  readonly talkedToNpc: boolean;
  readonly readSign: boolean;
  readonly interactions: number;
}

export interface GameSnapshot {
  readonly mapId: string;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly direction: Direction;
  };
  readonly flags: GameFlags;
  readonly rpg: RpgState;
}

export interface GameSave extends GameSnapshot {
  readonly formatVersion: typeof SAVE_FORMAT_VERSION;
  readonly projectId: string;
  readonly savedAt: string;
}

export function createInitialFlags(): GameFlags {
  return { talkedToNpc: false, readSign: false, interactions: 0 };
}

export function createSave(projectId: string, snapshot: GameSnapshot, savedAt: string): GameSave {
  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId,
    mapId: snapshot.mapId,
    player: { ...snapshot.player },
    flags: { ...snapshot.flags },
    rpg: cloneRpgState(snapshot.rpg),
    savedAt,
  };
}

function cloneRpgState(state: RpgState): RpgState {
  return {
    party: state.party.map((creature) => ({ ...creature, stats: { ...creature.stats }, moves: creature.moves.map((move) => ({ ...move })) })),
    box: state.box.map((creature) => ({ ...creature, stats: { ...creature.stats }, moves: creature.moves.map((move) => ({ ...move })) })),
    activeIndex: state.activeIndex,
    bag: { money: state.bag.money, items: state.bag.items.map((item) => ({ ...item })) },
    quests: Object.fromEntries(
      Object.entries(state.quests).map(([id, progress]) => [
        id,
        { objectives: { ...progress.objectives }, completed: progress.completed },
      ]),
    ),
    visitedMapIds: [...state.visitedMapIds],
    eggs: state.eggs.map((egg) => ({ ...egg, inheritedMoveIds: [...egg.inheritedMoveIds] })),
    variables: { ...state.variables },
    completedEvents: [...state.completedEvents],
  };
}

export function serializeSave(save: GameSave): string {
  return JSON.stringify(save);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function parseMoveSlot(value: unknown): CreatureMoveSlot | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.moveId) || value.moveId.length > 80) return null;
  if (!isIntInRange(value.maxPp, 1, 64)) return null;
  if (!isIntInRange(value.pp, 0, value.maxPp)) return null;
  return { moveId: value.moveId, pp: value.pp, maxPp: value.maxPp };
}

function parseCreature(value: unknown): CreatureInstance | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.uid) || value.uid.length > 120) return null;
  if (!isNonEmptyString(value.speciesId) || value.speciesId.length > 80) return null;
  if (value.nickname !== null && (typeof value.nickname !== 'string' || value.nickname.length > 60)) return null;
  if (!isIntInRange(value.level, RPG_MIN_LEVEL, RPG_MAX_LEVEL)) return null;
  if (!isIntInRange(value.experience, 0, 1_000_000_000)) return null;
  if (!isRecord(value.stats)) return null;
  const stats: Record<string, number> = {};
  for (const key of STAT_KEYS) {
    if (!isIntInRange(value.stats[key], 0, 100_000)) return null;
    stats[key] = value.stats[key] as number;
  }
  if (!isIntInRange(value.currentHp, 0, stats.hp as number)) return null;
  if (!Array.isArray(value.moves) || value.moves.length > MAX_KNOWN_MOVES) return null;
  const moves: CreatureMoveSlot[] = [];
  for (const rawMove of value.moves) {
    const move = parseMoveSlot(rawMove);
    if (!move) return null;
    if (moves.some((slot) => slot.moveId === move.moveId)) return null;
    moves.push(move);
  }
  return {
    uid: value.uid,
    speciesId: value.speciesId,
    nickname: value.nickname as string | null,
    level: value.level,
    experience: value.experience,
    currentHp: value.currentHp,
    stats: stats as unknown as CreatureInstance['stats'],
    moves,
  };
}

function parseCreatureList(value: unknown, max: number): CreatureInstance[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const result: CreatureInstance[] = [];
  const uids = new Set<string>();
  for (const raw of value) {
    const creature = parseCreature(raw);
    if (!creature || uids.has(creature.uid)) return null;
    uids.add(creature.uid);
    result.push(creature);
  }
  return result;
}

function parseBagItem(value: unknown): BagItem | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.itemId) || value.itemId.length > 80) return null;
  if (!isIntInRange(value.quantity, 1, MAX_ITEM_QUANTITY)) return null;
  return { itemId: value.itemId, quantity: value.quantity };
}

function parseBag(value: unknown): Bag | null {
  if (!isRecord(value)) return null;
  if (!isIntInRange(value.money, 0, RPG_MAX_MONEY)) return null;
  if (!Array.isArray(value.items) || value.items.length > MAX_BAG_ITEMS) return null;
  const items: BagItem[] = [];
  const seen = new Set<string>();
  for (const raw of value.items) {
    const item = parseBagItem(raw);
    if (!item || seen.has(item.itemId)) return null;
    seen.add(item.itemId);
    items.push(item);
  }
  return { money: value.money, items };
}

function parseQuestProgress(value: unknown): QuestProgress | null {
  if (!isRecord(value) || typeof value.completed !== 'boolean' || !isRecord(value.objectives)) return null;
  const entries = Object.entries(value.objectives);
  if (entries.length > MAX_OBJECTIVES) return null;
  const objectives: Record<string, number> = {};
  for (const [key, raw] of entries) {
    if (key.length === 0 || key.length > 80 || !isIntInRange(raw, 0, 1_000_000)) return null;
    objectives[key] = raw;
  }
  return { objectives, completed: value.completed };
}

function parseQuests(value: unknown): QuestState | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_QUESTS) return null;
  const quests: Record<string, QuestProgress> = {};
  for (const [key, raw] of entries) {
    if (key.length === 0 || key.length > 80) return null;
    const progress = parseQuestProgress(raw);
    if (!progress) return null;
    quests[key] = progress;
  }
  return quests;
}

function parseEgg(value: unknown): EggState | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.uid) || value.uid.length > 120) return null;
  if (!isNonEmptyString(value.speciesId) || value.speciesId.length > 80) return null;
  if (!isIntInRange(value.stepsRemaining, 1, 100_000)) return null;
  if (!Array.isArray(value.inheritedMoveIds) || value.inheritedMoveIds.length > MAX_KNOWN_MOVES) return null;
  const inheritedMoveIds: string[] = [];
  for (const raw of value.inheritedMoveIds) {
    if (!isNonEmptyString(raw) || raw.length > 80 || inheritedMoveIds.includes(raw)) return null;
    inheritedMoveIds.push(raw);
  }
  return { uid: value.uid, speciesId: value.speciesId, stepsRemaining: value.stepsRemaining, inheritedMoveIds };
}

function parseRpgStateV2(value: unknown): RpgState | null {
  if (!isRecord(value)) return null;
  const candidate: Record<string, unknown> = { ...value };
  if (candidate.variables === undefined) candidate.variables = {};
  if (candidate.completedEvents === undefined) candidate.completedEvents = [];
  return parseRpgState(candidate);
}

function parseRpgState(value: unknown): RpgState | null {
  if (!isRecord(value)) return null;
  const party = parseCreatureList(value.party, PARTY_MAX);
  const box = parseCreatureList(value.box, MAX_BOX_CREATURES);
  if (!party || !box) return null;
  const allUids = new Set([...party, ...box].map((creature) => creature.uid));
  if (allUids.size !== party.length + box.length) return null;
  if (!isIntInRange(value.activeIndex, 0, Math.max(0, party.length - 1))) return null;
  const bag = parseBag(value.bag);
  if (!bag) return null;
  const quests = parseQuests(value.quests);
  if (!quests) return null;
  if (!Array.isArray(value.visitedMapIds) || value.visitedMapIds.length > MAX_VISITED_MAPS) return null;
  const visitedMapIds: string[] = [];
  for (const rawMapId of value.visitedMapIds) {
    if (!isNonEmptyString(rawMapId) || rawMapId.length > 80 || visitedMapIds.includes(rawMapId)) return null;
    visitedMapIds.push(rawMapId);
  }
  if (!Array.isArray(value.eggs) || value.eggs.length > MAX_EGGS) return null;
  const eggs: EggState[] = [];
  for (const rawEgg of value.eggs) {
    const egg = parseEgg(rawEgg);
    if (!egg || allUids.has(egg.uid) || eggs.some((item) => item.uid === egg.uid)) return null;
    eggs.push(egg);
  }
  const variables = parseVariables(value.variables);
  if (!variables) return null;
  if (!Array.isArray(value.completedEvents) || value.completedEvents.length > MAX_COMPLETED_EVENTS) return null;
  const completedEvents: string[] = [];
  for (const rawEvent of value.completedEvents) {
    if (!isNonEmptyString(rawEvent) || rawEvent.length > 120 || completedEvents.includes(rawEvent)) return null;
    completedEvents.push(rawEvent);
  }
  return { party, box, activeIndex: value.activeIndex, bag, quests, visitedMapIds, eggs, variables, completedEvents };
}

function parseVariables(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_EVENT_VARIABLES) return null;
  const variables: Record<string, number> = {};
  for (const [name, raw] of entries) {
    if (!EVENT_VARIABLE_PATTERN.test(name)) return null;
    if (!isIntInRange(raw, -EVENT_VARIABLE_MAX, EVENT_VARIABLE_MAX)) return null;
    variables[name] = raw;
  }
  return variables;
}

/**
 * Valida y migra un guardado ya deserializado.
 * v1 (Fase 1) y v2 (Fase 5) se migran a v3; los campos RPG que falten quedan
 * vacios y el motor completa la partida inicial si no hay equipo.
 */
export function migrateSave(value: unknown): GameSave | null {
  if (!isRecord(value)) return null;
  const version = value.formatVersion;
  if (version !== 1 && version !== 2 && version !== SAVE_FORMAT_VERSION) return null;
  if (!isNonEmptyString(value.projectId)) return null;
  if (!isNonEmptyString(value.mapId)) return null;
  if (!isNonEmptyString(value.savedAt) || Number.isNaN(Date.parse(value.savedAt))) return null;
  if (!isRecord(value.player)) return null;
  if (!isNonNegativeFinite(value.player.x) || !isNonNegativeFinite(value.player.y)) return null;
  if (!isDirection(value.player.direction)) return null;
  if (!isRecord(value.flags)) return null;
  if (typeof value.flags.talkedToNpc !== 'boolean') return null;
  if (typeof value.flags.readSign !== 'boolean') return null;
  if (
    typeof value.flags.interactions !== 'number' ||
    !Number.isInteger(value.flags.interactions) ||
    value.flags.interactions < 0
  ) {
    return null;
  }

  let rpg: RpgState;
  if (version === 1) {
    rpg = emptyRpgState();
  } else if (version === 2) {
    const parsed = parseRpgStateV2(value.rpg);
    if (!parsed) return null;
    rpg = parsed;
  } else {
    const parsed = parseRpgState(value.rpg);
    if (!parsed) return null;
    rpg = parsed;
  }

  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId: value.projectId,
    mapId: value.mapId,
    player: {
      x: value.player.x,
      y: value.player.y,
      direction: value.player.direction,
    },
    flags: {
      talkedToNpc: value.flags.talkedToNpc,
      readSign: value.flags.readSign,
      interactions: value.flags.interactions,
    },
    rpg,
    savedAt: value.savedAt,
  };
}

export function parseSave(raw: string): GameSave | null {
  try {
    return migrateSave(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}
