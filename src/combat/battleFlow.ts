// Flujo de combate sobre el estado RPG (Fase 6, D-030): inicia combates
// salvajes o de entrenador, valida y ejecuta acciones del jugador, consume
// objetos, sincroniza PS/PP con el equipo y reparte experiencia/dinero.

import type { BattleDef, Project } from '../projects/model';
import {
  PARTY_MAX,
  createCreatureInstance,
  findSpecies,
  gainExperience,
  type ExperienceEvent,
  type WildEncounter,
} from '../rpg/creatureLogic';
import {
  addMoney,
  itemCount,
  removeItem,
  type Bag,
} from '../rpg/inventory';
import { nextCreatureUid, recordQuestEvent, type RpgState } from '../rpg/gameState';
import {
  activeCombatants,
  allCombatants,
  createBattle,
  findCombatant,
  resolveTurn,
  type BattleAction,
  type BattleRng,
  type BattleState,
  type CreateBattleOptions,
} from './battle';
import { chooseEnemyActions } from './ai';

export type PlayerBattleCommand =
  | { readonly kind: 'move'; readonly actorId: string; readonly moveId: string; readonly targetId?: string }
  | { readonly kind: 'switch'; readonly actorId: string; readonly targetId: string }
  | { readonly kind: 'item'; readonly actorId: string; readonly itemId: string; readonly targetId?: string }
  | { readonly kind: 'capture'; readonly actorId: string; readonly itemId: string; readonly targetId?: string }
  | { readonly kind: 'flee'; readonly actorId: string };

export interface BattleStartOutcome {
  readonly ok: boolean;
  readonly battle: BattleState | null;
  readonly error?: string;
}

export interface BattleTurnOutcome {
  readonly ok: boolean;
  readonly battle: BattleState | null;
  readonly rpg: RpgState;
  readonly messages: readonly string[];
  readonly error?: string;
  /** True cuando el combate se resolvió por completo (victoria, derrota, captura o huida). */
  readonly ended: boolean;
}

function playerActiveIndices(state: RpgState): number[] {
  const primary = state.activeIndex >= 0 && state.activeIndex < state.party.length ? state.activeIndex : 0;
  const result = [primary];
  for (let index = 0; index < state.party.length; index += 1) {
    if (!result.includes(index)) result.push(index);
  }
  return result;
}

function createBattleFromState(
  project: Project,
  rpgState: RpgState,
  options: Omit<CreateBattleOptions, 'playerParty' | 'playerActiveIndices'>,
): BattleStartOutcome {
  if (!rpgState.party.some((member) => member.currentHp > 0)) {
    return { ok: false, battle: null, error: 'No tienes criaturas sanas para combatir.' };
  }
  const battle = createBattle(project, {
    ...options,
    playerParty: rpgState.party,
    playerActiveIndices: playerActiveIndices(rpgState),
  });
  if (!battle) return { ok: false, battle: null, error: 'No se pudo iniciar el combate.' };
  return { ok: true, battle };
}

/** Inicia un combate contra una criatura salvaje. */
export function startWildBattle(project: Project, rpgState: RpgState, wild: WildEncounter): BattleStartOutcome {
  const species = findSpecies(project, wild.speciesId);
  if (!species) return { ok: false, battle: null, error: 'La criatura salvaje no existe en el proyecto.' };
  return createBattleFromState(project, rpgState, {
    kind: 'wild',
    wild,
    enemies: [{ speciesId: wild.speciesId, level: wild.level }],
    enemyName: `${species.name} salvaje`,
    intro: `¡Aparece un ${species.name} salvaje (Nv. ${wild.level})!`,
  });
}

/** Inicia un combate de entrenador definido en el proyecto. */
export function startTrainerBattle(
  project: Project,
  rpgState: RpgState,
  battleDef: BattleDef,
): BattleStartOutcome {
  return createBattleFromState(project, rpgState, {
    battleDefId: battleDef.id,
    kind: battleDef.kind,
    enemyName: battleDef.name,
    enemies: battleDef.enemies,
    rewardMoney: battleDef.rewardMoney,
    intro: battleDef.intro,
    victoryText: battleDef.victoryText,
    defeatText: battleDef.defeatText,
  });
}

