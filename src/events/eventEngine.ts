// Motor de eventos y scripts controlados (Fase 6, D-030). Puro: evalua
// condiciones, ejecuta acciones de eventos del mapa y el DSL de scripts sin
// eval ni acceso al navegador.

import {
  EVENT_VARIABLE_MAX,
  EVENT_VARIABLE_PATTERN,
  MAX_EVENT_VARIABLES,
  type EventAction,
  type EventCondition,
  type MapEventDef,
  type Project,
  type ProjectMap,
} from '../projects/model';
import type { Direction } from '../shared/grid';
import { addItem, addMoney, itemCount } from '../rpg/inventory';
import { recordQuestEvent, type RpgState } from '../rpg/gameState';
import { parseScript, type ScriptAction, type ScriptCondition, type ScriptStep } from './scriptParser';

export interface EventDialogue {
  readonly speaker: string | null;
  readonly text: string;
}

export interface EventAnimation {
  readonly animationKey: string;
  readonly tileX: number;
  readonly tileY: number;
}

export interface EventTeleport {
  readonly mapId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly direction?: Direction;
}

export interface EventTriggerRequest {
  readonly kind: 'interact' | 'enter-tile' | 'map-start';
  readonly tileX?: number;
  readonly tileY?: number;
}

export interface EventExecutionOutcome {
  readonly state: RpgState;
  readonly dialogues: readonly EventDialogue[];
  readonly soundResourceIds: readonly string[];
  readonly animations: readonly EventAnimation[];
  readonly teleport: EventTeleport | null;
  readonly battleId: string | null;
  readonly completedEventKeys: readonly string[];
  readonly messages: readonly string[];
  readonly errors: readonly string[];
  /** True si el evento se ejecuto (condiciones cumplidas y no completado antes). */
  readonly executed: boolean;
}

export function eventKey(mapId: string, eventId: string): string {
  return `${mapId}:${eventId}`;
}

export function eventConditionsMet(
  project: Project,
  state: RpgState,
  conditions: readonly EventCondition[],
): boolean {
  for (const condition of conditions) {
    if (condition.kind === 'quest-completed') {
      if (!project.quests.some((quest) => quest.id === condition.questId)) return false;
      if (!state.quests[condition.questId]?.completed) return false;
    } else if (condition.kind === 'has-item') {
      if (itemCount(state.bag, condition.itemId) < condition.quantity) return false;
    } else if (condition.kind === 'variable-equals') {
      const current = state.variables[condition.name] ?? 0;
      if (current !== condition.value) return false;
    }
  }
  return true;
}

export function eventTriggerMatches(event: MapEventDef, request: EventTriggerRequest): boolean {
  if (event.trigger.kind !== request.kind) return false;
  if (event.trigger.kind === 'map-start') return true;
  if (request.tileX === undefined || request.tileY === undefined) return false;
  return event.trigger.tileX === request.tileX && event.trigger.tileY === request.tileY;
}

/** Eventos del mapa que deben ejecutarse para el disparador indicado. */
export function matchingEvents(
  project: Project,
  map: ProjectMap,
  state: RpgState,
  request: EventTriggerRequest,
): MapEventDef[] {
  const events = map.events ?? [];
  const result: MapEventDef[] = [];
  for (const event of events) {
    if (!eventTriggerMatches(event, request)) continue;
    if (event.once && state.completedEvents.includes(eventKey(map.id, event.id))) continue;
    if (!eventConditionsMet(project, state, event.conditions)) continue;
    result.push(event);
  }
  return result;
}

function scriptConditionMet(project: Project, state: RpgState, condition: ScriptCondition): boolean {
  let value = false;
  if (condition.kind === 'quest-completed') {
    value = project.quests.some((quest) => quest.id === condition.questId) && Boolean(state.quests[condition.questId]?.completed);
  } else if (condition.kind === 'has-item') {
    value = itemCount(state.bag, condition.itemId) >= condition.quantity;
  } else if (condition.kind === 'variable-equals') {
    value = (state.variables[condition.name] ?? 0) === condition.value;
  }
  return condition.negated ? !value : value;
}

interface ExecutionAccumulator {
  state: RpgState;
  dialogues: EventDialogue[];
  soundResourceIds: string[];
  animations: EventAnimation[];
  teleport: EventTeleport | null;
  battleId: string | null;
  completedEventKeys: string[];
  messages: string[];
  errors: string[];
  stopped: boolean;
}

