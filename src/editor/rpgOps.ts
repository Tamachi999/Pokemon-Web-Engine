// Operaciones puras de los editores de datos RPG (Fase 5, D-028): tipos,
// movimientos, objetos, tiendas, misiones, economia y encuentros por mapa.
// Todas validan el proyecto candidato con validateProject antes de devolverlo.

import { RESOURCE_LIBRARY } from '../assets/library';
import {
  RPG_ID_PATTERN,
  RPG_NAME_MAX,
  type EconomyConfig,
  type ItemDef,
  type MapEncounter,
  type MoveDef,
  type Project,
  type QuestDef,
  type QuestObjective,
  type ShopDef,
  type TypeDef,
} from '../projects/model';
import { validateProject, type KnownProjectResource } from '../projects/validate';

export type RpgSaveOutcome<T> =
  | { readonly ok: true; readonly project: Project; readonly value: T }
  | { readonly ok: false; readonly error: string };

export type RpgDeleteOutcome =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly error: string };

const DEFAULT_KNOWN_RESOURCES: readonly KnownProjectResource[] = RESOURCE_LIBRARY.map((resource) => ({
  id: resource.id,
  category: resource.category,
  ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
}));

/** Convierte texto libre en un ID RPG valido (minusculas, guiones, sin acentos). */
export function normalizeRpgId(input: string, fallback = 'elemento'): string {
  const base = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (base.length === 0) return fallback;
  return RPG_ID_PATTERN.test(base) ? base : `x-${base}`.slice(0, 40);
}