/** Copia PS y PP del estado de combate al equipo de la partida. */
export function syncPartyFromBattle(rpgState: RpgState, battle: BattleState): RpgState {
  const playerMembers = battle.teams.player.members;
  let changed = false;
  const party = rpgState.party.map((member, index) => {
    const combatant = playerMembers.find((entry) => entry.partyIndex === index);
    if (!combatant) return member;
    const moves = member.moves.map((slot) => {
      const battleSlot = combatant.moves.find((entry) => entry.moveId === slot.moveId);
      if (!battleSlot || battleSlot.pp === slot.pp) return slot;
      return { ...slot, pp: battleSlot.pp };
    });
    const hp = Math.min(member.stats.hp, Math.max(0, combatant.hp));
    const movesChanged = moves.some((slot, moveIndex) => slot !== member.moves[moveIndex]);
    if (hp === member.currentHp && !movesChanged) return member;
    changed = true;
    return { ...member, currentHp: hp, moves };
  });
  return changed ? { ...rpgState, party } : rpgState;
}

/** Restaura PS y PP de todo el equipo (tras una derrota no se queda bloqueada la partida). */
export function restoreParty(project: Project, rpgState: RpgState): RpgState {
  let changed = false;
  const party = rpgState.party.map((member) => {
    const moves = member.moves.map((slot) => {
      const move = project.moves.find((entry) => entry.id === slot.moveId);
      const maxPp = move?.pp ?? slot.maxPp;
      return slot.pp === maxPp && slot.maxPp === maxPp ? slot : { ...slot, pp: maxPp, maxPp };
    });
    if (member.currentHp === member.stats.hp && !moves.some((slot, i) => slot !== member.moves[i])) {
      return member;
    }
    changed = true;
    return { ...member, currentHp: member.stats.hp, moves };
  });
  return changed ? { ...rpgState, party } : rpgState;
}

function experienceMessages(project: Project, event: ExperienceEvent | null): string[] {
  if (!event) return [];
  const messages: string[] = [];
  for (let level = event.fromLevel + 1; level <= event.toLevel; level += 1) {
    messages.push(`¡Subió al nivel ${level}!`);
  }
  for (const move of event.learnedMoves) messages.push(`Aprendió ${move}.`);
  for (const move of event.skippedMoves) messages.push(`No pudo aprender ${move} (ya conoce 4 movimientos).`);
  if (event.evolvedFrom && event.evolvedTo) {
    const from = findSpecies(project, event.evolvedFrom)?.name ?? event.evolvedFrom;
    const to = findSpecies(project, event.evolvedTo)?.name ?? event.evolvedTo;
    messages.push(`¡${from} evolucionó a ${to}!`);
  }
  return messages;
}

/**
 * Cierra un combate finalizado: sincroniza el equipo, reparte experiencia a
 * los supervivientes activos, dinero de entrenador, criatura capturada,
 * misiones y recupera el equipo si el jugador pierde.
 */
export function finishBattle(
  project: Project,
  rpgState: RpgState,
  battle: BattleState,
): { readonly rpg: RpgState; readonly messages: readonly string[] } {
  let rpg = syncPartyFromBattle(rpgState, battle);
  const messages: string[] = [];

  if (battle.winner === 'player') {
    messages.push(battle.victoryText);
    if (battle.rewardMoney > 0) {
      rpg = { ...rpg, bag: addMoney(rpg.bag, battle.rewardMoney) };
      messages.push(`Recibiste ${battle.rewardMoney} ${project.economy.currencyName}.`);
    }
    if (battle.captured && battle.capturedSpeciesId) {
      const species = findSpecies(project, battle.capturedSpeciesId);
      const level = battle.capturedLevel ?? 1;
      if (species) {
        const instance = createCapturedInstance(project, species.id, level, rpg);
        if (instance) {
          if (rpg.party.length < PARTY_MAX) {
            rpg = { ...rpg, party: [...rpg.party, instance] };
            messages.push(`¡${species.name} (Nv. ${instance.level}) se unió al equipo!`);
          } else {
            rpg = { ...rpg, box: [...rpg.box, instance] };
            messages.push(`¡${species.name} (Nv. ${instance.level}) fue enviada a la caja!`);
          }
          const quest = recordQuestEvent(project, rpg, { kind: 'capture', speciesId: species.id });
          rpg = quest.state;
          messages.push(...quest.messages);
        }
      }
    }
    // Experiencia para los supervivientes activos.
    const survivors = activeCombatants(battle, 'player').filter((member) => member.hp > 0);
    const totalExperience = battle.teams.enemy.members.reduce((sum, enemy) => {
      const species = findSpecies(project, enemy.speciesId);
      return sum + Math.floor(((species?.baseExperience ?? 40) * enemy.level) / 5);
    }, 0);
    if (survivors.length > 0 && totalExperience > 0) {
      const perSurvivor = Math.max(1, Math.floor(totalExperience / survivors.length));
      for (const survivor of survivors) {
        const index = rpg.party.findIndex((member) => member.uid === survivor.id.replace(/^p:/, ''));
        if (index < 0) continue;
        const target = rpg.party[index];
        if (!target) continue;
        const gained = gainExperience(project, target, perSurvivor);
        if (gained.instance === target) continue;
        const nextParty = rpg.party.map((member, i) => (i === index ? gained.instance : member));
        rpg = { ...rpg, party: nextParty };
        messages.push(`${survivor.nickname ?? findSpecies(project, survivor.speciesId)?.name ?? 'La criatura'} gana ${perSurvivor} de experiencia.`);
        messages.push(...experienceMessages(project, gained.event));
      }
    }
    return { rpg, messages };
  }

  if (battle.winner === 'enemy') {
    messages.push(battle.defeatText);
    rpg = restoreParty(project, rpg);
    messages.push('Tu equipo se recuperó por completo para seguir explorando.');
    return { rpg, messages };
  }
  // Huida: sin recompensa ni penalizacion.
  return { rpg, messages };
}

