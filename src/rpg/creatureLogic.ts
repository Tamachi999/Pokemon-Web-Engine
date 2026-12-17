// Logica pura de criaturas (Fase 5, D-027): instancias, estadisticas,
// experiencia, niveles, aprendizaje, evolucion, tipos, captura y encuentros.
// Sin DOM ni Phaser: se consume desde el motor y desde el guardado.

import {
  RPG_MAX_LEVEL,
  RPG_MIN_LEVEL,
  type CreatureDef,
  type CreatureStats,
  type GrowthCurve,
  type MapEncounter,
  type MoveDef,
  type Project,
  type ProjectMap,
} from '../projects/model';

export const PARTY_MAX = 6;
export const MAX_KNOWN_MOVES = 4;
/** Probabilidad de encuentro al pisar una casilla de zona de encuentro. */
export const ENCOUNTER_STEP_CHANCE = 0.2;
/** Indice local del tile que actua como zona de encuentro (hierba en el tileset de ejemplo). */
export const ENCOUNTER_TILE_INDEX = 0;

export interface CreatureMoveSlot {
  readonly moveId: string;
  readonly pp: number;
  readonly maxPp: number;
}

export interface CreatureInstance {
  /** Identificador unico dentro de la partida (party + caja). */
  readonly uid: string;
  readonly speciesId: string;
  readonly nickname: string | null;
  readonly level: number;
  /** Experiencia total acumulada. */
  readonly experience: number;
  readonly currentHp: number;
  readonly stats: CreatureStats;
  readonly moves: readonly CreatureMoveSlot[];
}

export interface ExperienceEvent {
  readonly fromLevel: number;
  readonly toLevel: number;
  readonly learnedMoves: readonly string[];
  readonly skippedMoves: readonly string[];
  readonly evolvedFrom: string | null;
  readonly evolvedTo: string | null;
}

export interface GainExperienceResult {
  readonly instance: CreatureInstance;
  readonly event: ExperienceEvent | null;
}

export interface WildEncounter {
  readonly mapId: string;
  readonly speciesId: string;
  readonly level: number;
  readonly roll: number;
}

export interface CaptureResult {
  readonly captured: boolean;
  readonly chance: number;
  readonly roll: number;
}

const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed'] as const;

export function findSpecies(project: Project, speciesId: string): CreatureDef | undefined {
  return project.creatures.find((creature) => creature.id === speciesId);
}

export function findMove(project: Project, moveId: string): MoveDef | undefined {
  return project.moves.find((move) => move.id === moveId);
}

/** Experiencia total necesaria para alcanzar un nivel (nivel 1 = 0). */
export function experienceForLevel(curve: GrowthCurve, level: number): number {
  const clamped = Math.min(RPG_MAX_LEVEL, Math.max(RPG_MIN_LEVEL, Math.floor(level)));
  if (clamped <= 1) return 0;
  const cube = clamped * clamped * clamped;
  if (curve === 'fast') return Math.floor(cube * 0.8);
  if (curve === 'slow') return Math.floor(cube * 1.25);
  return cube;
}

/** Nivel que corresponde a una experiencia total (1..100). */
export function levelForExperience(curve: GrowthCurve, experience: number): number {
  const total = Math.max(0, Math.floor(experience));
  let level = RPG_MIN_LEVEL;
  for (let candidate = RPG_MIN_LEVEL + 1; candidate <= RPG_MAX_LEVEL; candidate += 1) {
    if (experienceForLevel(curve, candidate) <= total) level = candidate;
    else break;
  }
  return level;
}

/** Estadisticas de una criatura para un nivel concreto. */
export function statsForLevel(base: CreatureStats, level: number): CreatureStats {
  const clamped = Math.min(RPG_MAX_LEVEL, Math.max(RPG_MIN_LEVEL, Math.floor(level)));
  const hp = Math.floor(((2 * base.hp + 31) * clamped) / 100) + clamped + 10;
  const other = (value: number): number => Math.floor(((2 * value + 31) * clamped) / 100) + 5;
  return {
    hp,
    attack: other(base.attack),
    defense: other(base.defense),
    specialAttack: other(base.specialAttack),
    specialDefense: other(base.specialDefense),
    speed: other(base.speed),
  };
}

