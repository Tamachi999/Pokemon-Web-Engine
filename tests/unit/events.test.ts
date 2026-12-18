import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { MapEventDef, Project } from '../../src/projects/model';
import { addItem } from '../../src/rpg/inventory';
import { createInitialRpgState, type RpgState } from '../../src/rpg/gameState';
import { parseScript } from '../../src/events/scriptParser';
import {
  eventConditionsMet,
  eventKey,
  executeMapEvent,
  executeScript,
  executeTriggeredEvents,
  formatEventDialogues,
  matchingEvents,
} from '../../src/events/eventEngine';

function cloneProject(): Project {
  return structuredClone(createSampleProject());
}

function sampleState(project: Project): RpgState {
  return createInitialRpgState(project);
}

describe('scripts controlados: parser', () => {
  it('parsea el script de ejemplo con if/else anidado y comentarios', () => {
    const project = createSampleProject();
    const script = project.scripts[0]!;
    const parsed = parseScript(script.code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.steps.length).toBeGreaterThan(0);

    const complex = parseScript(
      [
        '# comentario',
        'say "Hola \\"mundo\\""',
        'if has-item esfera-captura 2',
        '  give-item pocion 2',
        '  if not var-equals veces 3',
        '    add veces 1',
        '  else',
        '    set veces 0',
        '  endif',
        'else',
        '  money 50',
        'endif',
        'sound audio-interact',
        'animation hero-walk-down 3 4',
        'teleport pradera 4 4 down',
      ].join('\n'),
    );
    expect(complex.ok).toBe(true);
    if (complex.ok) {
      expect(complex.lineCount).toBe(14);
      expect(complex.actionCount).toBe(8);
    }
  });

  it('rechaza comandos desconocidos, eval y texto sin comillas', () => {
    expect(parseScript('eval "alert(1)"').ok).toBe(false);
    expect(parseScript('window.location = "x"').ok).toBe(false);
    expect(parseScript('say hola').ok).toBe(false);
    expect(parseScript('say "sin cerrar').ok).toBe(false);
    expect(parseScript('say "escape \\q"').ok).toBe(false);
  });

  it('rechaza estructuras if/else/endif desbalanceadas y argumentos de mas', () => {
    expect(parseScript('if has-item pocion\n  say "x"').ok).toBe(false);
    const orphanElse = parseScript('else');
    expect(orphanElse.ok).toBe(false);
    if (!orphanElse.ok) expect(orphanElse.errors.join(' ')).toMatch(/else sin if/);
    expect(parseScript('if has-item pocion\nendif\nendif').ok).toBe(false);
    expect(parseScript('else extra').ok).toBe(false);
    expect(parseScript('money 10 20').ok).toBe(false);
    expect(parseScript('set Mala 1').ok).toBe(false);
  });

  it('aplica limites de lineas, anidamiento y acciones', () => {
    const tooManyLines = Array.from({ length: 81 }, () => 'say "x"').join('\n');
    expect(parseScript(tooManyLines).ok).toBe(false);
    const deep = Array.from({ length: 9 }, (_, index) => `${'  '.repeat(index)}if has-item pocion`).join('\n') + '\nendif'.repeat(9);
    const deepResult = parseScript(deep);
    expect(deepResult.ok).toBe(false);
    if (!deepResult.ok) expect(deepResult.errors.join(' ')).toMatch(/anidamiento/);
    const tooManyActions = Array.from({ length: 101 }, () => 'money 1').join('\n');
    expect(parseScript(tooManyActions).ok).toBe(false);
  });

  it('valida direccion, coordenadas y cantidades', () => {
    expect(parseScript('teleport pradera 1 1 diagonal').ok).toBe(false);
    expect(parseScript('teleport pradera 1000 1').ok).toBe(false);
    expect(parseScript('give-item pocion 0').ok).toBe(false);
    expect(parseScript('money 0').ok).toBe(false);
    expect(parseScript('var-equals x 1').ok).toBe(false);
  });
});

