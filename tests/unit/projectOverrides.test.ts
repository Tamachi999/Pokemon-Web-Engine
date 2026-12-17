import { describe, expect, it } from 'vitest';
import { builtinLibraryItems } from '../../src/library/catalog';
import type { LibraryItem } from '../../src/library/model';
import {
  EMPTY_OVERRIDES,
  applyProjectOverrides,
  isEmptyOverrides,
  isCompatibleWithSlot,
  overriddenSlots,
  parseProjectOverrides,
  sanitizeProjectOverrides,
  slotIncompatibility,
  slotResourceId,
  slotShapeIncompatibility,
  withSlotOverride,
} from '../../src/projects/overrides';
import { collectProjectResourceIds } from '../../src/projects/resources';
import { createSampleProject, STARTER_TILESET_ID } from '../../src/projects/sampleProject';
import { validateProject } from '../../src/projects/validate';

function customItem(overrides: Partial<LibraryItem> & { id: string }): LibraryItem {
  return {
    name: overrides.id,
    category: 'spritesheet',
    description: '',
    tags: [],
    format: 'png',
    version: '1.0.0',
    origin: 'imported',
    thumbnailUrl: null,
    previewUrl: `blob:${overrides.id}`,
    ...overrides,
  };
}

const SPRITE_48x64 = customItem({
  id: 'imp-heroe-azul',
  category: 'spritesheet',
  dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
});
const SPRITE_OTHER = customItem({ id: 'imp-icono', dimensions: { width: 32, height: 32 } });
const TILESET_64x32 = customItem({
  id: 'imp-tileset-oscuro',
  category: 'tileset',
  dimensions: { width: 64, height: 32, tileWidth: 16, tileHeight: 16 },
});
const TILESET_OTHER = customItem({
  id: 'imp-tileset-grande',
  category: 'tileset',
  dimensions: { width: 128, height: 64 },
});
const AUDIO = customItem({
  id: 'imp-tema-epico',
  category: 'audio',
  format: 'wav',
  durationSeconds: 10,
});

