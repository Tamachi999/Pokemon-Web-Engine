import { describe, expect, it } from 'vitest';
import type { AnimationDef } from '../../src/projects/model';
import {
  addAnimationFrame,
  animationDurationMs,
  animationKeyPrefix,
  animationMetadata,
  animationProblem,
  composeAnimationStrip,
  createAnimation,
  createWalkDirectionAnimations,
  directionSiblingsForAnimation,
  duplicateAnimation,
  MAX_ANIMATION_FRAMES,
  moveAnimationFrame,
  removeAnimation,
  removeAnimationFrame,
  replaceAnimation,
  setAnimationFrameAt,
  uniqueAnimationKey,
  updateAnimation,
} from '../../src/editor/animationOps';
import { CHARACTER_SHEET_GRID, type SpriteGrid } from '../../src/editor/spriteOps';
import { createPixelBuffer, getPixel, setPixel, type Rgba } from '../../src/editor/pixelOps';
import { createSampleProject } from '../../src/projects/sampleProject';
import { validateProject } from '../../src/projects/validate';

const RED: Rgba = { r: 220, g: 40, b: 40, a: 255 };
const BLUE: Rgba = { r: 40, g: 90, b: 220, a: 255 };

function heroWalk(): AnimationDef {
  return { key: 'hero-walk-down', resourceId: 'spritesheet-hero', frames: [0, 1, 0, 2], frameRate: 8, repeat: -1 };
}

describe('editor de animaciones: validación y alta/edición', () => {
  it('valida clave, fotogramas, velocidad y repetición', () => {
    const base = { key: 'walk', resourceId: 'spritesheet-hero', frames: [0], frameRate: 8, repeat: -1 };
    expect(animationProblem(base)).toBeNull();
    expect(animationProblem({ ...base, key: ' ' })).toContain('vacía');
    expect(animationProblem({ ...base, key: 'con espacio' })).toContain('guiones');
    expect(animationProblem(base, ['walk'])).toContain('Ya existe');
    expect(animationProblem({ ...base, resourceId: '' })).toContain('spritesheet');
    expect(animationProblem({ ...base, frames: [] })).toContain('al menos un fotograma');
    expect(animationProblem({ ...base, frames: [-1] })).toContain('no negativos');
    expect(animationProblem({ ...base, frameRate: 0 })).toContain('velocidad');
    expect(animationProblem({ ...base, frameRate: 99 })).toContain('velocidad');
    expect(animationProblem({ ...base, repeat: -2 })).toContain('repetición');
    expect(animationProblem({ ...base, repeat: 0 })).toBeNull();
    expect(
      animationProblem({ ...base, frames: Array.from({ length: MAX_ANIMATION_FRAMES + 1 }, () => 0) }),
    ).toContain('64');
  });

  it('crea, actualiza, duplica y elimina animaciones sin mutar la lista', () => {
    const initial: AnimationDef[] = [heroWalk()];
    const created = createAnimation(initial, {
      key: 'hero-idle',
      resourceId: 'spritesheet-hero',
      frames: [0],
      frameRate: 4,
      repeat: -1,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.animations).toHaveLength(2);
    expect(initial).toHaveLength(1);

    const duplicateKey = createAnimation(created.animations, {
      key: 'hero-idle',
      resourceId: 'spritesheet-hero',
      frames: [0],
      frameRate: 4,
      repeat: -1,
    });
    expect(duplicateKey.ok).toBe(false);

    const updated = updateAnimation(created.animations, 'hero-idle', {
      key: 'hero-idle',
      resourceId: 'spritesheet-hero',
      frames: [3, 4],
      frameRate: 6,
      repeat: 0,
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.animation.frames).toEqual([3, 4]);
    expect(updated.animations[1]?.frameRate).toBe(6);

    const renamed = updateAnimation(updated.animations, 'hero-idle', {
      ...updated.animation,
      key: 'hero-walk-down',
    });
    expect(renamed.ok).toBe(false);

    const duplicated = duplicateAnimation(updated.animations, 'hero-idle');
    expect(duplicated.ok).toBe(true);
    if (!duplicated.ok) return;
    expect(duplicated.animation.key).toBe('hero-idle-copia');
    expect(duplicateAnimation(duplicated.animations, 'hero-idle').ok).toBe(true);

    const removed = removeAnimation(duplicated.animations, 'hero-idle-copia');
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.animations.some((item) => item.key === 'hero-idle-copia')).toBe(false);
    expect(removeAnimation(removed.animations, 'no-existe').ok).toBe(false);
    expect(uniqueAnimationKey(created.animations, 'hero-idle')).toBe('hero-idle-2');
    expect(uniqueAnimationKey(created.animations, 'con espacio')).toBe('animacion');
  });
});

describe('editor de animaciones: línea de tiempo', () => {
  it('añade, reemplaza, quita y mueve fotogramas', () => {
    const animation = heroWalk();
    const added = addAnimationFrame(animation, 3);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.animation.frames).toEqual([0, 1, 0, 2, 3]);
    const inserted = addAnimationFrame(added.animation, 5, 1);
    expect(inserted.ok && inserted.animation.frames).toEqual([0, 5, 1, 0, 2, 3]);
    const replaced = setAnimationFrameAt(added.animation, 2, 4);
    expect(replaced.ok && replaced.animation.frames).toEqual([0, 1, 4, 2, 3]);
    const moved = moveAnimationFrame(added.animation, 0, 4);
    expect(moved.ok && moved.animation.frames).toEqual([1, 0, 2, 3, 0]);
    const removed = removeAnimationFrame(added.animation, 0);
    expect(removed.ok && removed.animation.frames).toEqual([1, 0, 2, 3]);
    expect(removeAnimationFrame(animation, 0).ok).toBe(true);
    expect(addAnimationFrame(moved.ok ? moved.animation : animation, -1).ok).toBe(false);
    const single: AnimationDef = { ...animation, frames: [0] };
    expect(removeAnimationFrame(single, 0).ok).toBe(false);
    const full: AnimationDef = {
      ...animation,
      frames: Array.from({ length: MAX_ANIMATION_FRAMES }, () => 0),
    };
    expect(addAnimationFrame(full, 1).ok).toBe(false);
    expect(moveAnimationFrame(animation, 0, 9).ok).toBe(false);
    expect(setAnimationFrameAt(animation, 9, 0).ok).toBe(false);
    const list = replaceAnimation([animation], { ...animation, frames: [4] });
    expect(list.ok && list.animations[0]?.frames).toEqual([4]);
    expect(replaceAnimation([], animation).ok).toBe(false);
  });

  it('calcula duración', () => {
    expect(animationDurationMs(heroWalk())).toBe(500);
  });
});

