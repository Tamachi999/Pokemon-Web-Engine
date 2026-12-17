// Genera los recursos originales de la biblioteca inicial (PNG y WAV propios).
// Uso: npm run assets:generate
// Licencia: MIT. No se usa ningun recurso externo ni oficial de Pokemon.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../../public/assets');

// ---------------------------------------------------------------------------
// PNG (RGBA 8 bits, sin filtros por scanline)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function createCanvas(width, height) {
  return { width, height, data: Buffer.alloc(width * height * 4, 0) };
}

function setPx(canvas, x, y, color) {
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
  const [r, g, b, a = 255] = color;
  const i = (y * canvas.width + x) * 4;
  canvas.data[i] = r;
  canvas.data[i + 1] = g;
  canvas.data[i + 2] = b;
  canvas.data[i + 3] = a;
}

function fillRect(canvas, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) setPx(canvas, xx, yy, color);
  }
}

function hex(value) {
  const v = value.replace('#', '');
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
    255,
  ];
}

function encodePng(canvas) {
  const { width, height, data } = canvas;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profundidad de bits
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtro None
    data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Generador pseudoaleatorio determinista para texturas (semillas fijas).
function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Tileset 16x16, 4 columnas x 2 filas (8 tiles)
// Orden: 0 grass, 1 path, 2 water, 3 tree, 4 wall, 5 flowers, 6 rock, 7 sign
// ---------------------------------------------------------------------------

const TILE = 16;
const TILESET_COLUMNS = 4;
const TILESET_ROWS = 2;

const PALETTE = {
  grass: hex('#4f8f3a'),
  grassDark: hex('#3f7a2e'),
  grassLight: hex('#63a34a'),
  path: hex('#c9a36b'),
  pathDark: hex('#b08a55'),
  pathLight: hex('#d8b782'),
  water: hex('#2f6fb0'),
  waterLight: hex('#4d8fd4'),
  waterDark: hex('#255a94'),
  trunk: hex('#6b4a2a'),
  canopy: hex('#1f5c2e'),
  canopyLight: hex('#2f7a3e'),
  canopyDark: hex('#174724'),
  wall: hex('#9a5f3c'),
  wallMortar: hex('#6f4329'),
  wallLight: hex('#b3724a'),
  flowerRed: hex('#d9484a'),
  flowerYellow: hex('#e8d44d'),
  flowerWhite: hex('#f0f0e8'),
  flowerCenter: hex('#f2b33d'),
  rock: hex('#7d8590'),
  rockLight: hex('#a3abb5'),
  rockDark: hex('#5a626b'),
  signBoard: hex('#a97a4a'),
  signEdge: hex('#7a5230'),
  signLine: hex('#f0dcc0'),
  transparent: hex('#000000').map((v, i) => (i === 3 ? 0 : v)),
};

function drawGrassBase(canvas, ox, oy, seed) {
  fillRect(canvas, ox, oy, TILE, TILE, PALETTE.grass);
  const rand = lcg(seed);
  for (let i = 0; i < 14; i++) {
    const x = ox + Math.floor(rand() * TILE);
    const y = oy + Math.floor(rand() * TILE);
    setPx(canvas, x, y, i % 2 === 0 ? PALETTE.grassDark : PALETTE.grassLight);
  }
}

const tileDrawers = {
  0(canvas, ox, oy) {
    drawGrassBase(canvas, ox, oy, 101);
  },
  1(canvas, ox, oy) {
    fillRect(canvas, ox, oy, TILE, TILE, PALETTE.path);
    const rand = lcg(202);
    for (let i = 0; i < 18; i++) {
      const x = ox + Math.floor(rand() * TILE);
      const y = oy + Math.floor(rand() * TILE);
      setPx(canvas, x, y, i % 2 === 0 ? PALETTE.pathDark : PALETTE.pathLight);
    }
  },
  2(canvas, ox, oy) {
    fillRect(canvas, ox, oy, TILE, TILE, PALETTE.water);
    for (let y = 2; y < TILE; y += 5) {
      const offset = (y % 2 === 0 ? 1 : 4) + (y % 3);
      for (let x = offset; x < TILE - 2; x += 6) {
        setPx(canvas, ox + x, oy + y, PALETTE.waterLight);
        setPx(canvas, ox + x + 1, oy + y, PALETTE.waterLight);
        setPx(canvas, ox + x + 2, oy + y, PALETTE.waterDark);
      }
    }
  },
  3(canvas, ox, oy) {
    drawGrassBase(canvas, ox, oy, 303);
    // tronco
    fillRect(canvas, ox + 6, oy + 10, 4, 6, PALETTE.trunk);
    // copa eliptica
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < TILE; x++) {
        const dx = (x - 7.5) / 7.5;
        const dy = (y - 5.2) / 5.6;
        if (dx * dx + dy * dy <= 1) {
          const light = dx < -0.1 && dy < -0.05;
          const dark = dx > 0.35 || dy > 0.55;
          setPx(
            canvas,
            ox + x,
            oy + y,
            light ? PALETTE.canopyLight : dark ? PALETTE.canopyDark : PALETTE.canopy,
          );
        }
      }
    }
  },
  4(canvas, ox, oy) {
    fillRect(canvas, ox, oy, TILE, TILE, PALETTE.wall);
    fillRect(canvas, ox, oy, TILE, 1, PALETTE.wallLight);
    for (let y = 0; y < TILE; y += 5) {
      fillRect(canvas, ox, oy + y, TILE, 1, PALETTE.wallMortar);
      const shift = (y / 5) % 2 === 0 ? 4 : 12;
      for (let x = shift; x < TILE; x += 8) {
        fillRect(canvas, ox + x, oy + y, 1, 5, PALETTE.wallMortar);
      }
    }
  },
  5(canvas, ox, oy) {
    drawGrassBase(canvas, ox, oy, 505);
    const flowers = [
      [3, 3, PALETTE.flowerRed],
      [10, 2, PALETTE.flowerYellow],
      [5, 10, PALETTE.flowerWhite],
      [11, 11, PALETTE.flowerRed],
    ];
    for (const [fx, fy, petal] of flowers) {
      setPx(canvas, ox + fx, oy + fy, petal);
      setPx(canvas, ox + fx + 1, oy + fy, petal);
      setPx(canvas, ox + fx, oy + fy + 1, petal);
      setPx(canvas, ox + fx + 1, oy + fy + 1, PALETTE.flowerCenter);
    }
  },
  6(canvas, ox, oy) {
    drawGrassBase(canvas, ox, oy, 606);
    fillRect(canvas, ox + 2, oy + 4, 12, 10, PALETTE.rock);
    fillRect(canvas, ox + 3, oy + 3, 10, 2, PALETTE.rock);
    fillRect(canvas, ox + 3, oy + 5, 4, 2, PALETTE.rockLight);
    fillRect(canvas, ox + 9, oy + 11, 4, 3, PALETTE.rockDark);
    fillRect(canvas, ox + 2, oy + 13, 12, 1, PALETTE.rockDark);
    setPx(canvas, ox + 4, oy + 3, PALETTE.rockLight);
    setPx(canvas, ox + 11, oy + 3, PALETTE.rockLight);
  },
  7(canvas, ox, oy) {
    drawGrassBase(canvas, ox, oy, 707);
    fillRect(canvas, ox + 7, oy + 9, 2, 7, PALETTE.trunk);
    fillRect(canvas, ox + 2, oy + 3, 12, 6, PALETTE.signBoard);
    fillRect(canvas, ox + 2, oy + 3, 12, 1, PALETTE.signEdge);
    fillRect(canvas, ox + 2, oy + 8, 12, 1, PALETTE.signEdge);
    fillRect(canvas, ox + 4, oy + 5, 8, 1, PALETTE.signLine);
    fillRect(canvas, ox + 4, oy + 6, 5, 1, PALETTE.signLine);
  },
};

