import { describe, expect, it } from 'vitest';
import { RESOURCE_LIBRARY } from '../../src/assets/library';
import {
  MAP_ROWS,
  STARTER_MAP_ID,
  STARTER_PROJECT_ID,
  createSampleProject,
  parseAsciiMap,
} from '../../src/projects/sampleProject';
import { findMap, validateProject } from '../../src/projects/validate';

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
