// Operaciones puras del editor de mapas sobre el modelo de proyecto.
// Sin DOM ni Phaser: cada funcion devuelve un proyecto nuevo sin mutar el original
// y rechaza cambios que dejarian el proyecto invalido.

import { isDirection, isInsideMap, type Direction } from '../shared/grid';
import type {
  MapConnection,
  MapLayer,
  MapNpc,
  MapSign,
  Project,
  ProjectMap,
  TilesetDef,
} from '../projects/model';
import { findMap } from '../projects/validate';

export const MAX_MAP_DIMENSION = 64;
export const MAX_MAP_LAYERS = 8;
export const MAX_MAP_NAME_LENGTH = 60;
export const MAX_LAYER_NAME_LENGTH = 40;
export const MAX_ENTITY_NAME_LENGTH = 60;
export const MAX_ENTITY_LINES = 8;
export const MAX_LINE_LENGTH = 200;
export const MAX_SIGN_TEXT_LENGTH = 240;

export type MapOpResult =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly error: string };

export type MapEntityResult =
  | { readonly ok: true; readonly project: Project; readonly entityId: string }
  | { readonly ok: false; readonly error: string };

export type MapCreateResult =
  | { readonly ok: true; readonly project: Project; readonly mapId: string }
  | { readonly ok: false; readonly error: string };

export interface NewMapInput {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly tilesetId?: string;
}

export interface TileSelection {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TileClipboard {
  readonly width: number;
  readonly height: number;
  readonly data: readonly (readonly number[])[];
}

export interface NpcInput {
  readonly name: string;
  readonly spriteResourceId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly direction?: Direction;
  readonly idleFrame?: number;
  readonly lines: readonly string[];
  readonly shopId?: string;
}

export interface NpcChanges {
  readonly name?: string;
  readonly spriteResourceId?: string;
  readonly direction?: Direction;
  readonly idleFrame?: number;
  readonly lines?: readonly string[];
  /** Cadena vacia o null para quitar la tienda. */
  readonly shopId?: string | null;
}

export interface SignInput {
  readonly text: string;
  readonly tileX: number;
  readonly tileY: number;
}

export interface ConnectionInput {
  readonly direction: Direction;
  readonly targetMapId: string;
  readonly targetTileX: number;
  readonly targetTileY: number;
}

function fail(error: string): { readonly ok: false; readonly error: string } {
  return { ok: false, error };
}

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function uniqueId(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function updateMapInProject(
  project: Project,
  mapId: string,
  updater: (map: ProjectMap) => { readonly ok: true; readonly map: ProjectMap } | { readonly ok: false; readonly error: string },
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const outcome = updater(map);
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    project: { ...project, maps: project.maps.map((item) => (item.id === mapId ? outcome.map : item)) },
  };
}

export function tilesetForMap(project: Project, map: ProjectMap): TilesetDef | undefined {
  return project.tilesets.find((tileset) => tileset.id === map.tilesetId);
}

function tileCountOf(tileset: TilesetDef): number {
  return tileset.columns * tileset.rows;
}

/** Indica si alguna capa del mapa tiene en esa casilla un tile solido. */
export function isCellBlocked(project: Project, map: ProjectMap, tileX: number, tileY: number): boolean {
  const tileset = tilesetForMap(project, map);
  if (!tileset || tileset.collides.length === 0) return false;
  for (const layer of map.layers) {
    const tile = layer.data[tileY]?.[tileX];
    if (typeof tile === 'number' && tile !== -1 && tileset.collides.includes(tile)) return true;
  }
  return false;
}

function validateDimensions(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    return 'Las dimensiones deben ser enteros positivos.';
  }
  if (width > MAX_MAP_DIMENSION || height > MAX_MAP_DIMENSION) {
    return `Las dimensiones máximas son ${MAX_MAP_DIMENSION}×${MAX_MAP_DIMENSION} casillas.`;
  }
  return null;
}

function validateMapName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'El mapa necesita un nombre.';
  if (trimmed.length > MAX_MAP_NAME_LENGTH) return `El nombre no puede superar ${MAX_MAP_NAME_LENGTH} caracteres.`;
  return null;
}

// ---------------------------------------------------------------------------
// Mapas
// ---------------------------------------------------------------------------

