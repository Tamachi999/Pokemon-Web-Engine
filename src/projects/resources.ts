// IDs de recursos que necesita el motor para ejecutar un proyecto.
// Incluye project.resources y cualquier recurso referenciado por el proyecto
// (util para recursos importados aplicados como ajustes del proyecto).

import type { Project } from './model';

export function collectProjectResourceIds(project: Project): string[] {
  const ids = new Set<string>(project.resources);

  ids.add(project.player.spriteResourceId);
  for (const animation of project.animations) ids.add(animation.resourceId);
  for (const tileset of project.tilesets) ids.add(tileset.resourceId);
  for (const map of project.maps) {
    for (const npc of map.npcs) ids.add(npc.spriteResourceId);
    if (map.musicResourceId) ids.add(map.musicResourceId);
  }
  ids.add(project.audio.musicResourceId);
  ids.add(project.audio.sfxInteractResourceId);
  ids.add(project.audio.sfxSaveResourceId);

  return [...ids];
}