/** Movimientos que conoce una criatura de un nivel segun su aprendizaje (ultimos 4). */
export function movesForLevel(project: Project, species: CreatureDef, level: number): CreatureMoveSlot[] {
  const eligible = species.learnset
    .filter((entry) => entry.level <= level)
    .slice()
    .sort((a, b) => a.level - b.level);
  const pool = eligible.length > 0 ? eligible : species.learnset.slice().sort((a, b) => a.level - b.level).slice(0, 1);
  const seen = new Set<string>();
  const slots: CreatureMoveSlot[] = [];
  for (let index = pool.length - 1; index >= 0 && slots.length < MAX_KNOWN_MOVES; index -= 1) {
    const entry = pool[index];
    if (!entry || seen.has(entry.moveId)) continue;
    const move = findMove(project, entry.moveId);
    if (!move) continue;
    seen.add(entry.moveId);
    slots.unshift({ moveId: move.id, pp: move.pp, maxPp: move.pp });
  }
  return slots;
}

/** Crea una instancia de criatura lista para la partida. */
export function createCreatureInstance(
  project: Project,
  speciesId: string,
  level: number,
  uid: string,
  options: { readonly nickname?: string | null } = {},
): CreatureInstance | null {
  const species = findSpecies(project, speciesId);
  if (!species) return null;
  const clampedLevel = Math.min(RPG_MAX_LEVEL, Math.max(RPG_MIN_LEVEL, Math.floor(level)));
  const stats = statsForLevel(species.baseStats, clampedLevel);
  return {
    uid,
    speciesId: species.id,
    nickname: options.nickname ?? null,
    level: clampedLevel,
    experience: experienceForLevel(species.growthCurve, clampedLevel),
    currentHp: stats.hp,
    stats,
    moves: movesForLevel(project, species, clampedLevel),
  };
}

export function maxHpOf(instance: CreatureInstance): number {
  return instance.stats.hp;
}

export function healInstance(instance: CreatureInstance, amount: number): CreatureInstance {
  if (amount <= 0) return instance;
  const nextHp = Math.min(instance.stats.hp, instance.currentHp + Math.floor(amount));
  return nextHp === instance.currentHp ? instance : { ...instance, currentHp: nextHp };
}

export function damageInstance(instance: CreatureInstance, amount: number): CreatureInstance {
  if (amount <= 0) return instance;
  const nextHp = Math.max(0, instance.currentHp - Math.floor(amount));
  return nextHp === instance.currentHp ? instance : { ...instance, currentHp: nextHp };
}

/** Evoluciona una instancia a la especie indicada (debe estar en sus evoluciones). */
export function evolveInstance(
  project: Project,
  instance: CreatureInstance,
  toId: string,
): { readonly ok: true; readonly instance: CreatureInstance } | { readonly ok: false; readonly error: string } {
  const species = findSpecies(project, instance.speciesId);
  if (!species) return { ok: false, error: 'La especie actual no existe en el proyecto.' };
  if (!species.evolutions.some((evolution) => evolution.toId === toId)) {
    return { ok: false, error: `«${species.name}» no puede evolucionar a «${toId}».` };
  }
  const target = findSpecies(project, toId);
  if (!target) return { ok: false, error: `La criatura «${toId}» no existe en el proyecto.` };
  const nextStats = statsForLevel(target.baseStats, instance.level);
  const hpGain = nextStats.hp - instance.stats.hp;
  return {
    ok: true,
    instance: {
      ...instance,
      speciesId: target.id,
      stats: nextStats,
      currentHp: Math.min(nextStats.hp, instance.currentHp + Math.max(0, hpGain)),
    },
  };
}

