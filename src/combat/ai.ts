// IA basica de combate (Fase 6, D-030): elige para cada criatura enemiga activa
// el movimiento con mayor dano esperado contra el primer rival activo; si no
// hay ataques utiles, considera movimientos de estado. Con probabilidad 0.2
// elige un movimiento usable al azar para dar variedad.

import type { Project } from '../projects/model';
import { findMove, findSpecies, typeEffectiveness } from '../rpg/creatureLogic';
import {
  activeCombatants,
  battleSlotsFor,
  moveCategoryOf,
  type BattleAction,
  type BattleCombatant,
  type BattleRng,
  type BattleState,
} from './battle';

function abilityBlocksStatus(project: Project, target: BattleCombatant | undefined, status: string): boolean {
  if (!target) return false;
  const species = findSpecies(project, target.speciesId);
  const ability = project.abilities.find((entry) => entry.id === species?.abilityId);
  return ability?.effect.kind === 'status-immunity' && ability.effect.status === status;
}

function expectedDamageScore(
  project: Project,
  actor: BattleCombatant,
  target: BattleCombatant,
  moveId: string,
): number {
  const move = findMove(project, moveId);
  if (!move) return -1;
  const category = moveCategoryOf(move);
  if (category === 'status' || move.power <= 0) return -1;
  const actorSpecies = findSpecies(project, actor.speciesId);
  const targetSpecies = findSpecies(project, target.speciesId);
  const stab = actorSpecies?.typeIds.includes(move.typeId) ? 1.5 : 1;
  const effectiveness = typeEffectiveness(project, move.typeId, targetSpecies?.typeIds ?? []);
  const attack = category === 'physical' ? actor.stats.attack : actor.stats.specialAttack;
  const defense = category === 'physical' ? target.stats.defense : target.stats.specialDefense;
  return move.power * Math.max(0.25, attack / Math.max(1, defense)) * stab * effectiveness;
}

function statusScore(
  project: Project,
  actor: BattleCombatant,
  target: BattleCombatant,
  moveId: string,
): number {
  const move = findMove(project, moveId);
  if (!move?.status) return -1;
  const recipient = move.status.target === 'self' ? actor : target;
  if (recipient.status !== null) return -1;
  if (abilityBlocksStatus(project, recipient, move.status.status)) return -1;
  return target.maxHp * 0.3 * (move.status.chance / 100);
}

/** Elige las acciones del bando enemigo para el turno actual. */
export function chooseEnemyActions(
  project: Project,
  state: BattleState,
  rng: BattleRng = Math.random,
): BattleAction[] {
  const actions: BattleAction[] = [];
  const slots = battleSlotsFor(state.kind);
  const enemies = activeCombatants(state, 'enemy').filter((member) => member.hp > 0).slice(0, slots);
  for (const enemy of enemies) {
    const opponents = activeCombatants(state, 'player').filter((member) => member.hp > 0);
    const target = opponents[0];
    const usable = enemy.moves.filter((slot) => slot.pp > 0 && findMove(project, slot.moveId));
    if (!target || usable.length === 0) {
      actions.push({ kind: 'move', actorId: enemy.id, moveId: 'forcejeo' });
      continue;
    }
    if (rng() < 0.2) {
      const pickIndex = Math.min(usable.length - 1, Math.floor(Math.max(0, Math.min(0.999999, rng())) * usable.length));
      const pick = usable[pickIndex]!;
      actions.push({ kind: 'move', actorId: enemy.id, moveId: pick.moveId, targetId: target.id });
      continue;
    }
    let bestMoveId: string | null = null;
    let bestScore = -1;
    for (const slot of usable) {
      const damageScore = expectedDamageScore(project, enemy, target, slot.moveId);
      const score = damageScore >= 0 ? damageScore : statusScore(project, enemy, target, slot.moveId);
      if (score > bestScore) {
        bestScore = score;
        bestMoveId = slot.moveId;
      }
    }
    actions.push({
      kind: 'move',
      actorId: enemy.id,
      moveId: bestMoveId ?? usable[0]!.moveId,
      targetId: target.id,
    });
  }
  return actions;
}
