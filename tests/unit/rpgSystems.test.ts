import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { Project } from '../../src/projects/model';
import {
  MAX_ITEM_QUANTITY,
  addItem,
  addMoney,
  createInitialBag,
  emptyBag,
  itemCount,
  removeItem,
  spendMoney,
  useItemOnActive,
} from '../../src/rpg/inventory';
import {
  applyQuestEvent,
  createInitialQuestState,
  objectiveLabel,
  questEntries,
} from '../../src/rpg/quests';
import {
  applyBagUse,
  attemptCapture,
  createInitialRpgState,
  grantExperienceToActive,
  nextCreatureUid,
  recordMapVisit,
  recordQuestEvent,
  setActiveCreature,
  useBagItem,
  advanceBreeding,
  breedPartyMembers,
  buyShopItem,
  type RpgState,
} from '../../src/rpg/gameState';
import { createCreatureInstance } from '../../src/rpg/creatureLogic';
import {
  BREEDING_STEPS_PER_CYCLE,
  MAX_EGGS,
  advanceEggs,
  baseSpeciesOf,
  canBreed,
  createEgg,
  inheritedMovesFor,
  sharedEggGroup,
} from '../../src/rpg/breeding';

function project(): Project {
  return createSampleProject();
}

describe('inventario y economia', () => {
  it('crea la mochila inicial con dinero, esferas y curaciones', () => {
    const p = project();
    const bag = createInitialBag(p);
    expect(bag.money).toBe(p.economy.startingMoney);
    expect(itemCount(bag, 'esfera-captura')).toBe(5);
    expect(itemCount(bag, 'pocion')).toBe(3);
    expect(emptyBag().items).toEqual([]);
  });

  it('añade, acumula, quita y limita objetos', () => {
    let bag = emptyBag(100);
    const added = addItem(bag, 'pocion', 2);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    bag = added.bag;
    expect(itemCount(bag, 'pocion')).toBe(2);
    const more = addItem(bag, 'pocion', 3);
    expect(more.ok).toBe(true);
    if (!more.ok) return;
    bag = more.bag;
    expect(itemCount(bag, 'pocion')).toBe(5);
    expect(addItem(bag, 'pocion', 0).ok).toBe(false);
    expect(addItem(bag, 'pocion', MAX_ITEM_QUANTITY).ok).toBe(false);
    const removed = removeItem(bag, 'pocion', 5);
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.bag.items).toEqual([]);
    expect(removeItem(bag, 'pocion', 99).ok).toBe(false);
    expect(removeItem(bag, 'no-existe').ok).toBe(false);
  });

  it('gestiona dinero con limites', () => {
    const bag = addMoney(emptyBag(50), 25);
    expect(bag.money).toBe(75);
    expect(addMoney(bag, -10)).toBe(bag);
    const spent = spendMoney(bag, 30);
    expect(spent.ok).toBe(true);
    if (spent.ok) expect(spent.bag.money).toBe(45);
    expect(spendMoney(bag, 1000).ok).toBe(false);
    expect(spendMoney(bag, 1.5).ok).toBe(false);
  });

  it('usa pociones sobre la criatura activa y rechaza usos invalidos', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const damaged: RpgState = {
      ...state,
      party: state.party.map((member, index) =>
        index === 0 ? { ...member, currentHp: member.stats.hp - 25 } : member,
      ),
    };
    const healed = useItemOnActive(p, damaged.bag, damaged.party, 0, 'pocion');
    expect(healed.ok).toBe(true);
    expect(healed.party[0]?.currentHp).toBe(Math.min(healed.party[0]!.stats.hp, damaged.party[0]!.currentHp + 20));
    expect(itemCount(healed.bag, 'pocion')).toBe(2);

    const full = useItemOnActive(p, damaged.bag, state.party, 0, 'pocion');
    expect(full.ok).toBe(false);

    const capture = useItemOnActive(p, state.bag, state.party, 0, 'esfera-captura');
    expect(capture.ok).toBe(false);
    if (!capture.ok) expect(capture.error).toMatch(/encuentro/);

    const missing = useItemOnActive(p, state.bag, state.party, 0, 'no-existe');
    expect(missing.ok).toBe(false);
    const noStock = useItemOnActive(p, emptyBag(), state.party, 0, 'pocion');
    expect(noStock.ok).toBe(false);
  });

  it('usa la piedra de evolucion sobre una criatura con evolucion', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const withStone = addItem(state.bag, 'piedra-evolucion', 1);
    expect(withStone.ok).toBe(true);
    if (!withStone.ok) return;
    const used = useItemOnActive(p, withStone.bag, state.party, 0, 'piedra-evolucion');
    expect(used.ok).toBe(true);
    expect(used.party[0]?.speciesId).toBe('frondoso');
    expect(itemCount(used.bag, 'piedra-evolucion')).toBe(0);

    const again = useItemOnActive(p, used.bag, used.party, 0, 'piedra-evolucion');
    expect(again.ok).toBe(false);
  });
});

