import { describe, expect, it } from 'vitest';
import {
  ENCOUNTER_STEP_CHANCE,
  catchChance,
  createCreatureInstance,
  damageInstance,
  evolveInstance,
  experienceForLevel,
  experienceProgress,
  gainExperience,
  healInstance,
  isEncounterTile,
  levelForExperience,
  movesForLevel,
  rollEncounter,
  statsForLevel,
  tryCapture,
  typeEffectiveness,
} from '../../src/rpg/creatureLogic';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { MoveDef } from '../../src/projects/model';
import { findMap } from '../../src/projects/validate';

const project = createSampleProject();

describe('criaturas: estadisticas, niveles y experiencia', () => {
  it('calcula estadisticas crecientes con el nivel', () => {
    const brote = project.creatures.find((c) => c.id === 'brote')!;
    const lv1 = statsForLevel(brote.baseStats, 1);
    const lv50 = statsForLevel(brote.baseStats, 50);
    expect(lv1.hp).toBeGreaterThan(10);
    expect(lv50.hp).toBeGreaterThan(lv1.hp);
    expect(lv50.attack).toBeGreaterThan(lv1.attack);
    expect(statsForLevel(brote.baseStats, 0)).toEqual(lv1);
    expect(statsForLevel(brote.baseStats, 999)).toEqual(statsForLevel(brote.baseStats, 100));
  });

  it('convierte experiencia en nivel segun la curva', () => {
    expect(experienceForLevel('medium', 1)).toBe(0);
    expect(experienceForLevel('medium', 10)).toBe(1000);
    expect(experienceForLevel('fast', 10)).toBeLessThan(experienceForLevel('medium', 10));
    expect(experienceForLevel('slow', 10)).toBeGreaterThan(experienceForLevel('medium', 10));
    expect(levelForExperience('medium', 0)).toBe(1);
    expect(levelForExperience('medium', 999)).toBe(9);
    expect(levelForExperience('medium', 1000)).toBe(10);
    expect(levelForExperience('medium', 10_000_000)).toBe(100);
  });

  it('crea instancias con movimientos de su nivel', () => {
    const created = createCreatureInstance(project, 'brote', 1, 'c-1');
    expect(created).not.toBeNull();
    expect(created?.level).toBe(1);
    expect(created?.currentHp).toBe(created?.stats.hp);
    expect(created?.moves.map((m) => m.moveId)).toEqual(['latigo-verde']);
    expect(created?.experience).toBe(0);

    const higher = createCreatureInstance(project, 'brote', 10, 'c-2');
    expect(higher?.moves.map((m) => m.moveId)).toEqual(['latigo-verde', 'hoja-afilada', 'polvo-sonifero']);
    expect(createCreatureInstance(project, 'inexistente', 5, 'c-3')).toBeNull();
    expect(createCreatureInstance(project, 'brote', 5, 'c-4')).not.toBeNull();
  });

  it('limita los movimientos conocidos a cuatro', () => {
    const brote = project.creatures.find((c) => c.id === 'brote')!;
    const many = { ...brote, learnset: project.moves.map((move, index) => ({ level: index + 1, moveId: move.id })) };
    expect(movesForLevel(project, many, 100)).toHaveLength(4);
  });

  it('sube de nivel, aprende movimientos y evoluciona al alcanzar el nivel', () => {
    const created = createCreatureInstance(project, 'brote', 15, 'c-1')!;
    const needed = experienceForLevel('medium', 16) - created.experience;
    const result = gainExperience(project, created, needed);
    expect(result.instance.level).toBe(16);
    expect(result.instance.speciesId).toBe('frondoso');
    expect(result.instance.stats.hp).toBeGreaterThan(created.stats.hp);
    expect(result.instance.currentHp).toBeLessThanOrEqual(result.instance.stats.hp);
    expect(result.event).not.toBeNull();
    if (!result.event) return;
    expect(result.event.fromLevel).toBe(15);
    expect(result.event.toLevel).toBe(16);
    expect(result.event.evolvedFrom).toBe('brote');
    expect(result.event.evolvedTo).toBe('frondoso');
    expect(result.event.learnedMoves).toContain('Golpe fuerte');
  });

  it('aprende movimientos nuevos sin superar cuatro y avisa de los omitidos', () => {
    const custom = structuredClone(project);
    const brote = custom.creatures.find((c) => c.id === 'brote')!;
    const extraMoves = ['placaje', 'ascua', 'burbuja', 'golpe-fuerte'].map(
      (id) => custom.moves.find((m) => m.id === id)!,
    );
    (custom as unknown as { moves: MoveDef[] }).moves.push(...extraMoves);
    (brote.learnset as { level: number; moveId: string }[]).push(
      { level: 2, moveId: 'placaje' },
      { level: 3, moveId: 'ascua' },
      { level: 4, moveId: 'burbuja' },
      { level: 5, moveId: 'golpe-fuerte' },
    );
    const created = createCreatureInstance(custom, 'brote', 1, 'c-1')!;
    const result = gainExperience(custom, created, experienceForLevel('medium', 5));
    expect(result.instance.level).toBe(5);
    expect(result.instance.moves).toHaveLength(4);
    expect(result.event?.skippedMoves.length).toBeGreaterThanOrEqual(1);
    // brote evoluciona al 16: a nivel 5 sigue siendo brote
    expect(result.instance.speciesId).toBe('brote');
  });

  it('no hace nada con experiencia cero o negativa y calcula el progreso', () => {
    const created = createCreatureInstance(project, 'brote', 5, 'c-1')!;
    expect(gainExperience(project, created, 0).event).toBeNull();
    expect(gainExperience(project, created, -10).instance).toBe(created);
    const gained = gainExperience(project, created, 30);
    const progress = experienceProgress(project, gained.instance);
    expect(progress.ratio).toBeGreaterThanOrEqual(0);
    expect(progress.ratio).toBeLessThanOrEqual(1);
    expect(progress.needed).toBeGreaterThan(0);
    const maxed = { ...gained.instance, level: 100 };
    expect(experienceProgress(project, maxed).ratio).toBe(1);
  });

  it('evoluciona solo por evoluciones validas', () => {
    const brote = createCreatureInstance(project, 'brote', 20, 'c-1')!;
    const ok = evolveInstance(project, brote, 'frondoso');
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.instance.speciesId).toBe('frondoso');
    expect(ok.instance.stats.hp).toBeGreaterThan(brote.stats.hp);
    expect(evolveInstance(project, brote, 'llamita').ok).toBe(false);
    expect(evolveInstance(project, brote, 'no-existe').ok).toBe(false);
  });

  it('cura y daña sin salir de los limites', () => {
    const brote = createCreatureInstance(project, 'brote', 5, 'c-1')!;
    const damaged = damageInstance(brote, 5);
    expect(damaged.currentHp).toBe(brote.currentHp - 5);
    expect(healInstance(damaged, 999).currentHp).toBe(brote.stats.hp);
    expect(damageInstance(brote, 99999).currentHp).toBe(0);
    expect(healInstance(damaged, 0)).toBe(damaged);
  });
});