export function createMapInProject(project: Project, input: NewMapInput): MapCreateResult {
  const nameProblem = validateMapName(input.name);
  if (nameProblem) return fail(nameProblem);
  const dimensionProblem = validateDimensions(input.width, input.height);
  if (dimensionProblem) return fail(dimensionProblem);

  const tileset =
    input.tilesetId !== undefined
      ? project.tilesets.find((item) => item.id === input.tilesetId)
      : project.tilesets[0];
  if (!tileset) return fail('El tileset indicado no existe.');

  // Relleno con el primer tile transitable para que el inicio no quede bloqueado.
  let fillTile = -1;
  for (let index = 0; index < tileCountOf(tileset); index += 1) {
    if (!tileset.collides.includes(index)) {
      fillTile = index;
      break;
    }
  }
  const data = Array.from({ length: input.height }, () =>
    Array.from({ length: input.width }, () => fillTile),
  );
  const mapName = input.name.trim();
  const existingIds = new Set(project.maps.map((map) => map.id));
  const mapId = uniqueId(`map-${slugify(mapName) || 'nuevo'}`, existingIds);
  const ground: MapLayer = { id: 'ground', name: 'Terreno', data };
  const map: ProjectMap = {
    id: mapId,
    name: mapName,
    width: input.width,
    height: input.height,
    tilesetId: tileset.id,
    layers: [ground],
    npcs: [],
    signs: [],
    connections: [],
    playerSpawn: {
      tileX: Math.floor(input.width / 2),
      tileY: Math.floor(input.height / 2),
      direction: 'down',
    },
  };
  return { ok: true, project: { ...project, maps: [...project.maps, map] }, mapId };
}

export function renameMapInProject(project: Project, mapId: string, name: string): MapOpResult {
  const problem = validateMapName(name);
  if (problem) return fail(problem);
  const trimmed = name.trim();
  return updateMapInProject(project, mapId, (map) => ({
    ok: true,
    map: map.name === trimmed ? map : { ...map, name: trimmed },
  }));
}

export function deleteMapFromProject(project: Project, mapId: string): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  if (project.maps.length <= 1) return fail('Debe quedar al menos un mapa en el proyecto.');
  const inbound = project.maps.some(
    (other) => other.id !== mapId && other.connections.some((connection) => connection.targetMapId === mapId),
  );
  if (inbound) {
    return fail('Otros mapas tienen conexiones hacia este mapa. Elimínalas antes de borrarlo.');
  }
  const maps = project.maps.filter((item) => item.id !== mapId);
  const startMapId =
    project.startMapId === mapId ? (maps[0]?.id ?? project.startMapId) : project.startMapId;
  return { ok: true, project: { ...project, maps, startMapId } };
}

export function setStartMapInProject(project: Project, mapId: string): MapOpResult {
  if (!findMap(project, mapId)) return fail('El mapa no existe.');
  if (project.startMapId === mapId) return { ok: true, project };
  return { ok: true, project: { ...project, startMapId: mapId } };
}

export function resizeMapInProject(
  project: Project,
  mapId: string,
  width: number,
  height: number,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const dimensionProblem = validateDimensions(width, height);
  if (dimensionProblem) return fail(dimensionProblem);
  if (map.width === width && map.height === height) return { ok: true, project };

  const inNewBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  if (!inNewBounds(map.playerSpawn.tileX, map.playerSpawn.tileY)) {
    return fail('No se puede: el inicio del jugador quedaría fuera del mapa.');
  }
  if (map.npcs.some((npc) => !inNewBounds(npc.tileX, npc.tileY))) {
    return fail('No se puede: hay NPC fuera de los nuevos límites.');
  }
  if (map.signs.some((sign) => !inNewBounds(sign.tileX, sign.tileY))) {
    return fail('No se puede: hay carteles fuera de los nuevos límites.');
  }
  for (const other of project.maps) {
    for (const connection of other.connections) {
      if (
        connection.targetMapId === mapId &&
        !inNewBounds(connection.targetTileX, connection.targetTileY)
      ) {
        return fail('No se puede: una conexión de otro mapa apunta fuera de los nuevos límites.');
      }
    }
  }

  const layers = map.layers.map((layer) => {
    const data = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => {
        if (x < map.width && y < map.height) return layer.data[y]?.[x] ?? -1;
        return -1;
      }),
    );
    return { ...layer, data };
  });
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: { ...current, width, height, layers },
  }));
}