describe('eventos: condiciones y disparadores', () => {
  it('evalua condiciones quest-completed, has-item y variable-equals', () => {
    const project = cloneProject();
    const state = sampleState(project);
    expect(eventConditionsMet(project, state, [{ kind: 'has-item', itemId: 'pocion', quantity: 3 }])).toBe(true);
    expect(eventConditionsMet(project, state, [{ kind: 'has-item', itemId: 'pocion', quantity: 4 }])).toBe(false);
    expect(eventConditionsMet(project, state, [{ kind: 'variable-equals', name: 'veces', value: 0 }])).toBe(true);
    expect(eventConditionsMet(project, state, [{ kind: 'variable-equals', name: 'veces', value: 1 }])).toBe(false);
    expect(eventConditionsMet(project, state, [{ kind: 'quest-completed', questId: 'primer-equipo' }])).toBe(false);
    const quests = {
      ...state.quests,
      'primer-equipo': { ...state.quests['primer-equipo']!, completed: true },
    };
    expect(eventConditionsMet(project, { ...state, quests }, [{ kind: 'quest-completed', questId: 'primer-equipo' }])).toBe(true);
  });

  it('encuentra eventos por disparador y respeta once y condiciones', () => {
    const project = cloneProject();
    const map = project.maps[0]!;
    const state = sampleState(project);
    const startMatches = matchingEvents(project, map, state, { kind: 'map-start' });
    expect(startMatches.map((event) => event.id)).toContain('bienvenida');
    const interactMatches = matchingEvents(project, map, state, { kind: 'interact', tileX: 10, tileY: 8 });
    expect(interactMatches.map((event) => event.id)).toContain('reto-ana');
    expect(matchingEvents(project, map, state, { kind: 'interact', tileX: 1, tileY: 1 })).toHaveLength(0);
    const afterOnce = { ...state, completedEvents: [eventKey(map.id, 'bienvenida')] };
    expect(matchingEvents(project, map, afterOnce, { kind: 'map-start' })).toHaveLength(0);
    const noPocion = { ...state, bag: { ...state.bag, items: state.bag.items.filter((item) => item.itemId !== 'pocion') } };
    const gated: MapEventDef = {
      id: 'con-pocion',
      name: 'Con poción',
      trigger: { kind: 'map-start' },
      conditions: [{ kind: 'has-item', itemId: 'pocion', quantity: 1 }],
      actions: [{ kind: 'dialogue', text: 'Tienes poción.' }],
      once: false,
    };
    const gatedMap = { ...map, events: [gated] };
    expect(matchingEvents(project, gatedMap, state, { kind: 'map-start' })).toHaveLength(1);
    expect(matchingEvents(project, gatedMap, noPocion, { kind: 'map-start' })).toHaveLength(0);
  });

  it('ejecuta el evento de bienvenida una sola vez con su script', () => {
    const project = cloneProject();
    const map = project.maps[0]!;
    const state = sampleState(project);
    const outcome = executeTriggeredEvents(project, map, state, { kind: 'map-start' });
    expect(outcome.executed).toBe(true);
    expect(outcome.state.variables['veces-saludo']).toBe(1);
    expect(outcome.state.completedEvents).toContain('pradera:bienvenida');
    expect(outcome.dialogues.map((dialogue) => dialogue.text).join(' ')).toMatch(/Bienvenido a la pradera/);
    expect(formatEventDialogues(outcome.dialogues)).toMatch(/Bruno/);
    expect(outcome.errors).toEqual([]);
    const second = executeTriggeredEvents(project, map, outcome.state, { kind: 'map-start' });
    expect(second.executed).toBe(false);
    expect(second.state).toEqual(outcome.state);
  });

  it('un evento interact de combate detiene las acciones restantes', () => {
    const project = cloneProject();
    const map = project.maps[0]!;
    const state = sampleState(project);
    const event: MapEventDef = {
      id: 'reto-doble',
      name: 'Reto con charla',
      trigger: { kind: 'interact', tileX: 2, tileY: 3 },
      conditions: [],
      actions: [
        { kind: 'dialogue', speaker: 'Ana', text: '¡Vamos!' },
        { kind: 'start-battle', battleId: 'entrenador-ana' },
        { kind: 'dialogue', text: 'No debería verse.' },
      ],
      once: false,
    };
    const outcome = executeMapEvent(project, state, map.id, event);
    expect(outcome.executed).toBe(true);
    expect(outcome.dialogues.map((d) => d.text)).toEqual(['¡Vamos!']);
    expect(outcome.battleId).toBe('entrenador-ana');
    expect(outcome.state.variables).toEqual(state.variables);
  });

  it('ejecuta acciones de objetos, dinero, variables, sonido, animación, teletransporte y script', () => {
    const project = cloneProject();
    const map = project.maps[0]!;
    let state = sampleState(project);
    const event: MapEventDef = {
      id: 'regalo',
      name: 'Regalo',
      trigger: { kind: 'enter-tile', tileX: 3, tileY: 7 },
      conditions: [],
      actions: [
        { kind: 'give-item', itemId: 'pocion', quantity: 2 },
        { kind: 'give-money', amount: 150 },
        { kind: 'set-variable', name: 'pasos', mode: 'set', value: 4 },
        { kind: 'set-variable', name: 'pasos', mode: 'add', value: 3 },
        { kind: 'play-sound', resourceId: 'audio-interact' },
        { kind: 'play-animation', animationKey: 'hero-walk-down', tileX: 3, tileY: 7 },
        { kind: 'run-script', scriptId: 'saludo-pradera' },
        { kind: 'teleport', mapId: 'pradera', tileX: 5, tileY: 5, direction: 'left' },
        { kind: 'dialogue', text: 'No debería verse tras el teletransporte.' },
      ],
      once: true,
    };
    const pocionesBefore = state.bag.items.find((item) => item.itemId === 'pocion')?.quantity ?? 0;
    const moneyBefore = state.bag.money;
    const outcome = executeMapEvent(project, state, map.id, event);
    state = outcome.state;
    expect(outcome.executed).toBe(true);
    expect(state.bag.items.find((item) => item.itemId === 'pocion')?.quantity).toBe(pocionesBefore + 2);
    expect(state.bag.money).toBe(moneyBefore + 150);
    expect(state.variables['pasos']).toBe(7);
    expect(outcome.soundResourceIds).toEqual(['audio-interact']);
    expect(outcome.animations).toEqual([{ animationKey: 'hero-walk-down', tileX: 3, tileY: 7 }]);
    expect(outcome.teleport).toEqual({ mapId: 'pradera', tileX: 5, tileY: 5, direction: 'left' });
    expect(state.completedEvents).toContain('pradera:regalo');
    expect(outcome.dialogues.some((d) => /Bienvenido/.test(d.text))).toBe(true);
    expect(outcome.dialogues.some((d) => /No debería/.test(d.text))).toBe(false);
    const again = executeMapEvent(project, state, map.id, event);
    expect(again.executed).toBe(false);
  });

  it('devuelve executed=false si las condiciones no se cumplen', () => {
    const project = cloneProject();
    const state = sampleState(project);
    const event: MapEventDef = {
      id: 'condicional',
      name: 'Condicional',
      trigger: { kind: 'map-start' },
      conditions: [{ kind: 'variable-equals', name: 'clave', value: 9 }],
      actions: [{ kind: 'give-money', amount: 10 }],
      once: false,
    };
    const outcome = executeMapEvent(project, state, 'pradera', event);
    expect(outcome.executed).toBe(false);
    expect(outcome.state.bag.money).toBe(state.bag.money);
  });

  it('ejecuta scripts con ramas segun mision completada y variables', () => {
    const project = cloneProject();
    const base = sampleState(project);
    const completed: RpgState = {
      ...base,
      quests: { ...base.quests, 'primer-equipo': { ...base.quests['primer-equipo']!, completed: true } },
    };
    const outcome = executeScript(project, completed, 'saludo-pradera');
    expect(outcome.executed).toBe(true);
    expect(outcome.errors).toEqual([]);
    expect(outcome.dialogues.map((d) => d.text).join(' ')).toMatch(/primer equipo/);
    expect(outcome.state.variables['veces-saludo']).toBe(1);
    const nestedProject: Project = {
      ...project,
      scripts: [
        ...project.scripts,
        {
          id: 'ramas',
          name: 'Ramas',
          code: [
            'if not has-item esfera-captura 1',
            '  say "Sin esferas"',
            'else',
            '  if var-equals veces-saludo 1',
            '    give-item pocion 1',
            '  endif',
            'endif',
            'add veces-saludo 5',
          ].join('\n'),
        },
      ],
    };
    const stateWithVar: RpgState = { ...base, variables: { 'veces-saludo': 1 } };
    const branched = executeScript(nestedProject, stateWithVar, 'ramas');
    expect(branched.dialogues).toHaveLength(0);
    expect(branched.state.variables['veces-saludo']).toBe(6);
    const noBalls: RpgState = {
      ...base,
      variables: { 'veces-saludo': 1 },
      bag: { ...base.bag, items: base.bag.items.filter((item) => item.itemId !== 'esfera-captura') },
    };
    const without = executeScript(nestedProject, noBalls, 'ramas');
    expect(without.dialogues.map((d) => d.text)).toEqual(['Sin esferas']);
  });

  it('informa errores de scripts inexistentes o variables fuera de rango sin romper el estado', () => {
    const project = cloneProject();
    const state = sampleState(project);
    const missing = executeScript(project, state, 'no-existe');
    expect(missing.executed).toBe(false);
    expect(missing.errors.join(' ')).toMatch(/inexistente/);
    const giver = addItem(state.bag, 'pocion', 995);
    expect(giver.ok).toBe(true);
    if (giver.ok) {
      const stateFull: RpgState = { ...state, bag: giver.bag };
      const event: MapEventDef = {
        id: 'lleno',
        name: 'Mochila llena',
        trigger: { kind: 'map-start' },
        conditions: [],
        actions: [{ kind: 'give-item', itemId: 'pocion', quantity: 5 }],
        once: false,
      };
      const outcome = executeMapEvent(project, stateFull, 'pradera', event);
      expect(outcome.messages.join(' ')).toMatch(/999/);
      expect(outcome.state.bag.items.find((item) => item.itemId === 'pocion')?.quantity).toBe(998);
    }
  });
});
