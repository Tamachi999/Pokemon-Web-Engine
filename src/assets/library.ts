// Manifiesto de la biblioteca inicial de recursos.
// Los archivos son originales, generados por tools/assets/generate-assets.mjs (licencia MIT).

export type ResourceCategory = 'tileset' | 'spritesheet' | 'audio';

export type ResourceFormat = 'png' | 'wav';

/** Licencias admitidas en la biblioteca (incluidos los recursos importados). */
export type ResourceLicense = 'MIT' | 'CC0-1.0' | 'CC-BY-4.0' | 'CC-BY-SA-4.0';

export interface ResourceDimensions {
  readonly width: number;
  readonly height: number;
  readonly tileWidth?: number;
  readonly tileHeight?: number;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  readonly frameCount?: number;
}

export interface LibraryResource {
  readonly id: string;
  readonly name: string;
  readonly category: ResourceCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly format: ResourceFormat;
  readonly path: string;
  /** Miniatura ligera (128x128 PNG) para la cuadricula de la biblioteca. */
  readonly thumbnailPath: string;
  /** Dimensiones de imagen (omito para audio). */
  readonly dimensions?: ResourceDimensions;
  /** Duracion en segundos (solo audio). */
  readonly durationSeconds?: number;
  readonly license: ResourceLicense;
  readonly attribution: string;
  readonly version: string;
}

const ORIGIN = 'Generado por tools/assets/generate-assets.mjs (obra original, licencia MIT)';

export const RESOURCE_LIBRARY: readonly LibraryResource[] = [
  {
    id: 'tileset-overworld',
    name: 'Tileset de pradera',
    category: 'tileset',
    description: 'Ocho tiles 16x16: hierba, camino, agua, arbol, muro, flores, roca y cartel.',
    tags: ['pradera', 'exterior', '16x16'],
    format: 'png',
    path: 'assets/tileset-overworld.png',
    thumbnailPath: 'assets/thumbs/tileset-overworld.png',
    dimensions: { width: 64, height: 32, tileWidth: 16, tileHeight: 16 },
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
  {
    id: 'spritesheet-hero',
    name: 'Heroe (spritesheet)',
    category: 'spritesheet',
    description: 'Spritesheet 48x64 con 4 direcciones y 3 fotogramas por direccion (16x16).',
    tags: ['personaje', 'protagonista', '16x16'],
    format: 'png',
    path: 'assets/spritesheet-hero.png',
    thumbnailPath: 'assets/thumbs/spritesheet-hero.png',
    dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
  {
    id: 'spritesheet-villager',
    name: 'Vecino (spritesheet)',
    category: 'spritesheet',
    description: 'Spritesheet 48x64 con 4 direcciones y 3 fotogramas por direccion (16x16).',
    tags: ['personaje', 'npc', '16x16'],
    format: 'png',
    path: 'assets/spritesheet-villager.png',
    thumbnailPath: 'assets/thumbs/spritesheet-villager.png',
    dimensions: { width: 48, height: 64, frameWidth: 16, frameHeight: 16, frameCount: 12 },
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
  {
    id: 'audio-town-theme',
    name: 'Tema de pradera',
    category: 'audio',
    description: 'Bucle musical chiptune de 8 segundos (WAV mono, 22050 Hz).',
    tags: ['musica', 'exploracion', 'bucle'],
    format: 'wav',
    path: 'assets/audio-town-theme.wav',
    thumbnailPath: 'assets/thumbs/audio-town-theme.png',
    durationSeconds: 8,
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
  {
    id: 'audio-interact',
    name: 'Efecto de interaccion',
    category: 'audio',
    description: 'Blip de dos tonos al interactuar con NPC o carteles.',
    tags: ['efecto', 'interaccion'],
    format: 'wav',
    path: 'assets/audio-interact.wav',
    thumbnailPath: 'assets/thumbs/audio-interact.png',
    durationSeconds: 0.2,
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
  {
    id: 'audio-save',
    name: 'Efecto de guardado',
    category: 'audio',
    description: 'Arpegio ascendente al guardar la partida.',
    tags: ['efecto', 'interfaz'],
    format: 'wav',
    path: 'assets/audio-save.wav',
    thumbnailPath: 'assets/thumbs/audio-save.png',
    durationSeconds: 0.34,
    license: 'MIT',
    attribution: ORIGIN,
    version: '1.0.0',
  },
];

export function findResource(id: string): LibraryResource | undefined {
  return RESOURCE_LIBRARY.find((resource) => resource.id === id);
}

export function getResource(id: string): LibraryResource {
  const resource = findResource(id);
  if (!resource) throw new Error(`Recurso no encontrado en la biblioteca: ${id}`);
  return resource;
}

export function resourcesByCategory(category: ResourceCategory): readonly LibraryResource[] {
  return RESOURCE_LIBRARY.filter((resource) => resource.category === category);
}