describe('misiones', () => {
  it('progresan con eventos, se completan y entregan la recompensa una sola vez', () => {
    const p = project();
    const initial = createInitialQuestState(p);
    const bag = emptyBag(p.economy.startingMoney);
    const afterVisit = applyQuestEvent(p, initial, bag, { kind: 'visit-map', mapId: 'pradera' });
    expect(afterVisit.state['primer-equipo']?.completed).toBe(false);
    expect(afterVisit.bag.money).toBe(bag.money);

    const afterCapture = applyQuestEvent(p, afterVisit.state, afterVisit.bag, {
      kind: 'capture',
      speciesId: 'brote',
    });
    expect(afterCapture.state['primer-equipo']?.completed).toBe(true);
    expect(afterCapture.bag.money).toBe(bag.money + 500);
    expect(itemCount(afterCapture.bag, 'esfera-captura')).toBe(3);
    expect(afterCapture.messages.join(' ')).toMatch(/Misión completada/);

    const repeated = applyQuestEvent(p, afterCapture.state, afterCapture.bag, {
      kind: 'capture',
      speciesId: 'brote',
    });
    expect(repeated.bag).toBe(afterCapture.bag);
    expect(repeated.messages).toEqual([]);
  });

  it('ignora eventos que no corresponden y ofrece vistas legibles', () => {
    const p = project();
    const initial = createInitialQuestState(p);
    const bag = emptyBag();
    const irrelevant = applyQuestEvent(p, initial, bag, { kind: 'capture', speciesId: 'llamita' });
    expect(irrelevant.state).toBe(initial);
    expect(irrelevant.bag).toBe(bag);

    const entries = questEntries(p, initial);
    expect(entries).toHaveLength(p.quests.length);
    expect(entries[0]?.completed).toBe(false);
    expect(entries[0]?.objectives).toHaveLength(2);
    const labels = entries[0]!.objectives.map((entry) =>
      objectiveLabel(p, entry.objective, entry.progress, entry.required),
    );
    expect(labels[0]).toMatch(/Capturar Brote \(0\/1\)/);
    expect(labels[1]).toMatch(/Visitar Pradera de prueba \(0\/1\)/);
  });

  it('valida objetivos de hablar y de objeto', () => {
    const custom = structuredClone(project());
    (custom.quests[0] as unknown as { objectives: Record<string, unknown>[] }).objectives.push(
      { id: 'hablar', kind: 'talk', mapId: 'pradera', npcId: 'npc-guia', count: 2 },
      { id: 'objeto', kind: 'item', itemId: 'pocion', count: 1 },
    );
    let state = createInitialQuestState(custom);
    let bag = emptyBag();
    const wrongNpc = applyQuestEvent(custom, state, bag, { kind: 'talk', mapId: 'pradera', npcId: 'otro' });
    expect(wrongNpc.state).toBe(state);
    for (let i = 0; i < 2; i += 1) {
      const result = applyQuestEvent(custom, state, bag, { kind: 'talk', mapId: 'pradera', npcId: 'npc-guia' });
      state = result.state;
      bag = result.bag;
    }
    expect(state['primer-equipo']?.objectives['hablar']).toBe(2);
    const withItem = applyQuestEvent(custom, state, bag, { kind: 'item', itemId: 'pocion' });
    expect(withItem.state['primer-equipo']?.completed).toBe(false);
  });
});

