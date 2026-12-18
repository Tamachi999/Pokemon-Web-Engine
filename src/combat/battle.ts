// Motor de combate puro (Fase 6, D-030): sin DOM, sin Phaser y con RNG
// inyectable. Soporta combates individuales, dobles y por equipos, estados,
// habilidades, objetos de curacion, captura y huida.

import type {
  AbilityDef,
  BattleStatus,
  CreatureStats,
  MoveCategory,
  MoveDef,
  MoveStatusEffect,
  Project,
  TypeDef,
} from '../projects/model';
import {
  PARTY_MAX,
  catchChance,
  findMove,
  findSpecies,
  typeEffectiveness,
  type CreatureInstance,
  type CreatureMoveSlot,
  type WildEncounter,
} from '../rpg/creatureLogic';

export type BattleSide = 'player' | 'enemy';
export type BattleKind = 'wild' | 'single' | 'double';

export interface BattleCombatant {
  readonly id: string;
  readonly side: BattleSide;
  /** Indice dentro del equipo original (party para el jugador, enemies para el rival). */
  readonly partyIndex: number;
  readonly speciesId: string;
  readonly nickname: string | null;
  readonly level: number;
  readonly maxHp: number;
  readonly hp: number;
  readonly stats: CreatureStats;
  readonly moves: readonly CreatureMoveSlot[];
  readonly status: BattleStatus | null;
  readonly sleepTurns: number;
}

export interface BattleTeam {
  readonly side: BattleSide;
  readonly name: string;
  readonly members: readonly BattleCombatant[];
}

export interface BattleState {
  readonly battleDefId: string | null;
  readonly kind: BattleKind;
  readonly enemyName: string;
  readonly wild: WildEncounter | null;
  readonly teams: {
    readonly player: BattleTeam;
    readonly enemy: BattleTeam;
  };
  readonly active: {
    readonly player: readonly string[];
    readonly enemy: readonly string[];
  };
  readonly turn: number;
  readonly finished: boolean;
  readonly winner: BattleSide | null;
  readonly captured: boolean;
  readonly capturedSpeciesId: string | null;
  readonly capturedLevel: number | null;
  readonly escapeAllowed: boolean;
  readonly captureAllowed: boolean;
  readonly rewardMoney: number;
  readonly intro: string;
  readonly victoryText: string;
  readonly defeatText: string;
}

export interface BattleEnemySpec {
  readonly speciesId: string;
  readonly level: number;
}

export interface CreateBattleOptions {
  readonly battleDefId?: string | null;
  readonly kind: BattleKind;
  readonly enemyName?: string;
  readonly enemies: readonly BattleEnemySpec[];
  readonly playerParty: readonly CreatureInstance[];
  readonly playerActiveIndices?: readonly number[];
  readonly wild?: WildEncounter;
  readonly rewardMoney?: number;
  readonly intro?: string;
  readonly victoryText?: string;
  readonly defeatText?: string;
}

export type BattleAction =
  | { readonly kind: 'move'; readonly actorId: string; readonly moveId: string; readonly targetId?: string }
  | { readonly kind: 'switch'; readonly actorId: string; readonly targetId: string }
  | {
      readonly kind: 'capture';
      readonly actorId: string;
      readonly itemId: string;
      readonly itemName: string;
      readonly ballBonus: number;
      readonly targetId?: string;
      readonly roll: number;
    }
  | {
      readonly kind: 'item';
      readonly actorId: string;
      readonly itemId: string;
      readonly itemName: string;
      readonly healAmount: number;
      readonly targetId?: string;
    }
  | { readonly kind: 'flee'; readonly actorId: string; readonly roll: number };

export type BattleEvent =
  | { readonly kind: 'damage'; readonly targetId: string; readonly amount: number }
  | { readonly kind: 'fainted'; readonly targetId: string; readonly side: BattleSide; readonly name: string }
  | { readonly kind: 'status'; readonly targetId: string; readonly status: BattleStatus }
  | { readonly kind: 'switched'; readonly actorId: string; readonly targetId: string }
  | { readonly kind: 'captured'; readonly speciesId: string; readonly level: number }
  | { readonly kind: 'fled' };

export interface BattleTurnResult {
  readonly state: BattleState;
  readonly messages: readonly string[];
  readonly events: readonly BattleEvent[];
}

export type BattleRng = () => number;

