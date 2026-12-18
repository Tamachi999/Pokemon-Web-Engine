// Estado RPG de la partida (Fase 5, D-027): equipo, caja, mochila, misiones y
// mapas visitados. Funciones puras; el motor las usa para encuentros, captura
// y experiencia, y el guardado las serializa.

import type { Project } from '../projects/model';
import {
  PARTY_MAX,
  createCreatureInstance,
  findSpecies,
  gainExperience,
  type CreatureInstance,
  type ExperienceEvent,
  type WildEncounter,
} from './creatureLogic';
import { addItem, createInitialBag, itemCount, removeItem, spendMoney, useItemOnActive, type Bag, type UseItemResult } from './inventory';
import { applyQuestEvent, createInitialQuestState, type QuestEvent, type QuestState } from './quests';
import { tryCapture } from './creatureLogic';
import { MAX_EGGS, advanceEggs, createEgg, type EggState } from './breeding';
import { findMove } from './creatureLogic';

export const STARTER_LEVEL = 5;

export interface RpgState {
  readonly party: readonly CreatureInstance[];
  readonly box: readonly CreatureInstance[];
  readonly activeIndex: number;
  readonly bag: Bag;
  readonly quests: QuestState;
  readonly visitedMapIds: readonly string[];
  readonly eggs: readonly EggState[];
  /** Variables de evento (Fase 6, D-030). */
  readonly variables: Readonly<Record<string, number>>;
  /** Eventos `once` ya ejecutados, con clave `mapId:eventId`. */
  readonly completedEvents: readonly string[];
}

export function emptyRpgState(): RpgState {
  return {
    party: [],
    box: [],
    activeIndex: 0,
    bag: { money: 0, items: [] },
    quests: {},
    visitedMapIds: [],
    eggs: [],
    variables: {},
    completedEvents: [],
  };
}

/** Estado inicial de una partida nueva: primera criatura del proyecto como compañera. */
export function createInitialRpgState(project: Project): RpgState {
  const starterSpecies = project.creatures[0];
  const starter = starterSpecies
    ? createCreatureInstance(project, starterSpecies.id, STARTER_LEVEL, 'c-1')
    : null;
  return {
    party: starter ? [starter] : [],
    box: [],
    activeIndex: 0,
    bag: createInitialBag(project),
    quests: createInitialQuestState(project),
    visitedMapIds: [],
    eggs: [],
    variables: {},
    completedEvents: [],
  };
}