describe('estado RPG de la partida', () => {
  it('crea una partida inicial con companera, mochila y misiones', () => {
    const p = project();
    const state = createInitialRpgState(p);
    expect(state.party).toHaveLength(1);
    expect(state.party[0]?.speciesId).toBe(p.creatures[0]?.id);
    expect(state.party[0]?.level).toBe(5);
    expect(state.activeIndex).toBe(0);
    expect(state.bag.money).toBe(p.economy.startingMoney);
    expect(Object.keys(state.quests).length).toBe(p.quests.length);
    expect(state.visitedMapIds).toEqual([]);
  });

  it('genera UIDs libres y cambia la criatura activa', () => {
    const p = project();
    const state = createInitialRpgState(p);
    expect(nextCreatureUid(state)).toBe('c-2');
    const extra = createCreatureInstance(p, 'llamita', 4, 'c-2')!;
    const two: RpgState = { ...state, party: [...state.party, extra] };
    expect(nextCreatureUid(two)).toBe('c-3');
    const active = setActiveCreature(two, 1);
    expect(active.state.activeIndex).toBe(1);
    expect(setActiveCreature(two, 9).state).toBe(two);
    expect(setActiveCreature(two, 1.5).state).toBe(two);
  });

  it('registra visitas de mapa una sola vez para misiones', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const first = recordMapVisit(p, state, 'pradera');
    expect(first.state.visitedMapIds).toEqual(['pradera']);
    expect(first.state.quests['primer-equipo']?.objectives['visita-pradera']).toBe(1);
    const second = recordMapVisit(p, first.state, 'pradera');
    expect(second.state.quests['primer-equipo']?.objectives['visita-pradera']).toBe(1);
    expect(second.messages).toEqual([]);
  });

  it('da experiencia a la criatura activa y avisa de subidas', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const result = grantExperienceToActive(p, state, 200);
    expect(result.event).not.toBeNull();
    expect(result.state.party[0]?.level).toBeGreaterThan(state.party[0]!.level);
    expect(result.messages.join(' ')).toMatch(/Subió al nivel/);
    expect(grantExperienceToActive(p, result.state, 0).messages).toEqual([]);
  });

  it('captura con exito: consume la esfera, une al equipo, misiones y experiencia', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const visited = recordMapVisit(p, state, 'pradera');
    const outcome = attemptCapture(p, visited.state, { mapId: 'pradera', speciesId: 'brote', level: 3, roll: 0 }, 'esfera-captura', 0);
    expect(outcome.ok).toBe(true);
    expect(outcome.captured).toBe(true);
    expect(itemCount(outcome.state.bag, 'esfera-captura')).toBe(7); // 5 - 1 + 3 de recompensa
    expect(outcome.state.party).toHaveLength(2);
    expect(outcome.state.party[1]?.speciesId).toBe('brote');
    expect(outcome.state.party[1]?.level).toBe(3);
    expect(outcome.state.quests['primer-equipo']?.completed).toBe(true);
    expect(outcome.state.bag.money).toBe(p.economy.startingMoney + 500);
    expect(outcome.messages.join(' ')).toMatch(/se unió al equipo/);
    expect(outcome.messages.join(' ')).toMatch(/Misión completada/);
    expect(outcome.state.party[0]!.experience).toBe(state.party[0]!.experience + 64);
  });

  it('manda a la caja si el equipo esta lleno y falla la captura sin gastar de mas', () => {
    const p = project();
    let state = createInitialRpgState(p);
    const extras = [2, 3, 4, 5, 6].map((n) => createCreatureInstance(p, 'brote', 3, `c-${n}`)!);
    state = { ...state, party: [...state.party, ...extras] };
    expect(state.party).toHaveLength(6);
    const outcome = attemptCapture(p, state, { mapId: 'pradera', speciesId: 'llamita', level: 4, roll: 0 }, 'esfera-captura', 0);
    expect(outcome.captured).toBe(true);
    expect(outcome.state.party).toHaveLength(6);
    expect(outcome.state.box).toHaveLength(1);
    expect(outcome.state.box[0]?.speciesId).toBe('llamita');

    const failed = attemptCapture(p, state, { mapId: 'pradera', speciesId: 'brote', level: 3, roll: 0 }, 'esfera-captura', 0.9999);
    expect(failed.ok).toBe(true);
    expect(failed.captured).toBe(false);
    expect(itemCount(failed.state.bag, 'esfera-captura')).toBe(4);
    expect(failed.messages.join(' ')).toMatch(/se liberó/);
  });

  it('rechaza capturas con objetos invalidos, sin stock o especies inexistentes', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const encounter = { mapId: 'pradera', speciesId: 'brote', level: 3, roll: 0 };
    expect(attemptCapture(p, state, encounter, 'pocion', 0).ok).toBe(false);
    expect(attemptCapture(p, state, encounter, 'esfera-captura', 0).ok).toBe(true);
    const noBalls = { ...state, bag: emptyBag() };
    expect(attemptCapture(p, noBalls, encounter, 'esfera-captura', 0).ok).toBe(false);
    expect(
      attemptCapture(p, state, { ...encounter, speciesId: 'fantasma' }, 'esfera-captura', 0).ok,
    ).toBe(false);
  });

  it('aplica eventos de mision y usos de mochila al estado', () => {
    const p = project();
    let state = createInitialRpgState(p);
    const quest = recordQuestEvent(p, state, { kind: 'visit-map', mapId: 'pradera' });
    state = quest.state;
    expect(state.visitedMapIds).toEqual([]);
    expect(state.quests['primer-equipo']?.objectives['visita-pradera']).toBe(1);

    const damaged = { ...state, party: state.party.map((m) => ({ ...m, currentHp: m.stats.hp - 30 })) };
    const used = useBagItem(p, damaged, 'pocion');
    expect(used.ok).toBe(true);
    const applied = applyBagUse(damaged, used);
    expect(applied.party[0]?.currentHp).toBe(damaged.party[0]!.currentHp + 20);
    expect(itemCount(applied.bag, 'pocion')).toBe(2);
  });
});