// ---------------------------------------------------------------------------
// Capas
// ---------------------------------------------------------------------------

export function addLayerToMap(project: Project, mapId: string, name?: string): MapOpResult {
  return updateMapInProject(project, mapId, (map) => {
    if (map.layers.length >= MAX_MAP_LAYERS) {
      return fail(`Un mapa no puede tener más de ${MAX_MAP_LAYERS} capas.`);
    }
    const ids = new Set(map.layers.map((layer) => layer.id));
    let number = map.layers.length + 1;
    while (ids.has(`layer-${number}`)) number += 1;
    const layerId = `layer-${number}`;
    const layerName = (name ?? '').trim() || `Capa ${number}`;
    if (layerName.length > MAX_LAYER_NAME_LENGTH) {
      return fail(`El nombre de la capa no puede superar ${MAX_LAYER_NAME_LENGTH} caracteres.`);
    }
    const layer: MapLayer = {
      id: layerId,
      name: layerName,
      data: Array.from({ length: map.height }, () => Array.from({ length: map.width }, () => -1)),
    };
    return { ok: true, map: { ...map, layers: [...map.layers, layer] } };
  });
}

export function removeLayerFromMap(project: Project, mapId: string, layerId: string): MapOpResult {
  return updateMapInProject(project, mapId, (map) => {
    if (!map.layers.some((layer) => layer.id === layerId)) return fail('La capa no existe.');
    if (map.layers.length <= 1) return fail('El mapa debe conservar al menos una capa.');
    return { ok: true, map: { ...map, layers: map.layers.filter((layer) => layer.id !== layerId) } };
  });
}

export function moveLayerInMap(
  project: Project,
  mapId: string,
  layerId: string,
  delta: -1 | 1,
): MapOpResult {
  return updateMapInProject(project, mapId, (map) => {
    const index = map.layers.findIndex((layer) => layer.id === layerId);
    if (index < 0) return fail('La capa no existe.');
    const target = index + delta;
    if (target < 0 || target >= map.layers.length) return { ok: true, map };
    const layers = [...map.layers];
    const moved = layers[index];
    const replaced = layers[target];
    if (!moved || !replaced) return { ok: true, map };
    layers[index] = replaced;
    layers[target] = moved;
    return { ok: true, map: { ...map, layers } };
  });
}

// ---------------------------------------------------------------------------
// Pintar, borrar y seleccion
// ---------------------------------------------------------------------------

export function setTileInMap(
  project: Project,
  mapId: string,
  layerId: string,
  tileX: number,
  tileY: number,
  tileIndex: number,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const tileset = tilesetForMap(project, map);
  if (!tileset) return fail('El mapa usa un tileset inexistente.');
  if (!isInsideMap(tileX, tileY, map.width, map.height)) return fail('La casilla está fuera del mapa.');
  if (
    !Number.isInteger(tileIndex) ||
    (tileIndex !== -1 && (tileIndex < 0 || tileIndex >= tileCountOf(tileset)))
  ) {
    return fail('El tile no existe en el tileset del mapa.');
  }
  return updateMapInProject(project, mapId, (current) => {
    const layer = current.layers.find((item) => item.id === layerId);
    if (!layer) return fail('La capa no existe.');
    if (layer.data[tileY]?.[tileX] === tileIndex) return { ok: true, map: current };
    const data = layer.data.map((row, y) =>
      y === tileY ? row.map((value, x) => (x === tileX ? tileIndex : value)) : row,
    );
    const layers = current.layers.map((item) => (item.id === layerId ? { ...item, data } : item));
    return { ok: true, map: { ...current, layers } };
  });
}

export function normalizeSelection(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  mapWidth: number,
  mapHeight: number,
): TileSelection | null {
  if (mapWidth <= 0 || mapHeight <= 0) return null;
  const ax = Math.floor(Math.min(x1, x2));
  const ay = Math.floor(Math.min(y1, y2));
  const bx = Math.floor(Math.max(x1, x2));
  const by = Math.floor(Math.max(y1, y2));
  if (bx < 0 || by < 0 || ax >= mapWidth || ay >= mapHeight) return null;
  const x = Math.max(0, ax);
  const y = Math.max(0, ay);
  const endX = Math.min(mapWidth - 1, bx);
  const endY = Math.min(mapHeight - 1, by);
  return { x, y, width: endX - x + 1, height: endY - y + 1 };
}