function generateTileset() {
  const canvas = createCanvas(TILE * TILESET_COLUMNS, TILE * TILESET_ROWS);
  for (let index = 0; index < TILESET_COLUMNS * TILESET_ROWS; index++) {
    const ox = (index % TILESET_COLUMNS) * TILE;
    const oy = Math.floor(index / TILESET_COLUMNS) * TILE;
    tileDrawers[index](canvas, ox, oy);
  }
  return canvas;
}

// ---------------------------------------------------------------------------
// Sprite de personaje 16x16: 3 columnas (idle, paso A, paso B) x 4 filas
// Filas: down=0, left=1, right=2, up=3. Indice = fila * 3 + columna.
// ---------------------------------------------------------------------------

const CHAR_SIZE = 16;
const CHAR_COLS = 3;
const CHAR_ROWS = 4;

function drawCharacterFrame(canvas, ox, oy, palette, dir, step) {
  const c = {
    hat: hex(palette.hat),
    hatDark: hex(palette.hatDark),
    hair: hex(palette.hair),
    skin: hex(palette.skin),
    shirt: hex(palette.shirt),
    pants: hex(palette.pants),
    shoes: hex(palette.shoes),
    eye: hex('#1b1f27'),
  };
  // sombrero
  fillRect(canvas, ox + 4, oy + 1, 8, 3, c.hat);
  fillRect(canvas, ox + 3, oy + 4, 10, 1, c.hatDark);
  // cabeza
  fillRect(canvas, ox + 4, oy + 5, 8, 4, dir === 'up' ? c.hair : c.skin);
  if (dir === 'down') {
    fillRect(canvas, ox + 4, oy + 5, 1, 4, c.hair);
    fillRect(canvas, ox + 11, oy + 5, 1, 4, c.hair);
    setPx(canvas, ox + 6, oy + 6, c.eye);
    setPx(canvas, ox + 9, oy + 6, c.eye);
  } else if (dir === 'left') {
    fillRect(canvas, ox + 10, oy + 5, 2, 4, c.hair);
    setPx(canvas, ox + 5, oy + 6, c.eye);
  } else if (dir === 'right') {
    fillRect(canvas, ox + 4, oy + 5, 2, 4, c.hair);
    setPx(canvas, ox + 10, oy + 6, c.eye);
  } else {
    fillRect(canvas, ox + 4, oy + 8, 8, 1, c.hair);
  }
  // torso y brazos
  fillRect(canvas, ox + 4, oy + 9, 8, 5, c.shirt);
  fillRect(canvas, ox + 2, oy + 10, 2, 3, c.shirt);
  fillRect(canvas, ox + 12, oy + 10, 2, 3, c.shirt);
  // piernas
  fillRect(canvas, ox + 5, oy + 13, 2, 2, c.pants);
  fillRect(canvas, ox + 9, oy + 13, 2, 2, c.pants);
  // zapatos segun paso
  const leftLift = step === 2 ? 1 : 0;
  const rightLift = step === 1 ? 1 : 0;
  fillRect(canvas, ox + 5, oy + 15 - leftLift, 2, 1, c.shoes);
  fillRect(canvas, ox + 9, oy + 15 - rightLift, 2, 1, c.shoes);
}