/** Siguiente UID libre para una criatura (c-1, c-2, ...). */
export function nextCreatureUid(
  state: Pick<RpgState, 'party' | 'box'> & { readonly eggs?: readonly EggState[] },
  prefix = 'c',
): string {
  const taken = new Set([
    ...state.party.map((creature) => creature.uid),
    ...state.box.map((creature) => creature.uid),
    ...(state.eggs ?? []).map((egg) => egg.uid),
  ]);
  for (let index = 1; index < 100000; index += 1) {
    const candidate = `${prefix}-${index}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}

export function activeCreature(state: RpgState): CreatureInstance | null {
  return state.party[state.activeIndex] ?? state.party[0] ?? null;
}

function eventMessages(project: Project, event: ExperienceEvent | null): string[] {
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

export interface RpgUpdate {
  readonly state: RpgState;
  readonly messages: readonly string[];
  readonly event?: ExperienceEvent | null;
}

/** Da experiencia a la criatura activa del equipo. */
export function grantExperienceToActive(project: Project, state: RpgState, amount: number): RpgUpdate {
  const index = state.party[state.activeIndex] !== undefined ? state.activeIndex : 0;
  const target = state.party[index];
  if (!target) return { state, messages: [] };
  const result = gainExperience(project, target, amount);
  if (result.instance === target) return { state, messages: [], event: null };
  const party = state.party.map((member, i) => (i === index ? result.instance : member));
  return { state: { ...state, party }, messages: eventMessages(project, result.event), event: result.event };
}

/** Registra un evento de misión (y entrega recompensas si completa alguna). */
export function recordQuestEvent(project: Project, state: RpgState, event: QuestEvent): RpgUpdate {
  const result = applyQuestEvent(project, state.quests, state.bag, event);
  if (result.state === state.quests && result.bag === state.bag) return { state, messages: [] };
  return {
    state: { ...state, quests: result.state, bag: result.bag },
    messages: result.messages,
  };
}

/** Marca un mapa como visitado y avanza las misiones de visitar mapas. */
export function recordMapVisit(project: Project, state: RpgState, mapId: string): RpgUpdate {
  const firstVisit = !state.visitedMapIds.includes(mapId);
  const withVisit: RpgState = firstVisit
    ? { ...state, visitedMapIds: [...state.visitedMapIds, mapId] }
    : state;
  if (!firstVisit) return { state: withVisit, messages: [] };
  const result = applyQuestEvent(project, withVisit.quests, withVisit.bag, { kind: 'visit-map', mapId });
  if (result.state === withVisit.quests && result.bag === withVisit.bag) {
    return { state: withVisit, messages: result.messages };
  }
  return {
    state: { ...withVisit, quests: result.state, bag: result.bag },
    messages: result.messages,
  };
}

export function setActiveCreature(state: RpgState, index: number): RpgUpdate {
  if (!Number.isInteger(index) || index < 0 || index >= state.party.length) {
    return { state, messages: [] };
  }
  if (index === state.activeIndex) return { state, messages: [] };
  return { state: { ...state, activeIndex: index }, messages: [] };
}

export function useBagItem(project: Project, state: RpgState, itemId: string): UseItemResult {
  const result = useItemOnActive(project, state.bag, state.party, state.activeIndex, itemId);
  return result;
}

export function applyBagUse(state: RpgState, result: UseItemResult): RpgState {
  return { ...state, bag: result.bag, party: result.party };
}

export interface CaptureOutcome {
  readonly ok: boolean;
  readonly state: RpgState;
  readonly captured: boolean;
  readonly messages: readonly string[];
  readonly error?: string;
}

/**
 * Lanza un objeto de captura contra un encuentro salvaje: consume el objeto,
 * resuelve la captura con una tirada [0,1) y, si tiene éxito, añade la criatura
 * al equipo (o a la caja si está lleno), avanza misiones y da experiencia a la
 * criatura activa.
 */
export function attemptCapture(
  project: Project,
  state: RpgState,
  encounter: WildEncounter,
  itemId: string,
  roll: number,
): CaptureOutcome {
  const item = project.items.find((entry) => entry.id === itemId);
  const species = findSpecies(project, encounter.speciesId);
  if (!item || item.category !== 'capture' || item.effect.kind !== 'capture') {
    return { ok: false, state, captured: false, messages: [], error: 'Ese objeto no sirve para capturar.' };
  }
  if (!species) {
    return { ok: false, state, captured: false, messages: [], error: 'La criatura salvaje no existe en el proyecto.' };
  }
  if (itemCount(state.bag, itemId) <= 0) {
    return { ok: false, state, captured: false, messages: [], error: `No te quedan «${item.name}».` };
  }
  const removed = removeItem(state.bag, itemId, 1);
  if (!removed.ok) return { ok: false, state, captured: false, messages: [], error: removed.error };
  let nextState: RpgState = { ...state, bag: removed.bag };
  const result = tryCapture(project, encounter.speciesId, { ballBonus: item.effect.bonus, roll });
  if (!result.captured) {
    return {
      ok: true,
      state: nextState,
      captured: false,
      messages: [`${species.name} se liberó de la esfera.`],
    };
  }
  const messages: string[] = [];
  const instance = createCreatureInstance(project, species.id, encounter.level, nextCreatureUid(nextState));
  if (!instance) {
    return { ok: false, state, captured: false, messages: [], error: 'No se pudo crear la criatura capturada.' };
  }
  if (nextState.party.length < PARTY_MAX) {
    nextState = { ...nextState, party: [...nextState.party, instance] };
    messages.push(`¡${species.name} (Nv. ${instance.level}) se unió al equipo!`);
  } else {
    nextState = { ...nextState, box: [...nextState.box, instance] };
    messages.push(`¡${species.name} (Nv. ${instance.level}) fue enviada a la caja!`);
  }
  const quest = recordQuestEvent(project, nextState, { kind: 'capture', speciesId: species.id });
  nextState = quest.state;
  messages.push(...quest.messages);
  const experience = grantExperienceToActive(project, nextState, species.baseExperience);
  nextState = experience.state;
  messages.push(...experience.messages);
  return { ok: true, state: nextState, captured: true, messages };
}

// ---------------------------------------------------------------------------
// Crianza
// ---------------------------------------------------------------------------

export interface BreedingOutcome {
  readonly ok: boolean;
  readonly state: RpgState;
  readonly message: string;
  readonly error?: string;
}

/** Crea un huevo a partir de dos criaturas del equipo (índices del equipo). */
export function breedPartyMembers(
  project: Project,
  state: RpgState,
  indexA: number,
  indexB: number,
): BreedingOutcome {
  const parentA = state.party[indexA];
  const parentB = state.party[indexB];
  if (!parentA || !parentB) {
    return { ok: false, state, message: '', error: 'Elige dos criaturas de tu equipo.' };
  }
  if (state.eggs.length >= MAX_EGGS) {
    return { ok: false, state, message: '', error: `No puedes llevar más de ${MAX_EGGS} huevos a la vez.` };
  }
  const uid = nextCreatureUid(state, 'huevo');
  const result = createEgg(project, parentA, parentB, uid);
  if (!result.ok) return { ok: false, state, message: '', error: result.error };
  const egg = result.egg;
  const babyName = findSpecies(project, egg.speciesId)?.name ?? egg.speciesId;
  const parentNames = [parentA, parentB].map(
    (parent) => parent.nickname ?? findSpecies(project, parent.speciesId)?.name ?? parent.speciesId,
  );
  const inherited =
    egg.inheritedMoveIds.length > 0
      ? ` Hereda: ${egg.inheritedMoveIds.map((id) => findMove(project, id)?.name ?? id).join(', ')}.`
      : '';
  const message =
    `¡${parentNames[0]} y ${parentNames[1]} han puesto un huevo de ${babyName}!` +
    `${inherited} Camina ${egg.stepsRemaining} pasos para que eclosione.`;
  return {
    ok: true,
    state: { ...state, eggs: [...state.eggs, egg] },
    message,
  };
}

/** Avanza los pasos de caminata de los huevos; los que llegan a 0 eclosionan. */
export function advanceBreeding(project: Project, state: RpgState, steps: number): RpgUpdate {
  if (state.eggs.length === 0 || !(steps > 0)) return { state, messages: [] };
  const result = advanceEggs(project, state.eggs, steps);
  const messages: string[] = [];
  let party = [...state.party];
  let box = [...state.box];
  for (const baby of result.hatched) {
    const name = findSpecies(project, baby.speciesId)?.name ?? baby.speciesId;
    if (party.length < PARTY_MAX) {
      party = [...party, baby];
      messages.push(`¡El huevo eclosionó! ${name} (Nv. ${baby.level}) se unió al equipo.`);
    } else {
      box = [...box, baby];
      messages.push(`¡El huevo eclosionó! ${name} (Nv. ${baby.level}) fue enviada a la caja.`);
    }
  }
  if (result.eggs === state.eggs && result.hatched.length === 0) return { state, messages: [] };
  return { state: { ...state, eggs: result.eggs, party, box }, messages };
}

// ---------------------------------------------------------------------------
// Tiendas y objetos
// ---------------------------------------------------------------------------

export interface ShopOutcome {
  readonly ok: boolean;
  readonly state: RpgState;
  readonly messages: readonly string[];
  readonly error?: string;
}

/** Compra una unidad de un objeto de la tienda indicada. */
export function buyShopItem(project: Project, state: RpgState, shopId: string, itemId: string): ShopOutcome {
  const shop = project.shops.find((entry) => entry.id === shopId);
  if (!shop) return { ok: false, state, messages: [], error: 'La tienda no existe en el proyecto.' };
  if (!shop.itemIds.includes(itemId)) {
    return { ok: false, state, messages: [], error: 'Ese objeto no se vende en esta tienda.' };
  }
  const item = project.items.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, state, messages: [], error: 'El objeto no existe en el proyecto.' };
  if (itemCount(state.bag, itemId) >= 999) {
    return { ok: false, state, messages: [], error: `Ya llevas el máximo de «${item.name}».` };
  }
  const paid = spendMoney(state.bag, item.price);
  if (!paid.ok) return { ok: false, state, messages: [], error: paid.error };
  const added = addItem(paid.bag, itemId, 1);
  if (!added.ok) return { ok: false, state, messages: [], error: added.error };
  let nextState: RpgState = { ...state, bag: added.bag };
  const messages = [`Compraste ${item.name} por ${item.price} ${project.economy.currencyName}.`];
  const quest = recordQuestEvent(project, nextState, { kind: 'item', itemId });
  nextState = quest.state;
  messages.push(...quest.messages);
  return { ok: true, state: nextState, messages };
}
