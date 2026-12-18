import { describe, expect, it } from 'vitest';
import {
  SAVE_FORMAT_VERSION,
  createInitialFlags,
  createSave,
  migrateSave,
  parseSave,
  serializeSave,
  type GameSnapshot,
} from '../../src/storage/saveCodec';
import { SAVE_KEY_PREFIX, SaveStore, saveKeyFor, type KeyValueStorage } from '../../src/storage/saveStore';
import { createSampleProject } from '../../src/projects/sampleProject';
import { createInitialRpgState, emptyRpgState } from '../../src/rpg/gameState';

const SNAPSHOT: GameSnapshot = {
  mapId: 'pradera',
  player: { x: 184, y: 184, direction: 'up' },
  flags: { talkedToNpc: true, readSign: false, interactions: 2 },
  rpg: createInitialRpgState(createSampleProject()),
};
const SAVED_AT = '2026-12-16T20:00:00.000Z';
const PROJECT_ID = 'starter-pradera';

function rpgOf(save: Record<string, unknown>): Record<string, unknown> {
  return save.rpg as Record<string, unknown>;
}

function createMemoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('codec de guardado', () => {
  it('crea flags iniciales limpias', () => {
    expect(createInitialFlags()).toEqual({ talkedToNpc: false, readSign: false, interactions: 0 });
  });

  it('serializa y recupera un guardado sin perdida de datos', () => {
    const save = createSave(PROJECT_ID, SNAPSHOT, SAVED_AT);
    expect(save.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const parsed = parseSave(serializeSave(save));
    expect(parsed).toEqual(save);
  });

  it('no comparte referencias con el snapshot de origen', () => {
    const snapshot: GameSnapshot = {
      mapId: 'pradera',
      player: { x: 10, y: 20, direction: 'left' },
      flags: { talkedToNpc: false, readSign: false, interactions: 0 },
      rpg: createInitialRpgState(createSampleProject()),
    };
    const save = createSave(PROJECT_ID, snapshot, SAVED_AT);
    expect(save.player).not.toBe(snapshot.player);
    expect(save.flags).not.toBe(snapshot.flags);
    expect(save.rpg).not.toBe(snapshot.rpg);
    expect(save.rpg.party[0]).not.toBe(snapshot.rpg.party[0]);
    expect(save.rpg.bag).not.toBe(snapshot.rpg.bag);
    expect(save.rpg.visitedMapIds).not.toBe(snapshot.rpg.visitedMapIds);
  });

  it('devuelve null ante JSON invalido', () => {
    expect(parseSave('{no es json')).toBeNull();
  });

  it('rechaza versiones de formato no soportadas', () => {
    const raw = JSON.parse(serializeSave(createSave(PROJECT_ID, SNAPSHOT, SAVED_AT))) as Record<string, unknown>;
    raw.formatVersion = 4;
    expect(migrateSave(raw)).toBeNull();
    raw.formatVersion = '2';
    expect(migrateSave(raw)).toBeNull();
  });

  it('migra un guardado v1 a v2 con estado RPG vacio', () => {
    const v1 = {
      formatVersion: 1,
      projectId: PROJECT_ID,
      mapId: 'pradera',
      player: { x: 120, y: 96, direction: 'down' },
      flags: { talkedToNpc: true, readSign: false, interactions: 4 },
      savedAt: SAVED_AT,
    };
    const migrated = migrateSave(v1);
    expect(migrated).not.toBeNull();
    expect(migrated?.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(migrated?.mapId).toBe('pradera');
    expect(migrated?.player).toEqual(v1.player);
    expect(migrated?.flags).toEqual(v1.flags);
    expect(migrated?.rpg).toEqual(emptyRpgState());
    expect(parseSave(JSON.stringify(v1))?.formatVersion).toBe(SAVE_FORMAT_VERSION);
  });

  it('rechaza estados RPG corruptos en v2', () => {
    const base = JSON.parse(serializeSave(createSave(PROJECT_ID, SNAPSHOT, SAVED_AT))) as Record<string, unknown>;
    const first = (v: Record<string, unknown>): Record<string, unknown> =>
      (v.rpg as { party: Record<string, unknown>[] }).party[0]!;
    const cases: ((value: Record<string, unknown>) => void)[] = [
      (v) => delete v.rpg,
      (v) => ((v.rpg as Record<string, unknown>).party = 'no'),
      (v) => ((v.rpg as Record<string, unknown>).activeIndex = 5),
      (v) => ((v.rpg as Record<string, unknown>).activeIndex = -1),
      (v) => (first(v).currentHp = 999999),
      (v) => (first(v).level = 101),
      (v) => (first(v).moves = [{ moveId: 'x', pp: 5, maxPp: 1 }]),
      (v) => ((v.rpg as Record<string, unknown>).box = [{ ...first(v) }]),
      (v) => (((v.rpg as Record<string, unknown>).bag as Record<string, unknown>).money = -1),
      (v) => (((v.rpg as Record<string, unknown>).bag as Record<string, unknown>).items = [{ itemId: 'x', quantity: 0 }]),
      (v) => (((v.rpg as Record<string, unknown>).bag as Record<string, unknown>).items = [{ itemId: 'x', quantity: 1 }, { itemId: 'x', quantity: 2 }]),
      (v) => ((v.rpg as Record<string, unknown>).quests = { q: { objectives: { a: -1 }, completed: false } }),
      (v) => ((v.rpg as Record<string, unknown>).visitedMapIds = ['a', 'a']),
      (v) => ((v.rpg as Record<string, unknown>).eggs = [{ uid: first(v).uid, speciesId: 'brote', stepsRemaining: 5, inheritedMoveIds: [] }]),
      (v) => ((v.rpg as Record<string, unknown>).eggs = [{ uid: 'huevo-1', speciesId: 'brote', stepsRemaining: 0, inheritedMoveIds: [] }]),
    ];
    for (const mutate of cases) {
      const copy = structuredClone(base);
      mutate(copy);
      expect(migrateSave(copy), `deberia rechazar: ${JSON.stringify(copy.rpg)}`).toBeNull();
    }
    // Un estado valido con huevo y equipo se conserva.
    const valid = structuredClone(base);
    (rpgOf(valid).eggs as unknown[]).push({
      uid: 'huevo-1',
      speciesId: 'brote',
      stepsRemaining: 12,
      inheritedMoveIds: ['placaje'],
    });
    const migrated = migrateSave(valid);
    expect(migrated?.rpg.eggs).toHaveLength(1);
  });

  it('rechaza campos obligatorios invalidos', () => {
    const base = JSON.parse(serializeSave(createSave(PROJECT_ID, SNAPSHOT, SAVED_AT))) as Record<string, unknown>;

    const cases: ((value: Record<string, unknown>) => void)[] = [
      (v) => (v.projectId = ''),
      (v) => (v.mapId = 7),
      (v) => (v.savedAt = 'no-es-fecha'),
      (v) => ((v.player as Record<string, unknown>).x = -1),
      (v) => ((v.player as Record<string, unknown>).y = '10'),
      (v) => ((v.player as Record<string, unknown>).direction = 'north'),
      (v) => ((v.flags as Record<string, unknown>).talkedToNpc = 'si'),
      (v) => ((v.flags as Record<string, unknown>).interactions = -1),
      (v) => ((v.flags as Record<string, unknown>).interactions = 1.5),
    ];

    for (const mutate of cases) {
      const copy = structuredClone(base);
      mutate(copy);
      expect(migrateSave(copy), `deberia rechazar: ${JSON.stringify(copy)}`).toBeNull();
    }
  });
});

describe('SaveStore', () => {
  it('guarda, carga y borra por projectId', () => {
    const storage = createMemoryStorage();
    const store = new SaveStore(storage, PROJECT_ID);
    const save = createSave(PROJECT_ID, SNAPSHOT, SAVED_AT);

    expect(store.load()).toBeNull();
    expect(store.save(save)).toBe(true);
    expect(storage.data.has(saveKeyFor(PROJECT_ID))).toBe(true);
    expect(saveKeyFor(PROJECT_ID)).toBe(`${SAVE_KEY_PREFIX}${PROJECT_ID}`);
    expect(store.load()).toEqual(save);

    store.clear();
    expect(store.load()).toBeNull();
  });

  it('no mezcla partidas de proyectos distintos', () => {
    const storage = createMemoryStorage();
    const storeA = new SaveStore(storage, 'proyecto-a');
    const storeB = new SaveStore(storage, 'proyecto-b');
    const saveA = createSave('proyecto-a', SNAPSHOT, SAVED_AT);

    expect(storeA.save(saveA)).toBe(true);
    expect(storeB.load()).toBeNull();
  });

  it('rechaza guardar un guardado de otro proyecto', () => {
    const storage = createMemoryStorage();
    const store = new SaveStore(storage, 'proyecto-a');
    expect(store.save(createSave('proyecto-b', SNAPSHOT, SAVED_AT))).toBe(false);
    expect(storage.data.size).toBe(0);
  });

  it('devuelve false si el almacenamiento lanza un error (cuota)', () => {
    const failing: KeyValueStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const store = new SaveStore(failing, PROJECT_ID);
    expect(store.save(createSave(PROJECT_ID, SNAPSHOT, SAVED_AT))).toBe(false);
  });

  it('devuelve null si los datos almacenados estan corruptos', () => {
    const storage = createMemoryStorage();
    storage.data.set(saveKeyFor(PROJECT_ID), '{corrupto');
    const store = new SaveStore(storage, PROJECT_ID);
    expect(store.load()).toBeNull();
  });

  it('ignora guardados cuyo projectId interno no coincide', () => {
    const storage = createMemoryStorage();
    const foreign = serializeSave(createSave('otro-proyecto', SNAPSHOT, SAVED_AT));
    storage.data.set(saveKeyFor(PROJECT_ID), foreign);
    const store = new SaveStore(storage, PROJECT_ID);
    expect(store.load()).toBeNull();
  });
});