describe('editor de animaciones: cuatro direcciones', () => {
  it('crea las cuatro animaciones de caminar con la secuencia de la hoja de personaje', () => {
    const created = createWalkDirectionAnimations([], 'villager', 'spritesheet-villager', 6, -1, CHARACTER_SHEET_GRID);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.animations.map((item) => item.key)).toEqual([
      'villager-walk-down',
      'villager-walk-left',
      'villager-walk-right',
      'villager-walk-up',
    ]);
    expect(created.animations[0]?.frames).toEqual([0, 1, 0, 2]);
    expect(created.animations[1]?.frames).toEqual([3, 4, 3, 5]);
    expect(created.animations[3]?.frames).toEqual([9, 10, 9, 11]);
    const conflict = createWalkDirectionAnimations(created.animations, 'villager', 'spritesheet-villager', 6, -1, CHARACTER_SHEET_GRID);
    expect(conflict.ok).toBe(false);
    const small: SpriteGrid = { frameWidth: 8, frameHeight: 8, columns: 2, rows: 4 };
    expect(createWalkDirectionAnimations([], 'x', 'spritesheet-hero', 8, -1, small).ok).toBe(false);
    expect(createWalkDirectionAnimations([], 'mal prefijo', 'spritesheet-hero', 8, -1, CHARACTER_SHEET_GRID).ok).toBe(false);
  });

  it('localiza las animaciones hermanas por dirección y extrae el prefijo', () => {
    const animations = createWalkDirectionAnimations([], 'hero', 'spritesheet-hero', 8, -1, CHARACTER_SHEET_GRID);
    expect(animations.ok).toBe(true);
    if (!animations.ok) return;
    expect(animationKeyPrefix('hero-walk-down')).toBe('hero');
    expect(animationKeyPrefix('hero-left')).toBe('hero');
    expect(animationKeyPrefix('hero')).toBe('hero');
    expect(directionSiblingsForAnimation(animations.animations, 'hero-walk-left')).toEqual({
      down: 'hero-walk-down',
      left: 'hero-walk-left',
      right: 'hero-walk-right',
      up: 'hero-walk-up',
    });
    expect(directionSiblingsForAnimation(animations.animations, 'hero-walk-down-copia')).toBeNull();
  });
});

describe('editor de animaciones: exportación', () => {
  it('compone una tira horizontal con los fotogramas indicados', () => {
    const sheet = createPixelBuffer(48, 64);
    setPixel(sheet, 2, 3, RED); // fotograma 0
    setPixel(sheet, 18, 3, BLUE); // fotograma 1 (columna 1)
    setPixel(sheet, 34, 3, RED); // fotograma 2 (columna 2)
    const strip = composeAnimationStrip(sheet, CHARACTER_SHEET_GRID, [2, 1]);
    expect(strip).not.toBeNull();
    if (!strip) return;
    expect(strip.width).toBe(32);
    expect(strip.height).toBe(16);
    expect(getPixel(strip, 2, 3)).toEqual(RED);
    expect(getPixel(strip, 18, 3)).toEqual(BLUE);
    expect(getPixel(strip, 5, 3)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(composeAnimationStrip(sheet, CHARACTER_SHEET_GRID, [])).toBeNull();
    expect(composeAnimationStrip(sheet, CHARACTER_SHEET_GRID, [12])).toBeNull();
  });

  it('genera metadatos de la animación con la rejilla', () => {
    const meta = animationMetadata(heroWalk(), CHARACTER_SHEET_GRID);
    expect(meta).toEqual({
      key: 'hero-walk-down',
      resourceId: 'spritesheet-hero',
      frameWidth: 16,
      frameHeight: 16,
      columns: 4,
      rows: 1,
      frames: [0, 1, 0, 2],
      frameRate: 8,
      repeat: -1,
      durationMs: 500,
    });
  });
});

describe('proyecto: animaciones siguen siendo válidas', () => {
  it('las animaciones editadas pasan el validador del proyecto', () => {
    const sample = createSampleProject();
    const result = updateAnimation(sample.animations, 'hero-walk-down', {
      ...heroWalk(),
      frames: [0, 2, 0, 1],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const validation = validateProject({ ...sample, animations: result.animations });
    expect(validation.ok).toBe(true);
    const invalid = validateProject({
      ...sample,
      animations: [...sample.animations, { ...heroWalk(), key: 'hero-walk-down' }],
    });
    expect(invalid.ok).toBe(false);
  });
});
