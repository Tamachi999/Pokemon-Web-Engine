// Manifiesto de la biblioteca inicial de recursos.
// Los archivos se generan con tools/assets/generate-assets.mjs.

export type ResourceCategory = 'tileset' | 'spritesheet' | 'audio';

export type ResourceFormat = 'png' | 'wav' | 'mp3' | 'ogg' | 'm4a' | 'flac';

export type AudioFormat = Exclude<ResourceFormat, 'png'>;

export function isAudioFormat(format: ResourceFormat): format is AudioFormat {
  return format !== 'png';
}

/** Tipo MIME con el que se crea el Blob de un recurso importado. */
export function formatMimeType(format: ResourceFormat): string {
  if (format === 'png') return 'image/png';
  if (format === 'wav') return 'audio/wav';
  if (format === 'mp3') return 'audio/mpeg';
  if (format === 'ogg') return 'audio/ogg';
  if (format === 'm4a') return 'audio/mp4';
  return 'audio/flac';
}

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
  readonly version: string;
}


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
