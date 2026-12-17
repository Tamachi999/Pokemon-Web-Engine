// Vista del editor de pixel art y de sprites (Fase 4). Solo DOM y Canvas 2D:
// dibuja un documento con capas (src/editor/pixelDocument.ts) usando
// operaciones puras (src/editor/pixelOps.ts y src/editor/spriteOps.ts),
// codifica PNG con src/editor/pngCodec.ts y guarda el resultado en la
// biblioteca (recurso nuevo o el mismo recurso actualizado) o lo exporta e
// importa como archivo PNG. En modo 'sprite' edita un spritesheet de personaje
// 48×64 (3×4 fotogramas de 16×16) con fotograma activo y vista previa.

import type { ResourceCategory } from '../assets/library';
import { encodePixelBufferPng } from '../editor/pngCodec';
import {
  DEFAULT_PALETTE,
  MAX_BRUSH_SIZE,
  MAX_EDITOR_SIDE,
  TRANSPARENT,
  blitBuffer,
  clampRect,
  clearRect,
  colorToCss,
  colorToHex,
  countOpaquePixels,
  cropBuffer,
  drawBrushLine,
  drawBrushPoint,
  drawRect,
  extractPalette,
  floodFill,
  getPixel,
  normalizeCellRect,
  parseHexColor,
  rectContains,
  type MirrorOptions,
  type PixelBuffer,
  type PixelRect,
  type Rgba,
} from '../editor/pixelOps';
import {
  MAX_LAYERS,
  activeLayer,
  activeLayerBuffer,
  addLayer,
  compositeDocument,
  createPixelDocument,
  deleteActiveLayer,
  duplicateActiveLayer,
  moveActiveLayer,
  restoreDocument,
  setActiveLayer,
  snapshotByteLength,
  snapshotDocument,
  toggleLayerVisibility,
  type PixelDocument,
  type PixelDocumentSnapshot,
} from '../editor/pixelDocument';
import {
  CHARACTER_SHEET_GRID,
  SPRITE_DIRECTION_LABELS,
  SPRITE_DIRECTIONS,
  SPRITE_WALK_SEQUENCE,
  clearFrameInGrid,
  directionForFrame,
  extractFrameInGrid,
  flipFrameHorizontalInGrid,
  flipFrameVerticalInGrid,
  frameAtCellInGrid,
  frameAtStep,
  frameLabelInGrid,
  frameRectInGrid,
  gridForSize,
  gridFrameCount,
  gridLabel,
  gridLabelWithUnit,
  gridProblem,
  isCharacterGrid,
  isCharacterSheetSize,
  rowFrameIndices,
  suggestGridForSize,
  writeFrameInGrid,
  type SpriteDirection,
  type SpriteGrid,
} from '../editor/spriteOps';
import { categoryLabel } from '../library/catalog';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  inspectResourceFile,
  slugifyResourceName,
} from '../library/importResource';
import type { LibraryService } from '../library/libraryService';
import type { LibraryItem } from '../library/model';
import { createImageThumbnailDataUrl } from './thumbnails';

export type PixelTool = 'pencil' | 'eraser' | 'fill' | 'eyedropper' | 'line' | 'rect' | 'select' | 'pan';
export type PixelLogTone = 'info' | 'ok' | 'error';
/** 'pixel' = pixel art general; 'sprite' = spritesheets; 'tileset' = tilesets. */
export type PixelEditorMode = 'pixel' | 'sprite' | 'tileset';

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
    id: 'select',
    label: 'Selección',
    hint: 'Arrastra para seleccionar un rectángulo. Arrastra dentro de la selección para mover sus píxeles; usa Copiar, Cortar, Pegar o Borrar.',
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
  select: TOOLS[6]?.hint ?? '',
  pan: TOOLS[7]?.hint ?? '',
};

const HISTORY_LIMIT = 50;
const HISTORY_MAX_BYTES = 24 * 1024 * 1024;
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
  readonly layerCount: number;
  readonly activeLayer: string;
  readonly selection: string | null;
  readonly mode: PixelEditorMode;
  /** Etiqueta del fotograma activo en modo sprite (p. ej. "Abajo 1"); null en modo pixel. */
  readonly activeFrame: string | null;
  /** Dirección o fila de la vista previa en modo sprite; null en modo pixel. */
  readonly previewDirection: string | null;
  /** Rejilla de fotogramas en modo sprite (p. ej. "16×16 px · 3×4 (12 fotogramas)"); null en modo pixel. */
  readonly frameGrid: string | null;
}

export interface PixelEditorViewOptions {
  /** Modo del editor: pixel art general (defecto) o editor de sprites con rejilla de fotogramas. */
  readonly mode?: PixelEditorMode;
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
  /** Documento completo antes del trazo (para deshacer). */
  readonly snapshot: PixelDocumentSnapshot;
  /** Pixeles de la capa activa antes del trazo (para previsualizar formas). */
  readonly layerDataBefore: Uint8Array;
  historyPushed: boolean;
}

interface SelectDragState {
  readonly pointerId: number;
  readonly mode: 'marquee' | 'move';
  readonly startX: number;
  readonly startY: number;
  currentX: number;
  currentY: number;
  readonly previousSelection: PixelRect | null;
  readonly moveData: PixelBuffer | null;
  readonly originX: number;
  readonly originY: number;
}

interface HistoryEntry {
  readonly snapshot: PixelDocumentSnapshot;
  readonly bytes: number;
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
  private readonly mode: PixelEditorMode;
  private doc: PixelDocument | null = null;
  private zoom = 8;
  private tool: PixelTool = 'pencil';
  private color: Rgba = parseHexColor('#4c8dff') ?? { r: 76, g: 141, b: 255, a: 255 };
  private brushSize = 1;
  private grid = true;
  private mirrorX = false;
  private mirrorY = false;
  private palette: Rgba[] = [];
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private selection: PixelRect | null = null;
  private clipboard: PixelBuffer | null = null;
  private selectDrag: SelectDragState | null = null;

  // Estado del modo spritesheet (D-020/D-021): rejilla configurable, fotograma
  // activo, portapapeles de fotogramas y vista previa de la animación.
  private spriteGrid: SpriteGrid = CHARACTER_SHEET_GRID;
  private activeFrame = 0;
  private frameClipboard: PixelBuffer | null = null;
  private previewDirection: SpriteDirection = 'down';
  private previewStep = 0;
  private previewPlaying = false;
  private previewTimer: number | null = null;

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
  private previewSourceCanvas: HTMLCanvasElement | null = null;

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
  private importInput!: HTMLInputElement;
  private exportBtn!: HTMLButtonElement;
  private selectionLabel!: HTMLSpanElement;
  private copySelBtn!: HTMLButtonElement;
  private cutSelBtn!: HTMLButtonElement;
  private pasteSelBtn!: HTMLButtonElement;
  private deleteSelBtn!: HTMLButtonElement;
  private deselectBtn!: HTMLButtonElement;
  private layerListEl!: HTMLDivElement;
  private layerAddBtn!: HTMLButtonElement;
  private layerDuplicateBtn!: HTMLButtonElement;
  private layerUpBtn!: HTMLButtonElement;
  private layerDownBtn!: HTMLButtonElement;
  private layerDeleteBtn!: HTMLButtonElement;

  // Elementos del modo sprite (solo se crean si mode === 'sprite').
  private spritePanel: HTMLElement | null = null;
  private spriteActiveLabel: HTMLSpanElement | null = null;
  private frameGridEl: HTMLElement | null = null;
  private frameGridKey = '';
  private frameButtons: HTMLButtonElement[] = [];
  private frameThumbCanvases: HTMLCanvasElement[] = [];
  private frameFlipHBtn: HTMLButtonElement | null = null;
  private frameFlipVBtn: HTMLButtonElement | null = null;
  private frameCopyBtn: HTMLButtonElement | null = null;
  private framePasteBtn: HTMLButtonElement | null = null;
  private frameClearBtn: HTMLButtonElement | null = null;
  private frameWidthInput: HTMLInputElement | null = null;
  private frameHeightInput: HTMLInputElement | null = null;
  private frameGridApplyBtn: HTMLButtonElement | null = null;
  private gridInfoEl: HTMLSpanElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewPlayBtn: HTMLButtonElement | null = null;
  private previewDirsEl: HTMLElement | null = null;
  private readonly previewDirectionButtons = new Map<SpriteDirection, HTMLButtonElement>();

  constructor(
    private readonly root: HTMLElement,
    private readonly options: PixelEditorViewOptions,
  ) {
    this.mode = options.mode ?? 'pixel';
  }

  init(): void {
    this.root.replaceChildren();
    this.buildUi();
    this.openPreset(this.mode === 'sprite' ? 'spritesheet' : 'tileset', false);
  }

  /** La vista pasa a estar visible: refresca la lista de recursos disponibles. */
  onShow(): void {
    this.refreshSourceOptions();
  }

  /** La vista deja de estar visible: detiene la vista previa animada. */
  onHide(): void {
    if (this.mode === 'sprite') this.setPreviewPlaying(false);
  }