function nextEvolutionFor(project: Project, instance: CreatureInstance): string | null {
  const species = findSpecies(project, instance.speciesId);
  if (!species) return null;
  const eligible = species.evolutions
    .filter((evolution) => evolution.level <= instance.level && findSpecies(project, evolution.toId))
    .slice()
    .sort((a, b) => a.level - b.level);
  return eligible[0]?.toId ?? null;
}

/**
 * Suma experiencia a una instancia. Sube de nivel (recalcula estadisticas y
 * PS), aprende movimientos nuevos hasta 4 y evoluciona si alcanza el nivel.
 */
export function gainExperience(project: Project, instance: CreatureInstance, amount: number): GainExperienceResult {
  if (!Number.isFinite(amount) || amount <= 0) return { instance, event: null };
  const species = findSpecies(project, instance.speciesId);
  if (!species) return { instance, event: null };
  const fromLevel = instance.level;
  const experience = instance.experience + Math.floor(amount);
  let current: CreatureInstance = { ...instance, experience };
  const toLevel = Math.min(RPG_MAX_LEVEL, levelForExperience(species.growthCurve, experience));
  const learnedMoves: string[] = [];
  const skippedMoves: string[] = [];

  if (toLevel > fromLevel) {
    const nextStats = statsForLevel(species.baseStats, toLevel);
    const hpGain = nextStats.hp - current.stats.hp;
    current = {
      ...current,
      level: toLevel,
      stats: nextStats,
      currentHp: Math.min(nextStats.hp, current.currentHp + Math.max(0, hpGain)),
    };
    const moves = [...current.moves];
    const entries = species.learnset
      .filter((entry) => entry.level > fromLevel && entry.level <= toLevel)
      .slice()
      .sort((a, b) => a.level - b.level);
    for (const entry of entries) {
      if (moves.some((slot) => slot.moveId === entry.moveId)) continue;
      const move = findMove(project, entry.moveId);
      if (!move) continue;
      if (moves.length < MAX_KNOWN_MOVES) {
        moves.push({ moveId: move.id, pp: move.pp, maxPp: move.pp });
        learnedMoves.push(move.name);
      } else {
        skippedMoves.push(move.name);
      }
    }
    current = { ...current, moves };
  }

  let evolvedFrom: string | null = null;
  let evolvedTo: string | null = null;
  const learnMissingMoves = (speciesDef: CreatureDef): void => {
    const moves = [...current.moves];
    const entries = speciesDef.learnset
      .filter((entry) => entry.level <= current.level)
      .slice()
      .sort((a, b) => a.level - b.level);
    for (const entry of entries) {
      if (moves.some((slot) => slot.moveId === entry.moveId)) continue;
      const move = findMove(project, entry.moveId);
      if (!move) continue;
      if (moves.length < MAX_KNOWN_MOVES) {
        moves.push({ moveId: move.id, pp: move.pp, maxPp: move.pp });
        if (!learnedMoves.includes(move.name)) learnedMoves.push(move.name);
      } else if (!skippedMoves.includes(move.name)) {
        skippedMoves.push(move.name);
      }
    }
    current = { ...current, moves };
  };
  for (let guard = 0; guard < 10; guard += 1) {
    const nextId = nextEvolutionFor(project, current);
    if (!nextId) break;
    const evolved = evolveInstance(project, current, nextId);
    if (!evolved.ok) break;
    if (evolvedFrom === null) evolvedFrom = current.speciesId;
    current = evolved.instance;
    evolvedTo = evolved.instance.speciesId;
    const newSpecies = findSpecies(project, nextId);
    if (newSpecies) learnMissingMoves(newSpecies);
  }

  const event: ExperienceEvent | null =
    toLevel > fromLevel || learnedMoves.length > 0 || skippedMoves.length > 0 || evolvedTo !== null
      ? { fromLevel, toLevel, learnedMoves, skippedMoves, evolvedFrom, evolvedTo }
      : null;
  return { instance: current, event };
}