function setVariable(state: RpgState, name: string, mode: 'set' | 'add', value: number): RpgState | null {
  if (!EVENT_VARIABLE_PATTERN.test(name)) return null;
  if (!Number.isInteger(value) || Math.abs(value) > EVENT_VARIABLE_MAX) return null;
  const existing = state.variables[name];
  if (existing === undefined && Object.keys(state.variables).length >= MAX_EVENT_VARIABLES) return null;
  const nextValue = mode === 'set' ? value : (existing ?? 0) + value;
  if (Math.abs(nextValue) > EVENT_VARIABLE_MAX) return null;
  return { ...state, variables: { ...state.variables, [name]: nextValue } };
}

function executeAction(
  project: Project,
  acc: ExecutionAccumulator,
  action: EventAction | (ScriptAction & { readonly speaker?: string }),
): void {
  if (acc.stopped) return;
  switch (action.kind) {
    case 'dialogue': {
      if (action.text.trim().length === 0) {
        acc.errors.push('Diálogo vacío ignorado.');
        return;
      }
      const speaker = 'speaker' in action && typeof action.speaker === 'string' && action.speaker.trim().length > 0
        ? action.speaker
        : null;
      acc.dialogues.push({ speaker, text: action.text });
      return;
    }
    case 'give-item': {
      const item = project.items.find((entry) => entry.id === action.itemId);
      if (!item) {
        acc.errors.push(`Objeto inexistente: ${action.itemId}.`);
        return;
      }
      const added = addItem(acc.state.bag, item.id, action.quantity);
      if (!added.ok) {
        acc.messages.push(added.error);
        return;
      }
      acc.state = { ...acc.state, bag: added.bag };
      acc.messages.push(`Recibiste ${item.name} ×${action.quantity}.`);
      const quest = recordQuestEvent(project, acc.state, { kind: 'item', itemId: item.id });
      acc.state = quest.state;
      acc.messages.push(...quest.messages);
      return;
    }
    case 'give-money': {
      if (!Number.isInteger(action.amount) || action.amount <= 0) {
        acc.errors.push('Cantidad de dinero inválida.');
        return;
      }
      acc.state = { ...acc.state, bag: addMoney(acc.state.bag, action.amount) };
      acc.messages.push(`Recibiste ${action.amount} ${project.economy.currencyName}.`);
      return;
    }
    case 'set-variable': {
      const next = setVariable(acc.state, action.name, action.mode, action.value);
      if (!next) {
        acc.errors.push(`No se pudo actualizar la variable «${action.name}».`);
        return;
      }
      acc.state = next;
      return;
    }
    case 'start-battle': {
      if (!project.battles.some((battle) => battle.id === action.battleId)) {
        acc.errors.push(`Combate inexistente: ${action.battleId}.`);
        return;
      }
      acc.battleId = action.battleId;
      acc.stopped = true;
      return;
    }
    case 'play-sound': {
      if (!project.resources.includes(action.resourceId)) {
        acc.errors.push(`Recurso de sonido no declarado: ${action.resourceId}.`);
        return;
      }
      acc.soundResourceIds.push(action.resourceId);
      return;
    }
    case 'play-animation': {
      if (!project.animations.some((animation) => animation.key === action.animationKey)) {
        acc.errors.push(`Animación inexistente: ${action.animationKey}.`);
        return;
      }
      acc.animations.push({ animationKey: action.animationKey, tileX: action.tileX, tileY: action.tileY });
      return;
    }
    case 'teleport': {
      if (!project.maps.some((map) => map.id === action.mapId)) {
        acc.errors.push(`Mapa inexistente: ${action.mapId}.`);
        return;
      }
      const target = project.maps.find((map) => map.id === action.mapId);
      if (target && (action.tileX < 0 || action.tileY < 0 || action.tileX >= target.width || action.tileY >= target.height)) {
        acc.errors.push('Destino de teletransporte fuera del mapa.');
        return;
      }
      acc.teleport = {
        mapId: action.mapId,
        tileX: action.tileX,
        tileY: action.tileY,
        ...(action.direction ? { direction: action.direction } : {}),
      };
      acc.stopped = true;
      return;
    }
    case 'run-script': {
      const script = project.scripts.find((entry) => entry.id === action.scriptId);
      if (!script) {
        acc.errors.push(`Script inexistente: ${action.scriptId}.`);
        return;
      }
      const parsed = parseScript(script.code);
      if (!parsed.ok) {
        acc.errors.push(...parsed.errors);
        return;
      }
      executeSteps(project, acc, parsed.steps);
      return;
    }
    default:
      acc.errors.push('Acción de evento desconocida.');
  }
}

