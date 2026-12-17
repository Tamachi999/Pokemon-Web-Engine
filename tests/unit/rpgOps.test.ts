import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../../src/projects/sampleProject';
import {
  deleteItem,
  deleteMove,
  deleteQuest,
  deleteShop,
  deleteType,
  emptyItem,
  emptyMove,
  emptyQuest,
  emptyShop,
  emptyType,
  itemUsage,
  moveUsage,
  normalizeRpgId,
  saveEconomy,
  saveItem,
  saveMapEncounters,
  saveMove,
  saveQuest,
  saveShop,
  saveType,
  shopUsage,
  typeUsage,
  uniqueRpgId,
} from '../../src/editor/rpgOps';

const sample = () => createSampleProject();

describe('rpgOps: helpers de ID', () => {
  it('normaliza texto libre a IDs RPG validos', () => {
    expect(normalizeRpgId('Tipo Fuego')).toBe('tipo-fuego');
    expect(normalizeRpgId('  ¡Ñandú!  ')).toBe('nandu');
    expect(normalizeRpgId('')).toBe('elemento');
    expect(normalizeRpgId('1abc', 'x')).toBe('x-1abc');
  });

  it('genera IDs unicos con sufijo', () => {
    expect(uniqueRpgId(['tipo'], 'tipo', 'x')).toBe('tipo-2');
    expect(uniqueRpgId(['tipo', 'tipo-2'], 'tipo', 'x')).toBe('tipo-3');
    expect(uniqueRpgId([], 'Nuevo Tipo', 'x')).toBe('nuevo-tipo');
  });
});

describe('rpgOps: tipos', () => {
  it('crea, guarda, valida y elimina tipos', () => {
    const p = sample();
    const fresh = emptyType(p);
    const created = saveType(p, null, { ...fresh, name: 'Hielo', strongAgainst: ['grass', 'grass'], weakAgainst: [] });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.id).toBe('nuevo-tipo');
    expect(created.value.strongAgainst).toEqual(['grass']);
    expect(saveType(p, null, { ...fresh, id: 'normal' }).ok).toBe(false);
    expect(saveType(p, null, { ...fresh, id: 'mal id' }).ok).toBe(false);
    expect(saveType(p, null, { ...fresh, strongAgainst: ['no-existe'] }).ok).toBe(false);
    expect(saveType(p, null, { ...fresh, strongAgainst: ['nuevo-tipo'] }).ok).toBe(false);
    expect(saveType(p, 'normal', { ...fresh, id: 'otro' }).ok).toBe(false);
    expect(saveType(p, 'inexistente', { ...fresh }).ok).toBe(false);
    expect(typeUsage(p, 'normal')).toContain('movimiento «Placaje»');
    expect(deleteType(p, 'normal').ok).toBe(false);
    expect(deleteType(created.project, 'nuevo-tipo').ok).toBe(true);
    expect(deleteType(p, 'no-existe').ok).toBe(false);
  });
});