describe('applyProjectOverrides', () => {
  it('sin ajustes devuelve un proyecto equivalente y no muta el original al aplicar cambios', () => {
    const base = createSampleProject();
    const baseSnapshot = JSON.stringify(base);
    expect(applyProjectOverrides(base, EMPTY_OVERRIDES)).toEqual(base);
    applyProjectOverrides(base, { musicResourceId: AUDIO.id, tilesetResourceId: TILESET_64x32.id });
    expect(JSON.stringify(base)).toBe(baseSnapshot);
  });

  it('cambia la musica del juego sin tocar los recursos declarados', () => {
    const base = createSampleProject();
    const result = applyProjectOverrides(base, { musicResourceId: AUDIO.id });
    expect(result.audio.musicResourceId).toBe(AUDIO.id);
    expect(result.audio.musicVolume).toBe(base.audio.musicVolume);
    expect(result.resources).toEqual(base.resources);
    expect(base.audio.musicResourceId).toBe('audio-town-theme');
  });

  it('cambia el sprite del protagonista y reasigna solo sus animaciones de caminar', () => {
    const base = createSampleProject();
    const result = applyProjectOverrides(base, { playerSpriteResourceId: SPRITE_48x64.id });
    expect(result.player.spriteResourceId).toBe(SPRITE_48x64.id);
    const heroWalk = result.animations.filter((animation) => animation.key.startsWith('hero-walk-'));
    const villagerWalk = result.animations.filter((animation) => animation.key.startsWith('villager-walk-'));
    expect(heroWalk).toHaveLength(4);
    expect(heroWalk.every((animation) => animation.resourceId === SPRITE_48x64.id)).toBe(true);
    expect(villagerWalk.every((animation) => animation.resourceId === 'spritesheet-villager')).toBe(true);
    expect(base.player.spriteResourceId).toBe('spritesheet-hero');
    expect(base.animations.find((animation) => animation.key === 'hero-walk-down')?.resourceId).toBe(
      'spritesheet-hero',
    );
  });

  it('cambia el tileset del mapa', () => {
    const base = createSampleProject();
    const result = applyProjectOverrides(base, { tilesetResourceId: TILESET_64x32.id });
    expect(result.tilesets.find((tileset) => tileset.id === STARTER_TILESET_ID)?.resourceId).toBe(TILESET_64x32.id);
    expect(base.tilesets[0]?.resourceId).toBe('tileset-overworld');
  });

  it('aplica los tres ajustes a la vez y es reproducible sobre el proyecto base', () => {
    const base = createSampleProject();
    const overrides = {
      musicResourceId: AUDIO.id,
      playerSpriteResourceId: SPRITE_48x64.id,
      tilesetResourceId: TILESET_64x32.id,
    };
    const result = applyProjectOverrides(base, overrides);
    expect(result.audio.musicResourceId).toBe(AUDIO.id);
    expect(result.player.spriteResourceId).toBe(SPRITE_48x64.id);
    expect(result.tilesets[0]?.resourceId).toBe(TILESET_64x32.id);
    expect(applyProjectOverrides(base, overrides)).toEqual(result);
  });

  it('el proyecto con ajustes conserva los IDs de recursos que necesita el motor', () => {
    const base = createSampleProject();
    const baseIds = collectProjectResourceIds(base);
    expect(baseIds).toEqual(expect.arrayContaining([...base.resources]));
    expect(new Set(baseIds).size).toBe(baseIds.length);

    const result = applyProjectOverrides(base, {
      musicResourceId: AUDIO.id,
      playerSpriteResourceId: SPRITE_48x64.id,
      tilesetResourceId: TILESET_64x32.id,
    });
    const ids = collectProjectResourceIds(result);
    expect(ids).toEqual(expect.arrayContaining([AUDIO.id, SPRITE_48x64.id, TILESET_64x32.id]));
    expect(ids).toEqual(expect.arrayContaining(baseIds));
  });

  it('el proyecto base con overrides de recursos del manifiesto sigue siendo valido para el validador', () => {
    const base = createSampleProject();
    const result = applyProjectOverrides(base, {
      musicResourceId: 'audio-save',
      playerSpriteResourceId: 'spritesheet-villager',
      tilesetResourceId: 'tileset-overworld',
    });
    const validation = validateProject(result);
    expect(validation.ok).toBe(true);
  });
});