export function copySelectionFromMap(
  map: ProjectMap,
  layerId: string,
  selection: TileSelection,
): TileClipboard | null {
  const layer = map.layers.find((item) => item.id === layerId);
  if (!layer) return null;
  const clipped = normalizeSelection(
    selection.x,
    selection.y,
    selection.x + selection.width - 1,
    selection.y + selection.height - 1,
    map.width,
    map.height,
  );
  if (!clipped) return null;
  const data = Array.from({ length: clipped.height }, (_, row) =>
    Array.from({ length: clipped.width }, (_, col) => layer.data[clipped.y + row]?.[clipped.x + col] ?? -1),
  );
  return { width: clipped.width, height: clipped.height, data };
}

export function pasteClipboardInMap(
  project: Project,
  mapId: string,
  layerId: string,
  clipboard: TileClipboard,
  destX: number,
  destY: number,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const tileset = tilesetForMap(project, map);
  if (!tileset) return fail('El mapa usa un tileset inexistente.');
  if (clipboard.width <= 0 || clipboard.height <= 0) return fail('No hay nada copiado.');
  if (!Number.isInteger(destX) || !Number.isInteger(destY)) return fail('Destino de pegado inválido.');
  if (destX >= map.width || destY >= map.height || destX + clipboard.width <= 0 || destY + clipboard.height <= 0) {
    return fail('La posición de pegado queda fuera del mapa.');
  }
  const tileCount = tileCountOf(tileset);
  for (const row of clipboard.data) {
    for (const tile of row) {
      if (tile !== -1 && (!Number.isInteger(tile) || tile < 0 || tile >= tileCount)) {
        return fail('Lo copiado usa tiles que no existen en el tileset de este mapa.');
      }
    }
  }
  return updateMapInProject(project, mapId, (current) => {
    const layer = current.layers.find((item) => item.id === layerId);
    if (!layer) return fail('La capa no existe.');
    const data = layer.data.map((row, y) => {
      const localY = y - destY;
      if (localY < 0 || localY >= clipboard.height) return row;
      const clipRow = clipboard.data[localY];
      if (!clipRow) return row;
      return row.map((value, x) => {
        const localX = x - destX;
        if (localX < 0 || localX >= clipboard.width) return value;
        return clipRow[localX] ?? value;
      });
    });
    const layers = current.layers.map((item) => (item.id === layerId ? { ...item, data } : item));
    return { ok: true, map: { ...current, layers } };
  });
}

// ---------------------------------------------------------------------------
// Colisiones (por tipo de tile del tileset)
// ---------------------------------------------------------------------------

export function toggleTileCollision(project: Project, tilesetId: string, tileIndex: number): MapOpResult {
  const tileset = project.tilesets.find((item) => item.id === tilesetId);
  if (!tileset) return fail('El tileset no existe.');
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= tileCountOf(tileset)) {
    return fail('El tile no existe en el tileset.');
  }
  const currentlySolid = tileset.collides.includes(tileIndex);
  if (!currentlySolid) {
    // Anadir colision no puede dejar bloqueado el inicio ni el destino de una conexion.
    for (const map of project.maps) {
      if (map.tilesetId !== tilesetId) continue;
      const usesTileAt = (tileX: number, tileY: number): boolean =>
        map.layers.some((layer) => layer.data[tileY]?.[tileX] === tileIndex);
      if (usesTileAt(map.playerSpawn.tileX, map.playerSpawn.tileY)) {
        return fail('No se puede marcar como sólido: el inicio del jugador usa ese tile.');
      }
      for (const other of project.maps) {
        for (const connection of other.connections) {
          if (
            connection.targetMapId === map.id &&
            usesTileAt(connection.targetTileX, connection.targetTileY)
          ) {
            return fail('No se puede marcar como sólido: una conexión llega a ese tile.');
          }
        }
      }
    }
  }
  const collides = currentlySolid
    ? tileset.collides.filter((index) => index !== tileIndex)
    : [...tileset.collides, tileIndex].sort((a, b) => a - b);
  return {
    ok: true,
    project: {
      ...project,
      tilesets: project.tilesets.map((item) => (item.id === tilesetId ? { ...item, collides } : item)),
    },
  };
}