/** Progreso de experiencia hacia el siguiente nivel (para barras de UI). */
export function experienceProgress(
  project: Project,
  instance: CreatureInstance,
): { readonly current: number; readonly needed: number; readonly ratio: number } {
  const species = findSpecies(project, instance.speciesId);
  if (!species) return { current: 0, needed: 1, ratio: 0 };
  if (instance.level >= RPG_MAX_LEVEL) return { current: 1, needed: 1, ratio: 1 };
  const base = experienceForLevel(species.growthCurve, instance.level);
  const next = experienceForLevel(species.growthCurve, instance.level + 1);
  const span = Math.max(1, next - base);
  const current = Math.max(0, Math.min(span, instance.experience - base));
  return { current, needed: span, ratio: current / span };
}

/** Multiplicador de eficacia de un tipo atacante contra los tipos del defensor. */
export function typeEffectiveness(
  project: Project,
  attackTypeId: string,
  defenderTypeIds: readonly string[],
): number {
  const attackType = project.creatureTypes.find((type) => type.id === attackTypeId);
  if (!attackType) return 1;
  let multiplier = 1;
  for (const defenderId of defenderTypeIds) {
    if (attackType.strongAgainst.includes(defenderId)) multiplier *= 2;
    if (attackType.weakAgainst.includes(defenderId)) multiplier *= 0.5;
  }
  return multiplier;
}

/**
 * Probabilidad de captura (0..1) con la formula propia del estudio:
 * ((3*PSmax - 2*PS) / (3*PSmax)) * tasa * bonus / 255, limitada a 1..95 %.
 */
export function catchChance(
  species: CreatureDef,
  options: { readonly ballBonus?: number; readonly currentHp?: number; readonly maxHp?: number } = {},
): number {
  const maxHp = options.maxHp && options.maxHp > 0 ? options.maxHp : 1;
  const hp = Math.min(maxHp, Math.max(0, options.currentHp ?? maxHp));
  const ballBonus = Math.max(1, options.ballBonus ?? 1);
  const raw = (((3 * maxHp - 2 * hp) / (3 * maxHp)) * species.catchRate * ballBonus) / 255;
  return Math.min(0.95, Math.max(0.01, raw));
}

/** Resuelve un intento de captura con una tirada [0,1). */
export function tryCapture(
  project: Project,
  speciesId: string,
  options: { readonly ballBonus?: number; readonly currentHp?: number; readonly maxHp?: number; readonly roll: number },
): CaptureResult {
  const species = findSpecies(project, speciesId);
  if (!species) return { captured: false, chance: 0, roll: options.roll };
  const chance = catchChance(species, options);
  return { captured: options.roll >= 0 && options.roll < chance, chance, roll: options.roll };
}

/** Elige un encuentro ponderado del mapa con tiradas [0,1). */
export function rollEncounter(
  project: Project,
  map: ProjectMap,
  rollSpecies: number,
  rollLevel: number,
): WildEncounter | null {
  const encounters = (map.encounters ?? []).filter((entry) => findSpecies(project, entry.speciesId));
  if (encounters.length === 0) return null;
  const total = encounters.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(total > 0)) return null;
  const pick = Math.min(0.999999999, Math.max(0, rollSpecies)) * total;
  let cursor = 0;
  let chosen: MapEncounter = encounters[0]!;
  for (const entry of encounters) {
    cursor += entry.weight;
    if (pick < cursor) {
      chosen = entry;
      break;
    }
  }
  const span = Math.max(1, chosen.maxLevel - chosen.minLevel + 1);
  const offset = Math.min(span - 1, Math.max(0, Math.floor(rollLevel * span)));
  return {
    mapId: map.id,
    speciesId: chosen.speciesId,
    level: Math.min(RPG_MAX_LEVEL, Math.max(RPG_MIN_LEVEL, chosen.minLevel + offset)),
    roll: rollSpecies,
  };
}

/** True si la casilla es zona de encuentro (tile 0 en alguna capa). */
export function isEncounterTile(map: ProjectMap, tileX: number, tileY: number): boolean {
  if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) return false;
  return map.layers.some((layer) => layer.data[tileY]?.[tileX] === ENCOUNTER_TILE_INDEX);
}

export { STAT_KEYS };
