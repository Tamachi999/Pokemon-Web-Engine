// Misiones puras (Fase 5, D-027): progreso por eventos y recompensas.

import type { Project, QuestDef, QuestObjective } from '../projects/model';
import { addItem, addMoney, type Bag } from './inventory';

export type QuestEvent =
  | { readonly kind: 'talk'; readonly mapId: string; readonly npcId: string }
  | { readonly kind: 'capture'; readonly speciesId: string }
  | { readonly kind: 'visit-map'; readonly mapId: string }
  | { readonly kind: 'item'; readonly itemId: string };

export interface QuestProgress {
  readonly objectives: Readonly<Record<string, number>>;
  readonly completed: boolean;
}

export type QuestState = Readonly<Record<string, QuestProgress>>;

export function createInitialQuestState(project: Project): QuestState {
  const state: Record<string, QuestProgress> = {};
  for (const quest of project.quests) {
    const objectives: Record<string, number> = {};
    for (const objective of quest.objectives) objectives[objective.id] = 0;
    state[quest.id] = { objectives, completed: false };
  }
  return state;
}

function objectiveRequired(objective: QuestObjective): number {
  return objective.kind === 'visit-map' ? 1 : objective.count;
}

function objectiveMatches(objective: QuestObjective, event: QuestEvent): boolean {
  if (objective.kind !== event.kind) return false;
  if (objective.kind === 'talk' && event.kind === 'talk') {
    return objective.mapId === event.mapId && objective.npcId === event.npcId;
  }
  if (objective.kind === 'capture' && event.kind === 'capture') {
    return objective.speciesId === event.speciesId;
  }
  if (objective.kind === 'visit-map' && event.kind === 'visit-map') {
    return objective.mapId === event.mapId;
  }
  if (objective.kind === 'item' && event.kind === 'item') {
    return objective.itemId === event.itemId;
  }
  return false;
}

export interface QuestApplyResult {
  readonly state: QuestState;
  readonly bag: Bag;
  readonly messages: readonly string[];
}

/**
 * Registra un evento del juego en las misiones activas, completa las que
 * alcanzan todos sus objetivos y entrega sus recompensas una sola vez.
 */
export function applyQuestEvent(
  project: Project,
  state: QuestState,
  bag: Bag,
  event: QuestEvent,
): QuestApplyResult {
  let nextBag = bag;
  const messages: string[] = [];
  const nextState: Record<string, QuestProgress> = { ...state };
  let changed = false;

  for (const quest of project.quests) {
    const current = nextState[quest.id] ?? {
      objectives: Object.fromEntries(quest.objectives.map((objective) => [objective.id, 0])),
      completed: false,
    };
    if (current.completed) continue;
    let questChanged = false;
    const objectives: Record<string, number> = { ...current.objectives };
    for (const objective of quest.objectives) {
      if (!objectiveMatches(objective, event)) continue;
      const required = objectiveRequired(objective);
      const progress = Math.min(required, (objectives[objective.id] ?? 0) + 1);
      if (progress !== objectives[objective.id]) {
        objectives[objective.id] = progress;
        questChanged = true;
      }
    }
    if (!questChanged) continue;
    changed = true;
    const done = quest.objectives.every((objective) => (objectives[objective.id] ?? 0) >= objectiveRequired(objective));
    nextState[quest.id] = { objectives, completed: done };
    if (done) {
      const rewardParts: string[] = [];
      if (quest.rewards.money > 0) {
        nextBag = addMoney(nextBag, quest.rewards.money);
        rewardParts.push(`${quest.rewards.money} ${project.economy.currencyName}`);
      }
      for (const reward of quest.rewards.items) {
        const added = addItem(nextBag, reward.itemId, reward.quantity);
        if (added.ok) {
          nextBag = added.bag;
          const itemName = project.items.find((item) => item.id === reward.itemId)?.name ?? reward.itemId;
          rewardParts.push(`${reward.quantity} × ${itemName}`);
        }
      }
      const rewardText = rewardParts.length > 0 ? ` Recompensa: ${rewardParts.join(', ')}.` : '';
      messages.push(`Misión completada: «${quest.name}».${rewardText}`);
    }
  }

  return { state: changed ? nextState : state, bag: nextBag, messages };
}

export interface QuestViewEntry {
  readonly quest: QuestDef;
  readonly completed: boolean;
  readonly objectives: readonly { readonly objective: QuestObjective; readonly progress: number; readonly required: number }[];
}

/** Vista derivada para la interfaz de misiones. */
export function questEntries(project: Project, state: QuestState): QuestViewEntry[] {
  return project.quests.map((quest) => {
    const progress = state[quest.id];
    return {
      quest,
      completed: progress?.completed ?? false,
      objectives: quest.objectives.map((objective) => ({
        objective,
        progress: progress?.objectives[objective.id] ?? 0,
        required: objectiveRequired(objective),
      })),
    };
  });
}

/** Texto legible de un objetivo con su progreso. */
export function objectiveLabel(
  project: Project,
  objective: QuestObjective,
  progress: number,
  required: number,
): string {
  if (objective.kind === 'talk') {
    const map = project.maps.find((item) => item.id === objective.mapId);
    const npc = map?.npcs.find((item) => item.id === objective.npcId);
    return `Hablar con ${npc?.name ?? objective.npcId} (${progress}/${required})`;
  }
  if (objective.kind === 'capture') {
    const species = project.creatures.find((item) => item.id === objective.speciesId);
    return `Capturar ${species?.name ?? objective.speciesId} (${progress}/${required})`;
  }
  if (objective.kind === 'visit-map') {
    const map = project.maps.find((item) => item.id === objective.mapId);
    return `Visitar ${map?.name ?? objective.mapId} (${progress}/${required})`;
  }
  const item = project.items.find((entry) => entry.id === objective.itemId);
  return `Conseguir ${item?.name ?? objective.itemId} (${progress}/${required})`;
}