/** ID unico dentro de una coleccion a partir de una base. */
export function uniqueRpgId(taken: Iterable<string>, base: string, fallback = 'elemento'): string {
  const root = normalizeRpgId(base, fallback).replace(/-+$/g, '').slice(0, 32) || fallback;
  const used = new Set(taken);
  if (!used.has(root)) return root;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${root}-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`.slice(0, 40);
}

function fail(error: string): { readonly ok: false; readonly error: string } {
  return { ok: false, error };
}

function finish<T>(
  candidate: Project,
  value: T,
  knownResources: readonly KnownProjectResource[] | undefined,
): RpgSaveOutcome<T> {
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate, value };
}

function requireUniqueId(items: readonly { readonly id: string }[], id: string, originalId: string | null, label: string): string | null {
  const clean = id.trim();
  if (!RPG_ID_PATTERN.test(clean)) return `El ID de ${label} no es válido (minúsculas, números y guiones; debe empezar por letra).`;
  if (originalId === null) {
    if (items.some((item) => item.id === clean)) return `Ya existe un registro con el ID «${clean}».`;
  } else {
    if (clean !== originalId) return 'El ID no se puede cambiar una vez creado; duplícalo o crea uno nuevo.';
    if (!items.some((item) => item.id === originalId)) return `El registro «${originalId}» ya no existe en el borrador.`;
  }
  return null;
}

/** Patron de borrado comun: sustituye una coleccion o devuelve error. */
function deleteFromCollection<T extends { readonly id: string }>(
  project: Project,
  collection: readonly T[],
  id: string,
  key: keyof Project,
  label: string,
  usage: string[],
): RpgDeleteOutcome {
  const item = collection.find((entry) => entry.id === id);
  if (!item) return fail(`El registro «${id}» no existe en el borrador.`);
  if (usage.length > 0) {
    return fail(`No se puede eliminar «${label}»: lo usa ${usage.join(', ')}.`);
  }
  return { ok: true, project: { ...project, [key]: collection.filter((entry) => entry.id !== id) } };
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export function emptyType(project: Project): TypeDef {
  return {
    id: uniqueRpgId(project.creatureTypes.map((type) => type.id), 'nuevo-tipo', 'tipo'),
    name: 'Nuevo tipo',
    strongAgainst: [],
    weakAgainst: [],
  };
}

export function typeUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const move of project.moves) {
    if (move.typeId === id) uses.push(`movimiento «${move.name}»`);
  }
  for (const creature of project.creatures) {
    if (creature.typeIds.includes(id)) uses.push(`criatura «${creature.name}»`);
  }
  return uses;
}

export function saveType(
  project: Project,
  originalId: string | null,
  type: TypeDef,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<TypeDef> {
  const idProblem = requireUniqueId(project.creatureTypes, type.id, originalId, 'el tipo');
  if (idProblem) return fail(idProblem);
  const cleaned: TypeDef = {
    id: type.id.trim(),
    name: type.name.trim().slice(0, RPG_NAME_MAX),
    strongAgainst: [...new Set(type.strongAgainst)],
    weakAgainst: [...new Set(type.weakAgainst)],
  };
  const collection =
    originalId === null
      ? [...project.creatureTypes, cleaned]
      : project.creatureTypes.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, creatureTypes: collection }, cleaned, knownResources);
}

export function deleteType(project: Project, id: string): RpgDeleteOutcome {
  const item = project.creatureTypes.find((entry) => entry.id === id);
  return deleteFromCollection(project, project.creatureTypes, id, 'creatureTypes', item?.name ?? id, typeUsage(project, id));
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

export function emptyMove(project: Project): MoveDef {
  return {
    id: uniqueRpgId(project.moves.map((move) => move.id), 'nuevo-movimiento', 'movimiento'),
    name: 'Nuevo movimiento',
    typeId: project.creatureTypes[0]?.id ?? 'normal',
    power: 40,
    accuracy: 100,
    pp: 20,
    description: 'Descripción pendiente.',
  };
}

export function moveUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const creature of project.creatures) {
    if (creature.learnset.some((entry) => entry.moveId === id)) uses.push(`criatura «${creature.name}»`);
  }
  return uses;
}

export function saveMove(
  project: Project,
  originalId: string | null,
  move: MoveDef,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<MoveDef> {
  const idProblem = requireUniqueId(project.moves, move.id, originalId, 'el movimiento');
  if (idProblem) return fail(idProblem);
  const cleaned: MoveDef = {
    ...move,
    id: move.id.trim(),
    name: move.name.trim().slice(0, RPG_NAME_MAX),
    description: move.description.trim().slice(0, 300),
  };
  const collection =
    originalId === null
      ? [...project.moves, cleaned]
      : project.moves.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, moves: collection }, cleaned, knownResources);
}

export function deleteMove(project: Project, id: string): RpgDeleteOutcome {
  const item = project.moves.find((entry) => entry.id === id);
  return deleteFromCollection(project, project.moves, id, 'moves', item?.name ?? id, moveUsage(project, id));
}

// ---------------------------------------------------------------------------
// Objetos
// ---------------------------------------------------------------------------

export function emptyItem(project: Project): ItemDef {
  return {
    id: uniqueRpgId(project.items.map((item) => item.id), 'nuevo-objeto', 'objeto'),
    name: 'Nuevo objeto',
    description: 'Descripción pendiente.',
    category: 'none',
    effect: { kind: 'none' },
    price: 100,
  };
}

export function itemUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const shop of project.shops) {
    if (shop.itemIds.includes(id)) uses.push(`tienda «${shop.name}»`);
  }
  for (const quest of project.quests) {
    const inReward = quest.rewards.items.some((reward) => reward.itemId === id);
    const inObjective = quest.objectives.some((objective) => objective.kind === 'item' && objective.itemId === id);
    if (inReward || inObjective) uses.push(`misión «${quest.name}»`);
  }
  return uses;
}

export function saveItem(
  project: Project,
  originalId: string | null,
  item: ItemDef,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<ItemDef> {
  const idProblem = requireUniqueId(project.items, item.id, originalId, 'el objeto');
  if (idProblem) return fail(idProblem);
  const cleaned: ItemDef = {
    ...item,
    id: item.id.trim(),
    name: item.name.trim().slice(0, RPG_NAME_MAX),
    description: item.description.trim().slice(0, 300),
    effect: { ...item.effect },
  };
  const extraResources =
    cleaned.spriteResourceId && !project.resources.includes(cleaned.spriteResourceId)
      ? [cleaned.spriteResourceId]
      : [];
  const collection =
    originalId === null
      ? [...project.items, cleaned]
      : project.items.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish(
    {
      ...project,
      resources: extraResources.length > 0 ? [...project.resources, ...extraResources] : project.resources,
      items: collection,
    },
    cleaned,
    knownResources,
  );
}

export function deleteItem(project: Project, id: string): RpgDeleteOutcome {
  const item = project.items.find((entry) => entry.id === id);
  return deleteFromCollection(project, project.items, id, 'items', item?.name ?? id, itemUsage(project, id));
}

// ---------------------------------------------------------------------------
// Tiendas
// ---------------------------------------------------------------------------

export function emptyShop(project: Project): ShopDef {
  return {
    id: uniqueRpgId(project.shops.map((shop) => shop.id), 'nueva-tienda', 'tienda'),
    name: 'Nueva tienda',
    itemIds: project.items[0] ? [project.items[0].id] : [],
  };
}

export function shopUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    for (const npc of map.npcs) {
      if (npc.shopId === id) uses.push(`NPC «${npc.name}» (${map.name})`);
    }
  }
  return uses;
}

export function saveShop(
  project: Project,
  originalId: string | null,
  shop: ShopDef,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<ShopDef> {
  const idProblem = requireUniqueId(project.shops, shop.id, originalId, 'la tienda');
  if (idProblem) return fail(idProblem);
  const cleaned: ShopDef = {
    id: shop.id.trim(),
    name: shop.name.trim().slice(0, RPG_NAME_MAX),
    itemIds: [...new Set(shop.itemIds)],
  };
  const collection =
    originalId === null
      ? [...project.shops, cleaned]
      : project.shops.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, shops: collection }, cleaned, knownResources);
}

export function deleteShop(project: Project, id: string): RpgDeleteOutcome {
  const item = project.shops.find((entry) => entry.id === id);
  return deleteFromCollection(project, project.shops, id, 'shops', item?.name ?? id, shopUsage(project, id));
}

// ---------------------------------------------------------------------------
// Misiones
// ---------------------------------------------------------------------------

export function emptyQuest(project: Project): QuestDef {
  const fresh = uniqueRpgId(project.quests.map((quest) => quest.id), 'nueva-mision', 'mision');
  const species = project.creatures[0]?.id;
  const map = project.maps[0]?.id;
  const objectives: QuestObjective[] = [];
  if (species) {
    objectives.push({ id: 'captura', kind: 'capture', speciesId: species, count: 1 });
  } else if (map) {
    objectives.push({ id: 'visita', kind: 'visit-map', mapId: map });
  }
  return {
    id: fresh,
    name: 'Nueva misión',
    description: 'Descripción pendiente.',
    objectives,
    rewards: { money: 0, items: [] },
  };
}

export function saveQuest(
  project: Project,
  originalId: string | null,
  quest: QuestDef,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<QuestDef> {
  const idProblem = requireUniqueId(project.quests, quest.id, originalId, 'la misión');
  if (idProblem) return fail(idProblem);
  const cleaned: QuestDef = {
    ...quest,
    id: quest.id.trim(),
    name: quest.name.trim().slice(0, RPG_NAME_MAX),
    description: quest.description.trim().slice(0, 300),
    objectives: quest.objectives.map((objective) => ({ ...objective })),
    rewards: { money: quest.rewards.money, items: quest.rewards.items.map((reward) => ({ ...reward })) },
  };
  const collection =
    originalId === null
      ? [...project.quests, cleaned]
      : project.quests.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, quests: collection }, cleaned, knownResources);
}

export function deleteQuest(project: Project, id: string): RpgDeleteOutcome {
  const item = project.quests.find((entry) => entry.id === id);
  return deleteFromCollection(project, project.quests, id, 'quests', item?.name ?? id, []);
}

// ---------------------------------------------------------------------------
// Economia
// ---------------------------------------------------------------------------

export function saveEconomy(
  project: Project,
  economy: EconomyConfig,
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<EconomyConfig> {
  const cleaned: EconomyConfig = {
    startingMoney: economy.startingMoney,
    currencyName: economy.currencyName.trim().slice(0, 30),
  };
  return finish({ ...project, economy: cleaned }, cleaned, knownResources);
}

// ---------------------------------------------------------------------------
// Encuentros por mapa
// ---------------------------------------------------------------------------

export function saveMapEncounters(
  project: Project,
  mapId: string,
  encounters: readonly MapEncounter[],
  knownResources?: readonly KnownProjectResource[],
): RpgSaveOutcome<readonly MapEncounter[]> {
  if (!project.maps.some((map) => map.id === mapId)) return fail('El mapa indicado no existe.');
  const cleaned = encounters.map((encounter) => ({
    speciesId: encounter.speciesId,
    minLevel: encounter.minLevel,
    maxLevel: encounter.maxLevel,
    weight: encounter.weight,
  }));
  const maps = project.maps.map((map) => {
    if (map.id !== mapId) return map;
    if (cleaned.length === 0) {
      const { encounters: _removed, ...rest } = map;
      return rest;
    }
    return { ...map, encounters: cleaned };
  });
  return finish({ ...project, maps }, cleaned, knownResources);
}