const SPRITES = {
  hero: {
    hat: '#2f6fd6',
    hatDark: '#1f4f9e',
    hair: '#6b4423',
    skin: '#f2c79b',
    shirt: '#d9534f',
    pants: '#2f3b52',
    shoes: '#1c2430',
  },
  villager: {
    hat: '#b84a3a',
    hatDark: '#8a3328',
    hair: '#3a2a1a',
    skin: '#e8b98a',
    shirt: '#3f8f5a',
    pants: '#5a4632',
    shoes: '#2a2018',
  },
};

function generateSpritesheet(palette) {
  const canvas = createCanvas(CHAR_SIZE * CHAR_COLS, CHAR_SIZE * CHAR_ROWS);
  const directions = ['down', 'left', 'right', 'up'];
  directions.forEach((dir, row) => {
    for (let col = 0; col < CHAR_COLS; col++) {
      drawCharacterFrame(canvas, col * CHAR_SIZE, row * CHAR_SIZE, palette, dir, col);
    }
  });
  return canvas;
}

// ---------------------------------------------------------------------------
// Audio WAV mono 16 bits, 22050 Hz
// ---------------------------------------------------------------------------

const SAMPLE_RATE = 22050;

function midiToFreq(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

function squareWave(phase) {
  return Math.sin(2 * Math.PI * phase) >= 0 ? 1 : -1;
}

function triangleWave(phase) {
  const p = phase - Math.floor(phase);
  return 4 * Math.abs(p - 0.5) - 1;
}

function encodeWav(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0, 'ascii');
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write('WAVE', 8, 'ascii');
  data.write('fmt ', 12, 'ascii');
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(SAMPLE_RATE, 24);
  data.writeUInt32LE(SAMPLE_RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36, 'ascii');
  data.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return data;
}

