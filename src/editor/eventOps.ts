// Operaciones puras del editor de eventos y combates (Fase 6, D-030):
// habilidades, combates de entrenador, scripts y eventos por mapa. Todas
// validan el proyecto candidato con validateProject antes de devolverlo.

import { RESOURCE_LIBRARY } from '../assets/library';
import {
  BATTLE_STATUSES,
  RPG_ID_PATTERN,
  RPG_NAME_MAX,
  type AbilityDef,
  type BattleDef,
  type MapEventDef,
  type Project,
  type ScriptDef,
} from '../projects/model';
import type { KnownProjectResource } from '../projects/validate';
import { validateProject } from '../projects/validate';
import { parseScript, type ScriptStep } from '../events/scriptParser';
import { uniqueRpgId } from './rpgOps';

export type EventSaveOutcome<T> =
  | { readonly ok: true; readonly project: Project; readonly value: T }
  | { readonly ok: false; readonly error: string };

export type EventDeleteOutcome =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly error: string };

const DEFAULT_KNOWN_RESOURCES: readonly KnownProjectResource[] = RESOURCE_LIBRARY.map((resource) => ({
  id: resource.id,
  category: resource.category,
  ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
}));

function fail(error: string): { readonly ok: false; readonly error: string } {
  return { ok: false, error };
}

function finish<T>(
  candidate: Project,
  value: T,
  knownResources?: readonly KnownProjectResource[],
): EventSaveOutcome<T> {
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate, value };
}

function cleanId(id: string): string {
  return id.trim();
}

