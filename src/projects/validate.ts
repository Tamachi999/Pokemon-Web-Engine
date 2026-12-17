// Validacion estricta del modelo de proyecto (datos no confiables: JSON importado o almacenado).

import {
  RESOURCE_LIBRARY,
  type ResourceCategory,
  type ResourceDimensions,
} from '../assets/library';
import { DIRECTIONS, isDirection, type Direction } from '../shared/grid';
import {
  PROJECT_FORMAT_VERSION,
  RPG_DESCRIPTION_MAX,
  RPG_ID_PATTERN,
  RPG_MAX_LEVEL,
  RPG_MAX_MONEY,
  RPG_MAX_STAT,
  RPG_MIN_LEVEL,
  RPG_NAME_MAX,
  type Project,
  type ProjectMap,
} from './model';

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

  // Sistemas RPG (Fase 5): tipos, movimientos, criaturas, objetos, tiendas,
  // misiones, economia y encuentros.
  validateRpgData(value, errors, requireDeclared, mapInfos);

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, project: value as unknown as Project };
}

const GROWTH_CURVES: readonly string[] = ['fast', 'medium', 'slow'];
const RARITIES: readonly string[] = ['common', 'uncommon', 'rare', 'legendary'];
const ITEM_CATEGORIES: readonly string[] = ['capture', 'healing', 'evolution', 'none'];
const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed'] as const;

function isRpgId(value: unknown): value is string {
  return typeof value === 'string' && RPG_ID_PATTERN.test(value);
}

function isBoundedInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function checkRpgName(value: unknown, context: string, errors: string[]): void {
  if (!isNonEmptyString(value) || value.trim().length > RPG_NAME_MAX) {
    errors.push(`${context} debe tener entre 1 y ${RPG_NAME_MAX} caracteres.`);
  }
}

function checkRpgDescription(value: unknown, context: string, errors: string[]): void {
  if (!isNonEmptyString(value) || value.trim().length > RPG_DESCRIPTION_MAX) {
    errors.push(`${context} debe tener entre 1 y ${RPG_DESCRIPTION_MAX} caracteres.`);
  }
}

/** Valida un ID RPG y lo registra en el conjunto de la coleccion. */
function checkRpgId(
  value: unknown,
  context: string,
  seen: Set<string>,
  collectionLabel: string,
  errors: string[],
): string | null {
  if (!isRpgId(value)) {
    errors.push(`${context}.id debe cumplir ${String(RPG_ID_PATTERN)}.`);
    return null;
  }
  if (seen.has(value)) {
    errors.push(`${context}.id duplicado en ${collectionLabel}: "${value}".`);
    return null;
  }
  seen.add(value);
  return value;
}

function readList(
  value: unknown,
  collection: string,
  errors: string[],
): readonly unknown[] {
  if (!Array.isArray(value)) {
    errors.push(`${collection} debe ser una lista.`);
    return [];
  }
  return value;
}

