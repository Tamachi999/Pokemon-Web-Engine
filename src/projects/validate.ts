// Validacion estricta del modelo de proyecto (datos no confiables: JSON importado o almacenado).

import {
  RESOURCE_LIBRARY,
  type ResourceCategory,
  type ResourceDimensions,
} from '../assets/library';
import { DIRECTIONS, isDirection, type Direction } from '../shared/grid';
import { PROJECT_FORMAT_VERSION, type Project, type ProjectMap } from './model';

export type ValidationResult =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly errors: readonly string[] };

/** Datos de un recurso disponible (incluido o importado) para validar referencias. */
export interface KnownProjectResource {
  readonly id: string;
  readonly category: ResourceCategory;
  readonly dimensions?: ResourceDimensions;
}

const DEFAULT_RESOURCES: readonly KnownProjectResource[] = RESOURCE_LIBRARY.map((resource) => ({
  id: resource.id,
  category: resource.category,
  ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
}));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

interface TileIndexLookup {
  readonly columns: number;
  readonly rows: number;
  readonly collides: ReadonlySet<number>;
}

export function validateProject(
  value: unknown,
  knownResources: readonly KnownProjectResource[] = DEFAULT_RESOURCES,
): ValidationResult {
  const errors: string[] = [];
  const known = new Map(knownResources.map((resource) => [resource.id, resource]));

  if (!isRecord(value)) {
    return { ok: false, errors: ['El proyecto debe ser un objeto JSON.'] };
  }

  if (value.formatVersion !== PROJECT_FORMAT_VERSION) {
    errors.push(`formatVersion no soportada: se esperaba ${PROJECT_FORMAT_VERSION}.`);
  }
  if (!isNonEmptyString(value.projectId)) errors.push('projectId debe ser un texto no vacio.');
  if (!isNonEmptyString(value.name)) errors.push('name debe ser un texto no vacio.');
  if (!isNonEmptyString(value.startMapId)) errors.push('startMapId debe ser un texto no vacio.');

  // Recursos declarados
  const declaredResources = new Set<string>();
  if (!Array.isArray(value.resources)) {
    errors.push('resources debe ser una lista de IDs de recursos.');
  } else {
    value.resources.forEach((resourceId, index) => {
      if (!isNonEmptyString(resourceId)) {
        errors.push(`resources[${index}] debe ser un texto.`);
        return;
      }
      declaredResources.add(resourceId);
      if (!known.has(resourceId)) errors.push(`resources[${index}]: recurso desconocido "${resourceId}".`);
    });
  }

  const requireDeclared = (resourceId: unknown, context: string): string | null => {
    if (!isNonEmptyString(resourceId)) {
      errors.push(`${context}: resourceId debe ser un texto.`);
      return null;
    }
    if (!declaredResources.has(resourceId)) {
      errors.push(`${context}: el recurso "${resourceId}" no esta declarado en resources.`);
    }
    const resource = known.get(resourceId);
    if (!resource) {
      errors.push(`${context}: el recurso "${resourceId}" no existe en la biblioteca.`);
      return null;
    }
    return resource.category;
  };

  const resourceById = (resourceId: unknown): KnownProjectResource | undefined =>
    isNonEmptyString(resourceId) ? known.get(resourceId) : undefined;

  // Configuracion del juego
  if (!isRecord(value.game)) {
    errors.push('game debe ser un objeto.');
  } else {
    if (!isNonEmptyString(value.game.title)) errors.push('game.title debe ser un texto no vacio.');
    if (!isPositiveInt(value.game.viewportWidth)) errors.push('game.viewportWidth debe ser un entero positivo.');
    if (!isPositiveInt(value.game.viewportHeight)) errors.push('game.viewportHeight debe ser un entero positivo.');
    if (!isFiniteNumber(value.game.zoom) || value.game.zoom <= 0) errors.push('game.zoom debe ser un numero positivo.');
    if (!isFiniteNumber(value.game.playerSpeed) || value.game.playerSpeed <= 0) {
      errors.push('game.playerSpeed debe ser un numero positivo.');
    }
  }

  // Jugador
  if (!isRecord(value.player)) {
    errors.push('player debe ser un objeto.');
  } else {
    const category = requireDeclared(value.player.spriteResourceId, 'player');
    if (category !== null && category !== 'spritesheet') {
      errors.push('player.spriteResourceId debe referenciar un spritesheet.');
    }
    if (!isRecord(value.player.walkAnimations)) {
      errors.push('player.walkAnimations debe definir las cuatro direcciones.');
    } else {
      for (const direction of DIRECTIONS) {
        if (!isNonEmptyString(value.player.walkAnimations[direction])) {
          errors.push(`player.walkAnimations.${direction} debe ser una clave de animacion.`);
        }
      }
    }
  }

  // Tilesets
  const tilesets = new Map<string, TileIndexLookup>();
  if (!Array.isArray(value.tilesets) || value.tilesets.length === 0) {
    errors.push('tilesets debe contener al menos un tileset.');
  } else {
    value.tilesets.forEach((rawTileset, index) => {
      const context = `tilesets[${index}]`;
      if (!isRecord(rawTileset)) {
        errors.push(`${context} debe ser un objeto.`);
        return;
      }
      if (!isNonEmptyString(rawTileset.id)) errors.push(`${context}.id debe ser un texto no vacio.`);
      if (!isPositiveInt(rawTileset.tileWidth)) errors.push(`${context}.tileWidth debe ser un entero positivo.`);
      if (!isPositiveInt(rawTileset.tileHeight)) errors.push(`${context}.tileHeight debe ser un entero positivo.`);
      if (!isPositiveInt(rawTileset.columns)) errors.push(`${context}.columns debe ser un entero positivo.`);
      if (!isPositiveInt(rawTileset.rows)) errors.push(`${context}.rows debe ser un entero positivo.`);

      const category = requireDeclared(rawTileset.resourceId, context);
      if (category !== null && category !== 'tileset') errors.push(`${context}.resourceId debe ser un tileset.`);

      const resource = resourceById(rawTileset.resourceId);
      if (
        resource?.dimensions &&
        isPositiveInt(rawTileset.columns) &&
        isPositiveInt(rawTileset.rows) &&
        isPositiveInt(rawTileset.tileWidth) &&
        isPositiveInt(rawTileset.tileHeight) &&
        resource.dimensions.width === rawTileset.columns * rawTileset.tileWidth &&
        resource.dimensions.height === rawTileset.rows * rawTileset.tileHeight
      ) {
        // coherente
      } else if (resource?.dimensions && isPositiveInt(rawTileset.columns) && isPositiveInt(rawTileset.rows)) {
        errors.push(`${context}: las dimensiones del recurso no coinciden con columns * tileWidth / rows * tileHeight.`);
      }

      const tileCount =
        isPositiveInt(rawTileset.columns) && isPositiveInt(rawTileset.rows)
          ? rawTileset.columns * rawTileset.rows
          : 0;
      const collides = new Set<number>();
      if (!Array.isArray(rawTileset.collides)) {
        errors.push(`${context}.collides debe ser una lista de indices.`);
      } else {
        rawTileset.collides.forEach((tileIndex, tilePos) => {
          if (!isNonNegativeInt(tileIndex) || (tileCount > 0 && tileIndex >= tileCount)) {
            errors.push(`${context}.collides[${tilePos}] fuera de rango.`);
            return;
          }
          collides.add(tileIndex);
        });
      }

      if (isNonEmptyString(rawTileset.id)) {
        if (tilesets.has(rawTileset.id)) errors.push(`${context}.id duplicado: "${rawTileset.id}".`);
        else if (isPositiveInt(rawTileset.columns) && isPositiveInt(rawTileset.rows)) {
          tilesets.set(rawTileset.id, { columns: rawTileset.columns, rows: rawTileset.rows, collides });
        }
      }
    });
  }

  // Animaciones
  const animationKeys = new Set<string>();
  if (!Array.isArray(value.animations)) {
    errors.push('animations debe ser una lista.');
  } else {
    value.animations.forEach((rawAnimation, index) => {
      const context = `animations[${index}]`;
      if (!isRecord(rawAnimation)) {
        errors.push(`${context} debe ser un objeto.`);
        return;
      }
      if (!isNonEmptyString(rawAnimation.key)) {
        errors.push(`${context}.key debe ser un texto no vacio.`);
      } else if (animationKeys.has(rawAnimation.key)) {
        errors.push(`${context}.key duplicada: "${rawAnimation.key}".`);
      } else {
        animationKeys.add(rawAnimation.key);
      }
      const category = requireDeclared(rawAnimation.resourceId, context);
      const resource = resourceById(rawAnimation.resourceId);
      if (category !== null && category !== 'spritesheet') {
        errors.push(`${context}.resourceId debe ser un spritesheet.`);
      }
      if (!Array.isArray(rawAnimation.frames) || rawAnimation.frames.length === 0) {
        errors.push(`${context}.frames debe ser una lista no vacia.`);
      } else {
        const frameCount = resource?.dimensions?.frameCount;
        rawAnimation.frames.forEach((frame, framePos) => {
          if (!isNonNegativeInt(frame) || (frameCount !== undefined && frame >= frameCount)) {
            errors.push(`${context}.frames[${framePos}] fuera de rango.`);
          }
        });
      }
      if (!isFiniteNumber(rawAnimation.frameRate) || rawAnimation.frameRate <= 0) {
        errors.push(`${context}.frameRate debe ser un numero positivo.`);
      }
      if (!isNonNegativeInt(rawAnimation.repeat) && rawAnimation.repeat !== -1) {
        errors.push(`${context}.repeat debe ser -1 o un entero no negativo.`);
      }
    });
  }

  // Referencias de animaciones del jugador
  if (isRecord(value.player) && isRecord(value.player.walkAnimations)) {
    for (const direction of DIRECTIONS) {
      const key = value.player.walkAnimations[direction];
      if (isNonEmptyString(key) && !animationKeys.has(key)) {
        errors.push(`player.walkAnimations.${direction}: animacion inexistente "${key}".`);
      }
    }
  }

  // Mapas
  const mapInfos = new Map<string, MapInfo>();
  if (!Array.isArray(value.maps) || value.maps.length === 0) {
    errors.push('maps debe contener al menos un mapa.');
  } else {
    value.maps.forEach((rawMap, index) => {
      const info = validateMap(rawMap, `maps[${index}]`, errors, tilesets, requireDeclared, resourceById);
      if (!info) return;
      if (mapInfos.has(info.id)) errors.push(`maps[${index}].id duplicado: "${info.id}".`);
      else mapInfos.set(info.id, info);
    });
  }

  if (isNonEmptyString(value.startMapId) && !mapInfos.has(value.startMapId)) {
    errors.push(`startMapId "${value.startMapId}" no corresponde a ningun mapa.`);
  }

  // Conexiones entre mapas: el destino debe existir, estar dentro de limites,
  // ser transitable y no estar ocupado por un NPC o cartel.
  for (const info of mapInfos.values()) {
    for (const connection of info.connections) {
      const target = mapInfos.get(connection.targetMapId);
      if (!target) {
        errors.push(`${connection.context}.targetMapId: mapa inexistente "${connection.targetMapId}".`);
        continue;
      }
      const { targetTileX, targetTileY } = connection;
      if (target.width > 0 && target.height > 0 && (targetTileX >= target.width || targetTileY >= target.height)) {
        errors.push(`${connection.context}: la casilla de destino esta fuera de los limites del mapa.`);
        continue;
      }
      if (isBlockedIn(target.layers, target.tileset, targetTileX, targetTileY)) {
        errors.push(`${connection.context}: la casilla de destino (${targetTileX}, ${targetTileY}) esta bloqueada.`);
        continue;
      }
      if (target.occupied.has(`${targetTileX},${targetTileY}`)) {
        errors.push(`${connection.context}: la casilla de destino (${targetTileX}, ${targetTileY}) esta ocupada por un NPC o cartel.`);
      }
    }
  }

  // Audio
  if (!isRecord(value.audio)) {
    errors.push('audio debe ser un objeto.');
  } else {
    for (const key of ['musicResourceId', 'sfxInteractResourceId', 'sfxSaveResourceId'] as const) {
      const category = requireDeclared(value.audio[key], `audio.${key}`);
      if (category !== null && category !== 'audio') errors.push(`audio.${key} debe ser un recurso de audio.`);
    }
    if (!isFiniteNumber(value.audio.musicVolume) || value.audio.musicVolume < 0 || value.audio.musicVolume > 1) {
      errors.push('audio.musicVolume debe estar entre 0 y 1.');
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, project: value as unknown as Project };
}

type RequireDeclared = (resourceId: unknown, context: string) => string | null;

type RawGrid = readonly (readonly unknown[])[];

interface ConnectionCheck {
  readonly context: string;
  readonly direction: Direction;
  readonly targetMapId: string;
  readonly targetTileX: number;
  readonly targetTileY: number;
}

interface MapInfo {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly tileset?: TileIndexLookup;
  readonly layers: readonly RawGrid[];
  readonly occupied: ReadonlySet<string>;
  readonly connections: readonly ConnectionCheck[];
}

function isBlockedIn(
  layers: readonly RawGrid[],
  tileset: TileIndexLookup | undefined,
  tileX: number,
  tileY: number,
): boolean {
  if (!tileset || tileset.collides.size === 0) return false;
  for (const data of layers) {
    const tile = data[tileY]?.[tileX];
    if (typeof tile === 'number' && tile !== -1 && tileset.collides.has(tile)) return true;
  }
  return false;
}

function validateMap(
  rawMap: unknown,
  context: string,
  errors: string[],
  tilesets: Map<string, TileIndexLookup>,
  requireDeclared: RequireDeclared,
  resourceById: (resourceId: unknown) => KnownProjectResource | undefined,
): MapInfo | null {
  if (!isRecord(rawMap)) {
    errors.push(`${context} debe ser un objeto.`);
    return null;
  }
  if (!isNonEmptyString(rawMap.id)) errors.push(`${context}.id debe ser un texto no vacio.`);
  if (!isNonEmptyString(rawMap.name)) errors.push(`${context}.name debe ser un texto no vacio.`);
  if (rawMap.musicResourceId !== undefined) {
    const musicCategory = requireDeclared(rawMap.musicResourceId, `${context}.musicResourceId`);
    if (musicCategory !== null && musicCategory !== 'audio') {
      errors.push(`${context}.musicResourceId debe ser un recurso de audio.`);
    }
  }
  if (!isPositiveInt(rawMap.width)) errors.push(`${context}.width debe ser un entero positivo.`);
  if (!isPositiveInt(rawMap.height)) errors.push(`${context}.height debe ser un entero positivo.`);

  let tileset: TileIndexLookup | undefined;
  if (!isNonEmptyString(rawMap.tilesetId)) {
    errors.push(`${context}.tilesetId debe ser un texto no vacio.`);
  } else {
    tileset = tilesets.get(rawMap.tilesetId);
    if (!tileset) errors.push(`${context}.tilesetId: tileset inexistente "${rawMap.tilesetId}".`);
  }

  const width = isPositiveInt(rawMap.width) ? rawMap.width : 0;
  const height = isPositiveInt(rawMap.height) ? rawMap.height : 0;
  const tileCount = tileset ? tileset.columns * tileset.rows : 0;
  const layerIds = new Set<string>();
  const layers: RawGrid[] = [];

  if (!Array.isArray(rawMap.layers) || rawMap.layers.length === 0) {
    errors.push(`${context}.layers debe contener al menos una capa.`);
  } else {
    rawMap.layers.forEach((rawLayer, layerIndex) => {
      const layerContext = `${context}.layers[${layerIndex}]`;
      if (!isRecord(rawLayer)) {
        errors.push(`${layerContext} debe ser un objeto.`);
        return;
      }
      if (!isNonEmptyString(rawLayer.id)) {
        errors.push(`${layerContext}.id debe ser un texto no vacio.`);
      } else if (layerIds.has(rawLayer.id)) {
        errors.push(`${layerContext}.id duplicado: "${rawLayer.id}".`);
      } else {
        layerIds.add(rawLayer.id);
      }
      if (!isNonEmptyString(rawLayer.name)) errors.push(`${layerContext}.name debe ser un texto no vacio.`);
      if (!Array.isArray(rawLayer.data)) {
        errors.push(`${layerContext}.data debe ser una matriz.`);
        return;
      }
      if (width > 0 && height > 0 && rawLayer.data.length !== height) {
        errors.push(`${layerContext}.data debe tener ${height} filas (tiene ${rawLayer.data.length}).`);
      }
      const rows: unknown[][] = [];
      rawLayer.data.forEach((row, rowIndex) => {
        if (!Array.isArray(row)) {
          errors.push(`${layerContext}.data[${rowIndex}] debe ser una fila.`);
          rows.push([]);
          return;
        }
        if (width > 0 && row.length !== width) {
          errors.push(`${layerContext}.data[${rowIndex}] debe tener ${width} columnas (tiene ${row.length}).`);
        }
        row.forEach((tile, colIndex) => {
          if (typeof tile !== 'number' || !Number.isInteger(tile)) {
            errors.push(`${layerContext}.data[${rowIndex}][${colIndex}] debe ser un entero.`);
            return;
          }
          if (tile !== -1 && (tile < 0 || (tileCount > 0 && tile >= tileCount))) {
            errors.push(`${layerContext}.data[${rowIndex}][${colIndex}] usa un tile fuera de rango (${tile}).`);
          }
        });
        rows.push(row);
      });
      layers.push(rows);
    });
  }

  const isBlocked = (tileX: number, tileY: number): boolean => isBlockedIn(layers, tileset, tileX, tileY);
  const occupied = new Set<string>();
  const occupy = (tileX: unknown, tileY: unknown): void => {
    if (isNonNegativeInt(tileX) && isNonNegativeInt(tileY)) occupied.add(`${tileX},${tileY}`);
  };

  const checkTilePosition = (tileX: unknown, tileY: unknown, label: string, mustBeWalkable: boolean): void => {
    if (!isNonNegativeInt(tileX) || !isNonNegativeInt(tileY)) {
      errors.push(`${label}: coordenadas de tile invalidas.`);
      return;
    }
    if (width > 0 && height > 0 && (tileX >= width || tileY >= height)) {
      errors.push(`${label}: fuera de los limites del mapa.`);
      return;
    }
    if (mustBeWalkable && isBlocked(tileX, tileY)) {
      errors.push(`${label}: la casilla (${tileX}, ${tileY}) esta bloqueada.`);
    }
  };

  // Aparicion del jugador
  if (!isRecord(rawMap.playerSpawn)) {
    errors.push(`${context}.playerSpawn debe ser un objeto.`);
  } else {
    checkTilePosition(rawMap.playerSpawn.tileX, rawMap.playerSpawn.tileY, `${context}.playerSpawn`, true);
    if (!isDirection(rawMap.playerSpawn.direction)) {
      errors.push(`${context}.playerSpawn.direction no es una direccion valida.`);
    }
  }

  // NPCs
  if (!Array.isArray(rawMap.npcs)) {
    errors.push(`${context}.npcs debe ser una lista.`);
  } else {
    rawMap.npcs.forEach((rawNpc, npcIndex) => {
      const npcContext = `${context}.npcs[${npcIndex}]`;
      if (!isRecord(rawNpc)) {
        errors.push(`${npcContext} debe ser un objeto.`);
        return;
      }
      if (!isNonEmptyString(rawNpc.id)) errors.push(`${npcContext}.id debe ser un texto no vacio.`);
      if (!isNonEmptyString(rawNpc.name)) errors.push(`${npcContext}.name debe ser un texto no vacio.`);
      checkTilePosition(rawNpc.tileX, rawNpc.tileY, npcContext, false);
      occupy(rawNpc.tileX, rawNpc.tileY);
      if (!isDirection(rawNpc.direction)) errors.push(`${npcContext}.direction no es una direccion valida.`);
      const category = requireDeclared(rawNpc.spriteResourceId, npcContext);
      if (category !== null && category !== 'spritesheet') {
        errors.push(`${npcContext}.spriteResourceId debe ser un spritesheet.`);
      }
      const resource = resourceById(rawNpc.spriteResourceId);
      const frameCount = resource?.dimensions?.frameCount;
      if (!isNonNegativeInt(rawNpc.idleFrame) || (frameCount !== undefined && rawNpc.idleFrame >= frameCount)) {
        errors.push(`${npcContext}.idleFrame fuera de rango.`);
      }
      if (!Array.isArray(rawNpc.lines) || rawNpc.lines.length === 0 || !rawNpc.lines.every(isNonEmptyString)) {
        errors.push(`${npcContext}.lines debe contener al menos un texto no vacio.`);
      }
    });
  }

  // Carteles
  if (!Array.isArray(rawMap.signs)) {
    errors.push(`${context}.signs debe ser una lista.`);
  } else {
    rawMap.signs.forEach((rawSign, signIndex) => {
      const signContext = `${context}.signs[${signIndex}]`;
      if (!isRecord(rawSign)) {
        errors.push(`${signContext} debe ser un objeto.`);
        return;
      }
      if (!isNonEmptyString(rawSign.id)) errors.push(`${signContext}.id debe ser un texto no vacio.`);
      checkTilePosition(rawSign.tileX, rawSign.tileY, signContext, false);
      occupy(rawSign.tileX, rawSign.tileY);
      if (!isNonEmptyString(rawSign.text)) errors.push(`${signContext}.text debe ser un texto no vacio.`);
    });
  }

  // Conexiones del mapa (se comprueban del todo al tener todos los mapas)
  const connections: ConnectionCheck[] = [];
  if (!Array.isArray(rawMap.connections)) {
    errors.push(`${context}.connections debe ser una lista.`);
  } else {
    const connectionDirections = new Set<string>();
    rawMap.connections.forEach((rawConnection, connectionIndex) => {
      const connectionContext = `${context}.connections[${connectionIndex}]`;
      if (!isRecord(rawConnection)) {
        errors.push(`${connectionContext} debe ser un objeto.`);
        return;
      }
      const direction = rawConnection.direction;
      if (!isDirection(direction)) {
        errors.push(`${connectionContext}.direction no es una direccion valida.`);
      } else if (connectionDirections.has(direction)) {
        errors.push(`${connectionContext}.direction duplicada: "${direction}".`);
      } else {
        connectionDirections.add(direction);
      }
      if (!isNonEmptyString(rawConnection.targetMapId)) {
        errors.push(`${connectionContext}.targetMapId debe ser un texto no vacio.`);
      }
      if (!isNonNegativeInt(rawConnection.targetTileX) || !isNonNegativeInt(rawConnection.targetTileY)) {
        errors.push(`${connectionContext}: coordenadas de destino invalidas.`);
        return;
      }
      if (
        isDirection(direction) &&
        isNonEmptyString(rawConnection.targetMapId) &&
        isNonNegativeInt(rawConnection.targetTileX) &&
        isNonNegativeInt(rawConnection.targetTileY)
      ) {
        connections.push({
          context: connectionContext,
          direction,
          targetMapId: rawConnection.targetMapId,
          targetTileX: rawConnection.targetTileX,
          targetTileY: rawConnection.targetTileY,
        });
      }
    });
  }

  if (!isNonEmptyString(rawMap.id)) return null;
  return {
    id: rawMap.id,
    width,
    height,
    ...(tileset ? { tileset } : {}),
    layers,
    occupied,
    connections,
  };
}

/** Migra formatos anteriores del proyecto (v1 -> v2 anade connections vacias). */
export function migrateProject(value: unknown): unknown {
  if (!isRecord(value) || value.formatVersion !== 1) return value;
  if (!Array.isArray(value.maps)) return value;
  return {
    ...value,
    formatVersion: PROJECT_FORMAT_VERSION,
    maps: value.maps.map((rawMap) => {
      if (!isRecord(rawMap) || Array.isArray(rawMap.connections)) return rawMap;
      return { ...rawMap, connections: [] };
    }),
  };
}

/** Valida un proyecto de cualquier version soportada, migrandolo antes a la actual. */
export function parseProject(
  value: unknown,
  knownResources: readonly KnownProjectResource[] = DEFAULT_RESOURCES,
): ValidationResult {
  return validateProject(migrateProject(value), knownResources);
}

export function assertValidProject(
  value: unknown,
  knownResources: readonly KnownProjectResource[] = DEFAULT_RESOURCES,
): Project {
  const result = parseProject(value, knownResources);
  if (!result.ok) {
    throw new Error(`Proyecto invalido:\n- ${result.errors.join('\n- ')}`);
  }
  return result.project;
}

export function findMap(project: Project, mapId: string): ProjectMap | undefined {
  return project.maps.find((map) => map.id === mapId);
}
