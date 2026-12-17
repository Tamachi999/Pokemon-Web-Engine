import { describe, expect, it } from 'vitest';
import { RESOURCE_LIBRARY } from '../../src/assets/library';
import type { Project } from '../../src/projects/model';
import { MemoryProjectStore } from '../../src/projects/projectStore';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { KnownProjectResource } from '../../src/projects/validate';

const BUILTIN: readonly KnownProjectResource[] = RESOURCE_LIBRARY.map((resource) => ({
  id: resource.id,
  category: resource.category,
  ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
}));

describe('MemoryProjectStore', () => {
  it('guarda, carga y borra proyectos sin compartir referencias', async () => {
    const store = new MemoryProjectStore();
    const project = createSampleProject();
    expect(await store.load(project.projectId, BUILTIN)).toBeNull();

    await store.save(project);
    const loaded = await store.load(project.projectId, BUILTIN);
    expect(loaded).toEqual(project);
    expect(loaded).not.toBe(project);

    // Modificar el objeto devuelto no altera lo guardado.
    (loaded as unknown as { name: string }).name = 'Cambiado';
    expect((await store.load(project.projectId, BUILTIN))?.name).toBe(project.name);

    await store.clear(project.projectId);
    expect(await store.load(project.projectId, BUILTIN)).toBeNull();
  });

  it('rechaza proyectos guardados que dejan de ser validos con el catalogo actual', async () => {
    const store = new MemoryProjectStore();
    const project = createSampleProject();
    await store.save(project);
    expect(await store.load(project.projectId, [])).toBeNull();
  });

  it('acepta proyectos con recursos importados si estan en el catalogo conocido', async () => {
    const store = new MemoryProjectStore();
    const project: Project = structuredClone(createSampleProject());
    const withImported: Project = {
      ...project,
      resources: [...project.resources, 'imp-heroe-azul'],
      maps: project.maps.map((map) => ({
        ...map,
        npcs: map.npcs.map((npc) => ({ ...npc, spriteResourceId: 'imp-heroe-azul' })),
      })),
    };
    await store.save(withImported);
    expect(await store.load(project.projectId, BUILTIN)).toBeNull();

    const withImport: readonly KnownProjectResource[] = [
      ...BUILTIN,
      {
        id: 'imp-heroe-azul',
        category: 'spritesheet',
        dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
      },
    ];
    const loaded = await store.load(project.projectId, withImport);
    expect(loaded?.maps[0]?.npcs[0]?.spriteResourceId).toBe('imp-heroe-azul');
  });
});