const STRUGGLE_MOVE: MoveDef = {
  id: 'forcejeo',
  name: 'Forcejeo',
  typeId: 'normal',
  power: 30,
  accuracy: 100,
  pp: 1,
  description: 'Ataque de emergencia cuando no quedan PP.',
  category: 'physical',
};

const CRIT_CHANCE = 1 / 16;
const CRIT_MULTIPLIER = 1.5;
const STAB_MULTIPLIER = 1.5;
const PARALYSIS_SKIP_CHANCE = 0.25;
const PARALYSIS_SPEED_FACTOR = 0.5;
const BURN_DAMAGE_DIVISOR = 16;
const POISON_DAMAGE_DIVISOR = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function battleSlotsFor(kind: BattleKind): number {
  return kind === 'double' ? 2 : 1;
}

export function moveCategoryOf(move: MoveDef): MoveCategory {
  return move.category ?? (move.power === 0 ? 'status' : 'physical');
}

export function findAbility(project: Project, abilityId: string | undefined): AbilityDef | undefined {
  if (!abilityId) return undefined;
  return project.abilities.find((ability) => ability.id === abilityId);
}

export function combatantDisplayName(project: Project, combatant: BattleCombatant): string {
  return combatant.nickname ?? findSpecies(project, combatant.speciesId)?.name ?? combatant.speciesId;
}

export function allCombatants(state: BattleState): readonly BattleCombatant[] {
  return [...state.teams.player.members, ...state.teams.enemy.members];
}

export function findCombatant(state: BattleState, id: string): BattleCombatant | undefined {
  return allCombatants(state).find((combatant) => combatant.id === id);
}

export function activeCombatants(state: BattleState, side: BattleSide): readonly BattleCombatant[] {
  const ids = state.active[side];
  const members = state.teams[side].members;
  const result: BattleCombatant[] = [];
  for (const id of ids) {
    const member = members.find((candidate) => candidate.id === id);
    if (member) result.push(member);
  }
  return result;
}

function playerCombatantsFromParty(project: Project, party: readonly CreatureInstance[]): BattleCombatant[] {
  const result: BattleCombatant[] = [];
  party.slice(0, PARTY_MAX).forEach((member, index) => {
    const species = findSpecies(project, member.speciesId);
    if (!species) return;
    result.push({
      id: `p:${member.uid}`,
      side: 'player',
      partyIndex: index,
      speciesId: member.speciesId,
      nickname: member.nickname,
      level: member.level,
      maxHp: member.stats.hp,
      hp: clamp(member.currentHp, 0, member.stats.hp),
      stats: { ...member.stats },
      moves: member.moves.map((slot) => ({ ...slot })),
      status: null,
      sleepTurns: 0,
    });
  });
  return result;
}

function enemyCombatantsFromSpecs(project: Project, enemies: readonly BattleEnemySpec[]): BattleCombatant[] {
  const result: BattleCombatant[] = [];
  enemies.slice(0, PARTY_MAX).forEach((enemy, index) => {
    const species = findSpecies(project, enemy.speciesId);
    if (!species) return;
    const level = clamp(Math.floor(enemy.level), 1, 100);
    const template = createEnemyTemplate(project, species.baseStats, species.learnset, level);
    result.push({
      id: `e:${index}`,
      side: 'enemy',
      partyIndex: index,
      speciesId: species.id,
      nickname: null,
      level,
      maxHp: template.stats.hp,
      hp: template.stats.hp,
      stats: template.stats,
      moves: template.moves,
      status: null,
      sleepTurns: 0,
    });
  });
  return result;
}

function createEnemyTemplate(
  project: Project,
  baseStats: CreatureStats,
  learnset: readonly { readonly level: number; readonly moveId: string }[],
  level: number,
): { readonly stats: CreatureStats; readonly moves: CreatureMoveSlot[] } {
  const hp = Math.floor(((2 * baseStats.hp + 31) * level) / 100) + level + 10;
  const other = (value: number): number => Math.floor(((2 * value + 31) * level) / 100) + 5;
  const stats: CreatureStats = {
    hp,
    attack: other(baseStats.attack),
    defense: other(baseStats.defense),
    specialAttack: other(baseStats.specialAttack),
    specialDefense: other(baseStats.specialDefense),
    speed: other(baseStats.speed),
  };
  const eligible = learnset
    .filter((entry) => entry.level <= level)
    .slice()
    .sort((a, b) => a.level - b.level);
  const pool = eligible.length > 0 ? eligible : learnset.slice().sort((a, b) => a.level - b.level).slice(0, 1);
  const seen = new Set<string>();
  const moves: CreatureMoveSlot[] = [];
  for (let index = pool.length - 1; index >= 0 && moves.length < 4; index -= 1) {
    const entry = pool[index];
    if (!entry || seen.has(entry.moveId)) continue;
    const move = findMove(project, entry.moveId);
    if (!move) continue;
    seen.add(entry.moveId);
    moves.unshift({ moveId: move.id, pp: move.pp, maxPp: move.pp });
  }
  return { stats, moves };
}

