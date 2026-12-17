// Inventario y economia pura (Fase 5, D-027): mochila, objetos y dinero.

import type { ItemDef, Project } from '../projects/model';
import {
  evolveInstance,
  findSpecies,
  healInstance,
  type CreatureInstance,
} from './creatureLogic';
import { RPG_MAX_MONEY } from '../projects/model';

export const MAX_ITEM_QUANTITY = 999;
export const STARTING_CAPTURE_BALLS = 5;
export const STARTING_HEAL_ITEMS = 3;

export interface BagItem {
  readonly itemId: string;
  readonly quantity: number;
}

export interface Bag {
  readonly money: number;
  readonly items: readonly BagItem[];
}

export type BagResult = { readonly ok: true; readonly bag: Bag } | { readonly ok: false; readonly error: string };

export function emptyBag(money = 0): Bag {
  return { money: Math.min(RPG_MAX_MONEY, Math.max(0, Math.floor(money))), items: [] };
}

/** Mochila inicial: dinero de la economia del proyecto + esferas y curaciones basicas. */
export function createInitialBag(project: Project): Bag {
  let bag = emptyBag(project.economy.startingMoney);
  const capture = project.items.find((item) => item.category === 'capture');
  const healing = project.items.find((item) => item.category === 'healing');
  if (capture) {
    const added = addItem(bag, capture.id, STARTING_CAPTURE_BALLS);
    if (added.ok) bag = added.bag;
  }
  if (healing) {
    const added = addItem(bag, healing.id, STARTING_HEAL_ITEMS);
    if (added.ok) bag = added.bag;
  }
  return bag;
}

export function itemCount(bag: Bag, itemId: string): number {
  return bag.items.find((item) => item.itemId === itemId)?.quantity ?? 0;
}

export function addItem(bag: Bag, itemId: string, quantity: number): BagResult {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, error: 'La cantidad debe ser un entero positivo.' };
  }
  const current = itemCount(bag, itemId);
  const total = current + quantity;
  if (total > MAX_ITEM_QUANTITY) {
    return { ok: false, error: `No se pueden llevar más de ${MAX_ITEM_QUANTITY} unidades de un objeto.` };
  }
  const items =
    current > 0
      ? bag.items.map((item) => (item.itemId === itemId ? { ...item, quantity: total } : item))
      : [...bag.items, { itemId, quantity }];
  return { ok: true, bag: { ...bag, items } };
}

export function removeItem(bag: Bag, itemId: string, quantity = 1): BagResult {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, error: 'La cantidad debe ser un entero positivo.' };
  }
  const current = itemCount(bag, itemId);
  if (current < quantity) return { ok: false, error: 'No hay suficientes unidades de ese objeto.' };
  const remaining = current - quantity;
  const items =
    remaining === 0
      ? bag.items.filter((item) => item.itemId !== itemId)
      : bag.items.map((item) => (item.itemId === itemId ? { ...item, quantity: remaining } : item));
  return { ok: true, bag: { ...bag, items } };
}

export function addMoney(bag: Bag, amount: number): Bag {
  if (!Number.isFinite(amount) || amount <= 0) return bag;
  return { ...bag, money: Math.min(RPG_MAX_MONEY, bag.money + Math.floor(amount)) };
}

export function spendMoney(bag: Bag, amount: number): BagResult {
  if (!Number.isInteger(amount) || amount < 0) return { ok: false, error: 'Precio no válido.' };
  if (bag.money < amount) return { ok: false, error: 'No hay dinero suficiente.' };
  return { ok: true, bag: { ...bag, money: bag.money - amount } };
}

export function findItem(project: Project, itemId: string): ItemDef | undefined {
  return project.items.find((item) => item.id === itemId);
}

export interface UseItemResult {
  readonly ok: boolean;
  readonly bag: Bag;
  readonly party: readonly CreatureInstance[];
  readonly message: string;
  readonly error?: string;
}

/**
 * Usa un objeto sobre la criatura activa del equipo: curación (restaura PS) o
 * evolución (aplica su primera evolución disponible). Las esferas de captura se
 * usan durante un encuentro y los objetos sin efecto no se pueden usar.
 */
export function useItemOnActive(
  project: Project,
  bag: Bag,
  party: readonly CreatureInstance[],
  activeIndex: number,
  itemId: string,
): UseItemResult {
  const item = findItem(project, itemId);
  if (!item) return { ok: false, bag, party, message: '', error: 'El objeto no existe en el proyecto.' };
  if (itemCount(bag, itemId) <= 0) {
    return { ok: false, bag, party, message: '', error: `No tienes «${item.name}».` };
  }
  if (item.category === 'capture') {
    return {
      ok: false,
      bag,
      party,
      message: '',
      error: 'Las esferas de captura se usan durante un encuentro.',
    };
  }
  if (item.category === 'none') {
    return { ok: false, bag, party, message: '', error: `«${item.name}» no tiene un efecto usable.` };
  }
  const active = party[activeIndex];
  if (!active) return { ok: false, bag, party, message: '', error: 'No hay ninguna criatura activa.' };

  if (item.effect.kind === 'heal') {
    if (active.currentHp >= active.stats.hp) {
      return {
        ok: false,
        bag,
        party,
        message: '',
        error: `${active.nickname ?? findSpecies(project, active.speciesId)?.name ?? 'La criatura'} ya tiene todos sus PS.`,
      };
    }
    const healed = healInstance(active, item.effect.amount);
    const restored = healed.currentHp - active.currentHp;
    const removed = removeItem(bag, itemId, 1);
    if (!removed.ok) return { ok: false, bag, party, message: '', error: removed.error };
    return {
      ok: true,
      bag: removed.bag,
      party: party.map((member, index) => (index === activeIndex ? healed : member)),
      message: `${item.name}: ${active.nickname ?? findSpecies(project, active.speciesId)?.name ?? 'la criatura'} recupera ${restored} PS.`,
    };
  }

  if (item.effect.kind === 'evolve') {
    const species = findSpecies(project, active.speciesId);
    const target = species?.evolutions[0]?.toId;
    if (!species || !target) {
      return {
        ok: false,
        bag,
        party,
        message: '',
        error: `${active.nickname ?? species?.name ?? 'La criatura'} no puede evolucionar.`,
      };
    }
    const evolved = evolveInstance(project, active, target);
    if (!evolved.ok) return { ok: false, bag, party, message: '', error: evolved.error };
    const removed = removeItem(bag, itemId, 1);
    if (!removed.ok) return { ok: false, bag, party, message: '', error: removed.error };
    const targetName = findSpecies(project, target)?.name ?? target;
    return {
      ok: true,
      bag: removed.bag,
      party: party.map((member, index) => (index === activeIndex ? evolved.instance : member)),
      message: `¡${species.name} evolucionó a ${targetName}!`,
    };
  }

  return { ok: false, bag, party, message: '', error: 'Efecto de objeto no soportado.' };
}
