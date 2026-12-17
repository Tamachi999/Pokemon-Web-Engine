// Ajustes del proyecto que se pueden cambiar desde la biblioteca sin editar el
// proyecto base: musica, sprite del protagonista y tileset del mapa.
// Se aplican siempre sobre el proyecto base para que sean reproducibles.

import type { ResourceCategory } from '../assets/library';
import type { LibraryItem } from '../library/model';
import type { Project } from './model';

export type ProjectSlot = 'music' | 'playerSprite' | 'tileset';

export interface ProjectOverrides {
  readonly musicResourceId?: string;
  readonly playerSpriteResourceId?: string;
  readonly tilesetResourceId?: string;
}

export type OverrideKey = keyof ProjectOverrides;

export const EMPTY_OVERRIDES: ProjectOverrides = Object.freeze({});

export const SLOT_OVERRIDE_KEY: Readonly<Record<ProjectSlot, OverrideKey>> = {
  music: 'musicResourceId',
  playerSprite: 'playerSpriteResourceId',
  tileset: 'tilesetResourceId',
};

export const PROJECT_SLOTS: readonly ProjectSlot[] = ['music', 'playerSprite', 'tileset'];

export const SLOT_LABELS: Readonly<Record<ProjectSlot, string>> = {
  music: 'Música del juego',
  playerSprite: 'Sprite del protagonista',
  tileset: 'Tileset del mapa',
};

export const SLOT_REQUIREMENTS: Readonly<Record<ProjectSlot, string>> = {
  music: 'Cualquier recurso de audio de la biblioteca.',
  playerSprite: 'Spritesheet PNG de 48×64 (4 direcciones × 3 fotogramas de 16×16).',
  tileset: 'Tileset PNG de 64×32 (8 tiles de 16×16 en cuadrícula 4×2).',
};

export interface SlotShape {
  readonly width: number;
  readonly height: number;
}

/**
 * Motivo por el que una categoría y tamaño no sirven para una ranura, o null
 * si son compatibles. Se usa tanto al elegir un recurso como al editar su PNG.
 */
export function slotShapeIncompatibility(
  category: ResourceCategory,
  dimensions: SlotShape | undefined,
  slot: ProjectSlot,
): string | null {
  if (slot === 'music') {
    return category === 'audio' ? null : 'Necesita un recurso de audio.';
  }
  if (slot === 'playerSprite') {
    if (category !== 'spritesheet') return 'Necesita un spritesheet de la categoría Personajes.';
    if (dimensions?.width !== 48 || dimensions?.height !== 64) {
      return 'Necesita un spritesheet PNG de 48×64 px.';
    }
    return null;
  }
  if (category !== 'tileset') return 'Necesita un recurso de la categoría Tilesets.';
  if (dimensions?.width !== 64 || dimensions?.height !== 32) {
    return 'Necesita un tileset PNG de 64×32 px.';
  }
  return null;
}

/** Motivo por el que un recurso no sirve para una ranura, o null si es compatible. */
export function slotIncompatibility(item: LibraryItem, slot: ProjectSlot): string | null {
  return slotShapeIncompatibility(item.category, item.dimensions, slot);
}

export function isCompatibleWithSlot(item: LibraryItem, slot: ProjectSlot): boolean {
  return slotIncompatibility(item, slot) === null;
}

/** Recurso que usa actualmente un proyecto (ya con ajustes aplicados) en una ranura. */
export function slotResourceId(project: Project, slot: ProjectSlot): string {
  if (slot === 'music') return project.audio.musicResourceId;
  if (slot === 'playerSprite') return project.player.spriteResourceId;
  return project.tilesets.find((tileset) => tileset.id === project.maps[0]?.tilesetId)?.resourceId
    ?? project.tilesets[0]?.resourceId
    ?? '';
}

/** Aplica los ajustes sobre un proyecto base y devuelve un proyecto nuevo. */
export function applyProjectOverrides(project: Project, overrides: ProjectOverrides): Project {
  let next = project;

  if (overrides.musicResourceId) {
    next = { ...next, audio: { ...next.audio, musicResourceId: overrides.musicResourceId } };
  }

  if (overrides.tilesetResourceId) {
    const tilesetResourceId = overrides.tilesetResourceId;
    next = { ...next, tilesets: next.tilesets.map((tileset) => ({ ...tileset, resourceId: tilesetResourceId })) };
  }

  if (overrides.playerSpriteResourceId) {
    const spriteResourceId = overrides.playerSpriteResourceId;
    const oldSpriteResourceId = project.player.spriteResourceId;
    const walkAnimationKeys = new Set<string>(Object.values(project.player.walkAnimations));
    next = {
      ...next,
      player: { ...next.player, spriteResourceId },
      // Las animaciones de caminar deben leer el mismo spritesheet que el jugador.
      animations: next.animations.map((animation) =>
        walkAnimationKeys.has(animation.key) && animation.resourceId === oldSpriteResourceId
          ? { ...animation, resourceId: spriteResourceId }
          : animation,
      ),
    };
  }

  return next;
}

export function isEmptyOverrides(overrides: ProjectOverrides): boolean {
  return (
    overrides.musicResourceId === undefined &&
    overrides.playerSpriteResourceId === undefined &&
    overrides.tilesetResourceId === undefined
  );
}

/** Valida ajustes procedentes de almacenamiento (JSON no confiable). */
export function parseProjectOverrides(value: unknown): ProjectOverrides | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const overrides: { musicResourceId?: string; playerSpriteResourceId?: string; tilesetResourceId?: string } = {};
  for (const key of ['musicResourceId', 'playerSpriteResourceId', 'tilesetResourceId'] as const) {
    const raw = record[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'string' || raw.trim().length === 0) return null;
    overrides[key] = raw;
  }
  return overrides;
}

/** Elimina ajustes que apuntan a recursos que ya no existen en la biblioteca. */
export function sanitizeProjectOverrides(
  overrides: ProjectOverrides,
  hasResource: (resourceId: string) => boolean,
): ProjectOverrides {
  const clean: { musicResourceId?: string; playerSpriteResourceId?: string; tilesetResourceId?: string } = {};
  if (overrides.musicResourceId && hasResource(overrides.musicResourceId)) {
    clean.musicResourceId = overrides.musicResourceId;
  }
  if (overrides.playerSpriteResourceId && hasResource(overrides.playerSpriteResourceId)) {
    clean.playerSpriteResourceId = overrides.playerSpriteResourceId;
  }
  if (overrides.tilesetResourceId && hasResource(overrides.tilesetResourceId)) {
    clean.tilesetResourceId = overrides.tilesetResourceId;
  }
  return clean;
}

/** Devuelve los ajustes con una ranura cambiada. Si vuelve al recurso por defecto, quita el ajuste. */
export function withSlotOverride(
  overrides: ProjectOverrides,
  baseProject: Project,
  slot: ProjectSlot,
  resourceId: string,
): ProjectOverrides {
  const key = SLOT_OVERRIDE_KEY[slot];
  const next: { musicResourceId?: string; playerSpriteResourceId?: string; tilesetResourceId?: string } = {
    ...overrides,
  };
  if (resourceId === slotResourceId(baseProject, slot)) {
    delete next[key];
  } else {
    next[key] = resourceId;
  }
  return next;
}

/** Ranuras cuyo valor actual procede de un ajuste (no del proyecto base). */
export function overriddenSlots(overrides: ProjectOverrides): ProjectSlot[] {
  return PROJECT_SLOTS.filter((slot) => overrides[SLOT_OVERRIDE_KEY[slot]] !== undefined);
}