// ---------------------------------------------------------------------------
// NPC, carteles y aparicion del jugador
// ---------------------------------------------------------------------------

function entityIdsIn(map: ProjectMap): Set<string> {
  return new Set([...map.npcs.map((npc) => npc.id), ...map.signs.map((sign) => sign.id)]);
}

function ensureResourceDeclared(project: Project, resourceId: string): readonly string[] {
  return project.resources.includes(resourceId) ? project.resources : [...project.resources, resourceId];
}

function normalizeLines(rawLines: readonly string[]): { readonly ok: true; readonly lines: readonly string[] } | { readonly ok: false; readonly error: string } {
  const lines = rawLines.map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) return fail('El NPC necesita al menos una línea de diálogo.');
  if (lines.length > MAX_ENTITY_LINES) return fail(`El NPC no puede tener más de ${MAX_ENTITY_LINES} líneas.`);
  if (lines.some((line) => line.length > MAX_LINE_LENGTH)) {
    return fail(`Cada línea no puede superar ${MAX_LINE_LENGTH} caracteres.`);
  }
  return { ok: true, lines };
}

function placementError(
  map: ProjectMap,
  tileX: number,
  tileY: number,
  ignore?: { readonly type: 'npc' | 'sign'; readonly id: string },
): string | null {
  if (!isInsideMap(tileX, tileY, map.width, map.height)) return 'La casilla está fuera del mapa.';
  if (map.playerSpawn.tileX === tileX && map.playerSpawn.tileY === tileY) {
    return 'La casilla es el inicio del jugador.';
  }
  if (
    map.npcs.some(
      (npc) => npc.tileX === tileX && npc.tileY === tileY && !(ignore?.type === 'npc' && ignore.id === npc.id),
    )
  ) {
    return 'Ya hay un NPC en esa casilla.';
  }
  if (
    map.signs.some(
      (sign) => sign.tileX === tileX && sign.tileY === tileY && !(ignore?.type === 'sign' && ignore.id === sign.id),
    )
  ) {
    return 'Ya hay un cartel en esa casilla.';
  }
  return null;
}

function validateEntityName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'El NPC necesita un nombre.';
  if (trimmed.length > MAX_ENTITY_NAME_LENGTH) {
    return `El nombre no puede superar ${MAX_ENTITY_NAME_LENGTH} caracteres.`;
  }
  return null;
}

function validateSignText(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 'El cartel necesita un texto.';
  if (trimmed.length > MAX_SIGN_TEXT_LENGTH) {
    return `El texto no puede superar ${MAX_SIGN_TEXT_LENGTH} caracteres.`;
  }
  return null;
}

export function addNpcToMap(project: Project, mapId: string, input: NpcInput): MapEntityResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const nameProblem = validateEntityName(input.name);
  if (nameProblem) return fail(nameProblem);
  if (input.spriteResourceId.trim().length === 0) return fail('El NPC necesita un spritesheet.');
  const placeProblem = placementError(map, input.tileX, input.tileY);
  if (placeProblem) return fail(placeProblem);
  const direction = input.direction ?? 'down';
  if (!isDirection(direction)) return fail('Dirección no válida.');
  const idleFrame = input.idleFrame ?? 0;
  if (!Number.isInteger(idleFrame) || idleFrame < 0) return fail('Fotograma en reposo no válido.');
  const linesResult = normalizeLines(input.lines);
  if (!linesResult.ok) return fail(linesResult.error);
  const shopId = input.shopId?.trim() ?? '';
  if (shopId.length > 0 && !project.shops.some((shop) => shop.id === shopId)) {
    return fail('La tienda seleccionada no existe.');
  }

  const name = input.name.trim();
  const entityId = uniqueId(`npc-${slugify(name) || 'npc'}`, entityIdsIn(map));
  const npc: MapNpc = {
    id: entityId,
    name,
    tileX: input.tileX,
    tileY: input.tileY,
    direction,
    spriteResourceId: input.spriteResourceId,
    idleFrame,
    lines: linesResult.lines,
    ...(shopId.length > 0 ? { shopId } : {}),
  };
  return {
    ok: true,
    entityId,
    project: {
      ...project,
      resources: ensureResourceDeclared(project, input.spriteResourceId),
      maps: project.maps.map((item) => (item.id === mapId ? { ...item, npcs: [...item.npcs, npc] } : item)),
    },
  };
}

