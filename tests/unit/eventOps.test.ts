import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { BattleDef, MapEventDef } from '../../src/projects/model';
import {
  abilityUsage,
  battleUsage,
  deleteAbility,
  deleteBattle,
  deleteMapEvent,
  deleteScript,
  emptyAbility,
  emptyBattle,
  emptyMapEvent,
  emptyScript,
  saveAbility,
  saveBattle,
  saveMapEvent,
  saveScript,
  scriptUsage,
} from '../../src/editor/eventOps';

function cloneProject() {
  return structuredClone(createSampleProject());
}

describe('editor de eventos: operaciones puras', () => {
  it('guarda y protege habilidades usadas por criaturas', () => {
    const project = cloneProject();
    const ability = emptyAbility(project);
    const saved = saveAbility(project, null, { ...ability, id: 'test-abilidad', name: 'Prueba', effect: { kind: 'pinch-boost', stat: 'attack', percent: 120 } });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.project.abilities.some((entry) => entry.id === 'test-abilidad')).toBe(true);
    expect(deleteAbility(saved.project, 'test-abilidad').ok).toBe(true);
    expect(deleteAbility(project, 'hoja-viva').ok).toBe(false);
    expect(abilityUsage(project, 'hoja-viva').join(' ')).toMatch(/Brote/);
    expect(saveAbility(project, null, { ...ability, id: 'hoja-viva' }).ok).toBe(false);
  });

  it('valida y protege combates usados por eventos o scripts', () => {
    const project = cloneProject();
    const battle = emptyBattle(project);
    const bad: BattleDef = { ...battle, id: 'malo', enemies: [{ speciesId: 'no-existe', level: 5 }] };
    const badResult = saveBattle(project, null, bad);
    expect(badResult.ok).toBe(false);
    const badDouble: BattleDef = { ...battle, id: 'doble-malo', kind: 'double', enemies: [{ speciesId: 'brote', level: 5 }] };
    expect(saveBattle(project, null, badDouble).ok).toBe(false);

    const saved = saveBattle(project, null, { ...battle, id: 'reto-nuevo', name: 'Reto nuevo' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.project.battles.some((entry) => entry.id === 'reto-nuevo')).toBe(true);
    expect(deleteBattle(saved.project, 'reto-nuevo').ok).toBe(true);
    expect(deleteBattle(project, 'entrenador-ana').ok).toBe(false);
    expect(battleUsage(project, 'entrenador-ana').join(' ')).toMatch(/Ana|script/);
  });

  it('guarda scripts solo con DSL controlado válido y protege los usados', () => {
    const project = cloneProject();
    const script = emptyScript(project);
    const invalid = saveScript(project, null, { ...script, id: 'malo', code: 'eval "alert(1)"' });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toMatch(/Línea 1/);
    const saved = saveScript(project, null, { ...script, id: 'nuevo-script', name: 'Nuevo', code: 'say "Hola"\nmoney 25' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(deleteScript(saved.project, 'nuevo-script').ok).toBe(true);
    expect(deleteScript(project, 'saludo-pradera').ok).toBe(false);
    expect(scriptUsage(project, 'saludo-pradera').join(' ')).toMatch(/Bienvenida/);
  });

  it('valida eventos por mapa, referencias y borrado', () => {
    const project = cloneProject();
    const map = project.maps[0]!;
    const base = emptyMapEvent(project, map.id);
    const badRef: MapEventDef = {
      ...base,
      id: 'referencia-mala',
      actions: [{ kind: 'start-battle', battleId: 'no-existe' }],
    };
    expect(saveMapEvent(project, map.id, null, badRef).ok).toBe(false);

    const badTile: MapEventDef = {
      ...base,
      id: 'fuera',
      trigger: { kind: 'interact', tileX: map.width + 1, tileY: 0 },
    };
    expect(saveMapEvent(project, map.id, null, badTile).ok).toBe(false);

    const valid: MapEventDef = {
      ...base,
      id: 'evento-nuevo',
      name: 'Evento nuevo',
      trigger: { kind: 'interact', tileX: 1, tileY: 1 },
      conditions: [{ kind: 'variable-equals', name: 'pasos', value: 2 }],
      actions: [
        { kind: 'dialogue', text: 'Hola' },
        { kind: 'set-variable', name: 'pasos', mode: 'add', value: 1 },
      ],
      once: true,
    };
    const saved = saveMapEvent(project, map.id, null, valid);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.project.maps[0]?.events?.some((entry) => entry.id === 'evento-nuevo')).toBe(true);
    expect(deleteMapEvent(saved.project, map.id, 'evento-nuevo').ok).toBe(true);
    expect(deleteMapEvent(saved.project, map.id, 'no-existe').ok).toBe(false);
  });
});
