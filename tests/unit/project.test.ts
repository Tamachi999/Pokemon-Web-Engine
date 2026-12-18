import { describe, expect, it } from 'vitest';
import { RESOURCE_LIBRARY } from '../../src/assets/library';
import {
  MAP_ROWS,
  STARTER_MAP_ID,
  STARTER_PROJECT_ID,
  createSampleProject,
  parseAsciiMap,
} from '../../src/projects/sampleProject';
import { findMap, parseProject, validateProject } from '../../src/projects/validate';

function clone<T>(value: T): T {
  return structuredClone(value);
}

describe('proyecto de ejemplo', () => {
  it('es valido segun el validador', () => {
    const project = createSampleProject();
    const result = validateProject(project);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.projectId).toBe(STARTER_PROJECT_ID);
      expect(result.project.startMapId).toBe(STARTER_MAP_ID);
    }
  });

  it('todas las filas del mapa ASCII tienen la misma longitud', () => {
    const lengths = new Set(MAP_ROWS.map((row) => row.length));
    expect(lengths.size).toBe(1);
    expect([...lengths][0]).toBe(20);
    expect(MAP_ROWS.length).toBe(15);
  });

  it('parsea el mapa ASCII a indices de tile conocidos', () => {
    const data = parseAsciiMap(['G.W', 'TFS']);
    expect(data).toEqual([
      [0, 1, 2],
      [3, 5, 7],
    ]);
  });

  it('rechaza caracteres desconocidos en el mapa ASCII', () => {
    expect(() => parseAsciiMap(['G?G'])).toThrow(/Caracter desconocido/);
  });

  it('genera un proyecto nuevo e independiente en cada llamada', () => {
    const a = createSampleProject();
    const b = createSampleProject();
    expect(a).not.toBe(b);
    expect(a.maps[0]).not.toBe(b.maps[0]);
  });

  it('referencia solo recursos existentes en la biblioteca', () => {
    const project = createSampleProject();
    const knownIds = new Set(RESOURCE_LIBRARY.map((resource) => resource.id));
    for (const resourceId of project.resources) {
      expect(knownIds.has(resourceId)).toBe(true);
    }
  });

  it('tiene un NPC con lineas y un cartel con texto', () => {
    const map = createSampleProject().maps[0];
    expect(map).toBeDefined();
    expect(map?.npcs.length).toBeGreaterThan(0);
    expect(map?.npcs[0]?.lines.length).toBeGreaterThan(0);
    expect(map?.signs[0]?.text.length).toBeGreaterThan(0);
  });

  it('encuentra mapas por id', () => {
    const project = createSampleProject();
    expect(findMap(project, STARTER_MAP_ID)?.name).toBe('Pradera de prueba');
    expect(findMap(project, 'no-existe')).toBeUndefined();
  });
});