describe('ranuras y compatibilidad', () => {
  const items = builtinLibraryItems();

  it('slotResourceId devuelve el recurso actual de cada ranura', () => {
    const base = createSampleProject();
    expect(slotResourceId(base, 'music')).toBe('audio-town-theme');
    expect(slotResourceId(base, 'playerSprite')).toBe('spritesheet-hero');
    expect(slotResourceId(base, 'tileset')).toBe('tileset-overworld');
  });

  it('clasifica correctamente la compatibilidad de cada ranura', () => {
    expect(isCompatibleWithSlot(AUDIO, 'music')).toBe(true);
    expect(isCompatibleWithSlot(SPRITE_48x64, 'music')).toBe(false);
    expect(isCompatibleWithSlot(SPRITE_48x64, 'playerSprite')).toBe(true);
    expect(isCompatibleWithSlot(TILESET_64x32, 'playerSprite')).toBe(false);
    expect(isCompatibleWithSlot(SPRITE_OTHER, 'playerSprite')).toBe(false);
    expect(isCompatibleWithSlot(TILESET_64x32, 'tileset')).toBe(true);
    expect(isCompatibleWithSlot(TILESET_OTHER, 'tileset')).toBe(false);
    expect(isCompatibleWithSlot(SPRITE_48x64, 'tileset')).toBe(false);

    expect(slotIncompatibility(AUDIO, 'music')).toBeNull();
    expect(slotIncompatibility(SPRITE_48x64, 'music')).toBe('Necesita un recurso de audio.');
    expect(slotIncompatibility(SPRITE_OTHER, 'playerSprite')).toBe('Necesita un spritesheet PNG de 48×64 px.');
    expect(slotIncompatibility(TILESET_OTHER, 'tileset')).toBe('Necesita un tileset PNG de 64×32 px.');

    expect(slotShapeIncompatibility('tileset', { width: 64, height: 32 }, 'tileset')).toBeNull();
    expect(slotShapeIncompatibility('tileset', { width: 48, height: 64 }, 'tileset')).toBe(
      'Necesita un tileset PNG de 64×32 px.',
    );
    expect(slotShapeIncompatibility('spritesheet', { width: 48, height: 64 }, 'playerSprite')).toBeNull();
    expect(slotShapeIncompatibility('spritesheet', { width: 64, height: 32 }, 'playerSprite')).toBe(
      'Necesita un spritesheet PNG de 48×64 px.',
    );
    expect(slotShapeIncompatibility('tileset', { width: 64, height: 32 }, 'playerSprite')).toBe(
      'Necesita un spritesheet de la categoría Personajes.',
    );
    expect(slotShapeIncompatibility('tileset', { width: 48, height: 64 }, 'music')).toBe(
      'Necesita un recurso de audio.',
    );

    for (const item of items) {
      if (item.category === 'audio') expect(isCompatibleWithSlot(item, 'music')).toBe(true);
      if (item.category === 'spritesheet') expect(isCompatibleWithSlot(item, 'playerSprite')).toBe(true);
      if (item.category === 'tileset') expect(isCompatibleWithSlot(item, 'tileset')).toBe(true);
    }
  });

  it('withSlotOverride agrega, conserva y elimina ajustes cuando vuelve al valor por defecto', () => {
    const base = createSampleProject();
    let overrides = withSlotOverride(EMPTY_OVERRIDES, base, 'music', AUDIO.id);
    expect(overrides).toEqual({ musicResourceId: AUDIO.id });

    overrides = withSlotOverride(overrides, base, 'playerSprite', SPRITE_48x64.id);
    expect(overrides).toEqual({ musicResourceId: AUDIO.id, playerSpriteResourceId: SPRITE_48x64.id });

    overrides = withSlotOverride(overrides, base, 'music', 'audio-town-theme');
    expect(overrides).toEqual({ playerSpriteResourceId: SPRITE_48x64.id });
    expect(isEmptyOverrides(overrides)).toBe(false);

    overrides = withSlotOverride(overrides, base, 'playerSprite', 'spritesheet-hero');
    expect(isEmptyOverrides(overrides)).toBe(true);

    expect(overriddenSlots({ musicResourceId: AUDIO.id, tilesetResourceId: TILESET_64x32.id })).toEqual([
      'music',
      'tileset',
    ]);
  });
});

describe('persistencia y validacion de ajustes', () => {
  it('parseProjectOverrides acepta solo cadenas no vacias en claves conocidas', () => {
    expect(parseProjectOverrides({ musicResourceId: 'imp-a', extra: 123 })).toEqual({ musicResourceId: 'imp-a' });
    expect(parseProjectOverrides({})).toEqual({});
    expect(parseProjectOverrides(null)).toBeNull();
    expect(parseProjectOverrides([])).toBeNull();
    expect(parseProjectOverrides('texto')).toBeNull();
    expect(parseProjectOverrides({ musicResourceId: '' })).toBeNull();
    expect(parseProjectOverrides({ musicResourceId: 5 })).toBeNull();
    expect(parseProjectOverrides({ playerSpriteResourceId: null })).toBeNull();
  });

  it('sanitizeProjectOverrides descarta ajustes que apuntan a recursos inexistentes', () => {
    const valid = new Set(['imp-a', 'imp-b']);
    expect(
      sanitizeProjectOverrides(
        { musicResourceId: 'imp-a', playerSpriteResourceId: 'imp-x', tilesetResourceId: 'imp-b' },
        (id) => valid.has(id),
      ),
    ).toEqual({ musicResourceId: 'imp-a', tilesetResourceId: 'imp-b' });
    expect(sanitizeProjectOverrides({ musicResourceId: 'imp-x' }, (id) => valid.has(id))).toEqual({});
  });
});
