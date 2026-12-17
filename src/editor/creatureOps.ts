// Operaciones puras del editor de criaturas (Fase 5, D-027).
// Las criaturas viven en el proyecto (CreatureDef) y referencian tipos,
// movimientos y recursos de la biblioteca.

import { RESOURCE_LIBRARY } from '../assets/library';
import {
  RPG_ID_PATTERN,
  RPG_NAME_MAX,
  type CreatureDef,
  type Project,
} from '../projects/model';
import { validateProject, type KnownProjectResource } from '../projects/validate';

export type CreatureSaveOutcome =
  | { readonly ok: true; readonly project: Project; readonly creature: CreatureDef }
  | { readonly ok: false; readonly error: string };

export type CreatureDeleteOutcome =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly error: string };

const DEFAULT_KNOWN_RESOURCES: readonly KnownProjectResource[] = RESOURCE_LIBRARY.map((resource) => ({
  id: resource.id,
  category: resource.category,
  ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
}));

/** Convierte un texto libre en un ID RPG valido (minusculas, guiones, sin acentos). */
export function normalizeCreatureId(input: string): string {
  const base = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (base.length === 0) return 'criatura';
  return RPG_ID_PATTERN.test(base) ? base : `c-${base}`.slice(0, 40);
}

/** Genera un ID de criatura unico a partir de una base. */
export function uniqueCreatureId(project: Project, base: string): string {
  const root = normalizeCreatureId(base).replace(/-+$/g, '').slice(0, 32) || 'criatura';
  const taken = new Set(project.creatures.map((creature) => creature.id));
  if (!taken.has(root)) return root;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${root}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`.slice(0, 40);
}

/** Referencias del proyecto que impiden borrar una criatura. */
export function creatureUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    if (map.encounters?.some((encounter) => encounter.speciesId === id)) {
      uses.push(`mapa «${map.name}» (encuentros)`);
    }
  }
  for (const creature of project.creatures) {
    if (creature.id !== id && creature.evolutions.some((evolution) => evolution.toId === id)) {
      uses.push(`evolución de «${creature.name}»`);
    }
  }
  for (const quest of project.quests) {
    if (
      quest.objectives.some(
        (objective) => objective.kind === 'capture' && objective.speciesId === id,
      )
    ) {
      uses.push(`misión «${quest.name}»`);
    }
  }
  return uses;
}

/** Criatura nueva con valores por defecto coherentes con los tipos/movimientos existentes. */
export function emptyCreature(project: Project): CreatureDef {
  const typeId = project.creatureTypes[0]?.id ?? 'normal';
  const moveId = project.moves[0]?.id ?? 'placaje';
  return {
    id: uniqueCreatureId(project, 'nueva-criatura'),
    name: 'Nueva criatura',
    description: 'Descripción pendiente.',
    typeIds: [typeId],
    baseStats: { hp: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    catchRate: 190,
    baseExperience: 60,
    growthCurve: 'medium',
    learnset: [{ level: 1, moveId }],
    evolutions: [],
    breeding: { eggGroups: ['desconocido'], cycles: 20 },
    rarity: 'common',
    habitat: 'Desconocido',
  };
}

function creatureErrors(
  project: Project,
  knownResources: readonly KnownProjectResource[] | undefined,
): string[] {
  const result = validateProject(project, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (result.ok) return [];
  const creatureSpecific = result.errors.filter((error) => error.startsWith('creatures['));
  return creatureSpecific.length > 0 ? creatureSpecific : [...result.errors];
}

/**
 * Crea (originalId null) o actualiza una criatura del proyecto. El ID es
 * inmutable una vez creada; declara automaticamente en `resources` el sprite y
 * el sonido opcionales si faltaban.
 */
export function saveCreature(
  project: Project,
  originalId: string | null,
  creature: CreatureDef,
  knownResources?: readonly KnownProjectResource[],
): CreatureSaveOutcome {
  const trimmed: CreatureDef = {
    ...creature,
    id: creature.id.trim(),
    name: creature.name.trim(),
    description: creature.description.trim(),
    habitat: creature.habitat.trim(),
  };
  if (originalId === null) {
    if (project.creatures.some((item) => item.id === trimmed.id)) {
      return { ok: false, error: `Ya existe una criatura con el ID «${trimmed.id}».` };
    }
  } else {
    if (trimmed.id !== originalId) {
      return { ok: false, error: 'El ID de una criatura existente no se puede cambiar; duplícala para crear otra.' };
    }
    if (!project.creatures.some((item) => item.id === originalId)) {
      return { ok: false, error: `La criatura «${originalId}» ya no existe en el borrador.` };
    }
  }
  const extraResources = [trimmed.spriteResourceId, trimmed.cryResourceId].filter(
    (id): id is string => typeof id === 'string' && id.length > 0 && !project.resources.includes(id),
  );
  const creatures =
    originalId === null
      ? [...project.creatures, trimmed]
      : project.creatures.map((item) => (item.id === originalId ? trimmed : item));
  const candidate: Project = {
    ...project,
    resources: extraResources.length > 0 ? [...project.resources, ...extraResources] : project.resources,
    creatures,
  };
  const errors = creatureErrors(candidate, knownResources);
  if (errors.length > 0) return { ok: false, error: errors.join(' ') };
  return { ok: true, project: candidate, creature: trimmed };
}

/** Borra una criatura si ninguna otra parte del proyecto la referencia. */
export function deleteCreature(project: Project, id: string): CreatureDeleteOutcome {
  const creature = project.creatures.find((item) => item.id === id);
  if (!creature) return { ok: false, error: 'La criatura seleccionada no existe en el borrador.' };
  const uses = creatureUsage(project, id);
  if (uses.length > 0) {
    return {
      ok: false,
      error: `No se puede eliminar «${creature.name}»: lo usa ${uses.join(', ')}.`,
    };
  }
  return {
    ok: true,
    project: { ...project, creatures: project.creatures.filter((item) => item.id !== id) },
  };
}

/** Duplica una criatura con un ID nuevo y sin evoluciones (para editarla aparte). */
export function duplicateCreature(
  project: Project,
  id: string,
  knownResources?: readonly KnownProjectResource[],
): CreatureSaveOutcome {
  const source = project.creatures.find((item) => item.id === id);
  if (!source) return { ok: false, error: 'La criatura seleccionada no existe en el borrador.' };
  const copy: CreatureDef = {
    ...structuredClone(source),
    id: uniqueCreatureId(project, `${source.id}-copia`),
    name: `${source.name} (copia)`.slice(0, RPG_NAME_MAX),
    evolutions: [],
  };
  return saveCreature(project, null, copy, knownResources);
}