describe('validador de proyectos', () => {
  it('rechaza valores que no son objeto', () => {
    const result = validateProject('no es un proyecto');
    expect(result.ok).toBe(false);
  });

  it('rechaza una version de formato no soportada', () => {
    const project: Record<string, unknown> = { ...createSampleProject(), formatVersion: 99 };
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/formatVersion/);
  });

  it('rechaza recursos no declarados o desconocidos', () => {
    const project = clone(createSampleProject());
    (project.resources as string[]).push('recurso-inventado');
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/recurso desconocido/);
  });

  it('rechaza filas de mapa con longitud incorrecta', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as { maps: { layers: { data: number[][] }[] }[] };
    mutable.maps[0]!.layers[0]!.data[0]!.push(0);
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/columnas/);
  });

  it('rechaza tiles fuera de rango en la capa', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as { maps: { layers: { data: number[][] }[] }[] };
    mutable.maps[0]!.layers[0]!.data[1]![1] = 999;
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/fuera de rango/);
  });

  it('rechaza la aparicion del jugador sobre un tile solido', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as { maps: { playerSpawn: { tileX: number; tileY: number } }[] };
    // (0, 0) es un arbol (tile 3, colisiona).
    mutable.maps[0]!.playerSpawn.tileX = 0;
    mutable.maps[0]!.playerSpawn.tileY = 0;
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/bloqueada/);
  });

  it('rechaza NPCs fuera de los limites o con frames invalidos', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as {
      maps: { npcs: { tileX: number; tileY: number; idleFrame: number }[] }[];
    };
    mutable.maps[0]!.npcs[0]!.tileX = 999;
    mutable.maps[0]!.npcs[0]!.idleFrame = 50;
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(' ')).toMatch(/fuera de los limites/);
      expect(result.errors.join(' ')).toMatch(/idleFrame/);
    }
  });

  it('rechaza animaciones referenciadas por el jugador que no existen', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as { player: { walkAnimations: Record<string, string> } };
    mutable.player.walkAnimations.up = 'hero-walk-inexistente';
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/animacion inexistente/);
  });

  it('rechaza frames de animacion fuera de rango', () => {
    const project = clone(createSampleProject());
    const mutable = project as unknown as { animations: { frames: number[] }[] };
    mutable.animations[0]!.frames = [0, 99];
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/frames\[1\] fuera de rango/);
  });

  it('rechaza un startMapId inexistente', () => {
    const project = clone(createSampleProject());
    (project as unknown as { startMapId: string }).startMapId = 'otro-mapa';
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/startMapId/);
  });

  it('acepta música propia del mapa si es un audio declarado', () => {
    const project = clone(createSampleProject());
    const musicId = project.audio.musicResourceId;
    (project.maps[0] as unknown as { musicResourceId?: string }).musicResourceId = musicId;
    const result = validateProject(project);
    expect(result.ok).toBe(true);
  });

  it('rechaza música de mapa que no sea audio o no esté declarada', () => {
    const wrongCategory = clone(createSampleProject());
    (wrongCategory.maps[0] as unknown as { musicResourceId?: string }).musicResourceId = 'tileset-overworld';
    const wrongResult = validateProject(wrongCategory);
    expect(wrongResult.ok).toBe(false);
    if (!wrongResult.ok) expect(wrongResult.errors.join(' ')).toMatch(/musicResourceId debe ser un recurso de audio/);

    const undeclared = clone(createSampleProject());
    (undeclared.maps[0] as unknown as { musicResourceId?: string }).musicResourceId = 'audio-inexistente';
    const undeclaredResult = validateProject(undeclared);
    expect(undeclaredResult.ok).toBe(false);
    if (!undeclaredResult.ok) expect(undeclaredResult.errors.join(' ')).toMatch(/musicResourceId/);
  });

  it('rechaza recursos con categoria incorrecta', () => {
    const project = clone(createSampleProject());
    (project.audio as unknown as { musicResourceId: string }).musicResourceId = 'tileset-overworld';
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/debe ser un recurso de audio/);
  });
});