function validateRpgData(
  value: Record<string, unknown>,
  errors: string[],
  requireDeclared: RequireDeclared,
  mapInfos: Map<string, MapInfo>,
): void {
  const mapIds = new Set(mapInfos.keys());
  const mapNpcIds = new Map<string, Set<string>>();
  if (Array.isArray(value.maps)) {
    for (const rawMap of value.maps) {
      if (!isRecord(rawMap) || !isNonEmptyString(rawMap.id)) continue;
      const npcIds = new Set<string>();
      if (Array.isArray(rawMap.npcs)) {
        for (const rawNpc of rawMap.npcs) {
          if (isRecord(rawNpc) && isNonEmptyString(rawNpc.id)) npcIds.add(rawNpc.id);
        }
      }
      mapNpcIds.set(rawMap.id, npcIds);
    }
  }

  // Tipos
  const typeIds = new Set<string>();
  const rawTypes = readList(value.creatureTypes, 'creatureTypes', errors);
  rawTypes.forEach((raw, index) => {
    const context = `creatureTypes[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, typeIds, 'creatureTypes', errors);
  });
  rawTypes.forEach((raw, index) => {
    const context = `creatureTypes[${index}]`;
    if (!isRecord(raw)) return;
    checkRpgName(raw.name, `${context}.name`, errors);
    for (const field of ['strongAgainst', 'weakAgainst'] as const) {
      const list = raw[field];
      if (!Array.isArray(list)) {
        errors.push(`${context}.${field} debe ser una lista de IDs de tipo.`);
        continue;
      }
      const seen = new Set<string>();
      list.forEach((target, targetIndex) => {
        if (!isRpgId(target) || !typeIds.has(target)) {
          errors.push(`${context}.${field}[${targetIndex}]: tipo inexistente.`);
          return;
        }
        if (target === raw.id) errors.push(`${context}.${field}[${targetIndex}] no puede referenciarse a si mismo.`);
        if (seen.has(target)) errors.push(`${context}.${field}[${targetIndex}] duplicado: "${target}".`);
        seen.add(target);
      });
    }
  });

  // Movimientos
  const moveIds = new Set<string>();
  const rawMoves = readList(value.moves, 'moves', errors);
  rawMoves.forEach((raw, index) => {
    const context = `moves[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, moveIds, 'moves', errors);
    checkRpgName(raw.name, `${context}.name`, errors);
    checkRpgDescription(raw.description, `${context}.description`, errors);
    if (!isRpgId(raw.typeId) || !typeIds.has(raw.typeId)) {
      errors.push(`${context}.typeId: tipo inexistente.`);
    }
    if (!isBoundedInt(raw.power, 0, 250)) errors.push(`${context}.power debe ser un entero entre 0 y 250.`);
    if (!isBoundedInt(raw.accuracy, 1, 100)) errors.push(`${context}.accuracy debe ser un entero entre 1 y 100.`);
    if (!isBoundedInt(raw.pp, 1, 64)) errors.push(`${context}.pp debe ser un entero entre 1 y 64.`);
  });

  // Criaturas
  const creatureIds = new Set<string>();
  const rawCreatures = readList(value.creatures, 'creatures', errors);
  rawCreatures.forEach((raw, index) => {
    const context = `creatures[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, creatureIds, 'creatures', errors);
  });
  const evolutionGraph = new Map<string, string[]>();
  rawCreatures.forEach((raw, index) => {
    const context = `creatures[${index}]`;
    if (!isRecord(raw)) return;
    checkRpgName(raw.name, `${context}.name`, errors);
    checkRpgDescription(raw.description, `${context}.description`, errors);

    if (!Array.isArray(raw.typeIds) || raw.typeIds.length < 1 || raw.typeIds.length > 2) {
      errors.push(`${context}.typeIds debe tener entre 1 y 2 tipos.`);
    } else {
      const seenTypes = new Set<string>();
      raw.typeIds.forEach((typeId, typeIndex) => {
        if (!isRpgId(typeId) || !typeIds.has(typeId)) {
          errors.push(`${context}.typeIds[${typeIndex}]: tipo inexistente.`);
        } else if (seenTypes.has(typeId)) {
          errors.push(`${context}.typeIds[${typeIndex}] duplicado: "${typeId}".`);
        } else {
          seenTypes.add(typeId);
        }
      });
    }

    if (!isRecord(raw.baseStats)) {
      errors.push(`${context}.baseStats debe ser un objeto.`);
    } else {
      for (const key of STAT_KEYS) {
        if (!isBoundedInt(raw.baseStats[key], 1, RPG_MAX_STAT)) {
          errors.push(`${context}.baseStats.${key} debe ser un entero entre 1 y ${RPG_MAX_STAT}.`);
        }
      }
    }
    if (!isBoundedInt(raw.catchRate, 1, 255)) errors.push(`${context}.catchRate debe ser un entero entre 1 y 255.`);
    if (!isBoundedInt(raw.baseExperience, 1, 10000)) {
      errors.push(`${context}.baseExperience debe ser un entero entre 1 y 10000.`);
    }
    if (typeof raw.growthCurve !== 'string' || !GROWTH_CURVES.includes(raw.growthCurve)) {
      errors.push(`${context}.growthCurve debe ser fast, medium o slow.`);
    }

    if (!Array.isArray(raw.learnset) || raw.learnset.length === 0 || raw.learnset.length > 64) {
      errors.push(`${context}.learnset debe contener entre 1 y 64 movimientos.`);
    } else {
      const seenMoves = new Set<string>();
      raw.learnset.forEach((entry, entryIndex) => {
        const entryContext = `${context}.learnset[${entryIndex}]`;
        if (!isRecord(entry)) {
          errors.push(`${entryContext} debe ser un objeto.`);
          return;
        }
        if (!isBoundedInt(entry.level, RPG_MIN_LEVEL, RPG_MAX_LEVEL)) {
          errors.push(`${entryContext}.level debe estar entre ${RPG_MIN_LEVEL} y ${RPG_MAX_LEVEL}.`);
        }
        if (!isRpgId(entry.moveId) || !moveIds.has(entry.moveId)) {
          errors.push(`${entryContext}.moveId: movimiento inexistente.`);
        } else if (seenMoves.has(entry.moveId)) {
          errors.push(`${entryContext}.moveId duplicado: "${entry.moveId}".`);
        } else {
          seenMoves.add(entry.moveId);
        }
      });
    }

    const targets: string[] = [];
    if (!Array.isArray(raw.evolutions)) {
      errors.push(`${context}.evolutions debe ser una lista.`);
    } else {
      const seenTargets = new Set<string>();
      raw.evolutions.forEach((evolution, evolutionIndex) => {
        const evolutionContext = `${context}.evolutions[${evolutionIndex}]`;
        if (!isRecord(evolution)) {
          errors.push(`${evolutionContext} debe ser un objeto.`);
          return;
        }
        if (!isBoundedInt(evolution.level, 2, RPG_MAX_LEVEL)) {
          errors.push(`${evolutionContext}.level debe estar entre 2 y ${RPG_MAX_LEVEL}.`);
        }
        if (!isRpgId(evolution.toId) || !creatureIds.has(evolution.toId)) {
          errors.push(`${evolutionContext}.toId: criatura inexistente.`);
        } else if (evolution.toId === raw.id) {
          errors.push(`${evolutionContext}.toId no puede ser la misma criatura.`);
        } else if (seenTargets.has(evolution.toId)) {
          errors.push(`${evolutionContext}.toId duplicado: "${evolution.toId}".`);
        } else {
          seenTargets.add(evolution.toId);
          targets.push(evolution.toId);
        }
      });
    }
    if (typeof raw.id === 'string') evolutionGraph.set(raw.id, targets);

    if (!isRecord(raw.breeding)) {
      errors.push(`${context}.breeding debe ser un objeto.`);
    } else {
      const groups = raw.breeding.eggGroups;
      if (!Array.isArray(groups) || groups.length < 1 || groups.length > 4) {
        errors.push(`${context}.breeding.eggGroups debe tener entre 1 y 4 grupos.`);
      } else {
        const seenGroups = new Set<string>();
        groups.forEach((group, groupIndex) => {
          if (!isNonEmptyString(group) || group.trim().length > 24) {
            errors.push(`${context}.breeding.eggGroups[${groupIndex}] no es valido.`);
          } else if (seenGroups.has(group)) {
            errors.push(`${context}.breeding.eggGroups[${groupIndex}] duplicado: "${group}".`);
          } else {
            seenGroups.add(group);
          }
        });
      }
      if (!isBoundedInt(raw.breeding.cycles, 0, 255)) {
        errors.push(`${context}.breeding.cycles debe ser un entero entre 0 y 255.`);
      }
    }

    if (typeof raw.rarity !== 'string' || !RARITIES.includes(raw.rarity)) {
      errors.push(`${context}.rarity debe ser common, uncommon, rare o legendary.`);
    }
    if (!isNonEmptyString(raw.habitat) || raw.habitat.trim().length > RPG_NAME_MAX) {
      errors.push(`${context}.habitat debe tener entre 1 y ${RPG_NAME_MAX} caracteres.`);
    }
    if (raw.spriteResourceId !== undefined) {
      const category = requireDeclared(raw.spriteResourceId, `${context}.spriteResourceId`);
      if (category !== null && category !== 'spritesheet') {
        errors.push(`${context}.spriteResourceId debe referenciar un spritesheet.`);
      }
    }
    if (raw.cryResourceId !== undefined) {
      const category = requireDeclared(raw.cryResourceId, `${context}.cryResourceId`);
      if (category !== null && category !== 'audio') {
        errors.push(`${context}.cryResourceId debe referenciar un recurso de audio.`);
      }
    }
  });

  // Sin ciclos de evolucion
  const state = new Map<string, 'visiting' | 'done'>();
  let hasCycle = false;
  const visit = (id: string): void => {
    if (hasCycle) return;
    const current = state.get(id);
    if (current === 'done') return;
    if (current === 'visiting') {
      hasCycle = true;
      return;
    }
    state.set(id, 'visiting');
    for (const next of evolutionGraph.get(id) ?? []) visit(next);
    state.set(id, 'done');
  };
  for (const id of evolutionGraph.keys()) visit(id);
  if (hasCycle) errors.push('Las evoluciones no pueden formar ciclos.');

  // Objetos
  const itemIds = new Set<string>();
  const rawItems = readList(value.items, 'items', errors);
  rawItems.forEach((raw, index) => {
    const context = `items[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, itemIds, 'items', errors);
    checkRpgName(raw.name, `${context}.name`, errors);
    checkRpgDescription(raw.description, `${context}.description`, errors);
    const category = raw.category;
    if (typeof category !== 'string' || !ITEM_CATEGORIES.includes(category)) {
      errors.push(`${context}.category debe ser capture, healing, evolution o none.`);
    }
    const effect = raw.effect;
    if (!isRecord(effect) || typeof effect.kind !== 'string') {
      errors.push(`${context}.effect debe ser un objeto con kind.`);
    } else {
      const kind = effect.kind;
      if (typeof category === 'string' && ITEM_CATEGORIES.includes(category)) {
        const expectedKind = category === 'capture' ? 'capture' : category === 'healing' ? 'heal' : category === 'evolution' ? 'evolve' : 'none';
        if (kind !== expectedKind) {
          errors.push(`${context}.effect.kind debe ser "${expectedKind}" para la categoria "${category}".`);
        }
      }
      if (kind === 'capture' && !isBoundedInt(effect.bonus, 1, 8)) {
        errors.push(`${context}.effect.bonus debe ser un entero entre 1 y 8.`);
      }
      if (kind === 'heal' && !isBoundedInt(effect.amount, 1, 9999)) {
        errors.push(`${context}.effect.amount debe ser un entero entre 1 y 9999.`);
      }
    }
    if (!isBoundedInt(raw.price, 0, RPG_MAX_MONEY)) {
      errors.push(`${context}.price debe ser un entero entre 0 y ${RPG_MAX_MONEY}.`);
    }
    if (raw.spriteResourceId !== undefined) {
      const spriteCategory = requireDeclared(raw.spriteResourceId, `${context}.spriteResourceId`);
      if (spriteCategory !== null && spriteCategory !== 'spritesheet') {
        errors.push(`${context}.spriteResourceId debe referenciar un spritesheet.`);
      }
    }
  });

  // Tiendas
  const shopIds = new Set<string>();
  const rawShops = readList(value.shops, 'shops', errors);
  rawShops.forEach((raw, index) => {
    const context = `shops[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, shopIds, 'shops', errors);
    checkRpgName(raw.name, `${context}.name`, errors);
    if (!Array.isArray(raw.itemIds) || raw.itemIds.length === 0) {
      errors.push(`${context}.itemIds debe contener al menos un objeto.`);
    } else {
      const seen = new Set<string>();
      raw.itemIds.forEach((itemId, itemIndex) => {
        if (!isRpgId(itemId) || !itemIds.has(itemId)) {
          errors.push(`${context}.itemIds[${itemIndex}]: objeto inexistente.`);
        } else if (seen.has(itemId)) {
          errors.push(`${context}.itemIds[${itemIndex}] duplicado: "${itemId}".`);
        } else {
          seen.add(itemId);
        }
      });
    }
  });

  // NPCs con tienda
  if (Array.isArray(value.maps)) {
    value.maps.forEach((rawMap, mapIndex) => {
      if (!isRecord(rawMap) || !Array.isArray(rawMap.npcs)) return;
      rawMap.npcs.forEach((rawNpc, npcIndex) => {
        if (!isRecord(rawNpc) || rawNpc.shopId === undefined) return;
        if (!isRpgId(rawNpc.shopId) || !shopIds.has(rawNpc.shopId)) {
          errors.push(`maps[${mapIndex}].npcs[${npcIndex}].shopId: tienda inexistente.`);
        }
      });
    });
  }

  // Misiones
  const questIds = new Set<string>();
  const rawQuests = readList(value.quests, 'quests', errors);
  rawQuests.forEach((raw, index) => {
    const context = `quests[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${context} debe ser un objeto.`);
      return;
    }
    checkRpgId(raw.id, context, questIds, 'quests', errors);
    checkRpgName(raw.name, `${context}.name`, errors);
    checkRpgDescription(raw.description, `${context}.description`, errors);
    if (!Array.isArray(raw.objectives) || raw.objectives.length === 0 || raw.objectives.length > 20) {
      errors.push(`${context}.objectives debe contener entre 1 y 20 objetivos.`);
    } else {
      const seenObjectives = new Set<string>();
      raw.objectives.forEach((objective, objectiveIndex) => {
        const objContext = `${context}.objectives[${objectiveIndex}]`;
        if (!isRecord(objective)) {
          errors.push(`${objContext} debe ser un objeto.`);
          return;
        }
        if (!isRpgId(objective.id)) {
          errors.push(`${objContext}.id no valido.`);
        } else if (seenObjectives.has(objective.id)) {
          errors.push(`${objContext}.id duplicado: "${objective.id}".`);
        } else {
          seenObjectives.add(objective.id);
        }
        const kind = objective.kind;
        if (kind === 'talk') {
          if (!isNonEmptyString(objective.mapId) || !mapIds.has(objective.mapId)) {
            errors.push(`${objContext}.mapId: mapa inexistente.`);
          } else if (!isNonEmptyString(objective.npcId) || !mapNpcIds.get(objective.mapId)?.has(objective.npcId)) {
            errors.push(`${objContext}.npcId: NPC inexistente en el mapa.`);
          }
          if (!isBoundedInt(objective.count, 1, 99)) errors.push(`${objContext}.count debe ser un entero entre 1 y 99.`);
        } else if (kind === 'capture') {
          if (!isRpgId(objective.speciesId) || !creatureIds.has(objective.speciesId)) {
            errors.push(`${objContext}.speciesId: criatura inexistente.`);
          }
          if (!isBoundedInt(objective.count, 1, 99)) errors.push(`${objContext}.count debe ser un entero entre 1 y 99.`);
        } else if (kind === 'visit-map') {
          if (!isNonEmptyString(objective.mapId) || !mapIds.has(objective.mapId)) {
            errors.push(`${objContext}.mapId: mapa inexistente.`);
          }
        } else if (kind === 'item') {
          if (!isRpgId(objective.itemId) || !itemIds.has(objective.itemId)) {
            errors.push(`${objContext}.itemId: objeto inexistente.`);
          }
          if (!isBoundedInt(objective.count, 1, 99)) errors.push(`${objContext}.count debe ser un entero entre 1 y 99.`);
        } else {
          errors.push(`${objContext}.kind debe ser talk, capture, visit-map o item.`);
        }
      });
    }
    if (!isRecord(raw.rewards)) {
      errors.push(`${context}.rewards debe ser un objeto.`);
    } else {
      if (!isBoundedInt(raw.rewards.money, 0, RPG_MAX_MONEY)) {
        errors.push(`${context}.rewards.money debe ser un entero entre 0 y ${RPG_MAX_MONEY}.`);
      }
      if (!Array.isArray(raw.rewards.items) || raw.rewards.items.length > 20) {
        errors.push(`${context}.rewards.items debe ser una lista de hasta 20 objetos.`);
      } else {
        const seenRewards = new Set<string>();
        raw.rewards.items.forEach((reward, rewardIndex) => {
          const rewardContext = `${context}.rewards.items[${rewardIndex}]`;
          if (!isRecord(reward)) {
            errors.push(`${rewardContext} debe ser un objeto.`);
            return;
          }
          if (!isRpgId(reward.itemId) || !itemIds.has(reward.itemId)) {
            errors.push(`${rewardContext}.itemId: objeto inexistente.`);
          } else if (seenRewards.has(reward.itemId)) {
            errors.push(`${rewardContext}.itemId duplicado: "${reward.itemId}".`);
          } else {
            seenRewards.add(reward.itemId);
          }
          if (!isBoundedInt(reward.quantity, 1, 99)) {
            errors.push(`${rewardContext}.quantity debe ser un entero entre 1 y 99.`);
          }
        });
      }
    }
  });

  // Economia
  if (!isRecord(value.economy)) {
    errors.push('economy debe ser un objeto.');
  } else {
    if (!isBoundedInt(value.economy.startingMoney, 0, RPG_MAX_MONEY)) {
      errors.push(`economy.startingMoney debe ser un entero entre 0 y ${RPG_MAX_MONEY}.`);
    }
    if (!isNonEmptyString(value.economy.currencyName) || value.economy.currencyName.trim().length > 30) {
      errors.push('economy.currencyName debe tener entre 1 y 30 caracteres.');
    }
  }

  // Encuentros por mapa (referencian criaturas existentes)
  if (Array.isArray(value.maps)) {
    value.maps.forEach((rawMap, mapIndex) => {
      if (!isRecord(rawMap) || rawMap.encounters === undefined) return;
      const context = `maps[${mapIndex}].encounters`;
      if (!Array.isArray(rawMap.encounters) || rawMap.encounters.length > 64) {
        errors.push(`${context} debe ser una lista de hasta 64 encuentros.`);
        return;
      }
      rawMap.encounters.forEach((encounter, index) => {
        const encContext = `${context}[${index}]`;
        if (!isRecord(encounter)) {
          errors.push(`${encContext} debe ser un objeto.`);
          return;
        }
        if (!isRpgId(encounter.speciesId) || !creatureIds.has(encounter.speciesId)) {
          errors.push(`${encContext}.speciesId: criatura inexistente.`);
        }
        const minOk = isBoundedInt(encounter.minLevel, RPG_MIN_LEVEL, RPG_MAX_LEVEL);
        const maxOk = isBoundedInt(encounter.maxLevel, RPG_MIN_LEVEL, RPG_MAX_LEVEL);
        if (!minOk) errors.push(`${encContext}.minLevel debe estar entre ${RPG_MIN_LEVEL} y ${RPG_MAX_LEVEL}.`);
        if (!maxOk) errors.push(`${encContext}.maxLevel debe estar entre ${RPG_MIN_LEVEL} y ${RPG_MAX_LEVEL}.`);
        if (minOk && maxOk && (encounter.minLevel as number) > (encounter.maxLevel as number)) {
          errors.push(`${encContext}: minLevel no puede ser mayor que maxLevel.`);
        }
        if (
          !isFiniteNumber(encounter.weight) ||
          encounter.weight <= 0 ||
          encounter.weight > 10000
        ) {
          errors.push(`${encContext}.weight debe ser un numero positivo (maximo 10000).`);
        }
      });
    });
  }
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

/**
 * Migra formatos anteriores del proyecto:
 * - v1 -> v2: anade connections vacias a los mapas.
 * - v2 -> v3: anade colecciones RPG vacias y economia por defecto.
 */
export function migrateProject(value: unknown): unknown {
  if (!isRecord(value)) return value;
  let migrated: Record<string, unknown> = value;
  if (migrated.formatVersion === 1 && Array.isArray(migrated.maps)) {
    migrated = {
      ...migrated,
      formatVersion: 2,
      maps: migrated.maps.map((rawMap) => {
        if (!isRecord(rawMap) || Array.isArray(rawMap.connections)) return rawMap;
        return { ...rawMap, connections: [] };
      }),
    };
  }
  if (migrated.formatVersion === 2) {
    migrated = {
      ...migrated,
      formatVersion: PROJECT_FORMAT_VERSION,
      creatureTypes: Array.isArray(migrated.creatureTypes) ? migrated.creatureTypes : [],
      moves: Array.isArray(migrated.moves) ? migrated.moves : [],
      creatures: Array.isArray(migrated.creatures) ? migrated.creatures : [],
      items: Array.isArray(migrated.items) ? migrated.items : [],
      shops: Array.isArray(migrated.shops) ? migrated.shops : [],
      quests: Array.isArray(migrated.quests) ? migrated.quests : [],
      economy: isRecord(migrated.economy)
        ? migrated.economy
        : { startingMoney: 0, currencyName: 'monedas' },
      // v2 no tenia tiendas: cualquier shopId de un NPC es desconocido y se descarta.
      maps: Array.isArray(migrated.maps)
        ? migrated.maps.map((rawMap) => {
            if (!isRecord(rawMap) || !Array.isArray(rawMap.npcs)) return rawMap;
            return {
              ...rawMap,
              npcs: rawMap.npcs.map((rawNpc) => {
                if (!isRecord(rawNpc) || rawNpc.shopId === undefined) return rawNpc;
                const { shopId: _removed, ...rest } = rawNpc;
                return rest;
              }),
            };
          })
        : migrated.maps,
    };
  }
  return migrated;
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