describe('criaturas: tipos, captura y encuentros', () => {
  it('calcula la eficacia de tipos', () => {
    expect(typeEffectiveness(project, 'fire', ['grass'])).toBe(2);
    expect(typeEffectiveness(project, 'fire', ['water'])).toBe(0.5);
    expect(typeEffectiveness(project, 'normal', ['grass'])).toBe(1);
    expect(typeEffectiveness(project, 'fire', ['grass', 'water'])).toBe(1);
    expect(typeEffectiveness(project, 'inexistente', ['grass'])).toBe(1);
  });

  it('calcula y resuelve la captura con limites', () => {
    const brote = project.creatures.find((c) => c.id === 'brote')!;
    const chance = catchChance(brote);
    expect(chance).toBeGreaterThan(0.1);
    expect(chance).toBeLessThan(0.3);
    expect(catchChance(brote, { ballBonus: 2 })).toBeGreaterThan(chance);
    expect(catchChance(brote, { currentHp: 1, maxHp: 100 })).toBeGreaterThan(chance);
    expect(catchChance(brote, { ballBonus: 9999 })).toBeLessThanOrEqual(0.95);
    expect(catchChance(brote, { currentHp: 100, maxHp: 100, ballBonus: 0 })).toBeGreaterThan(0);
    expect(tryCapture(project, 'brote', { roll: 0 }).captured).toBe(true);
    expect(tryCapture(project, 'brote', { roll: 0.999 }).captured).toBe(false);
    expect(tryCapture(project, 'no-existe', { roll: 0 }).captured).toBe(false);
  });

  it('elige encuentros ponderados y niveles dentro del rango', () => {
    const map = findMap(project, 'pradera')!;
    const first = rollEncounter(project, map, 0, 0);
    expect(first?.speciesId).toBe('brote');
    expect(first?.level).toBe(2);
    const last = rollEncounter(project, map, 0.9999, 0.9999);
    expect(last?.speciesId).toBe('charquito');
    expect(last?.level).toBe(4);
    const middle = rollEncounter(project, map, 0.55, 0.5);
    expect(middle?.speciesId).toBe('llamita');
    expect(middle?.level).toBe(4);
    expect(rollEncounter(project, { ...map, encounters: [] }, 0.5, 0.5)).toBeNull();
    const broken = { ...map, encounters: [{ speciesId: 'fantasma', minLevel: 1, maxLevel: 2, weight: 1 }] };
    expect(rollEncounter(project, broken, 0.5, 0.5)).toBeNull();
  });

  it('identifica casillas de encuentro (tile 0) y limites del mapa', () => {
    const map = findMap(project, 'pradera')!;
    // (1,1) es G (indice 0) y (1,0) es T (indice 3)
    expect(isEncounterTile(map, 1, 1)).toBe(true);
    expect(isEncounterTile(map, 1, 0)).toBe(false);
    expect(isEncounterTile(map, -1, 0)).toBe(false);
    expect(isEncounterTile(map, 999, 0)).toBe(false);
    expect(ENCOUNTER_STEP_CHANCE).toBeGreaterThan(0);
  });
});
