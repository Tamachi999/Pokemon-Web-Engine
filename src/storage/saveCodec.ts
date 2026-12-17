// Codec puro del guardado local. Sin DOM ni Phaser: todo se puede probar con Vitest.

import { isDirection, type Direction } from '../shared/grid';

export const SAVE_FORMAT_VERSION = 1 as const;

export interface GameFlags {
  readonly talkedToNpc: boolean;
  readonly readSign: boolean;
  readonly interactions: number;
}

export interface GameSnapshot {
  readonly mapId: string;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly direction: Direction;
  };
  readonly flags: GameFlags;
}

export interface GameSave extends GameSnapshot {
  readonly formatVersion: typeof SAVE_FORMAT_VERSION;
  readonly projectId: string;
  readonly savedAt: string;
}

export function createInitialFlags(): GameFlags {
  return { talkedToNpc: false, readSign: false, interactions: 0 };
}

export function createSave(projectId: string, snapshot: GameSnapshot, savedAt: string): GameSave {
  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId,
    mapId: snapshot.mapId,
    player: { ...snapshot.player },
    flags: { ...snapshot.flags },
    savedAt,
  };
}

export function serializeSave(save: GameSave): string {
  return JSON.stringify(save);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Valida y migra un guardado ya deserializado.
 * Por ahora solo existe la version 1; las versiones futuras se migraran aqui.
 */
export function migrateSave(value: unknown): GameSave | null {
  if (!isRecord(value)) return null;
  if (value.formatVersion !== SAVE_FORMAT_VERSION) return null;
  if (!isNonEmptyString(value.projectId)) return null;
  if (!isNonEmptyString(value.mapId)) return null;
  if (!isNonEmptyString(value.savedAt) || Number.isNaN(Date.parse(value.savedAt))) return null;
  if (!isRecord(value.player)) return null;
  if (!isNonNegativeFinite(value.player.x) || !isNonNegativeFinite(value.player.y)) return null;
  if (!isDirection(value.player.direction)) return null;
  if (!isRecord(value.flags)) return null;
  if (typeof value.flags.talkedToNpc !== 'boolean') return null;
  if (typeof value.flags.readSign !== 'boolean') return null;
  if (
    typeof value.flags.interactions !== 'number' ||
    !Number.isInteger(value.flags.interactions) ||
    value.flags.interactions < 0
  ) {
    return null;
  }

  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId: value.projectId,
    mapId: value.mapId,
    player: {
      x: value.player.x,
      y: value.player.y,
      direction: value.player.direction,
    },
    flags: {
      talkedToNpc: value.flags.talkedToNpc,
      readSign: value.flags.readSign,
      interactions: value.flags.interactions,
    },
    savedAt: value.savedAt,
  };
}

export function parseSave(raw: string): GameSave | null {
  try {
    return migrateSave(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}