/** Crea un estado de combate nuevo. Devuelve null si faltan datos o no hay criaturas sanas. */
export function createBattle(project: Project, options: CreateBattleOptions): BattleState | null {
  const enemies = options.enemies.slice(0, PARTY_MAX);
  if (enemies.length === 0) return null;
  const playerMembers = playerCombatantsFromParty(project, options.playerParty);
  if (playerMembers.length === 0) return null;
  const enemyMembers = enemyCombatantsFromSpecs(project, enemies);
  if (enemyMembers.length === 0) return null;
  const slots = battleSlotsFor(options.kind);
  // El equipo enemigo de un combate doble necesita al menos 2 miembros.
  if (options.kind === 'double' && enemyMembers.length < 2) return null;

  const pickActive = (
    members: readonly BattleCombatant[],
    preferredIndices?: readonly number[],
  ): string[] => {
    const active: string[] = [];
    const alive = members.filter((member) => member.hp > 0);
    if (preferredIndices) {
      for (const index of preferredIndices) {
        const candidate = members[index];
        if (candidate && candidate.hp > 0 && !active.includes(candidate.id)) active.push(candidate.id);
        if (active.length >= slots) break;
      }
    }
    for (const member of alive) {
      if (active.length >= slots) break;
      if (!active.includes(member.id)) active.push(member.id);
    }
    return active;
  };

  const playerActive = pickActive(playerMembers, options.playerActiveIndices);
  const enemyActive = pickActive(enemyMembers);
  if (playerActive.length === 0) return null;
  if (enemyActive.length === 0) return null;

  const enemyName =
    options.enemyName ??
    (options.kind === 'wild' && enemyMembers[0]
      ? findSpecies(project, enemyMembers[0].speciesId)?.name ?? 'Criatura salvaje'
      : 'Rival');
  const wild = options.wild ?? null;
  const defaultVictory =
    options.kind === 'wild'
      ? wild
        ? `¡Has derrotado a ${findSpecies(project, wild.speciesId)?.name ?? 'la criatura salvaje'}!`
        : '¡Has ganado el combate!'
      : '¡Has ganado el combate!';
  return {
    battleDefId: options.battleDefId ?? null,
    kind: options.kind,
    enemyName,
    wild,
    teams: {
      player: { side: 'player', name: 'Tu equipo', members: playerMembers },
      enemy: { side: 'enemy', name: enemyName, members: enemyMembers },
    },
    active: { player: playerActive, enemy: enemyActive },
    turn: 0,
    finished: false,
    winner: null,
    captured: false,
    capturedSpeciesId: null,
    capturedLevel: null,
    escapeAllowed: options.kind === 'wild',
    captureAllowed: options.kind === 'wild',
    rewardMoney: Math.max(0, Math.floor(options.rewardMoney ?? 0)),
    intro: options.intro ?? '',
    victoryText: options.victoryText ?? defaultVictory,
    defeatText: options.defeatText ?? 'Tu equipo se ha debilitado.',
  };
}

function replaceMember(state: BattleState, updated: BattleCombatant): BattleState {
  const team = state.teams[updated.side];
  return {
    ...state,
    teams: {
      ...state.teams,
      [updated.side]: {
        ...team,
        members: team.members.map((member) => (member.id === updated.id ? updated : member)),
      },
    },
  };
}

function replaceActive(state: BattleState, side: BattleSide, ids: readonly string[]): BattleState {
  return { ...state, active: { ...state.active, [side]: ids } };
}

function effectiveSpeed(combatant: BattleCombatant): number {
  const base = combatant.stats.speed;
  return combatant.status === 'paralysis' ? Math.max(1, Math.floor(base * PARALYSIS_SPEED_FACTOR)) : base;
}