export function updateNpcInMap(
  project: Project,
  mapId: string,
  npcId: string,
  changes: NpcChanges,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const existing = map.npcs.find((npc) => npc.id === npcId);
  if (!existing) return fail('El NPC no existe.');
  let next: MapNpc = existing;
  if (changes.name !== undefined) {
    const problem = validateEntityName(changes.name);
    if (problem) return fail(problem);
    next = { ...next, name: changes.name.trim() };
  }
  if (changes.spriteResourceId !== undefined) {
    if (changes.spriteResourceId.trim().length === 0) return fail('El NPC necesita un spritesheet.');
    next = { ...next, spriteResourceId: changes.spriteResourceId };
  }
  if (changes.direction !== undefined) {
    if (!isDirection(changes.direction)) return fail('Dirección no válida.');
    next = { ...next, direction: changes.direction };
  }
  if (changes.idleFrame !== undefined) {
    if (!Number.isInteger(changes.idleFrame) || changes.idleFrame < 0) {
      return fail('Fotograma en reposo no válido.');
    }
    next = { ...next, idleFrame: changes.idleFrame };
  }
  if (changes.lines !== undefined) {
    const linesResult = normalizeLines(changes.lines);
    if (!linesResult.ok) return fail(linesResult.error);
    next = { ...next, lines: linesResult.lines };
  }
  if (changes.shopId !== undefined) {
    const shopId = changes.shopId?.trim() ?? '';
    if (shopId.length === 0) {
      const { shopId: _removed, ...rest } = next;
      next = rest;
    } else {
      if (!project.shops.some((shop) => shop.id === shopId)) return fail('La tienda seleccionada no existe.');
      next = { ...next, shopId };
    }
  }
  return {
    ok: true,
    project: {
      ...project,
      resources: ensureResourceDeclared(project, next.spriteResourceId),
      maps: project.maps.map((item) =>
        item.id === mapId
          ? { ...item, npcs: item.npcs.map((npc) => (npc.id === npcId ? next : npc)) }
          : item,
      ),
    },
  };
}

export function moveNpcInMap(
  project: Project,
  mapId: string,
  npcId: string,
  tileX: number,
  tileY: number,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const existing = map.npcs.find((npc) => npc.id === npcId);
  if (!existing) return fail('El NPC no existe.');
  const placeProblem = placementError(map, tileX, tileY, { type: 'npc', id: npcId });
  if (placeProblem) return fail(placeProblem);
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: {
      ...current,
      npcs: current.npcs.map((npc) => (npc.id === npcId ? { ...npc, tileX, tileY } : npc)),
    },
  }));
}

export function removeNpcFromMap(project: Project, mapId: string, npcId: string): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  if (!map.npcs.some((npc) => npc.id === npcId)) return fail('El NPC no existe.');
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: { ...current, npcs: current.npcs.filter((npc) => npc.id !== npcId) },
  }));
}

export function addSignToMap(project: Project, mapId: string, input: SignInput): MapEntityResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const textProblem = validateSignText(input.text);
  if (textProblem) return fail(textProblem);
  const placeProblem = placementError(map, input.tileX, input.tileY);
  if (placeProblem) return fail(placeProblem);
  const text = input.text.trim();
  const entityId = uniqueId(`sign-${slugify(text).slice(0, 24) || 'cartel'}`, entityIdsIn(map));
  const sign: MapSign = { id: entityId, tileX: input.tileX, tileY: input.tileY, text };
  return {
    ok: true,
    entityId,
    project: {
      ...project,
      maps: project.maps.map((item) => (item.id === mapId ? { ...item, signs: [...item.signs, sign] } : item)),
    },
  };
}