function scriptActionToEventAction(action: ScriptAction): ScriptAction {
  return action;
}

function executeSteps(project: Project, acc: ExecutionAccumulator, steps: readonly ScriptStep[]): void {
  for (const step of steps) {
    if (acc.stopped) return;
    if (step.kind === 'action') {
      executeAction(project, acc, scriptActionToEventAction(step.action));
      continue;
    }
    if (scriptConditionMet(project, acc.state, step.condition)) {
      executeSteps(project, acc, step.thenSteps);
    } else {
      executeSteps(project, acc, step.elseSteps);
    }
  }
}

function baseAccumulator(state: RpgState): ExecutionAccumulator {
  return {
    state,
    dialogues: [],
    soundResourceIds: [],
    animations: [],
    teleport: null,
    battleId: null,
    completedEventKeys: [],
    messages: [],
    errors: [],
    stopped: false,
  };
}

function finalize(acc: ExecutionAccumulator, executed: boolean): EventExecutionOutcome {
  return {
    state: acc.state,
    dialogues: acc.dialogues,
    soundResourceIds: acc.soundResourceIds,
    animations: acc.animations,
    teleport: acc.teleport,
    battleId: acc.battleId,
    completedEventKeys: acc.completedEventKeys,
    messages: acc.messages,
    errors: acc.errors,
    executed,
  };
}

/** Ejecuta un evento concreto del mapa si sus condiciones se cumplen. */
export function executeMapEvent(
  project: Project,
  state: RpgState,
  mapId: string,
  event: MapEventDef,
): EventExecutionOutcome {
  const key = eventKey(mapId, event.id);
  if (event.once && state.completedEvents.includes(key)) {
    return finalize(baseAccumulator(state), false);
  }
  if (!eventConditionsMet(project, state, event.conditions)) {
    return finalize(baseAccumulator(state), false);
  }
  const acc = baseAccumulator(state);
  if (event.once) {
    acc.state = { ...acc.state, completedEvents: [...acc.state.completedEvents, key] };
    acc.completedEventKeys.push(key);
  }
  for (const action of event.actions) {
    if (acc.stopped) break;
    executeAction(project, acc, action);
  }
  return finalize(acc, true);
}

/** Ejecuta un script aislado (utilidad para pruebas y vista previa). */
export function executeScript(project: Project, state: RpgState, scriptId: string): EventExecutionOutcome {
  const script = project.scripts.find((entry) => entry.id === scriptId);
  if (!script) {
    const acc = baseAccumulator(state);
    acc.errors.push(`Script inexistente: ${scriptId}.`);
    return finalize(acc, false);
  }
  const parsed = parseScript(script.code);
  if (!parsed.ok) {
    const acc = baseAccumulator(state);
    acc.errors.push(...parsed.errors);
    return finalize(acc, false);
  }
  const acc = baseAccumulator(state);
  executeSteps(project, acc, parsed.steps);
  return finalize(acc, true);
}

/** Ejecuta en orden todos los eventos disparados por una peticion. */
export function executeTriggeredEvents(
  project: Project,
  map: ProjectMap,
  state: RpgState,
  request: EventTriggerRequest,
): EventExecutionOutcome {
  const acc = baseAccumulator(state);
  let executed = false;
  for (const event of matchingEvents(project, map, acc.state, request)) {
    if (acc.stopped) break;
    const key = eventKey(map.id, event.id);
    if (event.once) {
      acc.state = { ...acc.state, completedEvents: [...acc.state.completedEvents, key] };
      acc.completedEventKeys.push(key);
    }
    executed = true;
    for (const action of event.actions) {
      if (acc.stopped) break;
      executeAction(project, acc, action);
    }
  }
  return finalize(acc, executed);
}

/** Une los dialogos en un texto plano (utilidad para la UI). */
export function formatEventDialogues(dialogues: readonly EventDialogue[]): string {
  return dialogues.map((dialogue) => dialogue.text).join('\n');
}