describe('datos RPG del proyecto (formato v3)', () => {
  it('el proyecto de ejemplo incluye tipos, movimientos, criaturas, objetos, tienda, mision y encuentros validos', () => {
    const project = createSampleProject();
    expect(project.formatVersion).toBe(4);
    expect(project.creatureTypes.length).toBeGreaterThanOrEqual(4);
    expect(project.moves.length).toBeGreaterThanOrEqual(4);
    expect(project.creatures.map((creature) => creature.id)).toContain('brote');
    expect(project.creatures.find((creature) => creature.id === 'brote')?.evolutions[0]?.toId).toBe('frondoso');
    expect(project.items.map((item) => item.category)).toContain('capture');
    expect(project.shops[0]?.itemIds.length).toBeGreaterThan(0);
    expect(project.quests[0]?.objectives.length).toBeGreaterThan(0);
    expect(project.economy.startingMoney).toBe(1000);
    expect(project.maps[0]?.encounters?.length).toBe(3);
  });

  it('migra proyectos v2 anadiendo colecciones RPG vacias y economia por defecto', () => {
    const v2 = clone(createSampleProject()) as unknown as Record<string, unknown>;
    v2.formatVersion = 2;
    for (const key of ['creatureTypes', 'moves', 'creatures', 'items', 'shops', 'quests', 'economy', 'abilities', 'battles', 'scripts']) {
      delete v2[key];
    }
    delete ((v2.maps as Record<string, unknown>[])[0]!).encounters;
    delete ((v2.maps as Record<string, unknown>[])[0]!).events;
    const result = parseProject(v2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.formatVersion).toBe(4);
    expect(result.project.creatures).toEqual([]);
    expect(result.project.items).toEqual([]);
    expect(result.project.economy).toEqual({ startingMoney: 0, currencyName: 'monedas' });
    expect(validateProject(v2).ok).toBe(false);
  });

  it('rechaza IDs RPG invalidos o duplicados', () => {
    const badId = clone(createSampleProject());
    (badId.creatures[0] as unknown as { id: string }).id = 'Brote Malo';
    const badIdResult = validateProject(badId);
    expect(badIdResult.ok).toBe(false);
    if (!badIdResult.ok) expect(badIdResult.errors.join(' ')).toMatch(/creatures\[0\]\.id/);

    const duplicated = clone(createSampleProject());
    (duplicated.moves[1] as unknown as { id: string }).id = duplicated.moves[0]!.id;
    const dupResult = validateProject(duplicated);
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.errors.join(' ')).toMatch(/duplicado/);
  });

  it('rechaza referencias rotas en criaturas, movimientos y encuentros', () => {
    const badMove = clone(createSampleProject());
    (badMove.moves[0] as unknown as { typeId: string }).typeId = 'fuego-inventado';
    expect(validateProject(badMove).ok).toBe(false);

    const badLearnset = clone(createSampleProject());
    (badLearnset.creatures[0]!.learnset[0] as unknown as { moveId: string }).moveId = 'no-existe';
    const learnsetResult = validateProject(badLearnset);
    expect(learnsetResult.ok).toBe(false);
    if (!learnsetResult.ok) expect(learnsetResult.errors.join(' ')).toMatch(/moveId: movimiento inexistente/);

    const badTypes = clone(createSampleProject());
    (badTypes.creatures[0] as unknown as { typeIds: string[] }).typeIds = [];
    expect(validateProject(badTypes).ok).toBe(false);
    (badTypes.creatures[0] as unknown as { typeIds: string[] }).typeIds = ['grass', 'grass'];
    expect(validateProject(badTypes).ok).toBe(false);

    const badStats = clone(createSampleProject());
    (badStats.creatures[0]!.baseStats as unknown as { hp: number }).hp = 0;
    expect(validateProject(badStats).ok).toBe(false);

    const badEncounter = clone(createSampleProject());
    (badEncounter.maps[0]!.encounters![0] as unknown as { speciesId: string }).speciesId = 'fantasma';
    const encounterResult = validateProject(badEncounter);
    expect(encounterResult.ok).toBe(false);
    if (!encounterResult.ok) expect(encounterResult.errors.join(' ')).toMatch(/speciesId: criatura inexistente/);

    const invertedLevels = clone(createSampleProject());
    (invertedLevels.maps[0]!.encounters![0] as unknown as { minLevel: number; maxLevel: number }).minLevel = 9;
    const levelResult = validateProject(invertedLevels);
    expect(levelResult.ok).toBe(false);
    if (!levelResult.ok) expect(levelResult.errors.join(' ')).toMatch(/minLevel no puede ser mayor/);

    const zeroWeight = clone(createSampleProject());
    (zeroWeight.maps[0]!.encounters![0] as unknown as { weight: number }).weight = 0;
    expect(validateProject(zeroWeight).ok).toBe(false);

    // shopId de NPC: valido si la tienda existe; error claro si no.
    const sample = createSampleProject();
    expect(sample.maps[0]?.npcs.find((npc) => npc.id === 'npc-tendera')?.shopId).toBe('tienda-pueblo');
    const badShop = clone(createSampleProject());
    (badShop.maps[0]!.npcs.find((npc) => npc.id === 'npc-tendera') as unknown as { shopId: string }).shopId = 'fantasma';
    const shopResult = validateProject(badShop);
    expect(shopResult.ok).toBe(false);
    if (!shopResult.ok) expect(shopResult.errors.join(' ')).toMatch(/shopId: tienda inexistente/);
    const v2WithShop = clone(createSampleProject()) as unknown as Record<string, unknown>;
    v2WithShop.formatVersion = 2;
    for (const key of ['creatureTypes', 'moves', 'creatures', 'items', 'shops', 'quests', 'economy', 'abilities', 'battles', 'scripts']) delete v2WithShop[key];
    delete ((v2WithShop.maps as Record<string, unknown>[])[0]!).encounters;
    delete ((v2WithShop.maps as Record<string, unknown>[])[0]!).events;
    const migrated = parseProject(v2WithShop);
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.project.maps[0]?.npcs.some((npc) => 'shopId' in npc)).toBe(false);
    }
  });

  it('rechaza ciclos de evolucion y evoluciones a criaturas inexistentes', () => {
    const cycle = clone(createSampleProject());
    (cycle.creatures[1]!.evolutions as unknown as { toId: string; level: number }[]).push({
      toId: 'brote',
      level: 30,
    });
    const cycleResult = validateProject(cycle);
    expect(cycleResult.ok).toBe(false);
    if (!cycleResult.ok) expect(cycleResult.errors.join(' ')).toMatch(/ciclos/);

    const self = clone(createSampleProject());
    (self.creatures[0]!.evolutions as unknown as { toId: string; level: number }[]).push({
      toId: 'brote',
      level: 20,
    });
    expect(validateProject(self).ok).toBe(false);
  });

  it('valida sprites y sonidos opcionales de criaturas contra los recursos declarados', () => {
    const project = clone(createSampleProject());
    (project.creatures[0] as unknown as { spriteResourceId?: string; cryResourceId?: string }).spriteResourceId =
      'spritesheet-villager';
    (project.creatures[0] as unknown as { cryResourceId?: string }).cryResourceId = 'audio-interact';
    expect(validateProject(project).ok).toBe(true);

    const wrongSprite = clone(createSampleProject());
    (wrongSprite.creatures[0] as unknown as { spriteResourceId?: string }).spriteResourceId = 'audio-interact';
    const spriteResult = validateProject(wrongSprite);
    expect(spriteResult.ok).toBe(false);
    if (!spriteResult.ok) expect(spriteResult.errors.join(' ')).toMatch(/spriteResourceId debe referenciar un spritesheet/);

    const wrongCry = clone(createSampleProject());
    (wrongCry.creatures[0] as unknown as { cryResourceId?: string }).cryResourceId = 'tileset-overworld';
    expect(validateProject(wrongCry).ok).toBe(false);

    const undeclared = clone(createSampleProject());
    (undeclared.creatures[0] as unknown as { spriteResourceId?: string }).spriteResourceId = 'spritesheet-otro';
    const undeclaredResult = validateProject(undeclared);
    expect(undeclaredResult.ok).toBe(false);
    if (!undeclaredResult.ok) expect(undeclaredResult.errors.join(' ')).toMatch(/no existe en la biblioteca/);
  });

  it('valida objetos, coherencia categoria-efecto, tiendas, misiones y economia', () => {
    const badEffect = clone(createSampleProject());
    (badEffect.items[0] as unknown as { effect: unknown }).effect = { kind: 'heal', amount: 20 };
    const effectResult = validateProject(badEffect);
    expect(effectResult.ok).toBe(false);
    if (!effectResult.ok) expect(effectResult.errors.join(' ')).toMatch(/effect.kind debe ser "capture"/);

    const badPrice = clone(createSampleProject());
    (badPrice.items[0] as unknown as { price: number }).price = -5;
    expect(validateProject(badPrice).ok).toBe(false);

    const badShop = clone(createSampleProject());
    (badShop.shops[0]!.itemIds as unknown as string[]).push('objeto-inexistente');
    const shopResult = validateProject(badShop);
    expect(shopResult.ok).toBe(false);
    if (!shopResult.ok) expect(shopResult.errors.join(' ')).toMatch(/itemIds\[3\]: objeto inexistente/);

    const badQuestNpc = clone(createSampleProject());
    (badQuestNpc.quests[0]!.objectives[0] as unknown as Record<string, unknown>) = {
      id: 'hablar',
      kind: 'talk',
      mapId: STARTER_MAP_ID,
      npcId: 'npc-inexistente',
      count: 1,
    };
    const npcResult = validateProject(badQuestNpc);
    expect(npcResult.ok).toBe(false);
    if (!npcResult.ok) expect(npcResult.errors.join(' ')).toMatch(/npcId: NPC inexistente/);

    const badQuestSpecies = clone(createSampleProject());
    (badQuestSpecies.quests[0]!.objectives[0] as unknown as { speciesId: string }).speciesId = 'nadie';
    expect(validateProject(badQuestSpecies).ok).toBe(false);

    const badReward = clone(createSampleProject());
    (badReward.quests[0]!.rewards as unknown as { money: number }).money = -1;
    expect(validateProject(badReward).ok).toBe(false);

    const badEconomy = clone(createSampleProject());
    (badEconomy.economy as unknown as { currencyName: string }).currencyName = '';
    expect(validateProject(badEconomy).ok).toBe(false);
  });

  it('acepta una mision de hablar con un NPC real del mapa', () => {
    const project = clone(createSampleProject());
    (project.quests[0]!.objectives as unknown as Record<string, unknown>[]).push({
      id: 'hablar-bruno',
      kind: 'talk',
      mapId: STARTER_MAP_ID,
      npcId: 'npc-guia',
      count: 1,
    });
    expect(validateProject(project).ok).toBe(true);
  });
});
