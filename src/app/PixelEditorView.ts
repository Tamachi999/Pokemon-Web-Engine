// Vista del editor de pixel art (Fase 4). Solo DOM y Canvas 2D: dibuja un
// buffer RGBA con operaciones puras (src/editor/pixelOps.ts), codifica PNG con
// src/editor/pngCodec.ts y guarda el resultado en la biblioteca (como recurso
// importado nuevo o actualizando uno importado existente).

import type { ResourceCategory } from '../assets/library';
import { encodePixelBufferPng } from '../editor/pngCodec';
import {
  DEFAULT_PALETTE,
  MAX_BRUSH_SIZE,
  MAX_EDITOR_SIDE,
  TRANSPARENT,
  colorToCss,
  colorToHex,
  countOpaquePixels,
  createPixelBuffer,
  drawBrushLine,
  drawBrushPoint,
  drawRect,
  extractPalette,
  floodFill,
  getPixel,
  parseHexColor,
  type MirrorOptions,
  type PixelBuffer,
  type Rgba,
} from '../editor/pixelOps';
import { categoryLabel } from '../library/catalog';
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH, slugifyResourceName } from '../library/importResource';
import type { LibraryService } from '../library/libraryService';
import type { LibraryItem } from '../library/model';
import { createImageThumbnailDataUrl } from './thumbnails';

export type PixelTool = 'pencil' | 'eraser' | 'fill' | 'eyedropper' | 'line' | 'rect' | 'pan';
export type PixelLogTone = 'info' | 'ok' | 'error';

type NewPreset = 'tileset' | 'spritesheet';
type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

const PRESETS: Readonly<
  Record<
    NewPreset,
    {
      readonly width: number;
      readonly height: number;
      readonly category: ResourceCategory;
      readonly label: string;
      readonly defaultName: string;
    }
  >
> = {
  tileset: {
    width: 64,
    height: 32,
    category: 'tileset',
    label: 'Nuevo tileset (64×32)',
    defaultName: 'Tileset sin título',
  },
  spritesheet: {
    width: 48,
    height: 64,
    category: 'spritesheet',
    label: 'Nuevo spritesheet (48×64)',
    defaultName: 'Spritesheet sin título',
  },
};

const TOOLS: readonly { readonly id: PixelTool; readonly label: string; readonly hint: string }[] = [
  {
    id: 'pencil',
    label: 'Lápiz',
    hint: 'Toca o arrastra para pintar con el color elegido. El tamaño del pincel pinta un cuadrado.',
  },
  {
    id: 'eraser',
    label: 'Borrador',
    hint: 'Toca o arrastra para dejar las casillas transparentes.',
  },
  {
    id: 'fill',
    label: 'Relleno',
    hint: 'Toca una zona delimitada del mismo color para rellenarla con el color elegido.',
  },
  {
    id: 'eyedropper',
    label: 'Cuentagotas',
    hint: 'Toca un píxel para copiar su color (y volver al lápiz).',
  },
  {
    id: 'line',
    label: 'Línea',
    hint: 'Arrastra desde el inicio hasta el final para trazar una línea recta.',
  },
  {
    id: 'rect',
    label: 'Rectángulo',
    hint: 'Arrastra para dibujar el contorno de un rectángulo.',
  },
  {
    id: 'pan',
    label: 'Mover',
    hint: 'Arrastra para desplazar el lienzo cuando esté ampliado. No modifica el dibujo.',
  },
];

const TOOL_HINTS: Readonly<Record<PixelTool, string>> = {
  pencil: TOOLS[0]?.hint ?? '',
  eraser: TOOLS[1]?.hint ?? '',
  fill: TOOLS[2]?.hint ?? '',
  eyedropper: TOOLS[3]?.hint ?? '',
  line: TOOLS[4]?.hint ?? '',
  rect: TOOLS[5]?.hint ?? '',
  pan: TOOLS[6]?.hint ?? '',
};

const HISTORY_LIMIT = 50;
const MIN_ZOOM = 1;
const MAX_ZOOM = 24;
const MAX_CANVAS_DEVICE_SIDE = 1536;

export interface PixelSaveDraft {
  /** ID del recurso existente que se actualiza (importado o incluido), o null si es nuevo. */
  readonly editingId: string | null;
  readonly category: ResourceCategory;
  readonly width: number;
  readonly height: number;
}

export interface PixelEditorContext {
  readonly width: number;
  readonly height: number;
  readonly tool: PixelTool;
  readonly toolLabel: string;
  readonly colorHex: string;
  readonly brushSize: number;
  readonly grid: boolean;
  readonly mirrorX: boolean;
  readonly mirrorY: boolean;
  readonly zoom: number;
  readonly dirty: boolean;
  readonly sourceName: string;
  readonly editingId: string | null;
  readonly editingImported: boolean;
  readonly editingBuiltin: boolean;
  readonly paletteCount: number;
  readonly opaquePixels: number;
}

export interface PixelEditorViewOptions {
  readonly getService: () => LibraryService | null;
  /** Aviso tras guardar (nuevo recurso o actualizacion de uno importado). */
  readonly onSaved?: (item: LibraryItem, isNew: boolean) => void;
  /** Mensajes informativos o de error para el registro del shell. */
  readonly onLog?: (message: string, tone: PixelLogTone) => void;
  /** Cambios de herramienta, estado, lienzo o guardado para refrescar paneles. */
  readonly onStateChange?: () => void;
  /**
   * Comprueba si se puede guardar el borrador (p. ej. si el recurso está en uso
   * en el proyecto y el nuevo tamaño/categoría dejaría de ser compatible).
   * Devuelve el motivo del bloqueo o null.
   */
  readonly validateSave?: (draft: PixelSaveDraft) => string | null;
}

interface LoadedImage {
  readonly width: number;
  readonly height: number;
  /** null si la imagen supera el limite del editor o no se pudo leer. */
  readonly data: Uint8ClampedArray | null;
}