function abilityOf(project: Project, combatant: BattleCombatant): AbilityDef | undefined {
  const species = findSpecies(project, combatant.speciesId);
  return findAbility(project, species?.abilityId);
}

function statusName(status: BattleStatus): string {
  switch (status) {
    case 'burn':
      return 'quemadura';
    case 'poison':
      return 'veneno';
    case 'paralysis':
      return 'parálisis';
    case 'sleep':
      return 'sueño';
  }
}

function typeMultiplier(project: Project, attackTypeId: string, defender: BattleCombatant): number {
  const defenderSpecies = findSpecies(project, defender.speciesId);
  return typeEffectiveness(project, attackTypeId, defenderSpecies?.typeIds ?? []);
}

function attackerAbilityMultiplier(
  project: Project,
  attacker: BattleCombatant,
  move: MoveDef,
  category: MoveCategory,
): number {
  const ability = abilityOf(project, attacker);
  if (!ability) return 1;
  if (ability.effect.kind === 'type-boost' && move.typeId === ability.effect.typeId) {
    return ability.effect.percent / 100;
  }
  if (ability.effect.kind === 'pinch-boost' && attacker.hp * 3 <= attacker.maxHp) {
    const matches =
      (ability.effect.stat === 'attack' && category === 'physical') ||
      (ability.effect.stat === 'specialAttack' && category === 'special');
    if (matches) return ability.effect.percent / 100;
  }
  return 1;
}

function computeDamage(
  project: Project,
  attacker: BattleCombatant,
  defender: BattleCombatant,
  move: MoveDef,
  category: MoveCategory,
  rng: BattleRng,
): { readonly damage: number; readonly effectiveness: number; readonly critical: boolean } {
  const attackStat =
    category === 'physical' ? attacker.stats.attack : attacker.stats.specialAttack;
  const defenseStat =
    category === 'physical' ? defender.stats.defense : defender.stats.specialDefense;
  const burnedAttack =
    category === 'physical' && attacker.status === 'burn'
      ? Math.max(1, Math.floor(attackStat * 0.5))
      : attackStat;
  const base =
    Math.floor(((2 * attacker.level) / 5 + 2) * move.power * (burnedAttack / Math.max(1, defenseStat)) / 50) + 2;
  const attackerSpecies = findSpecies(project, attacker.speciesId);
  const stab = attackerSpecies?.typeIds.includes(move.typeId) ? STAB_MULTIPLIER : 1;
  const effectiveness = typeMultiplier(project, move.typeId, defender);
  const ability = attackerAbilityMultiplier(project, attacker, move, category);
  const critical = rng() < CRIT_CHANCE;
  const critMultiplier = critical ? CRIT_MULTIPLIER : 1;
  const randomFactor = 0.85 + Math.min(0.999999, Math.max(0, rng())) * 0.15;
  const raw = base * stab * effectiveness * critMultiplier * ability * randomFactor;
  const damage = effectiveness === 0 ? 0 : Math.max(1, Math.floor(raw));
  return { damage, effectiveness, critical };
}

function applyStatus(
  project: Project,
  state: BattleState,
  target: BattleCombatant,
  status: BattleStatus,
  rng: BattleRng,
): { readonly state: BattleState; readonly message: string; readonly applied: boolean } {
  const name = combatantDisplayName(project, target);
  if (target.hp <= 0) return { state, message: '', applied: false };
  if (target.status !== null) {
    return { state, message: `${name} ya sufre ${statusName(target.status)}.`, applied: false };
  }
  const ability = abilityOf(project, target);
  if (ability?.effect.kind === 'status-immunity' && ability.effect.status === status) {
    return {
      state,
      message: `La habilidad ${ability.name} de ${name} impide ${statusName(status)}.`,
      applied: false,
    };
  }
  const sleepTurns = status === 'sleep' ? 1 + Math.floor(Math.min(0.999999, Math.max(0, rng())) * 3) : 0;
  const next = replaceMember(state, { ...target, status, sleepTurns });
  return { state: next, message: `¡${name} sufre ${statusName(status)}!`, applied: true };
}