export function updateSignInMap(
  project: Project,
  mapId: string,
  signId: string,
  changes: { readonly text?: string },
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const existing = map.signs.find((sign) => sign.id === signId);
  if (!existing) return fail('El cartel no existe.');
  if (changes.text === undefined) return { ok: true, project };
  const problem = validateSignText(changes.text);
  if (problem) return fail(problem);
  const text = changes.text.trim();
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: {
      ...current,
      signs: current.signs.map((sign) => (sign.id === signId ? { ...sign, text } : sign)),
    },
  }));
}

export function moveSignInMap(
  project: Project,
  mapId: string,
  signId: string,
  tileX: number,
  tileY: number,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const existing = map.signs.find((sign) => sign.id === signId);
  if (!existing) return fail('El cartel no existe.');
  const placeProblem = placementError(map, tileX, tileY, { type: 'sign', id: signId });
  if (placeProblem) return fail(placeProblem);
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: {
      ...current,
      signs: current.signs.map((sign) => (sign.id === signId ? { ...sign, tileX, tileY } : sign)),
    },
  }));
}

export function removeSignFromMap(project: Project, mapId: string, signId: string): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  if (!map.signs.some((sign) => sign.id === signId)) return fail('El cartel no existe.');
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: { ...current, signs: current.signs.filter((sign) => sign.id !== signId) },
  }));
}

export function setPlayerSpawnInMap(
  project: Project,
  mapId: string,
  tileX: number,
  tileY: number,
  direction?: Direction,
): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  if (!isInsideMap(tileX, tileY, map.width, map.height)) return fail('La casilla está fuera del mapa.');
  if (direction !== undefined && !isDirection(direction)) return fail('Dirección no válida.');
  if (map.npcs.some((npc) => npc.tileX === tileX && npc.tileY === tileY) ||
      map.signs.some((sign) => sign.tileX === tileX && sign.tileY === tileY)) {
    return fail('Hay un NPC o cartel en esa casilla.');
  }
  if (isCellBlocked(project, map, tileX, tileY)) {
    return fail('La casilla está bloqueada por un tile sólido.');
  }
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: {
      ...current,
      playerSpawn: {
        tileX,
        tileY,
        direction: direction ?? current.playerSpawn.direction,
      },
    },
  }));
}

// ---------------------------------------------------------------------------
// Conexiones entre mapas
// ---------------------------------------------------------------------------

function validateConnection(project: Project, input: ConnectionInput): string | null {
  if (!isDirection(input.direction)) return 'Dirección no válida.';
  const target = findMap(project, input.targetMapId);
  if (!target) return 'El mapa de destino no existe.';
  if (!isInsideMap(input.targetTileX, input.targetTileY, target.width, target.height)) {
    return 'La casilla de destino está fuera del mapa de destino.';
  }
  if (isCellBlocked(project, target, input.targetTileX, input.targetTileY)) {
    return 'La casilla de destino está bloqueada por un tile sólido.';
  }
  if (
    target.npcs.some((npc) => npc.tileX === input.targetTileX && npc.tileY === input.targetTileY) ||
    target.signs.some((sign) => sign.tileX === input.targetTileX && sign.tileY === input.targetTileY)
  ) {
    return 'La casilla de destino está ocupada por un NPC o cartel.';
  }
  return null;
}

export function setMapConnection(project: Project, mapId: string, input: ConnectionInput): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  const problem = validateConnection(project, input);
  if (problem) return fail(problem);
  const connection: MapConnection = {
    direction: input.direction,
    targetMapId: input.targetMapId,
    targetTileX: input.targetTileX,
    targetTileY: input.targetTileY,
  };
  return updateMapInProject(project, mapId, (current) => {
    const exists = current.connections.some((item) => item.direction === connection.direction);
    const connections = exists
      ? current.connections.map((item) => (item.direction === connection.direction ? connection : item))
      : [...current.connections, connection];
    return { ok: true, map: { ...current, connections } };
  });
}

export function removeMapConnection(project: Project, mapId: string, direction: Direction): MapOpResult {
  const map = findMap(project, mapId);
  if (!map) return fail('El mapa no existe.');
  if (!isDirection(direction)) return fail('Dirección no válida.');
  if (!map.connections.some((item) => item.direction === direction)) {
    return { ok: true, project };
  }
  return updateMapInProject(project, mapId, (current) => ({
    ok: true,
    map: { ...current, connections: current.connections.filter((item) => item.direction !== direction) },
  }));
}
