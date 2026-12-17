// Crianza pura (Fase 5, D-028): compatibilidad por grupo huevo, huevo con
// especie base y movimientos heredados, y eclosión al caminar ciertos pasos.

import type { CreatureDef, Project } from '../projects/model';
import {
  MAX_KNOWN_MOVES,
  createCreatureInstance,
  findMove,
  findSpecies,
  type CreatureInstance,
  type CreatureMoveSlot,
} from './creatureLogic';

/** Pasos de caminata necesarios por cada ciclo de eclosión. */
export const BREEDING_STEPS_PER_CYCLE = 32;
export const MAX_EGGS = 3;

export interface EggState {
  readonly uid: string;
  readonly speciesId: string;
  readonly stepsRemaining: number;
  readonly inheritedMoveIds: readonly string[];
}

export type BreedingCheck =
  | { readonly ok: true; readonly baby: CreatureDef; readonly sharedGroup: string }
  | { readonly ok: false; readonly error: string };

function normalizeGroup(group: string): string {
  return group.trim().toLowerCase();
}

export function sharedEggGroup(a: CreatureDef, b: CreatureDef): string | null {
  const groupsB = new Set(b.breeding.eggGroups.map(normalizeGroup));
  for (const group of a.breeding.eggGroups) {
    const normalized = normalizeGroup(group);
    if (groupsB.has(normalized)) return group.trim();
  }
  return null;
}

/** Especie base de una línea evolutiva (sin preevoluciones en el proyecto). */
export function baseSpeciesOf(project: Project, speciesId: string): CreatureDef | undefined {
  const species = findSpecies(project, speciesId);
  if (!species) return undefined;
  let current: CreatureDef = species;
  const seen = new Set<string>([current.id]);
  for (let guard = 0; guard < 10; guard += 1) {
    const previous = project.creatures.find(
      (candidate) =>
        !seen.has(candidate.id) && candidate.evolutions.some((evolution) => evolution.toId === current.id),
    );
    if (!previous) break;
    seen.add(previous.id);
    current = previous;
  }
  return current;
}

/** Comprueba si dos criaturas pueden criar y devuelve la cría base. */
export function canBreed(project: Project, parentA: CreatureInstance, parentB: CreatureInstance): BreedingCheck {
  if (parentA.uid === parentB.uid) {
    return { ok: false, error: 'Elige dos criaturas distintas para criar.' };
  }
  const speciesA = findSpecies(project, parentA.speciesId);
  const speciesB = findSpecies(project, parentB.speciesId);
  if (!speciesA || !speciesB) {
    return { ok: false, error: 'Alguna de las criaturas no existe en el proyecto.' };
  }
  const sharedGroup = sharedEggGroup(speciesA, speciesB);
  if (!sharedGroup) {
    return { ok: false, error: `${speciesA.name} y ${speciesB.name} no comparten ningún grupo huevo.` };
  }
  const baby = baseSpeciesOf(project, speciesA.id);
  if (!baby) {
    return { ok: false, error: `No se encontró la especie base de ${speciesA.name}.` };
  }
  return { ok: true, baby, sharedGroup };
}

/**
 * Movimientos que hereda el bebé: los que conocen los padres, existen en el
 * proyecto y el bebé no aprende por nivel (hasta 4, sin duplicados).
 */
export function inheritedMovesFor(
  project: Project,
  baby: CreatureDef,
  parents: readonly CreatureInstance[],
): string[] {
  const learnedByLevel = new Set(baby.learnset.map((entry) => entry.moveId));
  const inherited: string[] = [];
  for (const parent of parents) {
    for (const slot of parent.moves) {
      if (inherited.length >= MAX_KNOWN_MOVES) return inherited;
      if (learnedByLevel.has(slot.moveId) || inherited.includes(slot.moveId)) continue;
      if (!findMove(project, slot.moveId)) continue;
      inherited.push(slot.moveId);
    }
  }
  return inherited;
}

export function createEgg(
  project: Project,
  parentA: CreatureInstance,
  parentB: CreatureInstance,
  uid: string,
): { readonly ok: true; readonly egg: EggState } | { readonly ok: false; readonly error: string } {
  const check = canBreed(project, parentA, parentB);
  if (!check.ok) return check;
  const inheritedMoveIds = inheritedMovesFor(project, check.baby, [parentA, parentB]);
  return {
    ok: true,
    egg: {
      uid,
      speciesId: check.baby.id,
      stepsRemaining: check.baby.breeding.cycles * BREEDING_STEPS_PER_CYCLE,
      inheritedMoveIds,
    },
  };
}

export interface AdvanceEggsResult {
  readonly eggs: readonly EggState[];
  readonly hatched: readonly CreatureInstance[];
}

/** Crea la instancia de una criatura recién eclosionada con sus movimientos heredados. */
export function hatchEgg(project: Project, egg: EggState): CreatureInstance | null {
  const instance = createCreatureInstance(project, egg.speciesId, 1, egg.uid);
  if (!instance) return null;
  const moves: CreatureMoveSlot[] = [...instance.moves];
  for (const moveId of egg.inheritedMoveIds) {
    if (moves.length >= MAX_KNOWN_MOVES) break;
    if (moves.some((slot) => slot.moveId === moveId)) continue;
    const move = findMove(project, moveId);
    if (!move) continue;
    moves.push({ moveId: move.id, pp: move.pp, maxPp: move.pp });
  }
  return { ...instance, moves };
}

/** Avanza los pasos de todos los huevos y devuelve los que eclosionan. */
export function advanceEggs(project: Project, eggs: readonly EggState[], steps: number): AdvanceEggsResult {
  const amount = Number.isFinite(steps) ? Math.max(0, Math.floor(steps)) : 0;
  if (amount === 0 || eggs.length === 0) return { eggs, hatched: [] };
  const remaining: EggState[] = [];
  const hatched: CreatureInstance[] = [];
  for (const egg of eggs) {
    const stepsRemaining = Math.max(0, egg.stepsRemaining - amount);
    if (stepsRemaining > 0) {
      remaining.push(stepsRemaining === egg.stepsRemaining ? egg : { ...egg, stepsRemaining });
      continue;
    }
    const baby = hatchEgg(project, egg);
    if (baby) hatched.push(baby);
    else remaining.push({ ...egg, stepsRemaining: 0 });
  }
  return { eggs: remaining, hatched };
}
