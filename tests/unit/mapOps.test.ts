import { describe, expect, it } from 'vitest';
import {
  addLayerToMap,
  addNpcToMap,
  addSignToMap,
  copySelectionFromMap,
  createMapInProject,
  deleteMapFromProject,
  isCellBlocked,
  moveLayerInMap,
  moveNpcInMap,
  moveSignInMap,
  normalizeSelection,
  pasteClipboardInMap,
  removeLayerFromMap,
  removeMapConnection,
  removeNpcFromMap,
  removeSignFromMap,
  renameMapInProject,
  resizeMapInProject,
  setMapConnection,
  setPlayerSpawnInMap,
  setStartMapInProject,
  setTileInMap,
  toggleTileCollision,
  updateNpcInMap,
  updateSignInMap,
  MAX_MAP_DIMENSION,
  MAX_MAP_LAYERS,
  type MapOpResult,
} from '../../src/editor/mapOps';
import { connectionForExit } from '../../src/projects/connections';
import type { Project, ProjectMap } from '../../src/projects/model';
import { STARTER_MAP_ID, createSampleProject } from '../../src/projects/sampleProject';
import { parseProject, validateProject } from '../../src/projects/validate';

function expectOk(result: MapOpResult): Project {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

function mapOf(project: Project, mapId = STARTER_MAP_ID): ProjectMap {
  const map = project.maps.find((item) => item.id === mapId);
  if (!map) throw new Error(`mapa ${mapId} no encontrado`);
  return map;
}

function valid(project: Project): void {
  const result = validateProject(project);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  expect(result.ok).toBe(true);
}

describe('gestion de mapas', () => {
  it('crea un mapa nuevo transitable con id unico y sin modificar el original', () => {
    const base = createSampleProject();
    const before = JSON.stringify(base);
    const created = createMapInProject(base, { name: 'Bosque Norte', width: 8, height: 6 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.mapId).toBe('map-bosque-norte');
    expect(JSON.stringify(base)).toBe(before);

    const map = mapOf(created.project, created.mapId);
    expect(map.name).toBe('Bosque Norte');
    expect(map.width).toBe(8);
    expect(map.height).toBe(6);
    expect(map.layers).toHaveLength(1);
    expect(map.layers[0]?.data).toHaveLength(6);
    expect(map.layers[0]?.data[0]).toHaveLength(8);
    expect(map.layers[0]?.data[0]?.[0]).toBe(0); // primer tile transitable (hierba)
    expect(map.playerSpawn).toEqual({ tileX: 4, tileY: 3, direction: 'down' });
    expect(map.connections).toEqual([]);
    valid(created.project);

    const second = createMapInProject(created.project, { name: 'Bosque Norte', width: 2, height: 2 });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.mapId).toBe('map-bosque-norte-2');
  });

  it('rechaza nombres y dimensiones invalidas', () => {
    const project = createSampleProject();
    expect(createMapInProject(project, { name: '  ', width: 5, height: 5 }).ok).toBe(false);
    expect(createMapInProject(project, { name: 'x', width: 0, height: 5 }).ok).toBe(false);
    expect(createMapInProject(project, { name: 'x', width: 5, height: 2.5 }).ok).toBe(false);
    expect(createMapInProject(project, { name: 'x', width: MAX_MAP_DIMENSION + 1, height: 5 }).ok).toBe(false);
    expect(createMapInProject(project, { name: 'x', width: 5, height: 5, tilesetId: 'no-existe' }).ok).toBe(false);
  });

  it('renombra, cambia el mapa inicial y borra mapas respetando conexiones', () => {
    const renamed = expectOk(renameMapInProject(createSampleProject(), STARTER_MAP_ID, '  Prado  '));
    expect(mapOf(renamed).name).toBe('Prado');
    expect(renameMapInProject(renamed, STARTER_MAP_ID, ' ').ok).toBe(false);

    const created = createMapInProject(renamed, { name: 'Cueva', width: 6, height: 6 });
    if (!created.ok) throw new Error(created.error);
    const withSecond = expectOk(setStartMapInProject(created.project, created.mapId));
    expect(withSecond.startMapId).toBe(created.mapId);
    valid(withSecond);

    const connected = expectOk(
      setMapConnection(withSecond, STARTER_MAP_ID, {
        direction: 'right',
        targetMapId: created.mapId,
        targetTileX: 1,
        targetTileY: 1,
      }),
    );
    const blockedDelete = deleteMapFromProject(connected, created.mapId);
    expect(blockedDelete.ok).toBe(false);
    if (!blockedDelete.ok) expect(blockedDelete.error).toMatch(/conexiones/);

    const cleared = expectOk(removeMapConnection(connected, STARTER_MAP_ID, 'right'));
    const deleted = expectOk(deleteMapFromProject(cleared, created.mapId));
    expect(deleted.maps.map((map) => map.id)).toEqual([STARTER_MAP_ID]);
    expect(deleted.startMapId).toBe(STARTER_MAP_ID);
    expect(deleteMapFromProject(deleted, STARTER_MAP_ID).ok).toBe(false);
  });

  it('redimensiona conservando tiles y rechaza reducir si deja elementos fuera', () => {
    const project = createSampleProject();
    const expanded = expectOk(resizeMapInProject(project, STARTER_MAP_ID, 24, 18));
    const map = mapOf(expanded);
    expect(map.width).toBe(24);
    expect(map.height).toBe(18);
    expect(map.layers[0]?.data[0]?.[0]).toBe(mapOf(project).layers[0]?.data[0]?.[0]);
    expect(map.layers[0]?.data[17]?.[23]).toBe(-1);
    valid(expanded);

    // El inicio esta en (11, 11): reducir a 11x11 lo deja fuera.
    const tooSmall = resizeMapInProject(project, STARTER_MAP_ID, 11, 11);
    expect(tooSmall.ok).toBe(false);
    if (!tooSmall.ok) expect(tooSmall.error).toMatch(/inicio/);

    // Reducir a 12x12 deja dentro el inicio (11,11) pero fuera NPC/cartel.
    const npcOut = resizeMapInProject(project, STARTER_MAP_ID, 12, 12);
    expect(npcOut.ok).toBe(false);
  });

  it('rechaza reducir si una conexion de otro mapa apunta fuera', () => {
    const created = createMapInProject(createSampleProject(), { name: 'Cueva', width: 8, height: 8 });
    if (!created.ok) throw new Error(created.error);
    const connected = expectOk(
      setMapConnection(created.project, STARTER_MAP_ID, {
        direction: 'right',
        targetMapId: created.mapId,
        targetTileX: 6,
        targetTileY: 6,
      }),
    );
    const resized = resizeMapInProject(connected, created.mapId, 5, 5);
    expect(resized.ok).toBe(false);
    if (!resized.ok) expect(resized.error).toMatch(/conexión/);
  });
});

describe('capas', () => {
  it('anade, reordena y elimina capas sin tocar el mapa original', () => {
    const base = createSampleProject();
    const withLayer = expectOk(addLayerToMap(base, STARTER_MAP_ID));
    const map = mapOf(withLayer);
    expect(map.layers.map((layer) => layer.id)).toEqual(['ground', 'layer-2']);
    expect(map.layers[1]?.name).toBe('Capa 2');
    expect(map.layers[1]?.data[0]?.[0]).toBe(-1);
    expect(mapOf(base).layers).toHaveLength(1);

    const moved = expectOk(moveLayerInMap(withLayer, STARTER_MAP_ID, 'layer-2', -1));
    expect(mapOf(moved).layers.map((layer) => layer.id)).toEqual(['layer-2', 'ground']);
    const movedBack = expectOk(moveLayerInMap(moved, STARTER_MAP_ID, 'layer-2', 1));
    expect(mapOf(movedBack).layers.map((layer) => layer.id)).toEqual(['ground', 'layer-2']);

    const removed = expectOk(removeLayerFromMap(withLayer, STARTER_MAP_ID, 'layer-2'));
    expect(mapOf(removed).layers).toHaveLength(1);
    const lastLayer = removeLayerFromMap(removed, STARTER_MAP_ID, 'ground');
    expect(lastLayer.ok).toBe(false);
    valid(withLayer);
  });

  it('limita el numero maximo de capas', () => {
    let project = createSampleProject();
    for (let index = 0; index < MAX_MAP_LAYERS - 1; index += 1) {
      project = expectOk(addLayerToMap(project, STARTER_MAP_ID));
    }
    expect(mapOf(project).layers).toHaveLength(MAX_MAP_LAYERS);
    const extra = addLayerToMap(project, STARTER_MAP_ID);
    expect(extra.ok).toBe(false);
  });
});

describe('pintar, borrar y portapapeles', () => {
  it('pinta y borra tiles con validaciones', () => {
    const base = createSampleProject();
    const painted = expectOk(setTileInMap(base, STARTER_MAP_ID, 'ground', 1, 1, 2));
    expect(mapOf(painted).layers[0]?.data[1]?.[1]).toBe(2);
    expect(mapOf(base).layers[0]?.data[1]?.[1]).toBe(0);
    expect(mapOf(painted).layers[0]?.data[0]?.[0]).toBe(mapOf(base).layers[0]?.data[0]?.[0]);

    const erased = expectOk(setTileInMap(painted, STARTER_MAP_ID, 'ground', 1, 1, -1));
    expect(mapOf(erased).layers[0]?.data[1]?.[1]).toBe(-1);
    // Pintar en una capa superior.
    const withLayer = expectOk(addLayerToMap(erased, STARTER_MAP_ID));
    const upper = expectOk(setTileInMap(withLayer, STARTER_MAP_ID, 'layer-2', 2, 2, 5));
    expect(mapOf(upper).layers[1]?.data[2]?.[2]).toBe(5);
    valid(upper);

    expect(setTileInMap(base, STARTER_MAP_ID, 'ground', 99, 0, 0).ok).toBe(false);
    expect(setTileInMap(base, STARTER_MAP_ID, 'ground', 0, 0, 8).ok).toBe(false);
    expect(setTileInMap(base, STARTER_MAP_ID, 'ground', 0, 0, 1.5).ok).toBe(false);
    expect(setTileInMap(base, STARTER_MAP_ID, 'otra', 0, 0, 0).ok).toBe(false);
    expect(setTileInMap(base, 'no-existe', 'ground', 0, 0, 0).ok).toBe(false);
  });

  it('normaliza selecciones dentro de los limites', () => {
    expect(normalizeSelection(3, 4, 1, 2, 10, 10)).toEqual({ x: 1, y: 2, width: 3, height: 3 });
    expect(normalizeSelection(-5, -3, 1, 2, 10, 10)).toEqual({ x: 0, y: 0, width: 2, height: 3 });
    expect(normalizeSelection(-5, -3, -1, -1, 10, 10)).toBeNull();
    expect(normalizeSelection(12, 0, 15, 2, 10, 10)).toBeNull();
  });

  it('copia y pega selecciones recortando al mapa', () => {
    const base = createSampleProject();
    const map = mapOf(base);
    const selection = normalizeSelection(1, 1, 2, 2, map.width, map.height);
    expect(selection).toEqual({ x: 1, y: 1, width: 2, height: 2 });
    if (!selection) return;
    const clipboard = copySelectionFromMap(map, 'ground', selection);
    expect(clipboard).toEqual({
      width: 2,
      height: 2,
      data: [
        [map.layers[0]?.data[1]?.[1], map.layers[0]?.data[1]?.[2]],
        [map.layers[0]?.data[2]?.[1], map.layers[0]?.data[2]?.[2]],
      ],
    });
    if (!clipboard) return;

    // Pegar en la esquina inferior derecha recorta lo que sobresale.
    const pasted = expectOk(pasteClipboardInMap(base, STARTER_MAP_ID, 'ground', clipboard, map.width - 1, map.height - 1));
    expect(mapOf(pasted).layers[0]?.data[map.height - 1]?.[map.width - 1]).toBe(clipboard.data[0]?.[0]);
    valid(pasted);

    // Pegar con un tileset mas pequeno rechaza tiles fuera de rango.
    const badClipboard = { width: 1, height: 1, data: [[99]] };
    const rejected = pasteClipboardInMap(base, STARTER_MAP_ID, 'ground', badClipboard, 1, 1);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toMatch(/tileset/);
    expect(pasteClipboardInMap(base, STARTER_MAP_ID, 'ground', clipboard, 999, 999).ok).toBe(false);
  });
});

describe('colisiones', () => {
  it('marca y desmarca tiles como solidos', () => {
    const base = createSampleProject();
    // El inicio (11,11) usa el camino (tile 1): no debe permitir bloquearlo.
    const solidPath = toggleTileCollision(base, 'overworld', 1);
    expect(solidPath.ok).toBe(false);
    if (!solidPath.ok) expect(solidPath.error).toMatch(/inicio/);

    const solidGrass = expectOk(toggleTileCollision(base, 'overworld', 0));
    const grassTileset = solidGrass.tilesets.find((item) => item.id === 'overworld');
    expect(grassTileset?.collides).toContain(0);
    expect(base.tilesets.find((item) => item.id === 'overworld')?.collides).not.toContain(0);

    const solidFlowers = expectOk(toggleTileCollision(base, 'overworld', 5));
    const tileset = solidFlowers.tilesets.find((item) => item.id === 'overworld');
    expect(tileset?.collides).toContain(5);

    const unsolidWater = expectOk(toggleTileCollision(solidFlowers, 'overworld', 2));
    expect(unsolidWater.tilesets.find((item) => item.id === 'overworld')?.collides).not.toContain(2);
    expect(isCellBlocked(solidFlowers, mapOf(solidFlowers), 0, 0)).toBe(true); // arbol
    expect(isCellBlocked(solidFlowers, mapOf(solidFlowers), 1, 1)).toBe(false); // hierba
    expect(isCellBlocked(solidGrass, mapOf(solidGrass), 1, 1)).toBe(true); // hierba ahora solida
    valid(solidFlowers);
  });

  it('impide bloquear un tile usado como destino de conexion', () => {
    const created = createMapInProject(createSampleProject(), { name: 'Cueva', width: 6, height: 6 });
    if (!created.ok) throw new Error(created.error);
    // Flores (tile 5) en la casilla de llegada de la cueva.
    const painted = expectOk(setTileInMap(created.project, created.mapId, 'ground', 2, 2, 5));
    const connected = expectOk(
      setMapConnection(painted, STARTER_MAP_ID, {
        direction: 'right',
        targetMapId: created.mapId,
        targetTileX: 2,
        targetTileY: 2,
      }),
    );
    const blocked = toggleTileCollision(connected, 'overworld', 5);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toMatch(/conexión/);
    expect(toggleTileCollision(connected, 'otro', 0).ok).toBe(false);
  });
});

describe('NPC, carteles e inicio', () => {
  it('crea, edita, mueve y elimina NPC declarando su sprite', () => {
    const base = createSampleProject();
    const added = addNpcToMap(base, STARTER_MAP_ID, {
      name: 'Ana',
      spriteResourceId: 'imp-heroe-azul',
      tileX: 3,
      tileY: 3,
      lines: ['Hola', '  ', 'Adiós'],
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.entityId).toBe('npc-ana');
    expect(added.project.resources).toContain('imp-heroe-azul');
    const npc = mapOf(added.project).npcs.find((item) => item.id === added.entityId);
    expect(npc?.lines).toEqual(['Hola', 'Adiós']);
    expect(npc?.direction).toBe('down');

    const updated = expectOk(
      updateNpcInMap(added.project, STARTER_MAP_ID, added.entityId, {
        name: 'Ana María',
        direction: 'left',
        idleFrame: 3,
        lines: ['Nueva línea'],
      }),
    );
    const updatedNpc = mapOf(updated).npcs.find((item) => item.id === added.entityId);
    expect(updatedNpc?.name).toBe('Ana María');
    expect(updatedNpc?.direction).toBe('left');
    expect(updatedNpc?.idleFrame).toBe(3);

    // No se puede mover encima del inicio ni de otro NPC.
    expect(moveNpcInMap(updated, STARTER_MAP_ID, added.entityId, 11, 11).ok).toBe(false);
    expect(moveNpcInMap(updated, STARTER_MAP_ID, added.entityId, 11, 6).ok).toBe(false); // Guia Bruno
    const moved = expectOk(moveNpcInMap(updated, STARTER_MAP_ID, added.entityId, 4, 4));
    expect(mapOf(moved).npcs.find((item) => item.id === added.entityId)?.tileX).toBe(4);

    const removed = expectOk(removeNpcFromMap(moved, STARTER_MAP_ID, added.entityId));
    expect(mapOf(removed).npcs.some((item) => item.id === added.entityId)).toBe(false);
    expect(removeNpcFromMap(removed, STARTER_MAP_ID, added.entityId).ok).toBe(false);

    expect(addNpcToMap(base, STARTER_MAP_ID, { name: '', spriteResourceId: 'spritesheet-villager', tileX: 4, tileY: 4, lines: ['x'] }).ok).toBe(false);
    expect(addNpcToMap(base, STARTER_MAP_ID, { name: 'X', spriteResourceId: 'spritesheet-villager', tileX: 4, tileY: 4, lines: [' '] }).ok).toBe(false);
    expect(addNpcToMap(base, STARTER_MAP_ID, { name: 'X', spriteResourceId: 'spritesheet-villager', tileX: 99, tileY: 4, lines: ['x'] }).ok).toBe(false);
    expect(updateNpcInMap(base, STARTER_MAP_ID, 'npc-guia', { name: ' ' }).ok).toBe(false);
    expect(updateNpcInMap(base, STARTER_MAP_ID, 'no-existe', { name: 'A' }).ok).toBe(false);
  });

  it('asigna y quita la tienda de un NPC validando que exista', () => {
    const base = createSampleProject();
    expect(mapOf(base).npcs.find((npc) => npc.id === 'npc-tendera')?.shopId).toBe('tienda-pueblo');
    const added = addNpcToMap(base, STARTER_MAP_ID, {
      name: 'Vendedor',
      spriteResourceId: 'spritesheet-villager',
      tileX: 4,
      tileY: 4,
      lines: ['Hola'],
      shopId: 'tienda-pueblo',
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(mapOf(added.project).npcs.find((npc) => npc.id === added.entityId)?.shopId).toBe('tienda-pueblo');
    expect(
      addNpcToMap(base, STARTER_MAP_ID, {
        name: 'Falso',
        spriteResourceId: 'spritesheet-villager',
        tileX: 5,
        tileY: 5,
        lines: ['Hola'],
        shopId: 'no-existe',
      }).ok,
    ).toBe(false);
    expect(updateNpcInMap(added.project, STARTER_MAP_ID, added.entityId, { shopId: 'no-existe' }).ok).toBe(false);
    const cleared = expectOk(updateNpcInMap(added.project, STARTER_MAP_ID, added.entityId, { shopId: null }));
    expect(mapOf(cleared).npcs.find((npc) => npc.id === added.entityId)?.shopId).toBeUndefined();
    const removed = expectOk(removeNpcFromMap(cleared, STARTER_MAP_ID, added.entityId));
    expect(mapOf(removed).npcs.some((npc) => npc.id === added.entityId)).toBe(false);
  });

  it('crea, edita, mueve y elimina carteles', () => {
    const base = createSampleProject();
    const added = addSignToMap(base, STARTER_MAP_ID, { text: ' Salida al norte ', tileX: 2, tileY: 2 });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.entityId).toBe('sign-salida-al-norte');
    expect(mapOf(added.project).signs.find((sign) => sign.id === added.entityId)?.text).toBe('Salida al norte');

    const updated = expectOk(updateSignInMap(added.project, STARTER_MAP_ID, added.entityId, { text: 'Nuevo texto' }));
    expect(mapOf(updated).signs.find((sign) => sign.id === added.entityId)?.text).toBe('Nuevo texto');
    const moved = expectOk(moveSignInMap(updated, STARTER_MAP_ID, added.entityId, 2, 3));
    expect(mapOf(moved).signs.find((sign) => sign.id === added.entityId)?.tileY).toBe(3);
    const removed = expectOk(removeSignFromMap(moved, STARTER_MAP_ID, added.entityId));
    expect(mapOf(removed).signs.some((sign) => sign.id === added.entityId)).toBe(false);
    expect(updateSignInMap(base, STARTER_MAP_ID, 'sign-house', { text: '  ' }).ok).toBe(false);
    expect(addSignToMap(base, STARTER_MAP_ID, { text: 'x', tileX: 11, tileY: 11 }).ok).toBe(false);
    void valid(added.project);
  });

  it('mueve el inicio solo a casillas transitables y libres', () => {
    const base = createSampleProject();
    const moved = expectOk(setPlayerSpawnInMap(base, STARTER_MAP_ID, 2, 1, 'right'));
    expect(mapOf(moved).playerSpawn).toEqual({ tileX: 2, tileY: 1, direction: 'right' });
    valid(moved);

    // (0, 0) es arbol (solido); (11, 6) es el NPC; (14, 4) es el cartel.
    expect(setPlayerSpawnInMap(base, STARTER_MAP_ID, 0, 0).ok).toBe(false);
    expect(setPlayerSpawnInMap(base, STARTER_MAP_ID, 11, 6).ok).toBe(false);
    expect(setPlayerSpawnInMap(base, STARTER_MAP_ID, 14, 4).ok).toBe(false);
    expect(setPlayerSpawnInMap(base, STARTER_MAP_ID, 99, 1).ok).toBe(false);
  });
});

describe('conexiones entre mapas', () => {
  it('valida, crea, reemplaza por direccion y elimina conexiones', () => {
    const created = createMapInProject(createSampleProject(), { name: 'Cueva', width: 6, height: 6 });
    if (!created.ok) throw new Error(created.error);
    const project = created.project;

    const added = expectOk(
      setMapConnection(project, STARTER_MAP_ID, {
        direction: 'right',
        targetMapId: created.mapId,
        targetTileX: 1,
        targetTileY: 1,
      }),
    );
    expect(mapOf(added).connections).toEqual([
      { direction: 'right', targetMapId: created.mapId, targetTileX: 1, targetTileY: 1 },
    ]);
    valid(added);

    // Reemplaza la conexion de la misma direccion.
    const replaced = expectOk(
      setMapConnection(added, STARTER_MAP_ID, {
        direction: 'right',
        targetMapId: created.mapId,
        targetTileX: 2,
        targetTileY: 2,
      }),
    );
    expect(mapOf(replaced).connections).toHaveLength(1);
    expect(mapOf(replaced).connections[0]?.targetTileX).toBe(2);

    // Destino inexistente, fuera de limites, bloqueado (0,0 es arbol) u ocupado (11,6 NPC en pradera).
    expect(setMapConnection(project, STARTER_MAP_ID, { direction: 'right', targetMapId: 'no', targetTileX: 1, targetTileY: 1 }).ok).toBe(false);
    expect(setMapConnection(project, STARTER_MAP_ID, { direction: 'right', targetMapId: created.mapId, targetTileX: 9, targetTileY: 1 }).ok).toBe(false);
    expect(setMapConnection(project, STARTER_MAP_ID, { direction: 'right', targetMapId: STARTER_MAP_ID, targetTileX: 0, targetTileY: 0 }).ok).toBe(false);
    expect(setMapConnection(project, STARTER_MAP_ID, { direction: 'right', targetMapId: STARTER_MAP_ID, targetTileX: 11, targetTileY: 6 }).ok).toBe(false);

    const cleared = expectOk(removeMapConnection(replaced, STARTER_MAP_ID, 'right'));
    expect(mapOf(cleared).connections).toEqual([]);
    // Quitar una conexion inexistente no es un error.
    expect(expectOk(removeMapConnection(cleared, STARTER_MAP_ID, 'left')).maps).toHaveLength(2);
  });

  it('el validador rechaza conexiones duplicadas, rotas o a casillas no transitables', () => {
    const project = structuredClone(createSampleProject()) as unknown as {
      maps: { connections: { direction: string; targetMapId: string; targetTileX: number; targetTileY: number }[] }[];
    };
    project.maps[0]!.connections = [
      { direction: 'right', targetMapId: STARTER_MAP_ID, targetTileX: 1, targetTileY: 1 },
      { direction: 'right', targetMapId: STARTER_MAP_ID, targetTileX: 2, targetTileY: 1 },
    ];
    const duplicate = validateProject(project);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.errors.join(' ')).toMatch(/duplicada/);

    project.maps[0]!.connections = [
      { direction: 'up', targetMapId: 'no-existe', targetTileX: 1, targetTileY: 1 },
      { direction: 'down', targetMapId: STARTER_MAP_ID, targetTileX: 0, targetTileY: 0 },
      { direction: 'left', targetMapId: STARTER_MAP_ID, targetTileX: 11, targetTileY: 6 },
    ];
    const broken = validateProject(project);
    expect(broken.ok).toBe(false);
    if (!broken.ok) {
      const text = broken.errors.join(' ');
      expect(text).toMatch(/mapa inexistente/);
      expect(text).toMatch(/bloqueada/);
      expect(text).toMatch(/ocupada/);
    }
  });

  it('el validador comprueba colisiones en todas las capas', () => {
    const project = createSampleProject();
    const withLayer = expectOk(addLayerToMap(project, STARTER_MAP_ID));
    // Colocar agua (solida) sobre el inicio en la capa superior debe invalidar el proyecto.
    const waterOnSpawn = expectOk(setTileInMap(withLayer, STARTER_MAP_ID, 'layer-2', 11, 11, 2));
    const result = validateProject(waterOnSpawn);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/bloqueada/);
  });
});

describe('salida por conexiones', () => {
  it('solo activa la conexion al estar en el borde correcto y avanzar en su direccion', () => {
    const map: ProjectMap = {
      ...mapOf(createSampleProject()),
      connections: [
        { direction: 'right', targetMapId: 'otro', targetTileX: 1, targetTileY: 1 },
        { direction: 'up', targetMapId: 'norte', targetTileX: 2, targetTileY: 2 },
      ],
    };
    expect(connectionForExit(map, map.width - 1, 5, 'right')?.targetMapId).toBe('otro');
    expect(connectionForExit(map, map.width - 2, 5, 'right')).toBeNull();
    expect(connectionForExit(map, map.width - 1, 5, 'left')).toBeNull();
    expect(connectionForExit(map, 3, 0, 'up')?.targetMapId).toBe('norte');
    expect(connectionForExit(map, 3, 1, 'up')).toBeNull();
    expect(connectionForExit(map, 3, map.height - 1, 'down')).toBeNull();
    expect(connectionForExit({ ...map, connections: [] }, map.width - 1, 5, 'right')).toBeNull();
  });
});

describe('migracion de formato v1 a v3', () => {
  it('parseProject anade connections vacias a proyectos v1 y los valida', () => {
    const current = createSampleProject();
    const legacy = structuredClone(current) as unknown as Record<string, unknown> & {
      maps: Record<string, unknown>[];
    };
    legacy.formatVersion = 1;
    delete legacy.maps[0]!.connections;
    delete legacy.maps[0]!.encounters;
    delete legacy.maps[0]!.events;
    for (const key of ['creatureTypes', 'moves', 'creatures', 'items', 'shops', 'quests', 'economy', 'abilities', 'battles', 'scripts']) {
      delete legacy[key];
    }
    const result = parseProject(legacy);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.formatVersion).toBe(4);
    expect(result.project.creatures).toEqual([]);
    expect(result.project.economy).toEqual({ startingMoney: 0, currencyName: 'monedas' });
    expect(result.project.maps[0]?.connections).toEqual([]);
    expect(validateProject(legacy).ok).toBe(false);
  });
});