function checkUnique(
  items: readonly { readonly id: string }[],
  id: string,
  originalId: string | null,
  label: string,
): string | null {
  const clean = cleanId(id);
  if (!RPG_ID_PATTERN.test(clean)) {
    return `El ID de ${label} no es válido (minúsculas, números y guiones; debe empezar por letra).`;
  }
  if (originalId === null) {
    if (items.some((item) => item.id === clean)) return `Ya existe un registro con el ID «${clean}».`;
  } else {
    if (clean !== originalId) return 'El ID no se puede cambiar una vez creado; duplícalo o crea uno nuevo.';
    if (!items.some((item) => item.id === originalId)) return `El registro «${originalId}» ya no existe en el borrador.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Habilidades
// ---------------------------------------------------------------------------

export function emptyAbility(project: Project): AbilityDef {
  return {
    id: uniqueRpgId(project.abilities.map((ability) => ability.id), 'nueva-habilidad', 'habilidad'),
    name: 'Nueva habilidad',
    description: 'Descripción de la habilidad.',
    effect: { kind: 'status-immunity', status: 'poison' },
  };
}

export function abilityUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const creature of project.creatures) {
    if (creature.abilityId === id) uses.push(`criatura «${creature.name}»`);
  }
  return uses;
}

export function saveAbility(
  project: Project,
  originalId: string | null,
  ability: AbilityDef,
  knownResources?: readonly KnownProjectResource[],
): EventSaveOutcome<AbilityDef> {
  const problem = checkUnique(project.abilities, ability.id, originalId, 'la habilidad');
  if (problem) return fail(problem);
  const cleaned: AbilityDef = {
    id: cleanId(ability.id),
    name: ability.name.trim().slice(0, RPG_NAME_MAX),
    description: ability.description.trim().slice(0, 300),
    effect:
      ability.effect.kind === 'type-boost'
        ? { kind: 'type-boost', typeId: ability.effect.typeId, percent: ability.effect.percent }
        : ability.effect.kind === 'status-immunity'
          ? { kind: 'status-immunity', status: ability.effect.status }
          : { kind: 'pinch-boost', stat: ability.effect.stat, percent: ability.effect.percent },
  };
  const abilities =
    originalId === null
      ? [...project.abilities, cleaned]
      : project.abilities.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, abilities }, cleaned, knownResources);
}

export function deleteAbility(
  project: Project,
  id: string,
  knownResources?: readonly KnownProjectResource[],
): EventDeleteOutcome {
  const ability = project.abilities.find((entry) => entry.id === id);
  if (!ability) return fail(`La habilidad «${id}» no existe en el borrador.`);
  const uses = abilityUsage(project, id);
  if (uses.length > 0) return fail(`No se puede eliminar «${ability.name}»: la usa ${uses.join(', ')}.`);
  const candidate = { ...project, abilities: project.abilities.filter((entry) => entry.id !== id) };
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate };
}

export function isBattleStatusValue(value: string): boolean {
  return (BATTLE_STATUSES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Referencias en scripts (para proteger borrados)
// ---------------------------------------------------------------------------

function walkScriptSteps(steps: readonly ScriptStep[], visit: (action: ScriptStep & { kind: 'action' }) => void): void {
  for (const step of steps) {
    if (step.kind === 'action') visit(step);
    else {
      walkScriptSteps(step.thenSteps, visit);
      walkScriptSteps(step.elseSteps, visit);
    }
  }
}

export function scriptUsageOfBattle(project: Project, battleId: string): string[] {
  const uses: string[] = [];
  for (const script of project.scripts) {
    const parsed = parseScript(script.code);
    if (!parsed.ok) continue;
    let found = false;
    walkScriptSteps(parsed.steps, (step) => {
      if (step.action.kind === 'start-battle' && step.action.battleId === battleId) found = true;
    });
    if (found) uses.push(`script «${script.name}»`);
  }
  return uses;
}

export function scriptUsageOfSound(project: Project, resourceId: string): string[] {
  const uses: string[] = [];
  for (const script of project.scripts) {
    const parsed = parseScript(script.code);
    if (!parsed.ok) continue;
    let found = false;
    walkScriptSteps(parsed.steps, (step) => {
      if (step.action.kind === 'play-sound' && step.action.resourceId === resourceId) found = true;
    });
    if (found) uses.push(`script «${script.name}»`);
  }
  return uses;
}

export function scriptUsageOfAnimation(project: Project, animationKey: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    for (const event of map.events ?? []) {
      if (event.actions.some((action) => action.kind === 'play-animation' && action.animationKey === animationKey)) {
        uses.push(`evento «${event.name}» (${map.name})`);
      }
    }
  }
  for (const script of project.scripts) {
    const parsed = parseScript(script.code);
    if (!parsed.ok) continue;
    let found = false;
    walkScriptSteps(parsed.steps, (step) => {
      if (step.action.kind === 'play-animation' && step.action.animationKey === animationKey) found = true;
    });
    if (found) uses.push(`script «${script.name}»`);
  }
  return uses;
}

// ---------------------------------------------------------------------------
// Combates de entrenador
// ---------------------------------------------------------------------------

export function emptyBattle(project: Project): BattleDef {
  const species = project.creatures[0]?.id ?? 'brote';
  return {
    id: uniqueRpgId(project.battles.map((battle) => battle.id), 'nuevo-combate', 'combate'),
    name: 'Nuevo combate',
    kind: 'single',
    enemies: [{ speciesId: species, level: 5 }],
    rewardMoney: 100,
    intro: '¡Empieza el combate!',
    victoryText: '¡Has ganado!',
    defeatText: 'Has perdido el combate.',
  };
}

export function battleUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    for (const event of map.events ?? []) {
      if (event.actions.some((action) => action.kind === 'start-battle' && action.battleId === id)) {
        uses.push(`evento «${event.name}» (${map.name})`);
      }
    }
  }
  uses.push(...scriptUsageOfBattle(project, id));
  return uses;
}

export function saveBattle(
  project: Project,
  originalId: string | null,
  battle: BattleDef,
  knownResources?: readonly KnownProjectResource[],
): EventSaveOutcome<BattleDef> {
  const problem = checkUnique(project.battles, battle.id, originalId, 'el combate');
  if (problem) return fail(problem);
  const cleaned: BattleDef = {
    id: cleanId(battle.id),
    name: battle.name.trim().slice(0, RPG_NAME_MAX),
    kind: battle.kind,
    enemies: battle.enemies.map((enemy) => ({ speciesId: enemy.speciesId, level: enemy.level })),
    rewardMoney: battle.rewardMoney,
    intro: battle.intro.trim(),
    victoryText: battle.victoryText.trim(),
    defeatText: battle.defeatText.trim(),
  };
  const battles =
    originalId === null
      ? [...project.battles, cleaned]
      : project.battles.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, battles }, cleaned, knownResources);
}

export function deleteBattle(
  project: Project,
  id: string,
  knownResources?: readonly KnownProjectResource[],
): EventDeleteOutcome {
  const battle = project.battles.find((entry) => entry.id === id);
  if (!battle) return fail(`El combate «${id}» no existe en el borrador.`);
  const uses = battleUsage(project, id);
  if (uses.length > 0) return fail(`No se puede eliminar «${battle.name}»: lo usa ${uses.join(', ')}.`);
  const candidate = { ...project, battles: project.battles.filter((entry) => entry.id !== id) };
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate };
}

// ---------------------------------------------------------------------------
// Scripts
// ---------------------------------------------------------------------------

export function emptyScript(project: Project): ScriptDef {
  return {
    id: uniqueRpgId(project.scripts.map((script) => script.id), 'nuevo-script', 'script'),
    name: 'Nuevo script',
    code: 'say "Hola."',
  };
}

export function scriptUsage(project: Project, id: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    for (const event of map.events ?? []) {
      if (event.actions.some((action) => action.kind === 'run-script' && action.scriptId === id)) {
        uses.push(`evento «${event.name}» (${map.name})`);
      }
    }
  }
  return uses;
}

export function saveScript(
  project: Project,
  originalId: string | null,
  script: ScriptDef,
  knownResources?: readonly KnownProjectResource[],
): EventSaveOutcome<ScriptDef> {
  const problem = checkUnique(project.scripts, script.id, originalId, 'el script');
  if (problem) return fail(problem);
  const parsed = parseScript(script.code);
  if (!parsed.ok) return fail(parsed.errors.join(' '));
  const cleaned: ScriptDef = {
    id: cleanId(script.id),
    name: script.name.trim().slice(0, RPG_NAME_MAX),
    code: script.code,
  };
  const scripts =
    originalId === null
      ? [...project.scripts, cleaned]
      : project.scripts.map((entry) => (entry.id === originalId ? cleaned : entry));
  return finish({ ...project, scripts }, cleaned, knownResources);
}

export function deleteScript(
  project: Project,
  id: string,
  knownResources?: readonly KnownProjectResource[],
): EventDeleteOutcome {
  const script = project.scripts.find((entry) => entry.id === id);
  if (!script) return fail(`El script «${id}» no existe en el borrador.`);
  const uses = scriptUsage(project, id);
  if (uses.length > 0) return fail(`No se puede eliminar «${script.name}»: lo usa ${uses.join(', ')}.`);
  const candidate = { ...project, scripts: project.scripts.filter((entry) => entry.id !== id) };
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate };
}

// ---------------------------------------------------------------------------
// Eventos por mapa
// ---------------------------------------------------------------------------

export function emptyMapEvent(project: Project, mapId: string): MapEventDef {
  const map = project.maps.find((entry) => entry.id === mapId);
  const taken = (map?.events ?? []).map((event) => event.id);
  const spawn = map?.playerSpawn;
  return {
    id: uniqueRpgId(taken, 'nuevo-evento', 'evento'),
    name: 'Nuevo evento',
    trigger: { kind: 'interact', tileX: spawn?.tileX ?? 0, tileY: spawn?.tileY ?? 0 },
    conditions: [],
    actions: [{ kind: 'dialogue', text: 'Escribe aquí el texto del evento.' }],
    once: false,
  };
}

export function saveMapEvent(
  project: Project,
  mapId: string,
  originalId: string | null,
  event: MapEventDef,
  knownResources?: readonly KnownProjectResource[],
): EventSaveOutcome<MapEventDef> {
  const map = project.maps.find((entry) => entry.id === mapId);
  if (!map) return fail(`El mapa «${mapId}» no existe en el borrador.`);
  const events = map.events ?? [];
  const problem = checkUnique(events, event.id, originalId, 'el evento');
  if (problem) return fail(problem);
  const cleaned: MapEventDef = {
    ...event,
    id: cleanId(event.id),
    name: event.name.trim().slice(0, RPG_NAME_MAX),
    conditions: event.conditions.map((condition) => ({ ...condition })),
    actions: event.actions.map((action) => ({ ...action })),
  };
  const nextEvents =
    originalId === null
      ? [...events, cleaned]
      : events.map((entry) => (entry.id === originalId ? cleaned : entry));
  const candidate: Project = {
    ...project,
    maps: project.maps.map((entry) => (entry.id === mapId ? { ...entry, events: nextEvents } : entry)),
  };
  return finish(candidate, cleaned, knownResources);
}

export function deleteMapEvent(
  project: Project,
  mapId: string,
  eventId: string,
  knownResources?: readonly KnownProjectResource[],
): EventDeleteOutcome {
  const map = project.maps.find((entry) => entry.id === mapId);
  if (!map) return fail(`El mapa «${mapId}» no existe en el borrador.`);
  const events = map.events ?? [];
  const event = events.find((entry) => entry.id === eventId);
  if (!event) return fail(`El evento «${eventId}» no existe en ese mapa.`);
  const candidate: Project = {
    ...project,
    maps: project.maps.map((entry) =>
      entry.id === mapId ? { ...entry, events: events.filter((item) => item.id !== eventId) } : entry,
    ),
  };
  const validation = validateProject(candidate, knownResources ?? DEFAULT_KNOWN_RESOURCES);
  if (!validation.ok) return fail(validation.errors.join(' '));
  return { ok: true, project: candidate };
}

/** Lista de IDs de condiciones/acciones que usan una variable (para mostrar ayuda). */
export function variableUsage(project: Project, name: string): string[] {
  const uses: string[] = [];
  for (const map of project.maps) {
    for (const event of map.events ?? []) {
      const inConditions = event.conditions.some((condition) => condition.kind === 'variable-equals' && condition.name === name);
      const inActions = event.actions.some((action) => action.kind === 'set-variable' && action.name === name);
      if (inConditions || inActions) uses.push(`evento «${event.name}» (${map.name})`);
    }
  }
  return uses;
}