describe('rpgOps: movimientos', () => {
  it('crea, edita y elimina movimientos con validacion', () => {
    const p = sample();
    const fresh = emptyMove(p);
    expect(fresh.typeId).toBe('normal');
    const created = saveMove(p, null, { ...fresh, id: 'golpe-hielo', name: '  Golpe hielo  ', typeId: 'fire', power: 60, accuracy: 95, pp: 15, description: ' Golpe frío. ' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.name).toBe('Golpe hielo');
    expect(created.value.description).toBe('Golpe frío.');
    expect(saveMove(p, null, { ...fresh, id: 'placaje' }).ok).toBe(false);
    expect(saveMove(p, null, { ...fresh, typeId: 'fantasma' }).ok).toBe(false);
    expect(saveMove(p, null, { ...fresh, power: 999 }).ok).toBe(false);
    expect(saveMove(p, null, { ...fresh, accuracy: 0 }).ok).toBe(false);
    expect(saveMove(p, null, { ...fresh, pp: 100 }).ok).toBe(false);
    expect(saveMove(p, 'inexistente', fresh).ok).toBe(false);
    expect(moveUsage(p, 'placaje')).toContain('criatura «Charquito»');
    expect(moveUsage(created.project, 'golpe-hielo')).toEqual([]);
    expect(deleteMove(p, 'latigo-verde').ok).toBe(false);
    expect(deleteMove(created.project, 'golpe-hielo').ok).toBe(true);
  });
});

describe('rpgOps: objetos y tiendas', () => {
  it('crea, edita y elimina objetos con efectos coherentes', () => {
    const p = sample();
    const fresh = emptyItem(p);
    expect(fresh.effect.kind).toBe('none');
    const created = saveItem(p, null, {
      ...fresh,
      id: 'super-pocion',
      name: 'Súper poción',
      category: 'healing',
      effect: { kind: 'heal', amount: 50 },
      price: 500,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(saveItem(p, null, { ...fresh, category: 'healing', effect: { kind: 'none' } }).ok).toBe(false);
    expect(saveItem(p, null, { ...fresh, category: 'capture', effect: { kind: 'capture', bonus: 9 } }).ok).toBe(false);
    expect(saveItem(p, null, { ...fresh, price: -5 }).ok).toBe(false);
    expect(saveItem(p, null, { ...fresh, id: 'pocion' }).ok).toBe(false);
    expect(saveItem(p, 'inexistente', fresh).ok).toBe(false);
    expect(itemUsage(p, 'pocion')).toContain('tienda «Tienda del pueblo»');
    expect(deleteItem(p, 'pocion').ok).toBe(false);
    expect(deleteItem(created.project, 'super-pocion').ok).toBe(true);
    // Un objeto con sprite declara el recurso automaticamente.
    const withSprite = saveItem(p, null, { ...fresh, id: 'con-sprite', spriteResourceId: 'spritesheet-villager' });
    expect(withSprite.ok).toBe(true);
    if (withSprite.ok) expect(withSprite.project.resources).toContain('spritesheet-villager');
  });

  it('crea, edita y elimina tiendas respetando NPCs', () => {
    const p = sample();
    const fresh = emptyShop(p);
    expect(fresh.itemIds).toEqual(['esfera-captura']);
    const created = saveShop(p, null, { ...fresh, id: 'tienda-norte', name: ' Tienda norte ', itemIds: ['pocion', 'pocion', 'esfera-captura'] });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.name).toBe('Tienda norte');
    expect(created.value.itemIds).toEqual(['pocion', 'esfera-captura']);
    expect(saveShop(p, null, { ...fresh, itemIds: [] }).ok).toBe(false);
    expect(saveShop(p, null, { ...fresh, itemIds: ['no-existe'] }).ok).toBe(false);
    expect(saveShop(p, null, { ...fresh, id: 'tienda-pueblo' }).ok).toBe(false);
    expect(shopUsage(p, 'tienda-pueblo').join(' ')).toContain('Tendera Marta');
    expect(deleteShop(p, 'tienda-pueblo').ok).toBe(false);
    expect(deleteShop(created.project, 'tienda-norte').ok).toBe(true);
  });
});

describe('rpgOps: misiones, economia y encuentros', () => {
  it('crea, valida y elimina misiones', () => {
    const p = sample();
    const fresh = emptyQuest(p);
    expect(fresh.id).toBe('nueva-mision');
    expect(fresh.objectives).toHaveLength(1);
    const created = saveQuest(p, null, {
      ...fresh,
      name: '  Reto  ',
      description: ' Descripción ',
      rewards: { money: 100, items: [{ itemId: 'pocion', quantity: 2 }] },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.name).toBe('Reto');
    expect(created.value.description).toBe('Descripción');
    expect(saveQuest(p, null, { ...fresh, id: 'primer-equipo' }).ok).toBe(false);
    expect(saveQuest(p, null, { ...fresh, objectives: [] }).ok).toBe(false);
    expect(saveQuest(p, null, { ...fresh, rewards: { money: -1, items: [] } }).ok).toBe(false);
    expect(saveQuest(p, null, { ...fresh, objectives: [{ id: 'x', kind: 'talk', mapId: 'pradera', npcId: 'no-existe', count: 1 }] }).ok).toBe(false);
    expect(saveQuest(p, 'inexistente', fresh).ok).toBe(false);
    expect(deleteQuest(created.project, 'nueva-mision').ok).toBe(true);
    expect(deleteQuest(p, 'primer-equipo').ok).toBe(true);
    expect(deleteQuest(p, 'no-existe').ok).toBe(false);
  });

  it('guarda economia validada', () => {
    const p = sample();
    const ok = saveEconomy(p, { startingMoney: 250, currencyName: '  créditos  ' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.currencyName).toBe('créditos');
    expect(saveEconomy(p, { startingMoney: -1, currencyName: 'x' }).ok).toBe(false);
    expect(saveEconomy(p, { startingMoney: 0, currencyName: ' ' }).ok).toBe(false);
  });

  it('guarda y limpia encuentros por mapa', () => {
    const p = sample();
    const saved = saveMapEncounters(p, 'pradera', [
      { speciesId: 'llamita', minLevel: 5, maxLevel: 7, weight: 12 },
    ]);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.project.maps[0]?.encounters).toEqual([{ speciesId: 'llamita', minLevel: 5, maxLevel: 7, weight: 12 }]);
    expect(saveMapEncounters(p, 'pradera', [{ speciesId: 'llamita', minLevel: 8, maxLevel: 5, weight: 1 }]).ok).toBe(false);
    expect(saveMapEncounters(p, 'pradera', [{ speciesId: 'fantasma', minLevel: 1, maxLevel: 2, weight: 1 }]).ok).toBe(false);
    expect(saveMapEncounters(p, 'pradera', [{ speciesId: 'llamita', minLevel: 1, maxLevel: 2, weight: 0 }]).ok).toBe(false);
    expect(saveMapEncounters(p, 'no-existe', []).ok).toBe(false);
    const cleared = saveMapEncounters(saved.project, 'pradera', []);
    expect(cleared.ok).toBe(true);
    if (cleared.ok) expect(cleared.project.maps[0]?.encounters).toBeUndefined();
  });
});