interface StrokeState {
  readonly pointerId: number;
  readonly tool: 'pencil' | 'eraser' | 'line' | 'rect';
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  /** Copia de los pixeles antes del trazo (para deshacer). */
  readonly snapshot: Uint8Array;
  historyPushed: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { class?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.class) node.className = options.class;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) node.setAttribute(name, value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

function textInput(attrs: Record<string, string>, value = ''): HTMLInputElement {
  const input = el('input', { class: 'lib-input', attrs: { type: 'text', autocomplete: 'off', ...attrs } });
  input.value = value;
  return input;
}

function selectInput(options: readonly { value: string; label: string }[], value: string): HTMLSelectElement {
  const select = el('select', { class: 'lib-input' });
  for (const option of options) {
    select.append(el('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.value = value;
  return select;
}

function field(labelText: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  const label = el('label', { class: 'lib-field' }, el('span', { class: 'lib-field-label', text: labelText }), control);
  if (hint) label.append(el('span', { class: 'lib-field-hint', text: hint }));
  return label;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function defaultZoomFor(width: number, height: number): number {
  return clamp(Math.floor(320 / Math.max(width, height)), MIN_ZOOM, 16);
}

function maxZoomFor(width: number, height: number): number {
  return clamp(Math.floor(MAX_CANVAS_DEVICE_SIDE / Math.max(width, height)), MIN_ZOOM, MAX_ZOOM);
}

function loadImageRgba(url: string): Promise<LoadedImage | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        if (width <= 0 || height <= 0) {
          resolve(null);
          return;
        }
        if (width > MAX_EDITOR_SIDE || height > MAX_EDITOR_SIDE) {
          resolve({ width, height, data: null });
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
          resolve(null);
          return;
        }
        context.imageSmoothingEnabled = false;
        context.drawImage(image, 0, 0);
        resolve({ width, height, data: context.getImageData(0, 0, width, height).data });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export class PixelEditorView {
  private buffer: PixelBuffer | null = null;
  private zoom = 8;
  private tool: PixelTool = 'pencil';
  private color: Rgba = parseHexColor('#4c8dff') ?? { r: 76, g: 141, b: 255, a: 255 };
  private brushSize = 1;
  private grid = true;
  private mirrorX = false;
  private mirrorY = false;
  private palette: Rgba[] = [];
  private undoStack: Uint8Array[] = [];
  private redoStack: Uint8Array[] = [];

  private editingId: string | null = null;
  private editingImported = false;
  private editingBuiltin = false;
  private sourceValue = '';
  private sourceName = '';
  private savedData: Uint8Array | null = null;
  private dirty = false;
  private saving = false;
  private loadToken = 0;
  private stroke: StrokeState | null = null;
  private pan: { readonly pointerId: number; lastX: number; lastY: number } | null = null;

  private canvasScroll!: HTMLDivElement;
  private sourceCanvas: HTMLCanvasElement | null = null;
  private checkerCanvas: HTMLCanvasElement | null = null;

  // Elementos del DOM
  private sourceSelect!: HTMLSelectElement;
  private dirtyEl!: HTMLSpanElement;
  private canvas!: HTMLCanvasElement;
  private toolHintEl!: HTMLParagraphElement;
  private readonly toolButtons = new Map<PixelTool, HTMLButtonElement>();
  private brushSelect!: HTMLSelectElement;
  private zoomLabel!: HTMLSpanElement;
  private zoomOutBtn!: HTMLButtonElement;
  private zoomInBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private gridBtn!: HTMLButtonElement;
  private mirrorXBtn!: HTMLButtonElement;
  private mirrorYBtn!: HTMLButtonElement;
  private colorInput!: HTMLInputElement;
  private paletteEl!: HTMLDivElement;
  private nameInput!: HTMLInputElement;
  private categorySelect!: HTMLSelectElement;
  private tagsInput!: HTMLInputElement;
  private descriptionInput!: HTMLTextAreaElement;
  private modeHintEl!: HTMLParagraphElement;
  private saveBtn!: HTMLButtonElement;
  private statusEl!: HTMLParagraphElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: PixelEditorViewOptions,
  ) {}

  init(): void {
    this.root.replaceChildren();
    this.buildUi();
    this.openPreset('tileset', false);
  }

  /** La vista pasa a estar visible: refresca la lista de recursos disponibles. */
  onShow(): void {
    this.refreshSourceOptions();
  }

  /** Abre un recurso PNG de la biblioteca (incluido como copia o importado para editar). */
  async openLibraryItem(id: string): Promise<void> {
    const item = this.options.getService()?.findItem(id);
    if (!item) {
      this.setStatus('El recurso ya no está en la biblioteca.', 'error');
      this.syncSourceSelect();
      return;
    }
    await this.loadLibraryItem(item);
  }

  getContext(): PixelEditorContext | null {
    const buffer = this.buffer;
    if (!buffer) return null;
    const toolDef = TOOLS.find((candidate) => candidate.id === this.tool) ?? TOOLS[0];
    return {
      width: buffer.width,
      height: buffer.height,
      tool: this.tool,
      toolLabel: toolDef?.label ?? this.tool,
      colorHex: colorToHex(this.color),
      brushSize: this.brushSize,
      grid: this.grid,
      mirrorX: this.mirrorX,
      mirrorY: this.mirrorY,
      zoom: this.zoom,
      dirty: this.dirty,
      sourceName: this.sourceName,
      editingId: this.editingId,
      editingImported: this.editingImported,
      editingBuiltin: this.editingBuiltin,
      paletteCount: this.palette.length,
      opaquePixels: countOpaquePixels(buffer),
    };
  }

  // -------------------------------------------------------------------------
  // Construccion de la interfaz
  // -------------------------------------------------------------------------

  private buildUi(): void {
    this.sourceSelect = selectInput([], 'new:tileset');
    this.sourceSelect.classList.add('px-source-select');
    this.sourceSelect.setAttribute('aria-label', 'Lienzo o recurso PNG');
    const openButton = el('button', {
      class: 'btn btn-small',
      text: 'Abrir',
      attrs: { type: 'button' },
    });
    openButton.addEventListener('click', () => {
      void this.openSelectedSource();
    });
    this.dirtyEl = el('span', { class: 'px-dirty', text: 'Sin cambios' });

    const sourcePanel = el(
      'section',
      { class: 'ed-panel px-source-panel' },
      el(
        'div',
        { class: 'px-source-row' },
        el(
          'label',
          { class: 'px-source-field' },
          el('span', { class: 'ed-label', text: 'Lienzo' }),
          this.sourceSelect,
        ),
        openButton,
        this.dirtyEl,
      ),
      el('p', {
        class: 'ed-hint',
        text: 'Elige un lienzo nuevo (tileset 64×32 o spritesheet 48×64) o un PNG de la biblioteca. Los recursos incluidos se abren como copia; los importados se editan directamente.',
      }),
    );

    const canvasPanel = this.buildCanvasPanel();
    const sidePanel = this.buildSidePanel();
    this.root.append(
      el(
        'div',
        { class: 'px-root' },
        sourcePanel,
        el('div', { class: 'px-workspace' }, canvasPanel, sidePanel),
      ),
    );
  }

  private buildCanvasPanel(): HTMLElement {
    const toolsRow = el('div', {
      class: 'chip-row px-tools',
      attrs: { role: 'toolbar', 'aria-label': 'Herramientas de dibujo' },
    });
    for (const tool of TOOLS) {
      const button = el('button', {
        class: 'chip ed-tool px-tool',
        text: tool.label,
        attrs: { type: 'button', 'data-tool': tool.id, 'aria-pressed': 'false', title: tool.hint },
      });
      button.addEventListener('click', () => this.setTool(tool.id));
      this.toolButtons.set(tool.id, button);
      toolsRow.append(button);
    }

    this.brushSelect = selectInput(
      Array.from({ length: MAX_BRUSH_SIZE }, (_, index) => ({
        value: String(index + 1),
        label: `${index + 1} px`,
      })),
      '1',
    );
    this.brushSelect.classList.add('px-brush-select');
    this.brushSelect.setAttribute('aria-label', 'Tamaño del pincel');
    this.brushSelect.addEventListener('change', () => {
      this.brushSize = clamp(Number.parseInt(this.brushSelect.value, 10) || 1, 1, MAX_BRUSH_SIZE);
      this.renderControls();
      this.emitState();
    });

    this.zoomOutBtn = el('button', {
      class: 'btn btn-small',
      text: '−',
      attrs: { type: 'button', 'aria-label': 'Alejar' },
    });
    this.zoomOutBtn.addEventListener('click', () => this.setZoom(this.zoom - 1));
    this.zoomInBtn = el('button', {
      class: 'btn btn-small',
      text: '＋',
      attrs: { type: 'button', 'aria-label': 'Acercar' },
    });
    this.zoomInBtn.addEventListener('click', () => this.setZoom(this.zoom + 1));
    this.zoomLabel = el('span', { class: 'ed-zoom-label px-zoom-label' });

    this.gridBtn = el('button', {
      class: 'chip ed-toggle',
      text: 'Cuadrícula',
      attrs: { type: 'button', 'aria-pressed': 'true' },
    });
    this.gridBtn.addEventListener('click', () => {
      this.grid = !this.grid;
      this.drawCanvas();
      this.renderControls();
      this.emitState();
    });
    this.mirrorXBtn = el('button', {
      class: 'chip ed-toggle',
      text: 'Simetría ↔',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.mirrorXBtn.addEventListener('click', () => this.toggleMirror('x'));
    this.mirrorYBtn = el('button', {
      class: 'chip ed-toggle',
      text: 'Simetría ↕',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.mirrorYBtn.addEventListener('click', () => this.toggleMirror('y'));

    this.undoBtn = el('button', {
      class: 'btn btn-small',
      text: '↶ Deshacer',
      attrs: { type: 'button' },
    });
    this.undoBtn.addEventListener('click', () => this.undo());
    this.redoBtn = el('button', {
      class: 'btn btn-small',
      text: '↷ Rehacer',
      attrs: { type: 'button' },
    });
    this.redoBtn.addEventListener('click', () => this.redo());

    this.canvas = el('canvas', {
      class: 'px-canvas',
      attrs: { 'data-role': 'px-canvas', 'aria-label': 'Lienzo de pixel art' },
    });
    this.canvas.addEventListener('pointerdown', (event) => this.handlePointerDown(event));
    this.canvas.addEventListener('pointermove', (event) => this.handlePointerMove(event));
    this.canvas.addEventListener('pointerup', (event) => this.handlePointerUp(event));
    this.canvas.addEventListener('pointercancel', (event) => this.handlePointerCancel(event));
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.toolHintEl = el('p', { class: 'ed-hint px-tool-hint' });

    return el(
      'section',
      { class: 'ed-panel px-canvas-panel' },
      toolsRow,
      el(
        'div',
        { class: 'px-options' },
        el(
          'label',
          { class: 'px-option-field' },
          el('span', { class: 'ed-label', text: 'Pincel' }),
          this.brushSelect,
        ),
        el(
          'div',
          { class: 'px-zoom' },
          el('span', { class: 'ed-label', text: 'Zoom' }),
          this.zoomOutBtn,
          this.zoomLabel,
          this.zoomInBtn,
        ),
        this.gridBtn,
        this.mirrorXBtn,
        this.mirrorYBtn,
        el('div', { class: 'px-history' }, this.undoBtn, this.redoBtn),
      ),
      (this.canvasScroll = el('div', { class: 'px-canvas-scroll' }, this.canvas)),
      this.toolHintEl,
    );
  }

  private buildSidePanel(): HTMLElement {
    this.colorInput = el('input', {
      class: 'px-color-input',
      attrs: { type: 'color', value: colorToHex(this.color), 'aria-label': 'Color de dibujo' },
    });
    this.colorInput.addEventListener('input', () => {
      const parsed = parseHexColor(this.colorInput.value);
      if (!parsed) return;
      this.color = parsed;
      this.renderControls();
      this.emitState();
    });
    this.paletteEl = el('div', {
      class: 'px-palette',
      attrs: { role: 'group', 'aria-label': 'Paleta de colores' },
    });

    this.nameInput = textInput(
      {
        maxlength: String(MAX_NAME_LENGTH),
        placeholder: 'Nombre del recurso',
        'aria-label': 'Nombre del recurso',
      },
    );
    this.categorySelect = selectInput(
      [
        { value: 'spritesheet', label: categoryLabel('spritesheet') },
        { value: 'tileset', label: categoryLabel('tileset') },
      ],
      'tileset',
    );
    this.tagsInput = textInput(
      { placeholder: 'ej.: personaje, héroe, 16x16', 'aria-label': 'Etiquetas' },
    );
    this.descriptionInput = el('textarea', {
      class: 'lib-input lib-textarea',
      attrs: {
        rows: '2',
        maxlength: String(MAX_DESCRIPTION_LENGTH),
        placeholder: 'Descripción breve (opcional)',
        'aria-label': 'Descripción',
      },
    });

    this.modeHintEl = el('p', { class: 'ed-hint' });
    this.saveBtn = el('button', {
      class: 'btn btn-primary px-save',
      text: 'Guardar en biblioteca',
      attrs: { type: 'button' },
    });
    this.saveBtn.addEventListener('click', () => {
      void this.save();
    });
    this.statusEl = el('p', {
      class: 'lib-status px-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'px-status', hidden: '' },
    });

    return el(
      'aside',
      { class: 'ed-panel px-side' },
      el(
        'div',
        { class: 'px-color-row' },
        el(
          'label',
          { class: 'px-color-field' },
          el('span', { class: 'ed-label', text: 'Color' }),
          this.colorInput,
        ),
        this.paletteEl,
      ),
      el('hr', { class: 'ed-sep' }),
      el(
        'div',
        { class: 'lib-form px-form' },
        field(
          'Nombre',
          this.nameInput,
          'Los tilesets de 64×32 y spritesheets de 48×64 se pueden aplicar al proyecto desde la Biblioteca.',
        ),
        field('Categoría', this.categorySelect),
        field('Etiquetas', this.tagsInput, 'Separadas por comas (máximo 8).'),
        field('Descripción', this.descriptionInput),
        this.modeHintEl,
        this.saveBtn,
        this.statusEl,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Apertura de lienzos
  // -------------------------------------------------------------------------

  private confirmDiscardChanges(): boolean {
    if (!this.dirty) return true;
    return window.confirm('Hay cambios sin guardar en el lienzo. ¿Descartarlos?');
  }

  private openPreset(kind: NewPreset, confirmDirty: boolean): void {
    if (confirmDirty && !this.confirmDiscardChanges()) {
      this.syncSourceSelect();
      return;
    }
    this.loadToken++;
    const preset = PRESETS[kind];
    const buffer = createPixelBuffer(preset.width, preset.height);
    this.buffer = buffer;
    this.zoom = defaultZoomFor(preset.width, preset.height);
    this.undoStack = [];
    this.redoStack = [];
    this.stroke = null;
    this.pan = null;
    this.savedData = buffer.data.slice();
    this.dirty = false;
    this.editingId = null;
    this.editingImported = false;
    this.editingBuiltin = false;
    this.sourceValue = `new:${kind}`;
    this.sourceName = preset.label;
    this.nameInput.value = preset.defaultName;
    this.categorySelect.value = preset.category;
    this.tagsInput.value = '';
    this.descriptionInput.value = '';
    this.setStatus('', null);
    this.palette = this.buildPalette(buffer);
    this.renderPalette();
    this.updateModeUi();
    this.refreshSourceOptions(this.sourceValue);
    this.renderAll();
    this.emitState();
    if (confirmDirty) this.options.onLog?.(`Lienzo nuevo: ${preset.label}.`, 'info');
  }

  private async openSelectedSource(): Promise<void> {
    const value = this.sourceSelect.value;
    if (value.startsWith('new:')) {
      const kind = value.slice('new:'.length);
      if (kind === 'tileset' || kind === 'spritesheet') this.openPreset(kind, true);
      return;
    }
    if (value.startsWith('item:')) {
      const id = value.slice('item:'.length);
      const item = this.options.getService()?.findItem(id);
      if (!item) {
        this.setStatus('El recurso ya no está en la biblioteca.', 'error');
        this.syncSourceSelect();
        return;
      }
      await this.loadLibraryItem(item);
    }
  }

  private async loadLibraryItem(item: LibraryItem): Promise<void> {
    if (item.format !== 'png') {
      this.setStatus('Solo se pueden editar recursos PNG en el editor de pixel art.', 'error');
      this.syncSourceSelect();
      return;
    }
    if (
      item.dimensions &&
      (item.dimensions.width > MAX_EDITOR_SIDE || item.dimensions.height > MAX_EDITOR_SIDE)
    ) {
      this.setStatus(
        `La imagen mide ${item.dimensions.width}×${item.dimensions.height} px y supera el máximo del editor (${MAX_EDITOR_SIDE}×${MAX_EDITOR_SIDE} px).`,
        'error',
      );
      this.syncSourceSelect();
      return;
    }
    if (!this.confirmDiscardChanges()) {
      this.syncSourceSelect();
      return;
    }

    const token = ++this.loadToken;
    const loaded = await loadImageRgba(item.previewUrl);
    if (token !== this.loadToken) return;
    if (!loaded) {
      this.setStatus(`No se pudo cargar la imagen de «${item.name}».`, 'error');
      this.syncSourceSelect();
      return;
    }
    if (
      loaded.width > MAX_EDITOR_SIDE ||
      loaded.height > MAX_EDITOR_SIDE ||
      loaded.data === null
    ) {
      this.setStatus(
        loaded.width > MAX_EDITOR_SIDE || loaded.height > MAX_EDITOR_SIDE
          ? `La imagen mide ${loaded.width}×${loaded.height} px y supera el máximo del editor (${MAX_EDITOR_SIDE}×${MAX_EDITOR_SIDE} px).`
          : `No se pudo leer la imagen de «${item.name}».`,
        'error',
      );
      this.syncSourceSelect();
      return;
    }

    const data = new Uint8Array(loaded.data.length);
    data.set(loaded.data);
    const buffer: PixelBuffer = { width: loaded.width, height: loaded.height, data };
    this.buffer = buffer;
    this.zoom = defaultZoomFor(buffer.width, buffer.height);
    this.undoStack = [];
    this.redoStack = [];
    this.stroke = null;
    this.pan = null;
    this.savedData = buffer.data.slice();
    this.dirty = false;
    this.sourceValue = `item:${item.id}`;

    // Cualquier PNG de la biblioteca se edita en su mismo recurso: los importados
    // actualizan su registro y los incluidos guardan una version modificada con su ID.
    this.editingId = item.id;
    this.editingImported = item.origin === 'imported';
    this.editingBuiltin = item.origin === 'builtin';
    this.sourceName = item.name;
    this.nameInput.value = item.name;
    this.categorySelect.value = item.category;
    this.tagsInput.value = item.tags.join(', ');
    this.descriptionInput.value = item.description;

    this.setStatus('', null);
    this.palette = this.buildPalette(buffer);
    this.renderPalette();
    this.updateModeUi();
    this.refreshSourceOptions(this.sourceValue);
    this.renderAll();
    this.emitState();
    this.options.onLog?.(
      item.origin === 'imported'
        ? `Editando recurso importado «${item.name}».`
        : item.modified
          ? `Editando versión modificada de «${item.name}».`
          : `Editando recurso incluido «${item.name}»: al guardar se sustituye por tu versión en la biblioteca.`,
      'info',
    );
  }

  private refreshSourceOptions(selectedValue?: string): void {
    const service = this.options.getService();
    const items = service?.items.filter((item) => item.format === 'png') ?? [];
    const definitions: { readonly value: string; readonly label: string }[] = [
      { value: 'new:tileset', label: PRESETS.tileset.label },
      { value: 'new:spritesheet', label: PRESETS.spritesheet.label },
      ...items.map((item) => ({
        value: `item:${item.id}`,
        label: `${item.name} · ${
          item.origin === 'imported' ? 'importado' : item.modified ? 'incluido · modificado' : 'incluido'
        }${item.dimensions ? ` (${item.dimensions.width}×${item.dimensions.height})` : ''}`,
      })),
    ];
    this.sourceSelect.replaceChildren(
      ...definitions.map((definition) =>
        el('option', { text: definition.label, attrs: { value: definition.value } }),
      ),
    );
    const target =
      selectedValue && definitions.some((definition) => definition.value === selectedValue)
        ? selectedValue
        : this.sourceValue;
    if (target && definitions.some((definition) => definition.value === target)) {
      this.sourceSelect.value = target;
    }
  }

  private syncSourceSelect(): void {
    if (
      this.sourceValue &&
      Array.from(this.sourceSelect.options).some((option) => option.value === this.sourceValue)
    ) {
      this.sourceSelect.value = this.sourceValue;
    }
  }

  private buildPalette(buffer: PixelBuffer): Rgba[] {
    const result: Rgba[] = [];
    const seen = new Set<string>();
    const add = (color: Rgba): void => {
      const key = colorToCss(color);
      if (seen.has(key)) return;
      seen.add(key);
      result.push(color);
    };
    for (const hex of DEFAULT_PALETTE) {
      const color = parseHexColor(hex);
      if (color) add(color);
    }
    for (const color of extractPalette(buffer, 24)) add(color);
    add(this.color);
    return result;
  }

  private renderPalette(): void {
    this.paletteEl.replaceChildren(
      ...this.palette.map((color) => {
        const button = el('button', {
          class: 'px-swatch',
          attrs: {
            type: 'button',
            'data-color': colorToCss(color),
            title: colorToHex(color),
            'aria-label': `Color ${colorToHex(color)}`,
          },
        });
        button.style.backgroundColor = colorToCss(color);
        button.addEventListener('click', () => {
          this.color = color;
          this.renderControls();
          this.emitState();
        });
        return button;
      }),
    );
  }

  private updateModeUi(): void {
    if (this.editingImported) {
      this.modeHintEl.textContent =
        'Editando un recurso importado: al guardar se actualiza en la biblioteca conservando su ID.';
      this.saveBtn.textContent = 'Guardar cambios';
    } else if (this.editingBuiltin) {
      this.modeHintEl.textContent =
        'Editando un recurso incluido: al guardar se guarda tu versión modificada en la biblioteca (puedes restaurar el original desde su detalle).';
      this.saveBtn.textContent = 'Guardar cambios';
    } else {
      this.modeHintEl.textContent =
        'Lienzo nuevo: al guardar se crea un recurso PNG importado en la biblioteca.';
      this.saveBtn.textContent = 'Guardar en biblioteca';
    }
  }

  // -------------------------------------------------------------------------
  // Render y controles
  // -------------------------------------------------------------------------

  private renderAll(): void {
    this.drawCanvas();
    this.renderControls();
  }

  private renderControls(): void {
    const buffer = this.buffer;
    this.canvas.dataset.tool = this.tool;
    if (this.dirty) {
      this.dirtyEl.textContent = 'Cambios sin guardar';
      this.dirtyEl.classList.add('is-dirty');
    } else {
      this.dirtyEl.textContent =
        this.editingImported || this.editingBuiltin ? 'Guardado en biblioteca' : 'Borrador sin guardar';
      this.dirtyEl.classList.remove('is-dirty');
    }

    for (const [id, button] of this.toolButtons) {
      const active = id === this.tool;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const symmetryNote =
      this.mirrorX || this.mirrorY
        ? ` Simetría activa: ${[this.mirrorX ? 'horizontal ↔' : '', this.mirrorY ? 'vertical ↕' : '']
            .filter((part) => part.length > 0)
            .join(' y ')}.`
        : '';
    this.toolHintEl.textContent = `${TOOL_HINTS[this.tool]}${symmetryNote}`;

    this.brushSelect.value = String(this.brushSize);
    this.zoomLabel.textContent = `${this.zoom}×`;
    const minZoom = MIN_ZOOM;
    const maxZoom = buffer ? maxZoomFor(buffer.width, buffer.height) : MIN_ZOOM;
    this.zoomOutBtn.disabled = !buffer || this.zoom <= minZoom;
    this.zoomInBtn.disabled = !buffer || this.zoom >= maxZoom;

    this.undoBtn.disabled = this.undoStack.length === 0;
    this.redoBtn.disabled = this.redoStack.length === 0;

    this.gridBtn.classList.toggle('is-active', this.grid);
    this.gridBtn.setAttribute('aria-pressed', String(this.grid));
    this.mirrorXBtn.classList.toggle('is-active', this.mirrorX);
    this.mirrorXBtn.setAttribute('aria-pressed', String(this.mirrorX));
    this.mirrorYBtn.classList.toggle('is-active', this.mirrorY);
    this.mirrorYBtn.setAttribute('aria-pressed', String(this.mirrorY));

    this.colorInput.value = colorToHex(this.color);
    const currentCss = colorToCss(this.color);
    for (const swatch of this.paletteEl.querySelectorAll<HTMLButtonElement>('.px-swatch')) {
      const active = swatch.dataset.color === currentCss;
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    }
  }

  private drawCanvas(): void {
    const buffer = this.buffer;
    const canvas = this.canvas;
    if (!buffer) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const pixelWidth = buffer.width * this.zoom;
    const pixelHeight = buffer.height * this.zoom;
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;

    // Fondo de tablero para distinguir las casillas transparentes.
    context.fillStyle = this.checkerPattern(context);
    context.fillRect(0, 0, pixelWidth, pixelHeight);

    if (!this.sourceCanvas) this.sourceCanvas = document.createElement('canvas');
    if (this.sourceCanvas.width !== buffer.width || this.sourceCanvas.height !== buffer.height) {
      this.sourceCanvas.width = buffer.width;
      this.sourceCanvas.height = buffer.height;
    }
    const sourceContext = this.sourceCanvas.getContext('2d');
    if (sourceContext) {
      const clamped = new Uint8ClampedArray(buffer.width * buffer.height * 4);
      clamped.set(buffer.data);
      sourceContext.putImageData(new ImageData(clamped, buffer.width, buffer.height), 0, 0);
      context.drawImage(this.sourceCanvas, 0, 0, pixelWidth, pixelHeight);
    }

    if (this.grid && this.zoom >= 4) {
      context.strokeStyle = 'rgba(11, 16, 22, 0.24)';
      context.lineWidth = 1;
      context.beginPath();
      for (let x = 1; x < buffer.width; x++) {
        const px = x * this.zoom + 0.5;
        context.moveTo(px, 0);
        context.lineTo(px, pixelHeight);
      }
      for (let y = 1; y < buffer.height; y++) {
        const py = y * this.zoom + 0.5;
        context.moveTo(0, py);
        context.lineTo(pixelWidth, py);
      }
      context.stroke();
    }

    if (this.mirrorX || this.mirrorY) {
      context.save();
      context.strokeStyle = 'rgba(76, 141, 255, 0.85)';
      context.lineWidth = 1;
      context.setLineDash([5, 4]);
      context.beginPath();
      if (this.mirrorX) {
        const centerX = pixelWidth / 2 + 0.5;
        context.moveTo(centerX, 0);
        context.lineTo(centerX, pixelHeight);
      }
      if (this.mirrorY) {
        const centerY = pixelHeight / 2 + 0.5;
        context.moveTo(0, centerY);
        context.lineTo(pixelWidth, centerY);
      }
      context.stroke();
      context.restore();
    }
  }

  private checkerPattern(context: CanvasRenderingContext2D): CanvasPattern | string {
    if (!this.checkerCanvas) {
      const tile = document.createElement('canvas');
      tile.width = 16;
      tile.height = 16;
      const tileContext = tile.getContext('2d');
      if (!tileContext) return '#c7ced8';
      tileContext.fillStyle = '#cfd6df';
      tileContext.fillRect(0, 0, 16, 16);
      tileContext.fillStyle = '#aab4c2';
      tileContext.fillRect(0, 0, 8, 8);
      tileContext.fillRect(8, 8, 8, 8);
      this.checkerCanvas = tile;
    }
    return context.createPattern(this.checkerCanvas, 'repeat') ?? '#c7ced8';
  }

  // -------------------------------------------------------------------------
  // Interaccion
  // -------------------------------------------------------------------------

  private mirrorOptions(): MirrorOptions {
    return { mirrorX: this.mirrorX, mirrorY: this.mirrorY };
  }

  private setTool(tool: PixelTool): void {
    this.tool = tool;
    this.renderControls();
    this.emitState();
  }

  private toggleMirror(axis: 'x' | 'y'): void {
    if (axis === 'x') this.mirrorX = !this.mirrorX;
    else this.mirrorY = !this.mirrorY;
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private setZoom(next: number): void {
    const buffer = this.buffer;
    if (!buffer) return;
    const maxZoom = maxZoomFor(buffer.width, buffer.height);
    const zoom = clamp(Math.round(next), MIN_ZOOM, maxZoom);
    if (zoom === this.zoom) return;
    const scroller = this.canvasScroll;
    const oldZoom = this.zoom;
    this.zoom = zoom;
    this.drawCanvas();
    this.renderControls();
    if (scroller && oldZoom > 0) {
      const centerX = (scroller.scrollLeft + scroller.clientWidth / 2) / oldZoom;
      const centerY = (scroller.scrollTop + scroller.clientHeight / 2) / oldZoom;
      scroller.scrollLeft = Math.max(0, centerX * zoom - scroller.clientWidth / 2);
      scroller.scrollTop = Math.max(0, centerY * zoom - scroller.clientHeight / 2);
    }
    this.emitState();
  }

  private eventCell(event: PointerEvent, clampToBounds: boolean): { readonly x: number; readonly y: number } | null {
    const buffer = this.buffer;
    if (!buffer) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    let x = Math.floor(((event.clientX - rect.left) / rect.width) * buffer.width);
    let y = Math.floor(((event.clientY - rect.top) / rect.height) * buffer.height);
    if (clampToBounds) {
      x = clamp(x, 0, buffer.width - 1);
      y = clamp(y, 0, buffer.height - 1);
    }
    return { x, y };
  }

  private handlePointerDown(event: PointerEvent): void {
    const buffer = this.buffer;
    if (!buffer || this.stroke || this.pan || this.saving) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const cell = this.eventCell(event, false);
    if (!cell) return;
    if (cell.x < 0 || cell.y < 0 || cell.x >= buffer.width || cell.y >= buffer.height) return;
    event.preventDefault();

    if (this.tool === 'pan') {
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Algunos navegadores antiguos no admiten captura de puntero.
      }
      this.pan = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
      this.renderControls();
      return;
    }
    if (this.tool === 'fill') {
      const snapshot = buffer.data.slice();
      if (floodFill(buffer, cell.x, cell.y, this.color)) {
        this.pushUndo(snapshot);
        this.dirty = true;
        this.drawCanvas();
        this.renderControls();
        this.emitState();
      }
      return;
    }
    if (this.tool === 'eyedropper') {
      const picked = getPixel(buffer, cell.x, cell.y);
      if (!picked) return;
      if (picked.a === 0) {
        this.setStatus('Esa casilla es transparente; elige un píxel con color.', null);
        return;
      }
      this.color = picked;
      this.tool = 'pencil';
      this.setStatus(`Color elegido: ${colorToHex(picked)}.`, null);
      this.renderControls();
      this.emitState();
      return;
    }

    const tool = this.tool;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Algunos navegadores antiguos no admiten captura de puntero.
    }
    const snapshot = buffer.data.slice();
    const stroke: StrokeState = {
      pointerId: event.pointerId,
      tool,
      startX: cell.x,
      startY: cell.y,
      lastX: cell.x,
      lastY: cell.y,
      snapshot,
      historyPushed: false,
    };
    this.stroke = stroke;

    if (tool === 'line' || tool === 'rect') {
      this.applyShapeStroke(stroke, cell.x, cell.y);
      return;
    }
    const color = tool === 'pencil' ? this.color : TRANSPARENT;
    drawBrushPoint(buffer, cell.x, cell.y, color, this.brushSize, this.mirrorOptions());
    if (!bytesEqual(snapshot, buffer.data)) {
      this.pushUndo(snapshot);
      stroke.historyPushed = true;
      this.dirty = true;
    }
    this.drawCanvas();
    this.renderControls();
  }

  private handlePointerMove(event: PointerEvent): void {
    const pan = this.pan;
    if (pan && event.pointerId === pan.pointerId) {
      event.preventDefault();
      this.canvasScroll.scrollLeft -= event.clientX - pan.lastX;
      this.canvasScroll.scrollTop -= event.clientY - pan.lastY;
      pan.lastX = event.clientX;
      pan.lastY = event.clientY;
      return;
    }
    const stroke = this.stroke;
    const buffer = this.buffer;
    if (!stroke || !buffer || event.pointerId !== stroke.pointerId) return;
    const cell = this.eventCell(event, true);
    if (!cell) return;
    event.preventDefault();

    if (stroke.tool === 'line' || stroke.tool === 'rect') {
      if (cell.x === stroke.lastX && cell.y === stroke.lastY) return;
      this.applyShapeStroke(stroke, cell.x, cell.y);
      return;
    }
    if (cell.x === stroke.lastX && cell.y === stroke.lastY) return;
    const color = stroke.tool === 'pencil' ? this.color : TRANSPARENT;
    if (!stroke.historyPushed) {
      const before = buffer.data.slice();
      drawBrushLine(
        buffer,
        stroke.lastX,
        stroke.lastY,
        cell.x,
        cell.y,
        color,
        this.brushSize,
        this.mirrorOptions(),
      );
      if (!bytesEqual(before, buffer.data)) {
        this.pushUndo(stroke.snapshot);
        stroke.historyPushed = true;
        this.dirty = true;
      }
    } else {
      drawBrushLine(
        buffer,
        stroke.lastX,
        stroke.lastY,
        cell.x,
        cell.y,
        color,
        this.brushSize,
        this.mirrorOptions(),
      );
      this.dirty = true;
    }
    stroke.lastX = cell.x;
    stroke.lastY = cell.y;
    this.drawCanvas();
    this.renderControls();
  }

  private applyShapeStroke(stroke: StrokeState, x: number, y: number): void {
    const buffer = this.buffer;
    if (!buffer) return;
    buffer.data.set(stroke.snapshot);
    const mirror = this.mirrorOptions();
    if (stroke.tool === 'line') {
      drawBrushLine(
        buffer,
        stroke.startX,
        stroke.startY,
        x,
        y,
        this.color,
        this.brushSize,
        mirror,
      );
    } else {
      drawRect(buffer, stroke.startX, stroke.startY, x, y, this.color, false, mirror);
    }
    stroke.lastX = x;
    stroke.lastY = y;
    if (!bytesEqual(stroke.snapshot, buffer.data)) {
      if (!stroke.historyPushed) {
        this.pushUndo(stroke.snapshot);
        stroke.historyPushed = true;
      }
      this.dirty = true;
    }
    this.drawCanvas();
    this.renderControls();
  }

  private handlePointerUp(event: PointerEvent): void {
    const pan = this.pan;
    if (pan && event.pointerId === pan.pointerId) {
      this.finishPan();
      return;
    }
    const stroke = this.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    this.handlePointerMove(event);
    this.finishStroke();
  }

  private handlePointerCancel(event: PointerEvent): void {
    const pan = this.pan;
    if (pan && event.pointerId === pan.pointerId) {
      this.finishPan();
      return;
    }
    const stroke = this.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    this.finishStroke();
  }

  private finishPan(): void {
    const pan = this.pan;
    if (!pan) return;
    this.pan = null;
    try {
      this.canvas.releasePointerCapture(pan.pointerId);
    } catch {
      // La captura ya no estaba activa.
    }
    this.renderControls();
  }

  private finishStroke(): void {
    const stroke = this.stroke;
    if (!stroke) return;
    this.stroke = null;
    try {
      this.canvas.releasePointerCapture(stroke.pointerId);
    } catch {
      // La captura ya no estaba activa.
    }
    this.renderControls();
    this.emitState();
  }

  private pushUndo(snapshot: Uint8Array): void {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  private undo(): void {
    const buffer = this.buffer;
    if (!buffer) return;
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(buffer.data.slice());
    buffer.data.set(previous);
    this.refreshDirtyFromData();
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private redo(): void {
    const buffer = this.buffer;
    if (!buffer) return;
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(buffer.data.slice());
    buffer.data.set(next);
    this.refreshDirtyFromData();
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private refreshDirtyFromData(): void {
    const buffer = this.buffer;
    if (!buffer) {
      this.dirty = false;
      return;
    }
    this.dirty = this.savedData ? !bytesEqual(this.savedData, buffer.data) : true;
  }

  // -------------------------------------------------------------------------
  // Guardado en la biblioteca
  // -------------------------------------------------------------------------

  private async save(): Promise<void> {
    const buffer = this.buffer;
    const service = this.options.getService();
    if (!buffer) return;
    if (this.saving) return;
    if (!service) {
      this.setStatus('La biblioteca todavía no está lista.', 'error');
      return;
    }

    const wasEditingImported = this.editingImported;
    const wasEditingBuiltin = this.editingBuiltin;
    const editingExisting = wasEditingImported || wasEditingBuiltin;
    const editingId = this.editingId;
    const savedBytes = buffer.data.slice();
    const metadata = {
      name: this.nameInput.value,
      description: this.descriptionInput.value,
      category: this.categorySelect.value as ResourceCategory,
      tagsInput: this.tagsInput.value,
    };
    const fileName = `${slugifyResourceName(metadata.name)}.png`;
    const blockReason =
      this.options.validateSave?.({
        editingId: editingExisting ? editingId : null,
        category: metadata.category,
        width: buffer.width,
        height: buffer.height,
      }) ?? null;
    if (blockReason) {
      this.setStatus(blockReason, 'error');
      this.options.onLog?.(blockReason, 'error');
      return;
    }

    this.saving = true;
    this.saveBtn.disabled = true;
    this.setStatus('Guardando en la biblioteca…', null);
    try {
      const snapshot: PixelBuffer = { width: buffer.width, height: buffer.height, data: savedBytes };
      const png = encodePixelBufferPng(snapshot);
      const thumbnailDataUrl = await this.createThumbnail(png, buffer.width, buffer.height);
      const request = { bytes: png, fileName, metadata, thumbnailDataUrl };
      const outcome =
        editingId && wasEditingImported
          ? await service.updateImported(editingId, request)
          : editingId && wasEditingBuiltin
            ? await service.updateBuiltin(editingId, request)
            : await service.importResource(request);

      if (!outcome.ok) {
        const message = outcome.errors.join(' ');
        this.setStatus(message, 'error');
        this.options.onLog?.(message, 'error');
        return;
      }

      this.handleSaved(outcome.item, !editingExisting, buffer, savedBytes);
    } catch {
      const message = 'No se pudo guardar el recurso de pixel art en la biblioteca.';
      this.setStatus(message, 'error');
      this.options.onLog?.(message, 'error');
    } finally {
      this.saving = false;
      this.saveBtn.disabled = false;
      this.renderControls();
    }
  }

  private async createThumbnail(png: Uint8Array, width: number, height: number): Promise<string | null> {
    let blobUrl: string | null = null;
    try {
      const copy = new Uint8Array(png.byteLength);
      copy.set(png);
      blobUrl = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      return await createImageThumbnailDataUrl(blobUrl, width, height).catch(() => null);
    } catch {
      return null;
    } finally {
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // La URL temporal ya no es valida.
        }
      }
    }
  }

  private handleSaved(
    item: LibraryItem,
    isNew: boolean,
    targetBuffer: PixelBuffer,
    savedBytes: Uint8Array,
  ): void {
    if (this.buffer === targetBuffer) {
      this.editingId = item.id;
      this.editingImported = item.origin === 'imported';
      this.editingBuiltin = item.origin === 'builtin';
      this.sourceValue = `item:${item.id}`;
      this.sourceName = item.name;
      this.savedData = savedBytes;
      this.dirty = !bytesEqual(savedBytes, targetBuffer.data);
      this.nameInput.value = item.name;
      this.categorySelect.value = item.category;
      this.tagsInput.value = item.tags.join(', ');
      this.descriptionInput.value = item.description;
      this.updateModeUi();
      this.refreshSourceOptions(this.sourceValue);
      this.setStatus(
        isNew
          ? `«${item.name}» guardado en la biblioteca.`
          : item.origin === 'builtin'
            ? `«${item.name}» guardado como versión modificada del recurso incluido.`
            : `«${item.name}» actualizado en la biblioteca.`,
        'ok',
      );
      this.renderAll();
      this.emitState();
    } else {
      this.refreshSourceOptions();
    }
    this.options.onSaved?.(item, isNew);
  }

  // -------------------------------------------------------------------------
  // Utilidades internas
  // -------------------------------------------------------------------------

  private setStatus(text: string, tone: StatusTone): void {
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-ok', tone === 'ok');
    this.statusEl.classList.toggle('is-error', tone === 'error');
    this.statusEl.hidden = text.length === 0;
  }

  private emitState(): void {
    this.options.onStateChange?.();
  }
}