function tryApplyMoveStatus(
  project: Project,
  state: BattleState,
  attacker: BattleCombatant,
  target: BattleCombatant,
  effect: MoveStatusEffect,
  rng: BattleRng,
): { readonly state: BattleState; readonly message: string; readonly applied: boolean } {
  if (effect.chance < 100 && rng() * 100 >= effect.chance) return { state, message: '', applied: false };
  const recipient = effect.target === 'self' ? attacker : target;
  if (recipient.hp <= 0) return { state, message: '', applied: false };
  const fresh = findCombatant(state, recipient.id);
  if (!fresh) return { state, message: '', applied: false };
  return applyStatus(project, state, fresh, effect.status, rng);
}

function firstAliveActive(state: BattleState, side: BattleSide): BattleCombatant | null {
  return activeCombatants(state, side).find((combatant) => combatant.hp > 0) ?? null;
}

function resolveTarget(
  state: BattleState,
  actor: BattleCombatant,
  preferredId: string | undefined,
): BattleCombatant | null {
  const opposingSide: BattleSide = actor.side === 'player' ? 'enemy' : 'player';
  if (preferredId) {
    const candidate = findCombatant(state, preferredId);
    if (candidate && candidate.side === opposingSide && candidate.hp > 0 && state.active[opposingSide].includes(candidate.id)) {
      return candidate;
    }
  }
  return firstAliveActive(state, opposingSide);
}

function chooseFallbackMoveSlot(actor: BattleCombatant, excludedMoveId?: string): CreatureMoveSlot | null {
  const usable = actor.moves.find((slot) => slot.pp > 0 && slot.moveId !== excludedMoveId);
  if (usable) return usable;
  return actor.moves.find((slot) => slot.pp > 0) ?? null;
}

function refreshActive(state: BattleState): BattleState {
  let next = state;
  const slots = battleSlotsFor(state.kind);
  for (const side of ['player', 'enemy'] as const) {
    const team = next.teams[side];
    const byId = new Map(team.members.map((member) => [member.id, member]));
    const active: string[] = [];
    for (const id of next.active[side]) {
      const member = byId.get(id);
      if (member && member.hp > 0 && !active.includes(id)) active.push(id);
    }
    for (const member of team.members) {
      if (active.length >= slots) break;
      if (member.hp > 0 && !active.includes(member.id)) active.push(member.id);
    }
    next = replaceActive(next, side, active);
  }
  return next;
}

function checkFinished(state: BattleState): BattleState {
  const playerAlive = state.teams.player.members.some((member) => member.hp > 0);
  const enemyAlive = state.teams.enemy.members.some((member) => member.hp > 0);
  if (enemyAlive && playerAlive) return state;
  return {
    ...state,
    finished: true,
    winner: enemyAlive ? 'enemy' : 'player',
  };
}

/** Comprueba si el bando indicado tiene alguna criatura sana (activa o en reserva). */
export function hasAlive(state: BattleState, side: BattleSide): boolean {
  return state.teams[side].members.some((member) => member.hp > 0);
}

function actionPriority(action: BattleAction): number {
  return action.kind === 'move' ? 0 : 5;
}

function normalizeActions(state: BattleState, actions: readonly BattleAction[]): Map<string, BattleAction> {
  const map = new Map<string, BattleAction>();
  for (const action of actions) {
    if (map.has(action.actorId)) continue;
    map.set(action.actorId, action);
  }
  const ensureSide = (side: BattleSide): void => {
    for (const id of state.active[side]) {
      if (map.has(id)) continue;
      const actor = findCombatant(state, id);
      if (!actor || actor.hp <= 0) continue;
      if (side === 'player') {
        const slot = chooseFallbackMoveSlot(actor);
        const moveId = slot?.moveId ?? STRUGGLE_MOVE.id;
        map.set(id, { kind: 'move', actorId: id, moveId });
      } else {
        const slot = chooseFallbackMoveSlot(actor);
        map.set(id, { kind: 'move', actorId: id, moveId: slot?.moveId ?? STRUGGLE_MOVE.id });
      }
    }
  };
  ensureSide('player');
  ensureSide('enemy');
  return map;
}