function addNote(buffer, startSec, durationSec, freq, amp, wave, decay = 6) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(durationSec * SAMPLE_RATE);
  for (let i = 0; i < length; i++) {
    const idx = start + i;
    if (idx >= buffer.length) break;
    const t = i / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.008);
    const release = Math.min(1, (durationSec - t) / 0.02);
    const env = attack * release * Math.exp(-t * decay);
    buffer[idx] += wave(freq * t) * amp * env;
  }
}

function generateTownTheme() {
  const bpm = 120;
  const beat = 60 / bpm; // 0.5 s
  const totalBars = 4;
  const totalSec = totalBars * 4 * beat;
  const buffer = new Float32Array(Math.floor(totalSec * SAMPLE_RATE));

  // Melodia en corcheas (32 posiciones). -1 = silencio.
  const melody = [
    76, -1, 79, 76, 84, -1, 79, -1,
    72, -1, 76, 72, 81, -1, 76, -1,
    77, -1, 81, 77, 84, -1, 81, -1,
    79, -1, 83, 79, 86, -1, 83, 79,
  ];
  const eighth = beat / 2;
  melody.forEach((note, i) => {
    if (note < 0) return;
    addNote(buffer, i * eighth, eighth * 0.92, midiToFreq(note), 0.16, squareWave, 5);
  });

  // Bajo: raiz y quinta por compas (C, Am, F, G)
  const chords = [
    [48, 55],
    [45, 52],
    [41, 48],
    [43, 50],
  ];
  chords.forEach(([root, fifth], bar) => {
    const barStart = bar * 4 * beat;
    const pattern = [root, root, fifth, root];
    pattern.forEach((note, b) => {
      addNote(buffer, barStart + b * beat, beat * 0.95, midiToFreq(note - 12), 0.2, triangleWave, 3);
    });
  });

  // Normalizar suavemente para evitar saturacion.
  let peak = 0;
  for (const s of buffer) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0.85 ? 0.85 / peak : 1;
  for (let i = 0; i < buffer.length; i++) buffer[i] *= gain;
  return encodeWav(buffer);
}

function generateSfxInteract() {
  const buffer = new Float32Array(Math.floor(0.2 * SAMPLE_RATE));
  addNote(buffer, 0, 0.07, 880, 0.28, squareWave, 10);
  addNote(buffer, 0.08, 0.1, 1174.66, 0.28, squareWave, 9);
  return encodeWav(buffer);
}

function generateSfxSave() {
  const buffer = new Float32Array(Math.floor(0.34 * SAMPLE_RATE));
  [659.25, 783.99, 1046.5].forEach((freq, i) => {
    addNote(buffer, i * 0.09, 0.13, freq, 0.25, triangleWave, 8);
  });
  return encodeWav(buffer);
}

