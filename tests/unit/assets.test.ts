import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESOURCE_LIBRARY, findResource, getResource, resourcesByCategory } from '../../src/assets/library';

const PUBLIC_DIR = resolve(process.cwd(), 'public');

function readPngHeader(buffer: Buffer): { width: number; height: number } {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(buffer.subarray(0, 8).equals(signature)).toBe(true);
  expect(buffer.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function readWavInfo(buffer: Buffer): { format: number; channels: number; sampleRate: number; bitsPerSample: number; dataBytes: number } {
  expect(buffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(buffer.subarray(8, 12).toString('ascii')).toBe('WAVE');
  expect(buffer.subarray(12, 16).toString('ascii')).toBe('fmt ');
  const format = buffer.readUInt16LE(20);
  const channels = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const bitsPerSample = buffer.readUInt16LE(34);
  expect(buffer.subarray(36, 40).toString('ascii')).toBe('data');
  const dataBytes = buffer.readUInt32LE(40);
  return { format, channels, sampleRate, bitsPerSample, dataBytes };
}

describe('manifiesto de la biblioteca', () => {
  it('tiene IDs unicos no vacios', () => {
    const ids = RESOURCE_LIBRARY.map((resource) => resource.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.trim().length > 0)).toBe(true);
  });

  it('todos los recursos declaran licencia MIT y atribucion', () => {
    for (const resource of RESOURCE_LIBRARY) {
      expect(resource.license).toBe('MIT');
      expect(resource.attribution.length).toBeGreaterThan(0);
      expect(resource.version.length).toBeGreaterThan(0);
      expect(resource.tags.length).toBeGreaterThan(0);
    }
  });

  it('getResource lanza con ids desconocidos y findResource devuelve undefined', () => {
    expect(() => getResource('no-existe')).toThrow(/no encontrado/);
    expect(findResource('no-existe')).toBeUndefined();
    expect(findResource('tileset-overworld')?.category).toBe('tileset');
  });

  it('agrupa por categoria', () => {
    expect(resourcesByCategory('tileset').length).toBeGreaterThan(0);
    expect(resourcesByCategory('spritesheet').length).toBeGreaterThanOrEqual(2);
    expect(resourcesByCategory('audio').length).toBeGreaterThanOrEqual(2);
  });

  it('cada recurso existe en disco y su formato coincide con el archivo', () => {
    for (const resource of RESOURCE_LIBRARY) {
      const filePath = resolve(PUBLIC_DIR, resource.path);
      expect(existsSync(filePath), `falta ${resource.path}`).toBe(true);
      expect(statSync(filePath).size).toBeGreaterThan(0);
      const buffer = readFileSync(filePath);

      if (resource.format === 'png') {
        expect(resource.path.endsWith('.png')).toBe(true);
        const { width, height } = readPngHeader(buffer);
        expect(resource.dimensions).toBeDefined();
        expect(width).toBe(resource.dimensions?.width);
        expect(height).toBe(resource.dimensions?.height);
      } else {
        expect(resource.path.endsWith('.wav')).toBe(true);
        const info = readWavInfo(buffer);
        expect(info.format).toBe(1); // PCM
        expect(info.channels).toBe(1);
        expect(info.sampleRate).toBe(22050);
        expect(info.bitsPerSample).toBe(16);
        const duration = info.dataBytes / (info.sampleRate * info.channels * (info.bitsPerSample / 8));
        expect(duration).toBeCloseTo(resource.durationSeconds ?? -1, 1);
      }
    }
  });

  it('cada recurso tiene miniatura 128x128 existente en public/assets/thumbs', () => {
    for (const resource of RESOURCE_LIBRARY) {
      expect(resource.thumbnailPath.startsWith('assets/thumbs/')).toBe(true);
      expect(resource.thumbnailPath.endsWith('.png')).toBe(true);
      const thumbPath = resolve(PUBLIC_DIR, resource.thumbnailPath);
      expect(existsSync(thumbPath), `falta ${resource.thumbnailPath}`).toBe(true);
      const { width, height } = readPngHeader(readFileSync(thumbPath));
      expect(width).toBe(128);
      expect(height).toBe(128);
    }
  });

  it('los tilesets declaran dimensiones coherentes con sus tiles', () => {
    for (const resource of resourcesByCategory('tileset')) {
      const dimensions = resource.dimensions;
      expect(dimensions).toBeDefined();
      if (!dimensions) continue;
      expect(dimensions.tileWidth).toBeGreaterThan(0);
      expect(dimensions.tileHeight).toBeGreaterThan(0);
      expect(dimensions.width % (dimensions.tileWidth ?? 1)).toBe(0);
      expect(dimensions.height % (dimensions.tileHeight ?? 1)).toBe(0);
    }
  });

  it('los spritesheets declaran frameCount igual a los frames reales', () => {
    for (const resource of resourcesByCategory('spritesheet')) {
      const dimensions = resource.dimensions;
      expect(dimensions).toBeDefined();
      if (!dimensions?.frameWidth || !dimensions.frameHeight) continue;
      expect(dimensions.width % dimensions.frameWidth).toBe(0);
      expect(dimensions.height % dimensions.frameHeight).toBe(0);
      const totalFrames =
        (dimensions.width / dimensions.frameWidth) * (dimensions.height / dimensions.frameHeight);
      expect(totalFrames).toBe(dimensions.frameCount);
    }
  });
});