function autoEnemyMove(project: Project, state: BattleState, actor: BattleCombatant): BattleAction {
  // IA minima de respaldo si el llamador no proporciona acciones enemigas.
  let bestMoveId: string | null = null;
  let bestScore = -1;
  for (const slot of actor.moves) {
    if (slot.pp <= 0) continue;
    const move = findMove(project, slot.moveId);
    if (!move) continue;
    const category = moveCategoryOf(move);
    if (category === 'status') continue;
    const target = firstAliveActive(state, actor.side === 'player' ? 'enemy' : 'player');
    const effectiveness = target ? typeMultiplier(project, move.typeId, target) : 1;
    const score = move.power * effectiveness;
    if (score > bestScore) {
      bestScore = score;
      bestMoveId = move.id;
    }
  }
  if (!bestMoveId) {
    const slot = chooseFallbackMoveSlot(actor);
    bestMoveId = slot?.moveId ?? STRUGGLE_MOVE.id;
  }
  return { kind: 'move', actorId: actor.id, moveId: bestMoveId };
}

/**
 * Resuelve un turno completo. Las acciones faltantes se rellenan con el primer
 * movimiento disponible (el llamador usa ai.ts para el bando enemigo).
 */
export function resolveTurn(
  project: Project,
  state: BattleState,
  actions: readonly BattleAction[],
  rng: BattleRng = Math.random,
): BattleTurnResult {
  if (state.finished) return { state, messages: [], events: [] };
  let next: BattleState = refreshActive({ ...state, turn: state.turn + 1 });
  const messages: string[] = [];
  const events: BattleEvent[] = [];

  const actionMap = normalizeActions(next, actions);
  // Enemigos sin accion explicita usan la IA de respaldo.
  for (const id of next.active.enemy) {
    const actor = findCombatant(next, id);
    if (!actor || actor.hp <= 0) continue;
    const existing = actionMap.get(id);
    const providedByCaller = actions.some((action) => action.actorId === id);
    if (!existing) continue;
    if (!providedByCaller && existing.kind === 'move') {
      const auto = autoEnemyMove(project, next, actor);
      actionMap.set(id, auto);
    }
  }

  const ordered = [...actionMap.values()].sort((a, b) => {
    const priorityDiff = actionPriority(b) - actionPriority(a);
    if (priorityDiff !== 0) return priorityDiff;
    const actorA = findCombatant(next, a.actorId);
    const actorB = findCombatant(next, b.actorId);
    const speedA = actorA ? effectiveSpeed(actorA) : 0;
    const speedB = actorB ? effectiveSpeed(actorB) : 0;
    if (speedB !== speedA) return speedB - speedA;
    return a.actorId.localeCompare(b.actorId);
  });

  const pushMessage = (message: string): void => {
    if (message.length > 0) messages.push(message);
  };

  const damageTarget = (targetId: string, amount: number, side: BattleSide, name: string): void => {
    if (amount <= 0) return;
    const target = findCombatant(next, targetId);
    if (!target) return;
    const hp = Math.max(0, target.hp - amount);
    next = replaceMember(next, { ...target, hp });
    events.push({ kind: 'damage', targetId, amount: target.hp - hp });
    if (hp === 0) {
      events.push({ kind: 'fainted', targetId, side, name });
      pushMessage(`¡${name} se debilitó!`);
    }
  };

  for (const action of ordered) {
    if (next.finished) break;
    const actor = findCombatant(next, action.actorId);
    if (!actor || actor.hp <= 0) continue;
    if (!next.active[actor.side].includes(actor.id)) continue;
    const actorName = combatantDisplayName(project, actor);

    if (action.kind === 'switch') {
      const team = next.teams[actor.side];
      const candidate = team.members.find((member) => member.id === action.targetId);
      if (!candidate || candidate.hp <= 0 || next.active[actor.side].includes(candidate.id)) {
        pushMessage(`${actorName} no pudo cambiar de criatura.`);
        continue;
      }
      const activeIds = next.active[actor.side].map((id) => (id === actor.id ? candidate.id : id));
      next = replaceActive(next, actor.side, activeIds);
      events.push({ kind: 'switched', actorId: actor.id, targetId: candidate.id });
      pushMessage(`${actorName} deja paso a ${combatantDisplayName(project, candidate)}.`);
      continue;
    }

    if (action.kind === 'flee') {
      if (!next.escapeAllowed) {
        pushMessage('No puedes huir de este combate.');
        continue;
      }
      const opponent = firstAliveActive(next, actor.side === 'player' ? 'enemy' : 'player');
      const speedDelta = opponent ? (effectiveSpeed(actor) - effectiveSpeed(opponent)) / 200 : 0;
      const chance = clamp(0.5 + speedDelta, 0.3, 0.95);
      if (action.roll >= 0 && action.roll < chance) {
        next = { ...next, finished: true, winner: actor.side === 'player' ? 'enemy' : 'player' };
        events.push({ kind: 'fled' });
        pushMessage('¡Has escapado del combate!');
        // La huida no se considera derrota ni victoria: se marca finished sin ganador.
        next = { ...next, winner: null };
      } else {
        pushMessage('No se pudo huir.');
      }
      continue;
    }

    if (action.kind === 'capture') {
      if (!next.captureAllowed) {
        pushMessage('No puedes capturar la criatura de otro entrenador.');
        continue;
      }
      const target = resolveTarget(next, actor, action.targetId);
      if (!target) continue;
      const species = findSpecies(project, target.speciesId);
      const chance = species
        ? catchChance(species, {
            ballBonus: action.ballBonus,
            currentHp: target.hp,
            maxHp: target.maxHp,
          })
        : 0;
      const targetName = combatantDisplayName(project, target);
      pushMessage(`${actorName} lanza ${action.itemName} contra ${targetName}…`);
      if (action.roll >= 0 && action.roll < chance) {
        events.push({ kind: 'captured', speciesId: target.speciesId, level: target.level });
        pushMessage(`¡${targetName} fue capturada!`);
        next = {
          ...next,
          finished: true,
          winner: 'player',
          captured: true,
          capturedSpeciesId: target.speciesId,
          capturedLevel: target.level,
        };
      } else {
        pushMessage(`¡${targetName} se liberó de la esfera!`);
      }
      continue;
    }

    if (action.kind === 'item') {
      const team = next.teams[actor.side];
      let target: BattleCombatant | undefined;
      if (action.targetId) {
        target = team.members.find((member) => member.id === action.targetId);
      }
      if (!target) {
        target = next.active[actor.side]
          .map((id) => team.members.find((member) => member.id === id))
          .find((member): member is BattleCombatant => member !== undefined && member.hp > 0);
      }
      if (!target || target.hp <= 0) {
        pushMessage(`${action.itemName} no tuvo efecto.`);
        continue;
      }
      const healed = Math.min(target.maxHp - target.hp, Math.max(0, Math.floor(action.healAmount)));
      if (healed <= 0) {
        pushMessage(`${combatantDisplayName(project, target)} ya tiene todos sus PS.`);
        continue;
      }
      next = replaceMember(next, { ...target, hp: target.hp + healed });
      pushMessage(
        `${actorName} usa ${action.itemName}: ${combatantDisplayName(project, target)} recupera ${healed} PS.`,
      );
      continue;
    }

    // Movimiento
    if (actor.status === 'sleep') {
      const remaining = actor.sleepTurns - 1;
      if (remaining <= 0) {
        next = replaceMember(next, { ...actor, status: null, sleepTurns: 0 });
        pushMessage(`¡${actorName} se despertó!`);
      } else {
        next = replaceMember(next, { ...actor, sleepTurns: remaining });
        pushMessage(`${actorName} sigue dormido…`);
      }
      continue;
    }
    if (actor.status === 'paralysis' && rng() < PARALYSIS_SKIP_CHANCE) {
      pushMessage(`${actorName} está paralizado y no puede moverse.`);
      continue;
    }

    let move: MoveDef | undefined;
    let slot: CreatureMoveSlot | null = actor.moves.find((candidate) => candidate.moveId === action.moveId) ?? null;
    if (slot && slot.pp <= 0) {
      slot = chooseFallbackMoveSlot(actor, slot.moveId);
      if (slot) {
        move = findMove(project, slot.moveId);
      } else {
        move = STRUGGLE_MOVE;
        slot = null;
        pushMessage(`${actorName} no tiene PP y recurre a Forcejeo.`);
      }
    } else if (slot) {
      move = findMove(project, slot.moveId);
      if (!move) {
        slot = chooseFallbackMoveSlot(actor, action.moveId);
        move = slot ? findMove(project, slot.moveId) : STRUGGLE_MOVE;
        if (!slot) slot = null;
      }
    } else {
      slot = chooseFallbackMoveSlot(actor);
      move = slot ? findMove(project, slot.moveId) : STRUGGLE_MOVE;
      if (!slot) pushMessage(`${actorName} recurre a Forcejeo.`);
    }
    if (!move) {
      move = STRUGGLE_MOVE;
      slot = null;
    }
    if (slot) {
      const current = findCombatant(next, actor.id) ?? actor;
      next = replaceMember(next, {
        ...current,
        moves: current.moves.map((entry) =>
          entry.moveId === slot!.moveId ? { ...entry, pp: Math.max(0, entry.pp - 1) } : entry,
        ),
      });
    }

    const freshActor = findCombatant(next, action.actorId) ?? actor;
    const target = resolveTarget(next, freshActor, action.targetId);
    if (!target) continue;
    const targetName = combatantDisplayName(project, target);
    pushMessage(`${actorName} usa ${move.name}.`);

    const accuracy = clamp(Math.floor(move.accuracy), 1, 100);
    if (accuracy < 100 && rng() * 100 >= accuracy) {
      pushMessage('¡Pero falló!');
      continue;
    }

    const category = moveCategoryOf(move);
    if (category === 'status' || move.power <= 0) {
      if (!move.status) {
        pushMessage('No ocurrió nada.');
        continue;
      }
      const outcome = tryApplyMoveStatus(project, next, freshActor, target, move.status, rng);
      next = outcome.state;
      if (outcome.applied) {
        events.push({ kind: 'status', targetId: move.status.target === 'self' ? freshActor.id : target.id, status: move.status.status });
      }
      pushMessage(outcome.message);
      if (move.status.target === 'target') {
        const afterTarget = findCombatant(next, target.id);
        if (afterTarget && afterTarget.hp <= 0) {
          events.push({ kind: 'fainted', targetId: afterTarget.id, side: afterTarget.side, name: targetName });
          pushMessage(`¡${targetName} se debilitó!`);
        }
      }
      continue;
    }

    const damageResult = computeDamage(project, freshActor, target, move, category, rng);
    if (damageResult.effectiveness === 0) {
      pushMessage(`No afecta a ${targetName}…`);
    } else {
      if (damageResult.critical) pushMessage('¡Golpe crítico!');
      if (damageResult.effectiveness > 1) pushMessage('¡Es muy eficaz!');
      else if (damageResult.effectiveness < 1) pushMessage('Es poco eficaz…');
      damageTarget(target.id, damageResult.damage, target.side, targetName);
    }
    if (move.status) {
      const aliveTarget = findCombatant(next, target.id);
      if (aliveTarget && aliveTarget.hp > 0) {
        const statusOutcome = tryApplyMoveStatus(project, next, freshActor, aliveTarget, move.status, rng);
        next = statusOutcome.state;
        if (statusOutcome.applied) {
          events.push({
            kind: 'status',
            targetId: move.status.target === 'self' ? freshActor.id : target.id,
            status: move.status.status,
          });
        }
        pushMessage(statusOutcome.message);
      }
    }
  }

  if (next.finished) {
    return { state: next, messages, events };
  }

  // Cambio automatico de criaturas debilitadas.
  next = refreshActive(next);
  for (const side of ['player', 'enemy'] as const) {
    const slots = Math.min(battleSlotsFor(next.kind), next.teams[side].members.filter((m) => m.hp > 0).length);
    if (next.active[side].length < slots) {
      next = refreshActive(next);
    }
  }

  // Danio residual de quemadura y veneno al final del turno.
  const pendingIds = allCombatants(next)
    .filter((member) => member.hp > 0 && (member.status === 'burn' || member.status === 'poison'))
    .filter((member) => next.active[member.side].includes(member.id))
    .map((member) => member.id);
  for (const id of pendingIds) {
    if (next.finished) break;
    const member = findCombatant(next, id);
    if (!member || member.hp <= 0 || member.status === null) continue;
    const divisor = member.status === 'burn' ? BURN_DAMAGE_DIVISOR : POISON_DAMAGE_DIVISOR;
    const amount = Math.max(1, Math.floor(member.maxHp / divisor));
    const name = combatantDisplayName(project, member);
    pushMessage(`${name} sufre daño por ${statusName(member.status)}.`);
    damageTarget(id, amount, (member as BattleCombatant).side, name);
  }

  next = refreshActive(next);
  next = checkFinished(next);
  return { state: next, messages, events };
}

/** Tipos que un ataque puede golpear (utilidad para validadores/UI). */
export function typeDefOf(project: Project, typeId: string): TypeDef | undefined {
  return project.creatureTypes.find((type) => type.id === typeId);
}
