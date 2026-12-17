import { describe, expect, it } from 'vitest';
import {
  creatureUsage,
  deleteCreature,
  duplicateCreature,
  emptyCreature,
  normalizeCreatureId,
  saveCreature,
  uniqueCreatureId,
} from '../../src/editor/creatureOps';
import type { CreatureDef, Project } from '../../src/projects/model';
import { createSampleProject } from '../../src/projects/sampleProject';

function sample(): Project {
  return createSampleProject();
}

describe('editor de criaturas: operaciones puras', () => {
  it('normaliza IDs y genera IDs unicos', () => {
    expect(normalizeCreatureId('  ¡Brote de Fuego! ')).toBe('brote-de-fuego');
    expect(normalizeCreatureId('123')).toBe('c-123');
    expect(normalizeCreatureId('')).toBe('criatura');
    const project = sample();
    expect(uniqueCreatureId(project, 'brote')).toBe('brote-2');
    expect(uniqueCreatureId(project, 'totalmente-nueva')).toBe('totalmente-nueva');
  });

  it('crea una criatura nueva valida con valores por defecto', () => {
    const project = sample();
    const draft = emptyCreature(project);
    const result = saveCreature(project, null, draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.creatures).toHaveLength(project.creatures.length + 1);
    expect(result.project.creatures.some((item) => item.id === draft.id)).toBe(true);
    expect(result.creature.typeIds).toEqual(['normal']);
  });

  it('rechaza IDs duplicados, IDs invalidos y datos fuera de rango', () => {
    const project = sample();
    const duplicate = saveCreature(project, null, { ...emptyCreature(project), id: 'brote' });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toMatch(/Ya existe/);

    const badId = saveCreature(project, null, { ...emptyCreature(project), id: 'Malo Malo' });
    expect(badId.ok).toBe(false);

    const badStats = saveCreature(project, null, {
      ...emptyCreature(project),
      baseStats: { hp: 0, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    });
    expect(badStats.ok).toBe(false);

    const badMove = saveCreature(project, null, {
      ...emptyCreature(project),
      learnset: [{ level: 1, moveId: 'inventado' }],
    });
    expect(badMove.ok).toBe(false);
  });

  it('actualiza una criatura existente sin permitir cambiar su ID', () => {
    const project = sample();
    const original = project.creatures[0]!;
    const updated: CreatureDef = { ...original, name: 'Brote renovado', catchRate: 120 };
    const result = saveCreature(project, original.id, updated);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.creatures[0]?.name).toBe('Brote renovado');
    expect(result.project.creatures).toHaveLength(project.creatures.length);

    const renamed = saveCreature(project, original.id, { ...original, id: 'otro-id' });
    expect(renamed.ok).toBe(false);
    if (!renamed.ok) expect(renamed.error).toMatch(/no se puede cambiar/);
  });

  it('rechaza evoluciones circulares o hacia si misma', () => {
    const project = sample();
    const brote = project.creatures.find((item) => item.id === 'brote')!;
    const cycle = saveCreature(project, 'frondoso', {
      ...project.creatures.find((item) => item.id === 'frondoso')!,
      evolutions: [{ toId: 'brote', level: 30 }],
    });
    expect(cycle.ok).toBe(false);
    const self = saveCreature(project, brote.id, {
      ...brote,
      evolutions: [{ toId: 'brote', level: 20 }],
    });
    expect(self.ok).toBe(false);
  });

  it('bloquea borrar criaturas en uso y permite borrar las no usadas', () => {
    const project = sample();
    expect(creatureUsage(project, 'brote')).toEqual([
      'mapa «Pradera de prueba» (encuentros)',
      'misión «Primer equipo»',
    ]);
    expect(deleteCreature(project, 'brote').ok).toBe(false);
    expect(deleteCreature(project, 'frondoso').ok).toBe(false);

    const added = saveCreature(project, null, emptyCreature(project));
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const removed = deleteCreature(added.project, added.creature.id);
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.project.creatures).toHaveLength(project.creatures.length);
    expect(deleteCreature(project, 'no-existe').ok).toBe(false);
  });

  it('duplica una criatura con ID nuevo y sin evoluciones', () => {
    const project = sample();
    const result = duplicateCreature(project, 'brote');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.creature.id).toBe('brote-copia');
    expect(result.creature.name).toBe('Brote (copia)');
    expect(result.creature.evolutions).toEqual([]);
    expect(result.project.creatures).toHaveLength(project.creatures.length + 1);
  });

  it('declara automaticamente el sonido opcional usado si faltaba en resources', () => {
    const project = structuredClone(createSampleProject()) as unknown as {
      resources: string[];
      audio: { sfxInteractResourceId: string };
      creatures: CreatureDef[];
    };
    // audio-interact deja de usarse en el audio global y se retira de resources.
    project.audio.sfxInteractResourceId = 'audio-save';
    project.resources = project.resources.filter((id) => id !== 'audio-interact');
    const frondoso = project.creatures.find((item) => item.id === 'frondoso')!;
    const result = saveCreature(project as unknown as Project, 'frondoso', {
      ...frondoso,
      cryResourceId: 'audio-interact',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.resources).toContain('audio-interact');
    expect(result.project.creatures.find((item) => item.id === 'frondoso')?.cryResourceId).toBe('audio-interact');
  });
});