  /** Abre un recurso PNG de la biblioteca para editarlo en su mismo recurso. */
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
    const doc = this.doc;
    if (!doc) return null;
    const composite = compositeDocument(doc);
    const toolDef = TOOLS.find((candidate) => candidate.id === this.tool) ?? TOOLS[0];
    const selection = this.selection;
    return {
      width: doc.width,
      height: doc.height,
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
      opaquePixels: countOpaquePixels(composite),
      layerCount: doc.layers.length,
      activeLayer: activeLayer(doc)?.name ?? '',
      selection: selection
        ? `${selection.width} × ${selection.height} en (${selection.x}, ${selection.y})`
        : null,
      mode: this.mode,
      activeFrame: this.isGridDocument() ? this.activeFrameLabel() : null,
      previewDirection: this.mode === 'sprite' && this.isGridDocument() ? this.spritePreviewLabel() : null,
      frameGrid: this.isGridDocument() ? this.gridLabelText() : null,
    };
  }

  /** true si el editor está en modo sprite/tileset y hay un documento abierto. */
  private isGridDocument(): boolean {
    return this.mode !== 'pixel' && this.doc !== null;
  }

  /** Categoría fija de los modos de recursos (sprite o tileset); null en pixel art. */
  private fixedCategory(): ResourceCategory | null {
    if (this.mode === 'sprite') return 'spritesheet';
    if (this.mode === 'tileset') return 'tileset';
    return null;
  }

  /** Etiqueta de la rejilla según el tipo de recurso (fotogramas o tiles). */
  private gridLabelText(): string {
    return this.mode === 'tileset'
      ? gridLabelWithUnit(this.spriteGrid, 'tiles')
      : gridLabel(this.spriteGrid);
  }

  /** Etiqueta del tile/fotograma activo. */
  private activeFrameLabel(): string {
    return this.mode === 'tileset'
      ? `Tile ${this.activeFrame + 1}`
      : frameLabelInGrid(this.spriteGrid, this.activeFrame);
  }

  /** Descripción del tile/fotograma activo para los mensajes de estado. */
  private frameDescription(): string {
    return this.mode === 'tileset'
      ? `Tile ${this.activeFrame + 1}`
      : `Fotograma «${frameLabelInGrid(this.spriteGrid, this.activeFrame)}»`;
  }

  /** Etiqueta de un tile/fotograma por indice para la lista. */
  private frameLabelText(index: number): string {
    return this.mode === 'tileset'
      ? `Tile ${index + 1}`
      : frameLabelInGrid(this.spriteGrid, index);
  }

  /** true si la vista previa debe ser la animacion de caminar de una hoja de personaje. */
  private usesWalkPreview(): boolean {
    return this.mode === 'sprite' && isCharacterGrid(this.spriteGrid);
  }

  /** Dirección (hoja de personaje) o fila activa (otras hojas) de la vista previa. */
  private spritePreviewLabel(): string {
    if (this.usesWalkPreview()) return SPRITE_DIRECTION_LABELS[this.previewDirection];
    return `Fila ${Math.floor(this.activeFrame / this.spriteGrid.columns) + 1}`;
  }

  /** Rectángulo del tile/fotograma activo; null en modo pixel. */
  private activeFrameRect(): PixelRect | null {
    if (!this.isGridDocument()) return null;
    return frameRectInGrid(this.spriteGrid, this.activeFrame);
  }

  private activeBuffer(): PixelBuffer | null {
    return this.doc ? activeLayerBuffer(this.doc) : null;
  }

  /** Dibuja dentro de un rectangulo del buffer (fotograma) sin tocar el resto de la hoja. */
  private drawInFrame(buffer: PixelBuffer, rect: PixelRect, draw: (frame: PixelBuffer) => void): void {
    const frame = cropBuffer(buffer, rect);
    if (!frame) return;
    draw(frame);
    blitBuffer(buffer, frame, rect.x, rect.y, { skipTransparent: false });
  }

  private archiveSnapshot(snapshot: PixelDocumentSnapshot): HistoryEntry {
    return { snapshot, bytes: snapshotByteLength(snapshot) };
  }

  private stackBytes(stack: readonly HistoryEntry[]): number {
    return stack.reduce((total, entry) => total + entry.bytes, 0);
  }

  private pushUndo(snapshot: PixelDocumentSnapshot): void {
    this.undoStack.push(this.archiveSnapshot(snapshot));
    while (this.undoStack.length > 1 && this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    while (this.undoStack.length > 1 && this.stackBytes(this.undoStack) > HISTORY_MAX_BYTES) {
      this.undoStack.shift();
    }
    this.redoStack = [];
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

    this.importInput = el('input', {
      class: 'px-file-input',
      attrs: { type: 'file', accept: 'image/png,.png', 'aria-label': 'Importar PNG como lienzo nuevo', hidden: '' },
    });
    this.importInput.addEventListener('change', () => {
      const file = this.importInput.files?.[0] ?? null;
      this.importInput.value = '';
      if (file) void this.importPngFile(file);
    });
    const importButton = el('button', {
      class: 'btn btn-small',
      text: 'Importar PNG',
      attrs: { type: 'button' },
    });
    importButton.addEventListener('click', () => this.importInput.click());
    this.exportBtn = el('button', {
      class: 'btn btn-small',
      text: 'Exportar PNG',
      attrs: { type: 'button' },
    });
    this.exportBtn.addEventListener('click', () => this.exportPng());

    const isSprite = this.mode === 'sprite';
    const isTileset = this.mode === 'tileset';
    const sourcePanel = el(
      'section',
      { class: 'ed-panel px-source-panel' },
      el(
        'div',
        { class: 'px-source-row' },
        el(
          'label',
          { class: 'px-source-field' },
          el('span', {
            class: 'ed-label',
            text: isSprite ? 'Spritesheet' : isTileset ? 'Tileset' : 'Lienzo',
          }),
          this.sourceSelect,
        ),
        openButton,
        importButton,
        this.exportBtn,
        this.dirtyEl,
        this.importInput,
      ),
      el('p', {
        class: 'ed-hint',
        text: isSprite
          ? 'Elige un spritesheet PNG de la biblioteca (hasta 512×512 px) para editar ese mismo recurso, importa un PNG de tu dispositivo como borrador nuevo o exporta la hoja actual a archivo. La rejilla de fotogramas se ajusta en el panel «Fotogramas» (16×16 por defecto; 12 fotogramas en hojas 48×64).'
          : isTileset
            ? 'Elige un tileset PNG de la biblioteca (hasta 512×512 px) para editar ese mismo recurso, importa un PNG de tu dispositivo como borrador nuevo o exporta la hoja actual a archivo. La rejilla de tiles se ajusta en el panel «Tiles» (16×16 por defecto; 8 tiles en hojas 64×32).'
            : 'Elige un lienzo nuevo (tileset 64×32 o spritesheet 48×64) o un PNG de la biblioteca para editar ese mismo recurso. También puedes importar un PNG de tu dispositivo como lienzo nuevo (máx. 512×512) o exportar el lienzo actual a archivo.',
      }),
    );

    const spritePanel = isSprite ? this.buildSpritePanel() : null;
    const canvasPanel = this.buildCanvasPanel();
    const sidePanel = this.buildSidePanel();
    this.root.append(
      el(
        'div',
        { class: 'px-root' },
        sourcePanel,
        spritePanel,
        el('div', { class: 'px-workspace' }, canvasPanel, sidePanel),
      ),
    );
  }

  private frameActionButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
    const button = el('button', {
      class: 'btn btn-small px-frame-action',
      text,
      attrs: { type: 'button', 'aria-label': label, title: label },
    });
    button.addEventListener('click', onClick);
    return button;
  }

  /** Panel de fotogramas, rejilla y vista previa (solo modo sprite). */
  private buildSpritePanel(): HTMLElement {
    this.frameGridEl = el('div', {
      class: 'px-frame-grid',
      attrs: { role: 'group', 'aria-label': 'Fotogramas del spritesheet' },
    });
    this.frameGridKey = '';
    this.frameButtons = [];
    this.frameThumbCanvases = [];

    const unit = this.mode === 'tileset' ? 'tile' : 'fotograma';
    this.spriteActiveLabel = el('span', {
      class: 'px-frame-active',
      text: this.activeFrameLabel(),
    });
    this.frameFlipHBtn = this.frameActionButton(
      'Voltear ↔',
      `Voltear el ${unit} activo horizontalmente`,
      () => this.flipFrameAction(true),
    );
    this.frameFlipVBtn = this.frameActionButton(
      'Voltear ↕',
      `Voltear el ${unit} activo verticalmente`,
      () => this.flipFrameAction(false),
    );
    this.frameCopyBtn = this.frameActionButton('Copiar', `Copiar el ${unit} activo`, () =>
      this.copyFrameAction(),
    );
    this.framePasteBtn = this.frameActionButton('Pegar', `Pegar el ${unit} copiado en el activo`, () =>
      this.pasteFrameAction(),
    );
    this.frameClearBtn = this.frameActionButton('Vaciar', `Vaciar el ${unit} activo (dejarlo transparente)`, () =>
      this.clearFrameAction(),
    );

    this.frameWidthInput = el('input', {
      class: 'lib-input px-grid-input',
      attrs: {
        type: 'number',
        min: '1',
        max: '512',
        step: '1',
        inputmode: 'numeric',
        value: String(CHARACTER_SHEET_GRID.frameWidth),
        'aria-label': `Ancho del ${unit} en píxeles`,
      },
    });
    this.frameHeightInput = el('input', {
      class: 'lib-input px-grid-input',
      attrs: {
        type: 'number',
        min: '1',
        max: '512',
        step: '1',
        inputmode: 'numeric',
        value: String(CHARACTER_SHEET_GRID.frameHeight),
        'aria-label': `Alto del ${unit} en píxeles`,
      },
    });
    this.frameWidthInput.addEventListener('change', () => this.applyGridFromInputs());
    this.frameHeightInput.addEventListener('change', () => this.applyGridFromInputs());
    this.frameGridApplyBtn = el('button', {
      class: 'btn btn-small px-grid-apply',
      text: 'Aplicar rejilla',
      attrs: { type: 'button' },
    });
    this.frameGridApplyBtn.addEventListener('click', () => this.applyGridFromInputs());
    this.gridInfoEl = el('span', {
      class: 'px-grid-info',
      text: this.gridLabelText(),
      attrs: { 'data-role': 'sprite-grid-info' },
    });

    this.previewCanvas = el('canvas', {
      class: 'px-preview-canvas',
      attrs: {
        width: '96',
        height: '96',
        role: 'img',
        'aria-label':
          this.mode === 'tileset'
            ? 'Vista previa del tile activo repetido'
            : 'Vista previa de la animación de fotogramas',
      },
    });
    const directionRow = el('div', {
      class: 'px-preview-dirs',
      attrs: { role: 'group', 'aria-label': 'Dirección de la vista previa' },
    });
    this.previewDirsEl = directionRow;
    this.previewDirectionButtons.clear();
    for (const direction of SPRITE_DIRECTIONS) {
      const button = el('button', {
        class: 'chip ed-toggle px-preview-dir',
        text: SPRITE_DIRECTION_LABELS[direction],
        attrs: {
          type: 'button',
          'aria-pressed': 'false',
          'aria-label': `Previsualizar dirección ${SPRITE_DIRECTION_LABELS[direction]}`,
        },
      });
      button.addEventListener('click', () => this.setPreviewDirection(direction));
      this.previewDirectionButtons.set(direction, button);
      directionRow.append(button);
    }
    this.previewPlayBtn = el('button', {
      class: 'btn btn-small px-preview-play',
      text: '▶ Reproducir',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.previewPlayBtn.addEventListener('click', () => this.setPreviewPlaying(!this.previewPlaying));
    if (this.mode !== 'sprite') {
      directionRow.hidden = true;
      this.previewPlayBtn.hidden = true;
    }

    const panel = el(
      'section',
      {
        class: 'ed-panel px-sprite-panel',
        attrs: {
          'aria-label':
            this.mode === 'tileset'
              ? 'Tiles y vista previa del tileset'
              : 'Fotogramas y vista previa del spritesheet',
        },
      },
      el(
        'div',
        { class: 'px-sprite-head' },
        el('span', { class: 'ed-label', text: this.mode === 'tileset' ? 'Tile activo' : 'Fotograma activo' }),
        this.spriteActiveLabel,
        el(
          'div',
          { class: 'px-frame-actions' },
          this.frameFlipHBtn,
          this.frameFlipVBtn,
          this.frameCopyBtn,
          this.framePasteBtn,
          this.frameClearBtn,
        ),
      ),
      el(
        'div',
        { class: 'px-grid-row' },
        el('span', { class: 'ed-label', text: 'Rejilla' }),
        el(
          'label',
          { class: 'px-grid-field' },
          el('span', { class: 'px-grid-field-label', text: 'Ancho' }),
          this.frameWidthInput,
        ),
        el(
          'label',
          { class: 'px-grid-field' },
          el('span', { class: 'px-grid-field-label', text: 'Alto' }),
          this.frameHeightInput,
        ),
        this.frameGridApplyBtn,
        this.gridInfoEl,
      ),
      el(
        'div',
        { class: 'px-sprite-body' },
        this.frameGridEl,
        el(
          'div',
          { class: 'px-preview' },
          el('span', { class: 'ed-label', text: 'Vista previa' }),
          this.previewCanvas,
          directionRow,
          this.previewPlayBtn,
        ),
      ),
      el('p', {
        class: 'ed-hint',
        text:
          this.mode === 'tileset'
            ? 'Toca un tile para editarlo: los trazos, figuras y el relleno solo cambian el tile activo (tocar otro tile en el lienzo también lo selecciona). Ajusta el ancho y alto del tile para cambiar la rejilla y usa la vista previa para comprobar cómo se repite. La selección y las capas siguen actuando sobre la hoja completa.'
            : 'Toca un fotograma para editarlo: los trazos, figuras y el relleno solo cambian el fotograma activo (tocar otro fotograma en el lienzo también lo selecciona). Ajusta el ancho y alto del fotograma para cambiar la rejilla: en hojas de personaje 48×64 la vista previa reproduce la animación de caminar y en otras hojas recorre los fotogramas de la fila activa. La selección y las capas siguen actuando sobre la hoja completa.',
      }),
    );
    this.spritePanel = panel;
    return panel;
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

    this.selectionLabel = el('span', { class: 'px-selection-label', text: 'Sin selección' });
    this.copySelBtn = this.selectionButton('Copiar', () => this.copySelection());
    this.cutSelBtn = this.selectionButton('Cortar', () => this.cutSelection());
    this.pasteSelBtn = this.selectionButton('Pegar', () => this.pasteClipboard());
    this.deleteSelBtn = this.selectionButton('Borrar', () => this.deleteSelection());
    this.deselectBtn = this.selectionButton('Deseleccionar', () => this.deselect());
    const selectionBar = el(
      'div',
      { class: 'px-select-bar', attrs: { role: 'group', 'aria-label': 'Selección y portapapeles' } },
      this.selectionLabel,
      el(
        'div',
        { class: 'px-select-actions' },
        this.copySelBtn,
        this.cutSelBtn,
        this.pasteSelBtn,
        this.deleteSelBtn,
        this.deselectBtn,
      ),
    );

    this.toolHintEl = el('p', { class: 'ed-hint px-tool-hint' });

    return el(
      'section',
      { class: 'ed-panel px-canvas-panel' },
      toolsRow,
      selectionBar,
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

  private selectionButton(text: string, onClick: () => void): HTMLButtonElement {
    const button = el('button', {
      class: 'btn btn-small px-select-btn',
      text,
      attrs: { type: 'button' },
    });
    button.addEventListener('click', onClick);
    return button;
  }

  private layerButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
    const button = el('button', {
      class: 'btn btn-small px-layer-btn',
      text,
      attrs: { type: 'button', 'aria-label': label, title: label },
    });
    button.addEventListener('click', onClick);
    return button;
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
      this.fixedCategory() ?? 'tileset',
    );
    if (this.mode !== 'pixel') this.categorySelect.disabled = true;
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

    this.layerListEl = el('div', {
      class: 'px-layer-list',
      attrs: { role: 'group', 'aria-label': 'Capas del lienzo' },
    });
    this.layerAddBtn = this.layerButton('＋ Capa', 'Añadir capa vacía encima de la activa', () => this.addLayerAction());
    this.layerDuplicateBtn = this.layerButton('Duplicar', 'Duplicar la capa activa', () => this.duplicateLayerAction());
    this.layerUpBtn = this.layerButton('↑', 'Subir la capa activa', () => this.moveLayerAction(1));
    this.layerDownBtn = this.layerButton('↓', 'Bajar la capa activa', () => this.moveLayerAction(-1));
    this.layerDeleteBtn = this.layerButton('Eliminar', 'Eliminar la capa activa', () => this.deleteLayerAction());

    return el(
      'aside',
      { class: 'ed-panel px-side' },
      el(
        'section',
        { class: 'px-layers' },
        el(
          'div',
          { class: 'px-layers-head' },
          el('span', { class: 'ed-label', text: 'Capas' }),
          el(
            'div',
            { class: 'px-layer-actions' },
            this.layerAddBtn,
            this.layerDuplicateBtn,
            this.layerUpBtn,
            this.layerDownBtn,
            this.layerDeleteBtn,
          ),
        ),
        this.layerListEl,
        el('p', {
          class: 'ed-hint',
          text: 'Toca una capa para pintar en ella. Al guardar o exportar se combinan las capas visibles.',
        }),
      ),
      el('hr', { class: 'ed-sep' }),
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
          this.mode === 'sprite'
            ? 'Se guarda en la categoría Personajes; los spritesheets de 48×64 se aplican como sprite del protagonista desde la Biblioteca.'
            : this.mode === 'tileset'
              ? 'Se guarda en la categoría Tilesets; los tilesets de 64×32 se aplican al mapa desde la Biblioteca.'
              : 'Los tilesets de 64×32 y spritesheets de 48×64 se pueden aplicar al proyecto desde la Biblioteca.',
        ),
        field(
          'Categoría',
          this.categorySelect,
          this.mode === 'sprite'
            ? 'Los spritesheets de personaje se guardan en la categoría Personajes.'
            : this.mode === 'tileset'
              ? 'Los tilesets se guardan en la categoría Tilesets.'
              : undefined,
        ),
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

  private installDocument(doc: PixelDocument, zoom: number): void {
    this.doc = doc;
    this.zoom = zoom;
    this.undoStack = [];
    this.redoStack = [];
    this.stroke = null;
    this.pan = null;
    this.selectDrag = null;
    this.selection = null;
    this.activeFrame = 0;
    this.frameClipboard = null;
    this.previewDirection = 'down';
    this.previewStep = 0;
    if (this.mode !== 'pixel') {
      // Rejilla inicial: 16×16 (hoja de personaje 48×64) o la sugerida para
      // la hoja; si no hay rejilla útil, la imagen entera como un fotograma.
      this.spriteGrid = isCharacterSheetSize(doc.width, doc.height)
        ? CHARACTER_SHEET_GRID
        : suggestGridForSize(doc.width, doc.height) ?? {
            frameWidth: doc.width,
            frameHeight: doc.height,
            columns: 1,
            rows: 1,
          };
      this.syncGridInputs();
      this.setPreviewPlaying(false);
    }
    const composite = compositeDocument(doc);
    this.savedData = composite.data.slice();
    this.dirty = false;
  }

  private openPreset(kind: NewPreset, confirmDirty: boolean): void {
    if (this.mode === 'sprite' && kind !== 'spritesheet') return;
    if (this.mode === 'tileset' && kind !== 'tileset') return;
    if (confirmDirty && !this.confirmDiscardChanges()) {
      this.syncSourceSelect();
      return;
    }
    this.loadToken++;
    const preset = PRESETS[kind];
    const doc = createPixelDocument(preset.width, preset.height);
    this.installDocument(doc, defaultZoomFor(preset.width, preset.height));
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
    this.palette = this.buildPalette(compositeDocument(doc));
    this.renderPalette();
    this.updateModeUi();
    this.refreshSourceOptions(this.sourceValue);
    this.renderAll();
    this.emitState();
    if (confirmDirty) this.options.onLog?.(`Lienzo nuevo: ${preset.label}.`, 'info');
  }

  private async importPngFile(file: File): Promise<void> {
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      this.setStatus('No se pudo leer el archivo PNG.', 'error');
      return;
    }
    const inspection = inspectResourceFile(bytes, file.name);
    if (!inspection.ok) {
      this.setStatus(inspection.error, 'error');
      return;
    }
    if (inspection.info.format !== 'png') {
      this.setStatus('Solo se pueden importar archivos PNG.', 'error');
      return;
    }
    const dimensions = inspection.info.dimensions;
    if (dimensions && (dimensions.width > MAX_EDITOR_SIDE || dimensions.height > MAX_EDITOR_SIDE)) {
      this.setStatus(
        `La imagen mide ${dimensions.width}×${dimensions.height} px y supera el máximo del editor (${MAX_EDITOR_SIDE}×${MAX_EDITOR_SIDE} px).`,
        'error',
      );
      return;
    }
    if (!this.confirmDiscardChanges()) return;

    const token = ++this.loadToken;
    let blobUrl: string | null = null;
    let loaded: LoadedImage | null = null;
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      blobUrl = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      loaded = await loadImageRgba(blobUrl);
    } catch {
      loaded = null;
    } finally {
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // La URL temporal ya no es valida.
        }
      }
    }
    if (token !== this.loadToken) return;
    if (
      !loaded ||
      loaded.data === null ||
      loaded.width > MAX_EDITOR_SIDE ||
      loaded.height > MAX_EDITOR_SIDE
    ) {
      this.setStatus('No se pudo leer el PNG seleccionado.', 'error');
      return;
    }

    const data = new Uint8Array(loaded.data.length);
    data.set(loaded.data);
    const doc = createPixelDocument(loaded.width, loaded.height, {
      width: loaded.width,
      height: loaded.height,
      data,
    });
    this.installDocument(doc, defaultZoomFor(loaded.width, loaded.height));
    this.editingId = null;
    this.editingImported = false;
    this.editingBuiltin = false;
    this.sourceValue = 'file:local';
    this.sourceName = file.name;
    this.nameInput.value = inspection.info.displayName;
    this.categorySelect.value =
      this.fixedCategory() ??
      (inspection.info.defaultCategory === 'tileset' ? 'tileset' : 'spritesheet');
    this.tagsInput.value = '';
    this.descriptionInput.value = '';
    this.setStatus('', null);
    this.palette = this.buildPalette(compositeDocument(doc));
    this.renderPalette();
    this.updateModeUi();
    this.refreshSourceOptions(this.sourceValue);
    this.renderAll();
    this.emitState();
    this.options.onLog?.(
      `PNG «${file.name}» importado como lienzo nuevo (${loaded.width}×${loaded.height} px).`,
      'info',
    );
  }

  private exportPng(): void {
    const doc = this.doc;
    if (!doc) return;
    try {
      const composite = compositeDocument(doc);
      const png = encodePixelBufferPng(composite);
      const copy = new Uint8Array(png.byteLength);
      copy.set(png);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      const link = document.createElement('a');
      const baseName =
        slugifyResourceName(this.nameInput.value) ||
        slugifyResourceName(this.sourceName) ||
        'pixel-art';
      link.href = url;
      link.download = `${baseName}.png`;
      link.style.display = 'none';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // La URL temporal ya no es valida.
        }
      }, 1000);
      const message = `PNG exportado (${composite.width}×${composite.height} px): ${baseName}.png.`;
      this.setStatus(message, 'ok');
      this.options.onLog?.(message, 'ok');
    } catch {
      const message = 'No se pudo exportar el lienzo a PNG.';
      this.setStatus(message, 'error');
      this.options.onLog?.(message, 'error');
    }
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
    const doc = createPixelDocument(loaded.width, loaded.height, {
      width: loaded.width,
      height: loaded.height,
      data,
    });
    this.installDocument(doc, defaultZoomFor(loaded.width, loaded.height));
    this.sourceValue = `item:${item.id}`;

    // Cualquier PNG de la biblioteca se edita en su mismo recurso: los importados
    // actualizan su registro y los incluidos guardan una version modificada con su ID.
    this.editingId = item.id;
    this.editingImported = item.origin === 'imported';
    this.editingBuiltin = item.origin === 'builtin';
    this.sourceName = item.name;
    this.nameInput.value = item.name;
    this.categorySelect.value = this.fixedCategory() ?? item.category;
    this.tagsInput.value = item.tags.join(', ');
    this.descriptionInput.value = item.description;

    this.setStatus('', null);
    this.palette = this.buildPalette(compositeDocument(doc));
    this.renderPalette();
    this.updateModeUi();
    this.refreshSourceOptions(this.sourceValue);
    this.renderAll();
    this.emitState();
    this.options.onLog?.(
      this.mode === 'sprite'
        ? `Editando spritesheet «${item.name}» (${gridLabel(this.spriteGrid)}).`
        : this.mode === 'tileset'
          ? `Editando tileset «${item.name}» (${this.gridLabelText()}).`
          : item.origin === 'imported'
          ? `Editando recurso importado «${item.name}».`
          : item.modified
            ? `Editando versión modificada de «${item.name}».`
            : `Editando recurso incluido «${item.name}»: al guardar se sustituye por tu versión en la biblioteca.`,
      'info',
    );
  }

  private refreshSourceOptions(selectedValue?: string): void {
    const service = this.options.getService();
    const items = (service?.items ?? []).filter((item) => item.format === 'png');
    const presetDefinitions =
      this.mode === 'sprite'
        ? [{ value: 'new:spritesheet', label: PRESETS.spritesheet.label }]
        : this.mode === 'tileset'
          ? [{ value: 'new:tileset', label: PRESETS.tileset.label }]
          : [
              { value: 'new:tileset', label: PRESETS.tileset.label },
              { value: 'new:spritesheet', label: PRESETS.spritesheet.label },
            ];
    const definitions: { readonly value: string; readonly label: string }[] = [
      ...(this.sourceValue === 'file:local'
        ? [{ value: 'file:local', label: `${this.sourceName} · archivo local` }]
        : []),
      ...presetDefinitions,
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
    this.renderLayers();
    this.renderSpritePanel();
  }

  /** Sincroniza los campos de rejilla con la rejilla activa. */
  private syncGridInputs(): void {
    if (this.frameWidthInput) this.frameWidthInput.value = String(this.spriteGrid.frameWidth);
    if (this.frameHeightInput) this.frameHeightInput.value = String(this.spriteGrid.frameHeight);
    if (this.gridInfoEl) this.gridInfoEl.textContent = this.gridLabelText();
  }

  /** Aplica la rejilla escrita en los campos de ancho/alto del fotograma. */
  private applyGridFromInputs(): void {
    const doc = this.doc;
    if (!doc || !this.isGridDocument()) return;
    const widthInput = this.frameWidthInput;
    const heightInput = this.frameHeightInput;
    if (!widthInput || !heightInput) return;
    const frameWidth = Number(widthInput.value);
    const frameHeight = Number(heightInput.value);
    const problem = gridProblem(doc.width, doc.height, frameWidth, frameHeight);
    const next = problem ? null : gridForSize(doc.width, doc.height, frameWidth, frameHeight);
    if (problem || !next) {
      const message = problem ?? 'La rejilla no es válida.';
      this.setStatus(message, 'error');
      this.options.onLog?.(message, 'error');
      this.syncGridInputs();
      return;
    }
    const current = this.spriteGrid;
    if (
      current.frameWidth === next.frameWidth &&
      current.frameHeight === next.frameHeight &&
      current.columns === next.columns &&
      current.rows === next.rows
    ) {
      this.syncGridInputs();
      return;
    }
    this.spriteGrid = next;
    const count = gridFrameCount(next);
    if (this.activeFrame >= count) this.activeFrame = 0;
    this.previewStep = 0;
    if (isCharacterGrid(next)) this.previewDirection = directionForFrame(this.activeFrame);
    this.syncGridInputs();
    const message = `Rejilla aplicada: ${this.mode === 'tileset' ? gridLabelWithUnit(next, 'tiles') : gridLabel(next)}.`;
    this.setStatus(message, 'ok');
    this.options.onLog?.(message, 'info');
    this.renderAll();
    this.emitState();
  }

  /** Reconstruye los botones de fotogramas cuando cambia la rejilla o el documento. */
  private rebuildFrameGrid(): void {
    const container = this.frameGridEl;
    if (!container) return;
    const grid = this.spriteGrid;
    const sheet = this.isGridDocument();
    this.frameGridKey = sheet
      ? `${grid.frameWidth}x${grid.frameHeight}:${grid.columns}x${grid.rows}`
      : 'none';
    this.frameButtons = [];
    this.frameThumbCanvases = [];
    container.replaceChildren();
    container.classList.toggle('is-generic', sheet && !isCharacterGrid(grid));
    if (!sheet) return;
    const makeButton = (index: number, numText: string): HTMLElement => {
      const label = this.frameLabelText(index);
      const thumb = el('canvas', {
        class: 'px-frame-thumb',
        attrs: {
          width: String(grid.frameWidth),
          height: String(grid.frameHeight),
          'aria-hidden': 'true',
        },
      });
      const button = el(
        'button',
        {
          class: 'px-frame-btn',
          attrs: {
            type: 'button',
            'aria-pressed': 'false',
            'aria-label': label,
            title: label,
          },
        },
        thumb,
        el('span', { class: 'px-frame-num', text: numText }),
      );
      button.addEventListener('click', () => this.setActiveFrame(index));
      this.frameButtons[index] = button;
      this.frameThumbCanvases[index] = thumb;
      return button;
    };
    if (this.usesWalkPreview()) {
      for (const direction of SPRITE_DIRECTIONS) {
        const row = el('div', { class: 'px-frame-row' });
        row.append(el('span', { class: 'px-frame-row-label', text: SPRITE_DIRECTION_LABELS[direction] }));
        const base = SPRITE_DIRECTIONS.indexOf(direction) * grid.columns;
        for (let column = 0; column < grid.columns; column++) {
          row.append(makeButton(base + column, String(column + 1)));
        }
        container.append(row);
      }
      return;
    }
    const count = gridFrameCount(grid);
    for (let index = 0; index < count; index++) {
      container.append(makeButton(index, String(index + 1)));
    }
  }

  /** Actualiza la tira de fotogramas, sus miniaturas, la rejilla y la vista previa (solo modo sprite). */
  private renderSpritePanel(): void {
    if (!this.spritePanel) return;
    const sheet = this.isGridDocument();
    const grid = this.spriteGrid;
    const key = sheet
      ? `${grid.frameWidth}x${grid.frameHeight}:${grid.columns}x${grid.rows}`
      : 'none';
    if (key !== this.frameGridKey) this.rebuildFrameGrid();
    const composite = sheet && this.doc ? compositeDocument(this.doc) : null;
    if (this.spriteActiveLabel) {
      this.spriteActiveLabel.textContent = sheet ? this.activeFrameLabel() : '—';
    }
    if (this.gridInfoEl) this.gridInfoEl.textContent = sheet ? this.gridLabelText() : '—';
    if (this.frameWidthInput) this.frameWidthInput.disabled = !sheet;
    if (this.frameHeightInput) this.frameHeightInput.disabled = !sheet;
    if (this.frameGridApplyBtn) this.frameGridApplyBtn.disabled = !sheet;
    const count = sheet ? gridFrameCount(grid) : 0;
    for (let index = 0; index < count; index++) {
      const button = this.frameButtons[index];
      const thumb = this.frameThumbCanvases[index];
      if (!button || !thumb) continue;
      const active = index === this.activeFrame;
      button.disabled = false;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      const context = thumb.getContext('2d');
      if (!context) continue;
      context.clearRect(0, 0, grid.frameWidth, grid.frameHeight);
      const frame = composite ? extractFrameInGrid(composite, grid, index) : null;
      if (frame) {
        const clamped = new Uint8ClampedArray(frame.data.length);
        clamped.set(frame.data);
        context.putImageData(new ImageData(clamped, grid.frameWidth, grid.frameHeight), 0, 0);
      }
    }
    const clipboardMatches =
      this.frameClipboard !== null &&
      sheet &&
      this.frameClipboard.width === grid.frameWidth &&
      this.frameClipboard.height === grid.frameHeight;
    if (this.frameFlipHBtn) this.frameFlipHBtn.disabled = !sheet;
    if (this.frameFlipVBtn) this.frameFlipVBtn.disabled = !sheet;
    if (this.frameCopyBtn) this.frameCopyBtn.disabled = !sheet;
    if (this.framePasteBtn) this.framePasteBtn.disabled = !sheet || !clipboardMatches;
    if (this.frameClearBtn) this.frameClearBtn.disabled = !sheet;
    const character = sheet && this.usesWalkPreview();
    if (this.previewDirsEl) this.previewDirsEl.hidden = !character;
    for (const [direction, button] of this.previewDirectionButtons) {
      const active = character && direction === this.previewDirection;
      button.disabled = !character;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    if (this.previewPlayBtn) {
      this.previewPlayBtn.disabled = !sheet;
      this.previewPlayBtn.textContent = this.previewPlaying ? '⏸ Pausar' : '▶ Reproducir';
      this.previewPlayBtn.setAttribute('aria-pressed', String(this.previewPlaying));
    }
    this.drawPreview();
  }

  /** Fotograma que muestra la vista previa según el modo y el paso actual. */
  private previewFrameIndex(): number {
    const grid = this.spriteGrid;
    if (this.mode === 'tileset') return this.activeFrame;
    if (isCharacterGrid(grid)) {
      return frameAtStep(this.previewDirection, this.previewPlaying ? this.previewStep : 0);
    }
    if (!this.previewPlaying) return this.activeFrame;
    const row = rowFrameIndices(grid, this.activeFrame);
    return row[this.previewStep % Math.max(1, row.length)] ?? this.activeFrame;
  }

  /** Longitud de la secuencia de la vista previa (4 pasos de caminar o columnas de la fila). */
  private previewSequenceLength(): number {
    return isCharacterGrid(this.spriteGrid)
      ? SPRITE_WALK_SEQUENCE.length
      : Math.max(1, this.spriteGrid.columns);
  }

  /** Dibuja el fotograma de la vista previa sobre tablero de transparencia. */
  private drawPreview(): void {
    const canvas = this.previewCanvas;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.fillStyle = this.checkerPattern(context);
    context.fillRect(0, 0, canvas.width, canvas.height);
    const doc = this.doc;
    if (!doc || !this.isGridDocument()) return;
    const grid = this.spriteGrid;
    const composite = compositeDocument(doc);
    const frame = extractFrameInGrid(composite, grid, this.previewFrameIndex());
    if (!frame) return;
    if (!this.previewSourceCanvas) this.previewSourceCanvas = document.createElement('canvas');
    if (
      this.previewSourceCanvas.width !== grid.frameWidth ||
      this.previewSourceCanvas.height !== grid.frameHeight
    ) {
      this.previewSourceCanvas.width = grid.frameWidth;
      this.previewSourceCanvas.height = grid.frameHeight;
    }
    const sourceContext = this.previewSourceCanvas.getContext('2d');
    if (!sourceContext) return;
    const clamped = new Uint8ClampedArray(frame.data.length);
    clamped.set(frame.data);
    sourceContext.clearRect(0, 0, grid.frameWidth, grid.frameHeight);
    sourceContext.putImageData(new ImageData(clamped, grid.frameWidth, grid.frameHeight), 0, 0);
    if (this.mode === 'tileset') {
      // Vista previa de tileset: el tile activo repetido en mosaico para
      // comprobar cómo se ve al construir un mapa.
      const pattern = context.createPattern(this.previewSourceCanvas, 'repeat');
      if (pattern) {
        context.imageSmoothingEnabled = false;
        context.fillStyle = pattern;
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }
    const scale = Math.min(canvas.width / grid.frameWidth, canvas.height / grid.frameHeight);
    const drawWidth = grid.frameWidth * scale;
    const drawHeight = grid.frameHeight * scale;
    context.drawImage(
      this.previewSourceCanvas,
      (canvas.width - drawWidth) / 2,
      (canvas.height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  }

  /** Arranca o detiene la vista previa animada. */
  private setPreviewPlaying(playing: boolean): void {
    if (this.mode !== 'sprite') return;
    if (this.previewTimer !== null) {
      window.clearInterval(this.previewTimer);
      this.previewTimer = null;
    }
    this.previewPlaying = playing;
    this.previewStep = 0;
    if (playing) {
      this.previewTimer = window.setInterval(() => {
        this.previewStep = (this.previewStep + 1) % this.previewSequenceLength();
        this.drawPreview();
      }, 160);
    }
    if (this.previewPlayBtn) {
      this.previewPlayBtn.textContent = playing ? '⏸ Pausar' : '▶ Reproducir';
      this.previewPlayBtn.setAttribute('aria-pressed', String(playing));
    }
    this.drawPreview();
  }

  private setActiveFrame(index: number): void {
    if (!this.isGridDocument()) return;
    const safe = clamp(Math.trunc(index), 0, gridFrameCount(this.spriteGrid) - 1);
    this.activeFrame = safe;
    if (isCharacterGrid(this.spriteGrid)) this.previewDirection = directionForFrame(safe);
    this.previewStep = 0;
    this.drawCanvas();
    this.renderControls();
    this.renderSpritePanel();
    this.emitState();
  }

  private setPreviewDirection(direction: SpriteDirection): void {
    if (
      !this.usesWalkPreview() ||
      this.previewDirection === direction
    ) {
      return;
    }
    this.previewDirection = direction;
    this.previewStep = 0;
    this.drawPreview();
    this.renderSpritePanel();
    this.emitState();
  }

  private renderControls(): void {
    const doc = this.doc;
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
    const maxZoom = doc ? maxZoomFor(doc.width, doc.height) : MIN_ZOOM;
    this.zoomOutBtn.disabled = !doc || this.zoom <= minZoom;
    this.zoomInBtn.disabled = !doc || this.zoom >= maxZoom;
    this.exportBtn.disabled = !doc;

    this.undoBtn.disabled = this.undoStack.length === 0;
    this.redoBtn.disabled = this.redoStack.length === 0;

    const selection = this.selection;
    this.selectionLabel.textContent = selection
      ? `Selección ${selection.width}×${selection.height} en (${selection.x}, ${selection.y})`
      : 'Sin selección';
    const hasSelection = selection !== null && doc !== null;
    this.copySelBtn.disabled = !hasSelection;
    this.cutSelBtn.disabled = !hasSelection;
    this.deleteSelBtn.disabled = !hasSelection;
    this.deselectBtn.disabled = !hasSelection;
    this.pasteSelBtn.disabled = !doc || !this.clipboard;

    if (doc) {
      const layerCount = doc.layers.length;
      this.layerAddBtn.disabled = layerCount >= MAX_LAYERS;
      this.layerDuplicateBtn.disabled = layerCount >= MAX_LAYERS;
      this.layerUpBtn.disabled = doc.activeIndex >= layerCount - 1;
      this.layerDownBtn.disabled = doc.activeIndex <= 0;
      this.layerDeleteBtn.disabled = layerCount <= 1;
    } else {
      this.layerAddBtn.disabled = true;
      this.layerDuplicateBtn.disabled = true;
      this.layerUpBtn.disabled = true;
      this.layerDownBtn.disabled = true;
      this.layerDeleteBtn.disabled = true;
    }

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

  private renderLayers(): void {
    const doc = this.doc;
    if (!doc) {
      this.layerListEl.replaceChildren();
      return;
    }
    const rows: HTMLElement[] = [];
    for (let index = doc.layers.length - 1; index >= 0; index--) {
      const layer = doc.layers[index];
      if (!layer) continue;
      const active = index === doc.activeIndex;
      const visibility = el('button', {
        class: `px-layer-vis${layer.visible ? '' : ' is-off'}`,
        text: layer.visible ? '👁' : '🚫',
        attrs: {
          type: 'button',
          'aria-label': layer.visible ? `Ocultar ${layer.name}` : `Mostrar ${layer.name}`,
          'aria-pressed': String(layer.visible),
          title: layer.visible ? 'Visible (tocar para ocultar)' : 'Oculta (tocar para mostrar)',
        },
      });
      visibility.addEventListener('click', () => this.toggleLayerVisibilityAction(index));
      const name = el('button', {
        class: 'px-layer-name',
        text: layer.name,
        attrs: {
          type: 'button',
          'aria-pressed': String(active),
          ...(active ? { 'aria-current': 'true' } : {}),
        },
      });
      name.addEventListener('click', () => this.selectLayerAction(index));
      rows.push(
        el(
          'div',
          { class: `px-layer-row${active ? ' is-active' : ''}`, attrs: { 'data-layer-index': String(index) } },
          visibility,
          name,
        ),
      );
    }
    this.layerListEl.replaceChildren(...rows);
  }

  /** Rectangulo de seleccion que se dibuja (durante el arrastre puede moverse). */
  private displaySelection(): PixelRect | null {
    const doc = this.doc;
    const drag = this.selectDrag;
    if (!doc) return null;
    if (drag && drag.mode === 'move' && drag.moveData) {
      const movedX = clamp(
        drag.originX + drag.currentX - drag.startX,
        0,
        Math.max(0, doc.width - drag.moveData.width),
      );
      const movedY = clamp(
        drag.originY + drag.currentY - drag.startY,
        0,
        Math.max(0, doc.height - drag.moveData.height),
      );
      return { x: movedX, y: movedY, width: drag.moveData.width, height: drag.moveData.height };
    }
    return this.selection;
  }

  private drawCanvas(): void {
    const doc = this.doc;
    const canvas = this.canvas;
    if (!doc) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const display = compositeDocument(doc);
    const drag = this.selectDrag;
    if (drag && drag.mode === 'move' && drag.moveData) {
      const preview = this.displaySelection();
      if (preview) {
        clearRect(display, {
          x: drag.originX,
          y: drag.originY,
          width: drag.moveData.width,
          height: drag.moveData.height,
        });
        blitBuffer(display, drag.moveData, preview.x, preview.y);
      }
    }
    const pixelWidth = doc.width * this.zoom;
    const pixelHeight = doc.height * this.zoom;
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
    if (this.sourceCanvas.width !== doc.width || this.sourceCanvas.height !== doc.height) {
      this.sourceCanvas.width = doc.width;
      this.sourceCanvas.height = doc.height;
    }
    const sourceContext = this.sourceCanvas.getContext('2d');
    if (sourceContext) {
      const clamped = new Uint8ClampedArray(doc.width * doc.height * 4);
      clamped.set(display.data);
      sourceContext.putImageData(new ImageData(clamped, doc.width, doc.height), 0, 0);
      context.drawImage(this.sourceCanvas, 0, 0, pixelWidth, pixelHeight);
    }

    if (this.grid && this.zoom >= 4) {
      context.strokeStyle = 'rgba(11, 16, 22, 0.24)';
      context.lineWidth = 1;
      context.beginPath();
      for (let x = 1; x < doc.width; x++) {
        const px = x * this.zoom + 0.5;
        context.moveTo(px, 0);
        context.lineTo(px, pixelHeight);
      }
      for (let y = 1; y < doc.height; y++) {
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

    const frameBounds = this.activeFrameRect();
    if (frameBounds) {
      const grid = this.spriteGrid;
      const frameCellWidth = grid.frameWidth * this.zoom;
      const frameCellHeight = grid.frameHeight * this.zoom;
      const fx = frameBounds.x * this.zoom;
      const fy = frameBounds.y * this.zoom;
      const fw = frameBounds.width * this.zoom;
      const fh = frameBounds.height * this.zoom;
      context.save();
      // Atenuar el resto de la hoja para destacar el fotograma activo.
      context.fillStyle = 'rgba(7, 11, 16, 0.45)';
      context.beginPath();
      context.rect(0, 0, pixelWidth, pixelHeight);
      context.rect(fx, fy, fw, fh);
      context.fill('evenodd');
      // Separacion entre fotogramas.
      context.strokeStyle = 'rgba(7, 11, 16, 0.85)';
      context.lineWidth = 2;
      context.beginPath();
      for (let col = 1; col < grid.columns; col++) {
        const lineX = col * frameCellWidth;
        context.moveTo(lineX, 0);
        context.lineTo(lineX, pixelHeight);
      }
      for (let row = 1; row < grid.rows; row++) {
        const lineY = row * frameCellHeight;
        context.moveTo(0, lineY);
        context.lineTo(pixelWidth, lineY);
      }
      context.stroke();
      // Marco del fotograma activo.
      context.strokeStyle = '#4c8dff';
      context.lineWidth = 3;
      context.strokeRect(fx + 1.5, fy + 1.5, Math.max(1, fw - 3), Math.max(1, fh - 3));
      context.restore();
    }

    const selection = this.displaySelection();
    if (selection) {
      const sx = selection.x * this.zoom;
      const sy = selection.y * this.zoom;
      const sw = selection.width * this.zoom;
      const sh = selection.height * this.zoom;
      context.save();
      context.lineWidth = 2;
      context.strokeStyle = 'rgba(7, 11, 16, 0.9)';
      context.setLineDash([6, 4]);
      context.strokeRect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 2));
      context.lineDashOffset = 5;
      context.strokeStyle = '#ffffff';
      context.strokeRect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 2));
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
    const doc = this.doc;
    if (!doc) return;
    const maxZoom = maxZoomFor(doc.width, doc.height);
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
    const doc = this.doc;
    if (!doc) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    let x = Math.floor(((event.clientX - rect.left) / rect.width) * doc.width);
    let y = Math.floor(((event.clientY - rect.top) / rect.height) * doc.height);
    if (clampToBounds) {
      x = clamp(x, 0, doc.width - 1);
      y = clamp(y, 0, doc.height - 1);
    }
    return { x, y };
  }

  private handlePointerDown(event: PointerEvent): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    if (!doc || !active || this.stroke || this.pan || this.selectDrag || this.saving) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const cell = this.eventCell(event, false);
    if (!cell) return;
    if (cell.x < 0 || cell.y < 0 || cell.x >= doc.width || cell.y >= doc.height) return;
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

    // Modo spritesheet: tocar otro fotograma lo selecciona en lugar de pintar
    // (la herramienta Selección sí sigue para seleccionar en la hoja completa).
    if (this.isGridDocument()) {
      const hitFrame = frameAtCellInGrid(this.spriteGrid, cell.x, cell.y);
      if (hitFrame !== null && hitFrame !== this.activeFrame) {
        this.setActiveFrame(hitFrame);
        if (this.tool !== 'select') return;
      }
    }
    const bounds = this.activeFrameRect();

    if (this.tool === 'select') {
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Algunos navegadores antiguos no admiten captura de puntero.
      }
      const previousSelection = this.selection;
      if (previousSelection && rectContains(previousSelection, cell.x, cell.y)) {
        const moveData = cropBuffer(active, previousSelection);
        if (!moveData) return;
        this.selectDrag = {
          pointerId: event.pointerId,
          mode: 'move',
          startX: cell.x,
          startY: cell.y,
          currentX: cell.x,
          currentY: cell.y,
          previousSelection,
          moveData,
          originX: previousSelection.x,
          originY: previousSelection.y,
        };
      } else {
        this.selectDrag = {
          pointerId: event.pointerId,
          mode: 'marquee',
          startX: cell.x,
          startY: cell.y,
          currentX: cell.x,
          currentY: cell.y,
          previousSelection,
          moveData: null,
          originX: cell.x,
          originY: cell.y,
        };
        this.selection = normalizeCellRect(cell.x, cell.y, cell.x, cell.y, doc.width, doc.height);
      }
      this.drawCanvas();
      this.renderControls();
      return;
    }

    if (this.tool === 'fill') {
      const snapshot = snapshotDocument(doc);
      if (floodFill(active, cell.x, cell.y, this.color, bounds ?? undefined)) {
        this.pushUndo(snapshot);
        this.refreshDirtyFromData();
        this.drawCanvas();
        this.renderControls();
        this.emitState();
      }
      return;
    }
    if (this.tool === 'eyedropper') {
      const composite = compositeDocument(doc);
      const picked = getPixel(composite, cell.x, cell.y);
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
    const snapshot = snapshotDocument(doc);
    const layerDataBefore = active.data.slice();
    const stroke: StrokeState = {
      pointerId: event.pointerId,
      tool,
      startX: cell.x,
      startY: cell.y,
      lastX: cell.x,
      lastY: cell.y,
      snapshot,
      layerDataBefore,
      historyPushed: false,
    };
    this.stroke = stroke;

    if (tool === 'line' || tool === 'rect') {
      this.applyShapeStroke(stroke, cell.x, cell.y);
      return;
    }
    const color = tool === 'pencil' ? this.color : TRANSPARENT;
    if (bounds) {
      this.drawInFrame(active, bounds, (frame) => {
        drawBrushPoint(frame, cell.x - bounds.x, cell.y - bounds.y, color, this.brushSize, this.mirrorOptions());
      });
    } else {
      drawBrushPoint(active, cell.x, cell.y, color, this.brushSize, this.mirrorOptions());
    }
    if (!bytesEqual(layerDataBefore, active.data)) {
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
    const drag = this.selectDrag;
    if (drag && event.pointerId === drag.pointerId) {
      const cell = this.eventCell(event, true);
      if (!cell) return;
      event.preventDefault();
      this.updateSelectDrag(drag, cell.x, cell.y);
      this.drawCanvas();
      this.renderControls();
      return;
    }
    const stroke = this.stroke;
    const active = this.activeBuffer();
    if (!stroke || !active || event.pointerId !== stroke.pointerId) return;
    const rawCell = this.eventCell(event, true);
    if (!rawCell) return;
    event.preventDefault();
    const bounds = this.activeFrameRect();
    const cell = bounds
      ? {
          x: clamp(rawCell.x, bounds.x, bounds.x + bounds.width - 1),
          y: clamp(rawCell.y, bounds.y, bounds.y + bounds.height - 1),
        }
      : rawCell;

    if (stroke.tool === 'line' || stroke.tool === 'rect') {
      if (cell.x === stroke.lastX && cell.y === stroke.lastY) return;
      this.applyShapeStroke(stroke, cell.x, cell.y);
      return;
    }
    if (cell.x === stroke.lastX && cell.y === stroke.lastY) return;
    const color = stroke.tool === 'pencil' ? this.color : TRANSPARENT;
    if (bounds) {
      this.drawInFrame(active, bounds, (frame) => {
        drawBrushLine(
          frame,
          stroke.lastX - bounds.x,
          stroke.lastY - bounds.y,
          cell.x - bounds.x,
          cell.y - bounds.y,
          color,
          this.brushSize,
          this.mirrorOptions(),
        );
      });
    } else {
      drawBrushLine(
        active,
        stroke.lastX,
        stroke.lastY,
        cell.x,
        cell.y,
        color,
        this.brushSize,
        this.mirrorOptions(),
      );
    }
    if (!bytesEqual(stroke.layerDataBefore, active.data)) {
      if (!stroke.historyPushed) {
        this.pushUndo(stroke.snapshot);
        stroke.historyPushed = true;
      }
      this.dirty = true;
    }
    stroke.lastX = cell.x;
    stroke.lastY = cell.y;
    this.drawCanvas();
    this.renderControls();
  }

  private updateSelectDrag(drag: SelectDragState, x: number, y: number): void {
    const doc = this.doc;
    if (!doc) return;
    if (drag.mode === 'marquee') {
      this.selection = normalizeCellRect(drag.startX, drag.startY, x, y, doc.width, doc.height);
    } else {
      drag.currentX = x;
      drag.currentY = y;
    }
  }

  private applyShapeStroke(stroke: StrokeState, x: number, y: number): void {
    const active = this.activeBuffer();
    if (!active) return;
    active.data.set(stroke.layerDataBefore);
    const mirror = this.mirrorOptions();
    const paint = (target: PixelBuffer, originX: number, originY: number): void => {
      if (stroke.tool === 'line') {
        drawBrushLine(
          target,
          stroke.startX - originX,
          stroke.startY - originY,
          x - originX,
          y - originY,
          this.color,
          this.brushSize,
          mirror,
        );
      } else {
        drawRect(
          target,
          stroke.startX - originX,
          stroke.startY - originY,
          x - originX,
          y - originY,
          this.color,
          false,
          mirror,
        );
      }
    };
    const bounds = this.activeFrameRect();
    if (bounds) {
      this.drawInFrame(active, bounds, (frame) => paint(frame, bounds.x, bounds.y));
    } else {
      paint(active, 0, 0);
    }
    stroke.lastX = x;
    stroke.lastY = y;
    if (!bytesEqual(stroke.layerDataBefore, active.data)) {
      if (!stroke.historyPushed) {
        this.pushUndo(stroke.snapshot);
        stroke.historyPushed = true;
      }
      this.dirty = true;
    } else {
      this.refreshDirtyFromData();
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
    const drag = this.selectDrag;
    if (drag && event.pointerId === drag.pointerId) {
      const cell = this.eventCell(event, true);
      if (cell) this.updateSelectDrag(drag, cell.x, cell.y);
      this.finishSelectDrag(false);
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
    const drag = this.selectDrag;
    if (drag && event.pointerId === drag.pointerId) {
      this.finishSelectDrag(true);
      return;
    }
    const stroke = this.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    this.finishStroke();
  }

  private finishSelectDrag(cancelled: boolean): void {
    const drag = this.selectDrag;
    if (!drag) return;
    this.selectDrag = null;
    try {
      this.canvas.releasePointerCapture(drag.pointerId);
    } catch {
      // La captura ya no estaba activa.
    }
    const doc = this.doc;
    if (cancelled) {
      this.selection = drag.previousSelection;
      this.drawCanvas();
      this.renderControls();
      return;
    }
    if (drag.mode === 'move' && drag.moveData && doc) {
      const dx = drag.currentX - drag.startX;
      const dy = drag.currentY - drag.startY;
      if (dx === 0 && dy === 0) {
        this.selection = drag.previousSelection;
      } else {
        const active = this.activeBuffer();
        if (active) {
          const newX = clamp(drag.originX + dx, 0, Math.max(0, doc.width - drag.moveData.width));
          const newY = clamp(drag.originY + dy, 0, Math.max(0, doc.height - drag.moveData.height));
          const snapshot = snapshotDocument(doc);
          clearRect(active, {
            x: drag.originX,
            y: drag.originY,
            width: drag.moveData.width,
            height: drag.moveData.height,
          });
          blitBuffer(active, drag.moveData, newX, newY);
          this.pushUndo(snapshot);
          this.selection = {
            x: newX,
            y: newY,
            width: drag.moveData.width,
            height: drag.moveData.height,
          };
          this.refreshDirtyFromData();
        }
      }
    }
    this.drawCanvas();
    this.renderControls();
    this.emitState();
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

  private undo(): void {
    const doc = this.doc;
    if (!doc) return;
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(this.archiveSnapshot(snapshotDocument(doc)));
    restoreDocument(doc, previous.snapshot);
    this.afterHistoryChange();
  }

  private redo(): void {
    const doc = this.doc;
    if (!doc) return;
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.archiveSnapshot(snapshotDocument(doc)));
    restoreDocument(doc, next.snapshot);
    this.afterHistoryChange();
  }

  private afterHistoryChange(): void {
    const doc = this.doc;
    if (doc && this.selection) {
      this.selection = clampRect(this.selection, doc.width, doc.height);
    }
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  private refreshDirtyFromData(): void {
    const doc = this.doc;
    if (!doc) {
      this.dirty = false;
      return;
    }
    if (!this.savedData) {
      this.dirty = true;
      return;
    }
    this.dirty = !bytesEqual(this.savedData, compositeDocument(doc).data);
  }

  // -------------------------------------------------------------------------
  // Seleccion y capas
  // -------------------------------------------------------------------------

  private copySelection(): boolean {
    const active = this.activeBuffer();
    const selection = this.selection;
    if (!active || !selection) return false;
    const cropped = cropBuffer(active, selection);
    if (!cropped) return false;
    this.clipboard = cropped;
    this.setStatus(`Selección copiada (${cropped.width}×${cropped.height} px).`, 'ok');
    this.renderControls();
    this.emitState();
    return true;
  }

  private cutSelection(): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const selection = this.selection;
    if (!doc || !active || !selection) return;
    const cropped = cropBuffer(active, selection);
    if (!cropped) return;
    this.clipboard = cropped;
    const snapshot = snapshotDocument(doc);
    if (clearRect(active, selection)) {
      this.pushUndo(snapshot);
      this.refreshDirtyFromData();
    }
    this.setStatus(`Selección cortada (${cropped.width}×${cropped.height} px).`, 'ok');
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private pasteClipboard(): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const clipboard = this.clipboard;
    if (!doc || !active || !clipboard) return;
    const destX = this.selection
      ? this.selection.x
      : Math.floor(Math.max(0, doc.width - clipboard.width) / 2);
    const destY = this.selection
      ? this.selection.y
      : Math.floor(Math.max(0, doc.height - clipboard.height) / 2);
    const snapshot = snapshotDocument(doc);
    if (!blitBuffer(active, clipboard, destX, destY)) {
      this.setStatus('La selección pegada queda fuera del lienzo.', 'error');
      return;
    }
    this.pushUndo(snapshot);
    this.selection = clampRect(
      { x: destX, y: destY, width: clipboard.width, height: clipboard.height },
      doc.width,
      doc.height,
    );
    this.refreshDirtyFromData();
    this.setStatus(`Selección pegada en (${destX}, ${destY}).`, 'ok');
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private deleteSelection(): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const selection = this.selection;
    if (!doc || !active || !selection) return;
    const snapshot = snapshotDocument(doc);
    if (clearRect(active, selection)) {
      this.pushUndo(snapshot);
      this.refreshDirtyFromData();
    }
    this.setStatus('Selección borrada.', null);
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private deselect(): void {
    if (!this.selection) return;
    this.selection = null;
    this.drawCanvas();
    this.renderControls();
    this.emitState();
  }

  private selectLayerAction(index: number): void {
    const doc = this.doc;
    if (!doc || !setActiveLayer(doc, index)) return;
    this.drawCanvas();
    this.renderControls();
    this.renderLayers();
    this.emitState();
  }

  private toggleLayerVisibilityAction(index: number): void {
    const doc = this.doc;
    if (!doc) return;
    const snapshot = snapshotDocument(doc);
    if (!toggleLayerVisibility(doc, index)) return;
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  private addLayerAction(): void {
    const doc = this.doc;
    if (!doc) return;
    const snapshot = snapshotDocument(doc);
    if (!addLayer(doc)) {
      this.setStatus(`Máximo de ${MAX_LAYERS} capas alcanzado.`, 'error');
      return;
    }
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  private duplicateLayerAction(): void {
    const doc = this.doc;
    if (!doc) return;
    const snapshot = snapshotDocument(doc);
    if (!duplicateActiveLayer(doc)) {
      this.setStatus(`Máximo de ${MAX_LAYERS} capas alcanzado.`, 'error');
      return;
    }
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  private moveLayerAction(delta: -1 | 1): void {
    const doc = this.doc;
    if (!doc) return;
    const snapshot = snapshotDocument(doc);
    if (!moveActiveLayer(doc, delta)) return;
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  private deleteLayerAction(): void {
    const doc = this.doc;
    if (!doc) return;
    const snapshot = snapshotDocument(doc);
    if (!deleteActiveLayer(doc)) return;
    this.pushUndo(snapshot);
    if (this.selection) this.selection = clampRect(this.selection, doc.width, doc.height);
    this.refreshDirtyFromData();
    this.renderAll();
    this.emitState();
  }

  // -------------------------------------------------------------------------
  // Fotogramas del spritesheet (modo sprite)
  // -------------------------------------------------------------------------

  private flipFrameAction(horizontal: boolean): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const rect = this.activeFrameRect();
    if (!doc || !active || !rect) return;
    const snapshot = snapshotDocument(doc);
    const changed = horizontal
      ? flipFrameHorizontalInGrid(active, this.spriteGrid, this.activeFrame)
      : flipFrameVerticalInGrid(active, this.spriteGrid, this.activeFrame);
    if (!changed) return;
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.setStatus(
      `${this.frameDescription()} volteado ${horizontal ? 'horizontalmente' : 'verticalmente'}.`,
      'ok',
    );
    this.renderAll();
    this.emitState();
  }

  private copyFrameAction(): void {
    const active = this.activeBuffer();
    const rect = this.activeFrameRect();
    if (!active || !rect) return;
    const frame = extractFrameInGrid(active, this.spriteGrid, this.activeFrame);
    if (!frame) return;
    this.frameClipboard = frame;
    this.setStatus(`${this.frameDescription()} copiado.`, 'ok');
    this.renderSpritePanel();
    this.emitState();
  }

  private pasteFrameAction(): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const rect = this.activeFrameRect();
    const clipboard = this.frameClipboard;
    if (!doc || !active || !rect || !clipboard) return;
    if (
      clipboard.width !== this.spriteGrid.frameWidth ||
      clipboard.height !== this.spriteGrid.frameHeight
    ) {
      const message = `El ${this.mode === 'tileset' ? 'tile' : 'fotograma'} copiado mide ${clipboard.width}×${clipboard.height} px y la rejilla actual usa ${this.spriteGrid.frameWidth}×${this.spriteGrid.frameHeight} px.`;
      this.setStatus(message, 'error');
      this.emitState();
      return;
    }
    const snapshot = snapshotDocument(doc);
    if (!writeFrameInGrid(active, this.spriteGrid, this.activeFrame, clipboard)) return;
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.setStatus(`Contenido pegado en ${this.frameDescription()}.`, 'ok');
    this.renderAll();
    this.emitState();
  }

  private clearFrameAction(): void {
    const doc = this.doc;
    const active = this.activeBuffer();
    const rect = this.activeFrameRect();
    if (!doc || !active || !rect) return;
    const snapshot = snapshotDocument(doc);
    if (!clearFrameInGrid(active, this.spriteGrid, this.activeFrame)) {
      this.setStatus(`${this.frameDescription()} ya está vacío.`, null);
      return;
    }
    this.pushUndo(snapshot);
    this.refreshDirtyFromData();
    this.setStatus(`${this.frameDescription()} vaciado.`, 'ok');
    this.renderAll();
    this.emitState();
  }

  // -------------------------------------------------------------------------
  // Guardado en la biblioteca
  // -------------------------------------------------------------------------

  private async save(): Promise<void> {
    const doc = this.doc;
    const service = this.options.getService();
    if (!doc) return;
    if (this.saving) return;
    if (!service) {
      this.setStatus('La biblioteca todavía no está lista.', 'error');
      return;
    }

    // Guardar aplana las capas visibles en un PNG RGBA.
    const buffer = compositeDocument(doc);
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

      this.handleSaved(outcome.item, !editingExisting, doc, savedBytes);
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
    targetDoc: PixelDocument,
    savedBytes: Uint8Array,
  ): void {
    if (this.doc === targetDoc) {
      this.editingId = item.id;
      this.editingImported = item.origin === 'imported';
      this.editingBuiltin = item.origin === 'builtin';
      this.sourceValue = `item:${item.id}`;
      this.sourceName = item.name;
      this.savedData = savedBytes;
      this.dirty = !bytesEqual(savedBytes, compositeDocument(targetDoc).data);
      this.nameInput.value = item.name;
      this.categorySelect.value = this.fixedCategory() ?? item.category;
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