// ---------------------------------------------------------------------------
// Miniaturas ligeras 128x128 para la cuadricula de la biblioteca.
// Se generan aparte para que el navegador no cargue los recursos completos.
// ---------------------------------------------------------------------------

const THUMB_SIZE = 128;
const THUMB_BG = hex('#0e1621');

function createImageThumbnail(source) {
  const thumb = createCanvas(THUMB_SIZE, THUMB_SIZE);
  fillRect(thumb, 0, 0, THUMB_SIZE, THUMB_SIZE, THUMB_BG);
  // Escala entera mas grande que quepa: mantiene el pixel art nitido.
  const scale = Math.max(1, Math.floor(Math.min(THUMB_SIZE / source.width, THUMB_SIZE / source.height)));
  const ox = Math.floor((THUMB_SIZE - source.width * scale) / 2);
  const oy = Math.floor((THUMB_SIZE - source.height * scale) / 2);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const i = (y * source.width + x) * 4;
      if (source.data[i + 3] < 128) continue;
      fillRect(thumb, ox + x * scale, oy + y * scale, scale, scale, [
        source.data[i],
        source.data[i + 1],
        source.data[i + 2],
        255,
      ]);
    }
  }
  return thumb;
}

function createWaveThumbnail(seed, accentHex) {
  const thumb = createCanvas(THUMB_SIZE, THUMB_SIZE);
  fillRect(thumb, 0, 0, THUMB_SIZE, THUMB_SIZE, THUMB_BG);
  const rand = lcg(seed);
  const accent = hex(accentHex);
  const accentDim = [Math.floor(accent[0] * 0.55), Math.floor(accent[1] * 0.55), Math.floor(accent[2] * 0.55), 255];
  const bars = 15;
  const barWidth = 5;
  const gap = 3;
  const startX = Math.floor((THUMB_SIZE - (bars * barWidth + (bars - 1) * gap)) / 2);
  for (let i = 0; i < bars; i++) {
    const envelope = Math.sin(((i + 0.5) / bars) * Math.PI);
    const height = Math.max(8, Math.round((18 + rand() * 64) * (0.45 + 0.55 * envelope)));
    const x = startX + i * (barWidth + gap);
    const y = Math.floor((THUMB_SIZE - height) / 2);
    fillRect(thumb, x, y, barWidth, height, i % 2 === 0 ? accent : accentDim);
  }
  return thumb;
}

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------

const tilesetCanvas = generateTileset();
const heroCanvas = generateSpritesheet(SPRITES.hero);
const villagerCanvas = generateSpritesheet(SPRITES.villager);

const outputs = [
  ['tileset-overworld.png', encodePng(tilesetCanvas)],
  ['spritesheet-hero.png', encodePng(heroCanvas)],
  ['spritesheet-villager.png', encodePng(villagerCanvas)],
  ['audio-town-theme.wav', generateTownTheme()],
  ['audio-interact.wav', generateSfxInteract()],
  ['audio-save.wav', generateSfxSave()],
];

const thumbnails = [
  ['tileset-overworld.png', createImageThumbnail(tilesetCanvas)],
  ['spritesheet-hero.png', createImageThumbnail(heroCanvas)],
  ['spritesheet-villager.png', createImageThumbnail(villagerCanvas)],
  ['audio-town-theme.png', createWaveThumbnail(11, '#4c8dff')],
  ['audio-interact.png', createWaveThumbnail(22, '#65d38a')],
  ['audio-save.png', createWaveThumbnail(33, '#ffb347')],
];

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, content] of outputs) {
  const target = join(OUT_DIR, name);
  writeFileSync(target, content);
  console.log(`generado ${name} (${content.length} bytes)`);
}

const THUMB_DIR = join(OUT_DIR, 'thumbs');
mkdirSync(THUMB_DIR, { recursive: true });
for (const [name, canvas] of thumbnails) {
  const content = encodePng(canvas);
  writeFileSync(join(THUMB_DIR, name), content);
  console.log(`generado thumbs/${name} (${content.length} bytes)`);
}