describe('crianza', () => {
  it('comprueba grupos huevo, especie base y cria compatible', () => {
    const p = project();
    const brote = p.creatures.find((c) => c.id === 'brote')!;
    const frondoso = p.creatures.find((c) => c.id === 'frondoso')!;
    const llamita = p.creatures.find((c) => c.id === 'llamita')!;
    expect(sharedEggGroup(brote, frondoso)).toBe('planta');
    expect(sharedEggGroup(brote, llamita)).toBeNull();
    expect(baseSpeciesOf(p, 'frondoso')?.id).toBe('brote');
    expect(baseSpeciesOf(p, 'brote')?.id).toBe('brote');
    expect(baseSpeciesOf(p, 'no-existe')).toBeUndefined();

    const mother = createCreatureInstance(p, 'frondoso', 20, 'c-1')!;
    const father = createCreatureInstance(p, 'brote', 10, 'c-2')!;
    const check = canBreed(p, mother, father);
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.baby.id).toBe('brote');
    expect(canBreed(p, mother, mother).ok).toBe(false);
    expect(canBreed(p, mother, createCreatureInstance(p, 'llamita', 10, 'c-3')!).ok).toBe(false);
    expect(inheritedMovesFor(p, brote, [mother, father])).toEqual(['golpe-fuerte']);
    // Un movimiento ya aprendido por nivel no se hereda.
    expect(inheritedMovesFor(p, brote, [father])).toEqual([]);
  });

  it('crea huevos, avanza pasos y eclosiona con movimientos heredados', () => {
    const p = project();
    const mother = createCreatureInstance(p, 'frondoso', 20, 'c-1')!;
    const father = createCreatureInstance(p, 'brote', 10, 'c-2')!;
    const created = createEgg(p, mother, father, 'huevo-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.egg.speciesId).toBe('brote');
    expect(created.egg.stepsRemaining).toBe(20 * BREEDING_STEPS_PER_CYCLE);
    expect(created.egg.inheritedMoveIds).toEqual(['golpe-fuerte']);
    expect(createEgg(p, mother, mother, 'huevo-2').ok).toBe(false);

    const partial = advanceEggs(p, [created.egg], 100);
    expect(partial.hatched).toEqual([]);
    expect(partial.eggs[0]?.stepsRemaining).toBe(created.egg.stepsRemaining - 100);
    expect(advanceEggs(p, partial.eggs, 0).eggs).toBe(partial.eggs);

    const done = advanceEggs(p, partial.eggs, 10_000);
    expect(done.eggs).toEqual([]);
    expect(done.hatched).toHaveLength(1);
    const baby = done.hatched[0]!;
    expect(baby.speciesId).toBe('brote');
    expect(baby.level).toBe(1);
    expect(baby.uid).toBe('huevo-1');
    expect(baby.moves.map((m) => m.moveId)).toContain('golpe-fuerte');
    expect(baby.moves.length).toBeLessThanOrEqual(4);
  });

  it('cría desde el equipo, limita huevos y eclosiona al equipo o a la caja', () => {
    const p = project();
    let state = createInitialRpgState(p);
    const mother = createCreatureInstance(p, 'frondoso', 20, 'c-2')!;
    state = { ...state, party: [...state.party, mother] };
    const outcome = breedPartyMembers(p, state, 0, 1);
    expect(outcome.ok).toBe(true);
    expect(outcome.state.eggs).toHaveLength(1);
    expect(outcome.message).toMatch(/huevo de Brote/);
    expect(outcome.message).toMatch(/Golpe fuerte/);
    state = outcome.state;

    // Huevos hasta el maximo.
    for (let i = 0; i < MAX_EGGS - 1; i += 1) {
      const extra = breedPartyMembers(p, state, 0, 1);
      expect(extra.ok).toBe(true);
      state = extra.state;
    }
    const full = breedPartyMembers(p, state, 0, 1);
    expect(full.ok).toBe(false);
    expect(full.error).toMatch(/huevos/);
    expect(breedPartyMembers(p, state, 0, 0).ok).toBe(false);
    expect(breedPartyMembers(p, state, 0, 9).ok).toBe(false);

    // Eclosion: primeros al equipo y con el equipo lleno a la caja.
    const hatched = advanceBreeding(p, state, 10_000);
    expect(hatched.state.eggs).toEqual([]);
    expect(hatched.messages.join(' ')).toMatch(/eclosionó/);
    expect(hatched.state.box.length + hatched.state.party.length).toBe(state.party.length + state.box.length + MAX_EGGS);

    let many: RpgState = {
      ...createInitialRpgState(p),
      party: [1, 2, 3, 4, 5, 6].map((n) => createCreatureInstance(p, 'brote', 5, `c-${n}`)!),
    };
    const bred = breedPartyMembers(p, many, 0, 0);
    expect(bred.ok).toBe(false);
    many = {
      ...many,
      eggs: [{ uid: 'huevo-1', speciesId: 'brote', stepsRemaining: 1, inheritedMoveIds: [] }],
    };
    const boxed = advanceBreeding(p, many, 5);
    expect(boxed.state.party).toHaveLength(6);
    expect(boxed.state.box).toHaveLength(1);
    expect(boxed.messages.join(' ')).toMatch(/caja/);
    expect(advanceBreeding(p, boxed.state, 5).state).toBe(boxed.state);
  });
});

describe('tiendas', () => {
  it('compra objetos de la tienda con dinero y valida errores', () => {
    const p = project();
    const state = createInitialRpgState(p);
    const bought = buyShopItem(p, state, 'tienda-pueblo', 'pocion');
    expect(bought.ok).toBe(true);
    expect(bought.state.bag.money).toBe(state.bag.money - 300);
    expect(itemCount(bought.state.bag, 'pocion')).toBe(4);
    expect(bought.messages.join(' ')).toMatch(/Compraste Pocion/);

    expect(buyShopItem(p, state, 'no-existe', 'pocion').ok).toBe(false);
    expect(buyShopItem(p, state, 'tienda-pueblo', 'no-existe').ok).toBe(false);
    const noItemInShop = structuredClone(p);
    (noItemInShop.shops[0] as unknown as { itemIds: string[] }).itemIds = ['pocion'];
    expect(buyShopItem(noItemInShop, state, 'tienda-pueblo', 'esfera-captura').ok).toBe(false);

    const poor = { ...state, bag: { ...state.bag, money: 10 } };
    const denied = buyShopItem(p, poor, 'tienda-pueblo', 'pocion');
    expect(denied.ok).toBe(false);
    expect(denied.error).toMatch(/dinero/);
  });
});