function createCapturedInstance(
  project: Project,
  speciesId: string,
  level: number,
  rpg: RpgState,
): RpgState['party'][number] | null {
  return createCreatureInstance(project, speciesId, level, nextCreatureUid(rpg));
}

function isHealingItem(project: Project, itemId: string): { ok: boolean; healAmount: number; name: string; error?: string } {
  const item = project.items.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, healAmount: 0, name: '', error: 'El objeto no existe en el proyecto.' };
  if (item.category !== 'healing' || item.effect.kind !== 'heal') {
    return { ok: false, healAmount: 0, name: item.name, error: `«${item.name}» no sirve para curar en combate.` };
  }
  return { ok: true, healAmount: item.effect.amount, name: item.name };
}

function isCaptureItem(project: Project, itemId: string): { ok: boolean; ballBonus: number; name: string; error?: string } {
  const item = project.items.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, ballBonus: 1, name: '', error: 'El objeto no existe en el proyecto.' };
  if (item.category !== 'capture' || item.effect.kind !== 'capture') {
    return { ok: false, ballBonus: 1, name: item.name, error: `«${item.name}» no sirve para capturar.` };
  }
  return { ok: true, ballBonus: item.effect.bonus, name: item.name };
}

/** Ejecuta un turno de combate con las ordenes del jugador (una por activo). */
export function performBattleTurn(
  project: Project,
  rpgState: RpgState,
  battle: BattleState,
  commands: readonly PlayerBattleCommand[],
  rng: BattleRng = Math.random,
): BattleTurnOutcome {
  if (battle.finished) {
    return { ok: false, battle, rpg: rpgState, messages: [], error: 'El combate ya terminó.', ended: true };
  }
  const errors: string[] = [];
  let bag: Bag = rpgState.bag;
  const battleActions: BattleAction[] = [];
  const playerSlots = battle.active.player
    .map((id) => findCombatant(battle, id))
    .filter((member): member is NonNullable<typeof member> => member !== undefined && member.hp > 0);
  if (playerSlots.length === 0) {
    return { ok: false, battle, rpg: rpgState, messages: [], error: 'No hay criaturas sanas en el campo.', ended: false };
  }

  const seenActors = new Set<string>();
  for (const command of commands) {
    const actor = findCombatant(battle, command.actorId);
    if (!actor || actor.side !== 'player' || !battle.active.player.includes(actor.id) || actor.hp <= 0) {
      errors.push('La criatura seleccionada no está activa en el combate.');
      continue;
    }
    if (seenActors.has(command.actorId)) continue;
    seenActors.add(command.actorId);

    if (command.kind === 'move') {
      battleActions.push({ kind: 'move', actorId: command.actorId, moveId: command.moveId, ...(command.targetId ? { targetId: command.targetId } : {}) });
      continue;
    }
    if (command.kind === 'switch') {
      const target = battle.teams.player.members.find((member) => member.id === command.targetId);
      if (!target || target.hp <= 0) {
        errors.push('La criatura elegida para cambiar no puede combatir.');
        continue;
      }
      if (battle.active.player.includes(target.id)) {
        errors.push('Esa criatura ya está en el campo.');
        continue;
      }
      battleActions.push({ kind: 'switch', actorId: command.actorId, targetId: command.targetId });
      continue;
    }
    if (command.kind === 'flee') {
      if (!battle.escapeAllowed) {
        errors.push('No puedes huir de un combate de entrenador.');
        continue;
      }
      battleActions.push({ kind: 'flee', actorId: command.actorId, roll: rng() });
      continue;
    }
    if (command.kind === 'capture') {
      if (!battle.captureAllowed) {
        errors.push('No puedes capturar la criatura de otro entrenador.');
        continue;
      }
      const info = isCaptureItem(project, command.itemId);
      if (!info.ok) {
        errors.push(info.error ?? 'No se puede usar ese objeto.');
        continue;
      }
      if (itemCount(bag, command.itemId) <= 0) {
        errors.push(`No te quedan «${info.name}».`);
        continue;
      }
      const removed = removeItem(bag, command.itemId, 1);
      if (!removed.ok) {
        errors.push(removed.error);
        continue;
      }
      bag = removed.bag;
      battleActions.push({
        kind: 'capture',
        actorId: command.actorId,
        itemId: command.itemId,
        itemName: info.name,
        ballBonus: info.ballBonus,
        ...(command.targetId ? { targetId: command.targetId } : {}),
        roll: rng(),
      });
      continue;
    }
    if (command.kind === 'item') {
      const info = isHealingItem(project, command.itemId);
      if (!info.ok) {
        errors.push(info.error ?? 'No se puede usar ese objeto.');
        continue;
      }
      if (itemCount(bag, command.itemId) <= 0) {
        errors.push(`No te quedan «${info.name}».`);
        continue;
      }
      // Solo se consume si hay alguien herido en el equipo propio.
      const target = command.targetId
        ? battle.teams.player.members.find((member) => member.id === command.targetId)
        : playerSlots.find((member) => member.hp < member.maxHp);
      if (!target || target.hp <= 0 || target.hp >= target.maxHp) {
        errors.push('Ninguna criatura activa necesita curación.');
        continue;
      }
      const removed = removeItem(bag, command.itemId, 1);
      if (!removed.ok) {
        errors.push(removed.error);
        continue;
      }
      bag = removed.bag;
      battleActions.push({
        kind: 'item',
        actorId: command.actorId,
        itemId: command.itemId,
        itemName: info.name,
        healAmount: info.healAmount,
        targetId: target.id,
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, battle, rpg: rpgState, messages: [], error: errors.join(' '), ended: false };
  }

  // Cada activo sano sin orden usa su primer movimiento disponible.
  for (const slot of playerSlots) {
    if (seenActors.has(slot.id)) continue;
    const move = slot.moves.find((entry) => entry.pp > 0) ?? slot.moves[0];
    battleActions.push({
      kind: 'move',
      actorId: slot.id,
      moveId: move?.moveId ?? 'forcejeo',
      ...(battle.active.enemy[0] ? { targetId: battle.active.enemy[0] } : {}),
    });
  }

  const rpgWithBag = bag === rpgState.bag ? rpgState : { ...rpgState, bag };
  const enemyActions = chooseEnemyActions(project, battle, rng);
  const result = resolveTurn(project, battle, [...battleActions, ...enemyActions], rng);
  let nextRpg = syncPartyFromBattle(rpgWithBag, result.state);
  const messages = [...result.messages];
  if (result.state.finished) {
    const finished = finishBattle(project, nextRpg, result.state);
    nextRpg = finished.rpg;
    messages.push(...finished.messages);
    return { ok: true, battle: result.state, rpg: nextRpg, messages, ended: true };
  }
  return { ok: true, battle: result.state, rpg: nextRpg, messages, ended: false };
}

/** Texto de ayuda para la UI: PS y estado de los activos. */
export function summarizeBattle(project: Project, battle: BattleState): string[] {
  return allCombatants(battle).map((member) => {
    const species = findSpecies(project, member.speciesId);
    const name = member.nickname ?? species?.name ?? member.speciesId;
    return `${name} Nv. ${member.level} PS ${member.hp}/${member.maxHp}${member.status ? ` (${member.status})` : ''}`;
  });
}
