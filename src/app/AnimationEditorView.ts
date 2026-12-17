// Vista del editor de animaciones (Fase 4, D-024). Edita las animaciones del
// borrador del proyecto (AnimationDef) con línea de tiempo, onion skin, vista
// previa, cuatro direcciones y exportación de tira PNG + metadatos JSON.
// Solo DOM y Canvas 2D; las operaciones puras viven en src/editor/animationOps.ts.

import type { AnimationDef, Project } from '../projects/model';
import {
  addAnimationFrame,
  animationDurationMs,
  animationKeyPrefix,
  animationMetadata,
  composeAnimationStrip,
  createAnimation,
  createWalkDirectionAnimations,
  directionSiblingsForAnimation,
  duplicateAnimation,
  moveAnimationFrame,
  removeAnimation,
  removeAnimationFrame,
  replaceAnimation,
  setAnimationFrameAt,
  uniqueAnimationKey,
  updateAnimation,
  type AnimationOpResult,
} from '../editor/animationOps';
import { encodePixelBufferPng } from '../editor/pngCodec';
import type { PixelBuffer } from '../editor/pixelOps';
import {
  extractFrameInGrid,
  frameLabelInGrid,
  gridForSize,
  gridFrameCount,
  gridLabel,
  gridProblem,
  suggestGridForSize,
  type SpriteGrid,
} from '../editor/spriteOps';
import { slugifyResourceName } from '../library/importResource';
import type { LibraryItem } from '../library/model';

export interface AnimationApplyResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface AnimationEditorOptions {
  /** Borrador actual del proyecto (compartido con el editor de mapas). */
  readonly getProject: () => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  /** Sustituye las animaciones del borrador (pasa por la validación e historial del proyecto). */
  readonly applyAnimations: (
    animations: readonly AnimationDef[],
    message: string,
  ) => AnimationApplyResult;
  /** Asigna las cuatro animaciones de caminar del protagonista. */
  readonly applyPlayerWalk: (
    walk: Project['player']['walkAnimations'],
    message: string,
  ) => AnimationApplyResult;
  readonly onLog?: (message: string, tone: 'info' | 'ok' | 'error') => void;
  readonly onStateChange?: () => void;
}

export interface AnimationEditorContext {
  readonly animationKey: string;
  readonly frames: number;
  readonly frameRate: number;
  readonly repeatLabel: string;
  readonly playing: boolean;
  readonly onion: boolean;
  readonly gridLabel: string | null;
}

type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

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

function field(labelText: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  const label = el('label', { class: 'lib-field' }, el('span', { class: 'lib-field-label', text: labelText }), control);
  if (hint) label.append(el('span', { class: 'lib-field-hint', text: hint }));
  return label;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadImageRgba(url: string): Promise<PixelBuffer | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.addEventListener('load', () => {
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (width <= 0 || height <= 0) {
        resolve(null);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        resolve(null);
        return;
      }
      context.drawImage(image, 0, 0);
      try {
        const imageData = context.getImageData(0, 0, width, height);
        resolve({ width, height, data: new Uint8Array(imageData.data) });
      } catch {
        resolve(null);
      }
    });
    image.addEventListener('error', () => resolve(null));
    image.src = url;
  });
}

function triggerDownload(bytes: Uint8Array, mime: string, fileName: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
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
}

interface SheetCacheEntry {
  readonly url: string;
  readonly buffer: PixelBuffer;
}

export class AnimationEditorView {
  private project: Project | null = null;
  private selectedKey: string | null = null;
  private activeIndex = 0;
  private pickedFrame = 0;
  private readonly grids = new Map<string, SpriteGrid>();
  private readonly sheetCache = new Map<string, SheetCacheEntry>();
  private loadingResourceId: string | null = null;
  private sheetBuffer: PixelBuffer | null = null;

  private playing = false;
  private playTimer: number | null = null;
  private playIndex = 0;
  private playPasses = 0;
  private onion = true;
  private confirmDelete = false;

  // Elementos
  private statusEl!: HTMLParagraphElement;
  private listEl!: HTMLDivElement;
  private newBtn!: HTMLButtonElement;
  private duplicateBtn!: HTMLButtonElement;
  private deleteBtn!: HTMLButtonElement;
  private directionsBtn!: HTMLButtonElement;
  private playerBtn!: HTMLButtonElement;
  private exportPngBtn!: HTMLButtonElement;
  private exportJsonBtn!: HTMLButtonElement;
  private keyInput!: HTMLInputElement;
  private sheetSelect!: HTMLSelectElement;
  private gridWidthInput!: HTMLInputElement;
  private gridHeightInput!: HTMLInputElement;
  private gridApplyBtn!: HTMLButtonElement;
  private gridInfoEl!: HTMLParagraphElement;
  private frameRateInput!: HTMLInputElement;
  private loopCheckbox!: HTMLInputElement;
  private repeatRow!: HTMLLabelElement;
  private repeatInput!: HTMLInputElement;
  private saveFormBtn!: HTMLButtonElement;
  private formEl!: HTMLDivElement;
  private previewCanvas!: HTMLCanvasElement;
  private previewLabel!: HTMLSpanElement;
  private playBtn!: HTMLButtonElement;
  private onionCheckbox!: HTMLInputElement;
  private previewMetaEl!: HTMLParagraphElement;
  private timelineEl!: HTMLDivElement;
  private timelineLabel!: HTMLSpanElement;
  private removeFrameBtn!: HTMLButtonElement;
  private moveLeftBtn!: HTMLButtonElement;
  private moveRightBtn!: HTMLButtonElement;
  private addFrameBtn!: HTMLButtonElement;
  private replaceFrameBtn!: HTMLButtonElement;
  private pickerEl!: HTMLDivElement;
  private pickerLabel!: HTMLParagraphElement;
  private hintEl!: HTMLParagraphElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: AnimationEditorOptions,
  ) {}

  init(): void {
    this.root.replaceChildren();
    this.buildUi();
    this.syncFromProject(true);
    this.renderAll();
  }

  onShow(): void {
    this.syncFromProject();
    this.renderAll();
    this.ensureSheetLoaded();
  }

  onHide(): void {
    this.stopPlayback();
    this.confirmDelete = false;
  }

  getContext(): AnimationEditorContext | null {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation) return null;
    return {
      animationKey: animation.key,
      frames: animation.frames.length,
      frameRate: animation.frameRate,
      repeatLabel: animation.repeat === -1 ? 'Bucle infinito' : `${animation.repeat} repeticiones`,
      playing: this.playing,
      onion: this.onion,
      gridLabel: grid ? gridLabel(grid) : null,
    };
  }

  /** Refresca desde el borrador si cambió (guardar, descartar, deshacer del mapa…). */
  syncFromProject(force = false): void {
    const project = this.options.getProject();
    if (!force && project === this.project) return;
    const changed = this.project !== project;
    this.project = project;
    const animations = project.animations;
    if (!this.selectedKey || !animations.some((item) => item.key === this.selectedKey)) {
      this.selectedKey = animations[0]?.key ?? null;
      this.activeIndex = 0;
    }
    const animation = this.selectedAnimation();
    if (!animation) {
      this.activeIndex = 0;
      this.stopPlayback();
    } else {
      this.activeIndex = clamp(this.activeIndex, 0, Math.max(0, animation.frames.length - 1));
    }
    if (changed) {
      this.confirmDelete = false;
      this.ensureSheetLoaded();
    }
  }

  // -------------------------------------------------------------------------
  // Estado derivado
  // -------------------------------------------------------------------------

  private animations(): readonly AnimationDef[] {
    return this.project?.animations ?? [];
  }

  private selectedAnimation(): AnimationDef | null {
    if (!this.selectedKey) return null;
    return this.animations().find((item) => item.key === this.selectedKey) ?? null;
  }

  private pngItems(): readonly LibraryItem[] {
    return this.options.getLibraryItems().filter((item) => item.format === 'png');
  }

  private itemFor(resourceId: string): LibraryItem | undefined {
    return this.options.getLibraryItems().find((item) => item.id === resourceId);
  }

  private gridForResource(resourceId: string): SpriteGrid | null {
    const known = this.grids.get(resourceId);
    if (known) return known;
    const item = this.itemFor(resourceId);
    const dimensions = item?.dimensions;
    if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) return null;
    const suggested = suggestGridForSize(dimensions.width, dimensions.height);
    const grid: SpriteGrid = suggested ?? {
      frameWidth: dimensions.width,
      frameHeight: dimensions.height,
      columns: 1,
      rows: 1,
    };
    this.grids.set(resourceId, grid);
    return grid;
  }

  private previewFrameIndex(): number {
    const animation = this.selectedAnimation();
    if (!animation) return 0;
    return this.playing ? clamp(this.playIndex, 0, animation.frames.length - 1) : clamp(this.activeIndex, 0, animation.frames.length - 1);
  }

  private animationFrameBuffer(frameIndex: number): PixelBuffer | null {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid || !this.sheetBuffer) return null;
    if (this.sheetBuffer.width !== grid.frameWidth * grid.columns || this.sheetBuffer.height !== grid.frameHeight * grid.rows) {
      return null;
    }
    return extractFrameInGrid(this.sheetBuffer, grid, frameIndex);
  }

  private ensureSheetLoaded(): void {
    const animation = this.selectedAnimation();
    if (!animation) {
      this.sheetBuffer = null;
      this.loadingResourceId = null;
      return;
    }
    const resourceId = animation.resourceId;
    const item = this.itemFor(resourceId);
    if (!item || item.format !== 'png' || !item.previewUrl) {
      this.sheetBuffer = null;
      this.loadingResourceId = null;
      return;
    }
    const cached = this.sheetCache.get(resourceId);
    if (cached && cached.url === item.previewUrl) {
      this.sheetBuffer = cached.buffer;
      this.loadingResourceId = null;
      return;
    }
    if (this.loadingResourceId === resourceId) return;
    this.loadingResourceId = resourceId;
    this.sheetBuffer = null;
    const url = item.previewUrl;
    void loadImageRgba(url).then((buffer) => {
      if (this.loadingResourceId === resourceId) this.loadingResourceId = null;
      if (!buffer) {
        if (this.selectedAnimation()?.resourceId === resourceId) {
          this.setStatus('No se pudo cargar la imagen del spritesheet.', 'error');
          this.renderAll();
        }
        return;
      }
      // Rejilla inicial para la hoja si aún no se ha ajustado en esta sesión.
      if (!this.grids.has(resourceId)) {
        const suggested = suggestGridForSize(buffer.width, buffer.height);
        this.grids.set(
          resourceId,
          suggested ?? { frameWidth: buffer.width, frameHeight: buffer.height, columns: 1, rows: 1 },
        );
      }
      this.sheetCache.set(resourceId, { url, buffer });
      if (this.selectedAnimation()?.resourceId === resourceId) {
        this.sheetBuffer = buffer;
        this.renderAll();
        this.emitState();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Construcción de la interfaz
  // -------------------------------------------------------------------------

  private buildUi(): void {
    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'animation-status', hidden: '' },
    });

    const header = el(
      'div',
      { class: 'ed-head' },
      el(
        'div',
        { class: 'ed-head-row' },
        el('span', { class: 'ed-label', text: 'Animación' }),
        (this.listEl = el('div', {
          class: 'an-list',
          attrs: { role: 'group', 'aria-label': 'Animaciones del proyecto' },
        })),
      ),
      el(
        'div',
        { class: 'an-actions' },
        (this.newBtn = el('button', { class: 'btn btn-small btn-primary', text: 'Nueva', attrs: { type: 'button' } })),
        (this.duplicateBtn = el('button', { class: 'btn btn-small', text: 'Duplicar', attrs: { type: 'button' } })),
        (this.deleteBtn = el('button', { class: 'btn btn-small btn-danger', text: 'Eliminar', attrs: { type: 'button' } })),
        (this.directionsBtn = el('button', {
          class: 'btn btn-small',
          text: 'Crear 4 direcciones',
          attrs: { type: 'button', title: 'Crea <prefijo>-walk-down/left/right/up con la secuencia de caminar' },
        })),
        (this.playerBtn = el('button', {
          class: 'btn btn-small',
          text: 'Usar como caminar del protagonista',
          attrs: { type: 'button' },
        })),
        (this.exportPngBtn = el('button', {
          class: 'btn btn-small',
          text: 'Exportar spritesheet PNG',
          attrs: { type: 'button' },
        })),
        (this.exportJsonBtn = el('button', {
          class: 'btn btn-small',
          text: 'Exportar metadatos JSON',
          attrs: { type: 'button' },
        })),
      ),
    );
    this.newBtn.addEventListener('click', () => this.createNewAnimation());
    this.duplicateBtn.addEventListener('click', () => this.duplicateSelected());
    this.deleteBtn.addEventListener('click', () => this.deleteSelected());
    this.directionsBtn.addEventListener('click', () => this.createFourDirections());
    this.playerBtn.addEventListener('click', () => this.assignPlayerWalk());
    this.exportPngBtn.addEventListener('click', () => this.exportSheetPng());
    this.exportJsonBtn.addEventListener('click', () => this.exportMetadataJson());

    this.hintEl = el('p', {
      class: 'ed-hint',
      text: 'Las animaciones se guardan en el borrador del proyecto (sección Mapa) con el botón Guardar o Probar mapa. Elige una animación, ajusta su clave, spritesheet, velocidad y repetición, y edita la línea de tiempo tocando fotogramas de la hoja. La vista previa reproduce la animación con onion skin del fotograma anterior.',
    });

    this.keyInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'text', autocomplete: 'off', maxlength: '60', placeholder: 'clave-de-la-animacion' },
    });
    this.sheetSelect = el('select', { class: 'lib-input' });
    this.gridWidthInput = el('input', {
      class: 'lib-input an-grid-input',
      attrs: { type: 'number', min: '1', max: '512', step: '1', inputmode: 'numeric', 'aria-label': 'Ancho del fotograma en píxeles' },
    });
    this.gridHeightInput = el('input', {
      class: 'lib-input an-grid-input',
      attrs: { type: 'number', min: '1', max: '512', step: '1', inputmode: 'numeric', 'aria-label': 'Alto del fotograma en píxeles' },
    });
    this.gridApplyBtn = el('button', { class: 'btn btn-small', text: 'Aplicar rejilla', attrs: { type: 'button' } });
    this.gridApplyBtn.addEventListener('click', () => this.applyGridFromInputs());
    this.gridInfoEl = el('p', { class: 'ed-hint', attrs: { 'data-role': 'animation-grid-info' } });
    this.frameRateInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'number', min: '1', max: '60', step: '0.5', inputmode: 'decimal', 'aria-label': 'Velocidad en fotogramas por segundo' },
    });
    this.loopCheckbox = el('input', { attrs: { type: 'checkbox' } });
    this.loopCheckbox.addEventListener('change', () => {
      if (this.repeatRow) this.repeatRow.hidden = this.loopCheckbox.checked;
    });
    this.repeatInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'number', min: '0', max: '999', step: '1', inputmode: 'numeric', 'aria-label': 'Repeticiones adicionales' },
    });
    this.repeatRow = field('Repeticiones (0 = una sola vez)', this.repeatInput);
    this.saveFormBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Guardar cambios',
      attrs: { type: 'button' },
    });
    this.saveFormBtn.addEventListener('click', () => this.saveForm());

    this.formEl = el(
      'div',
      { class: 'lib-form' },
      field('Clave', this.keyInput, 'Identificador único de la animación (letras, números, guiones).'),
      field('Spritesheet', this.sheetSelect, 'Hoja PNG de la biblioteca de la que salen los fotogramas.'),
      el(
        'div',
        { class: 'an-grid-row' },
        field('Ancho del fotograma', this.gridWidthInput),
        field('Alto del fotograma', this.gridHeightInput),
        this.gridApplyBtn,
      ),
      this.gridInfoEl,
      field('Velocidad (fotogramas/s)', this.frameRateInput),
      el(
        'label',
        { class: 'an-check' },
        this.loopCheckbox,
        el('span', { text: 'Bucle infinito (repetir siempre)' }),
      ),
      this.repeatRow,
      this.saveFormBtn,
    );

    const propertiesPanel = el(
      'section',
      { class: 'ed-panel' },
      el('p', { class: 'ed-subtitle', text: 'Propiedades de la animación' }),
      this.formEl,
    );

    this.previewCanvas = el('canvas', {
      class: 'an-preview-canvas',
      attrs: { width: '128', height: '128', role: 'img', 'aria-label': 'Vista previa de la animación' },
    });
    this.previewLabel = el('span', { class: 'px-frame-active', text: '—' });
    this.playBtn = el('button', { class: 'btn btn-small btn-primary', text: '▶ Reproducir', attrs: { type: 'button' } });
    this.playBtn.addEventListener('click', () => {
      if (this.playing) this.stopPlayback();
      else this.startPlayback();
    });
    this.onionCheckbox = el('input', { attrs: { type: 'checkbox' } });
    this.onionCheckbox.checked = true;
    this.onionCheckbox.addEventListener('change', () => {
      this.onion = this.onionCheckbox.checked;
      this.drawPreview();
      this.emitState();
    });
    this.previewMetaEl = el('p', { class: 'ed-hint' });
    const previewPanel = el(
      'section',
      { class: 'ed-panel an-preview-panel' },
      el('p', { class: 'ed-subtitle', text: 'Vista previa' }),
      el(
        'div',
        { class: 'an-preview-body' },
        this.previewCanvas,
        el(
          'div',
          { class: 'an-preview-side' },
          el('div', { class: 'px-sprite-head' }, this.previewLabel, this.playBtn),
          el(
            'label',
            { class: 'an-check' },
            this.onionCheckbox,
            el('span', { text: 'Onion skin (fotograma anterior)' }),
          ),
          this.previewMetaEl,
        ),
      ),
    );

    this.timelineLabel = el('span', { class: 'px-frame-active', text: '—' });
    this.timelineEl = el('div', {
      class: 'an-timeline',
      attrs: { role: 'group', 'aria-label': 'Línea de tiempo de la animación' },
    });
    this.removeFrameBtn = el('button', { class: 'btn btn-small', text: 'Quitar activo', attrs: { type: 'button' } });
    this.moveLeftBtn = el('button', { class: 'btn btn-small', text: '← Mover', attrs: { type: 'button' } });
    this.moveRightBtn = el('button', { class: 'btn btn-small', text: 'Mover →', attrs: { type: 'button' } });
    this.removeFrameBtn.addEventListener('click', () => this.removeActiveFrame());
    this.moveLeftBtn.addEventListener('click', () => this.moveActiveFrame(-1));
    this.moveRightBtn.addEventListener('click', () => this.moveActiveFrame(1));

    const timelinePanel = el(
      'section',
      { class: 'ed-panel an-timeline-panel' },
      el(
        'div',
        { class: 'px-sprite-head' },
        el('span', { class: 'ed-label', text: 'Línea de tiempo' }),
        this.timelineLabel,
        el('div', { class: 'px-frame-actions' }, this.moveLeftBtn, this.moveRightBtn, this.removeFrameBtn),
      ),
      this.timelineEl,
    );

    this.pickerLabel = el('p', { class: 'ed-hint' });
    this.pickerEl = el('div', {
      class: 'an-picker',
      attrs: { role: 'group', 'aria-label': 'Fotogramas de la hoja de sprites' },
    });
    this.addFrameBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: '＋ Añadir a la línea de tiempo',
      attrs: { type: 'button' },
    });
    this.replaceFrameBtn = el('button', {
      class: 'btn btn-small',
      text: 'Reemplazar fotograma activo',
      attrs: { type: 'button' },
    });
    this.addFrameBtn.addEventListener('click', () => this.addPickedFrame());
    this.replaceFrameBtn.addEventListener('click', () => this.replaceActiveFrame());
    const pickerPanel = el(
      'section',
      { class: 'ed-panel' },
      el(
        'div',
        { class: 'px-sprite-head' },
        el('span', { class: 'ed-label', text: 'Fotogramas de la hoja' }),
        el('div', { class: 'px-frame-actions' }, this.replaceFrameBtn, this.addFrameBtn),
      ),
      this.pickerLabel,
      this.pickerEl,
    );

    const layout = el(
      'div',
      { class: 'an-layout' },
      el('div', { class: 'an-column' }, propertiesPanel, previewPanel),
      el('div', { class: 'an-column' }, timelinePanel, pickerPanel),
    );

    this.root.append(header, this.statusEl, this.hintEl, layout);
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  private renderAll(): void {
    this.renderList();
    this.renderForm();
    this.renderTimeline();
    this.renderPicker();
    this.updatePreviewControls();
    this.drawPreview();
    this.emitState();
  }

  private renderList(): void {
    const animations = this.animations();
    this.listEl.replaceChildren(
      ...animations.map((animation) => {
        const active = animation.key === this.selectedKey;
        const button = el('button', {
          class: `an-list-btn${active ? ' is-active' : ''}`,
          attrs: { type: 'button', 'aria-pressed': String(active) },
        });
        button.append(
          el('span', { class: 'an-list-key', text: animation.key }),
          el('span', {
            class: 'an-list-meta',
            text: `${animation.frames.length} fot. · ${animation.frameRate} fps · ${animation.repeat === -1 ? 'bucle' : `×${animation.repeat}`}`,
          }),
        );
        button.addEventListener('click', () => this.selectAnimation(animation.key));
        return button;
      }),
    );
    const hasSelection = this.selectedAnimation() !== null;
    this.duplicateBtn.disabled = !hasSelection || animations.length === 0;
    this.deleteBtn.disabled = animations.length === 0;
    this.deleteBtn.textContent = this.confirmDelete ? 'Confirmar eliminar' : 'Eliminar';
    this.directionsBtn.disabled = !hasSelection;
    this.playerBtn.disabled = !hasSelection;
    this.exportPngBtn.disabled = !hasSelection;
    this.exportJsonBtn.disabled = !hasSelection;
  }

  private renderForm(): void {
    const animation = this.selectedAnimation();
    const items = this.pngItems();
    const sheetValue = animation?.resourceId ?? items[0]?.id ?? '';
    this.sheetSelect.replaceChildren(
      ...items.map((item) =>
        el('option', {
          text: `${item.name}${item.dimensions ? ` (${item.dimensions.width}×${item.dimensions.height})` : ''}`,
          attrs: { value: item.id },
        }),
      ),
    );
    if (items.some((item) => item.id === sheetValue)) this.sheetSelect.value = sheetValue;
    this.sheetSelect.disabled = !animation || items.length === 0;
    this.keyInput.disabled = !animation;
    this.frameRateInput.disabled = !animation;
    this.loopCheckbox.disabled = !animation;
    this.repeatInput.disabled = !animation;
    this.saveFormBtn.disabled = !animation;
    this.gridWidthInput.disabled = !animation;
    this.gridHeightInput.disabled = !animation;
    this.gridApplyBtn.disabled = !animation;
    if (!animation) {
      this.keyInput.value = '';
      this.gridInfoEl.textContent = 'Sin animaciones en el proyecto.';
      this.previewLabel.textContent = '—';
      return;
    }
    if (document.activeElement !== this.keyInput) this.keyInput.value = animation.key;
    if (document.activeElement !== this.frameRateInput) this.frameRateInput.value = String(animation.frameRate);
    this.loopCheckbox.checked = animation.repeat === -1;
    this.repeatRow.hidden = animation.repeat === -1;
    if (document.activeElement !== this.repeatInput) {
      this.repeatInput.value = String(animation.repeat === -1 ? 0 : animation.repeat);
    }
    const grid = this.gridForResource(animation.resourceId);
    if (grid) {
      if (document.activeElement !== this.gridWidthInput) this.gridWidthInput.value = String(grid.frameWidth);
      if (document.activeElement !== this.gridHeightInput) this.gridHeightInput.value = String(grid.frameHeight);
      this.gridInfoEl.textContent = `${gridLabel(grid)}. Los fotogramas de la línea de tiempo son índices de esta rejilla.`;
    } else {
      this.gridInfoEl.textContent =
        animation.resourceId.trim().length === 0
          ? 'Elige un spritesheet.'
          : `El spritesheet «${animation.resourceId}» no está en la biblioteca.`;
    }
  }

  private renderTimeline(): void {
    const animation = this.selectedAnimation();
    this.timelineEl.replaceChildren();
    if (!animation) {
      this.timelineLabel.textContent = '—';
      this.removeFrameBtn.disabled = true;
      this.moveLeftBtn.disabled = true;
      this.moveRightBtn.disabled = true;
      return;
    }
    const shownIndex = this.playing ? this.playIndex : this.activeIndex;
    this.timelineLabel.textContent = `Fotograma ${shownIndex + 1} / ${animation.frames.length}`;
    const grid = this.gridForResource(animation.resourceId);
    animation.frames.forEach((frameIndex, position) => {
      const thumb = el('canvas', {
        class: 'px-frame-thumb',
        attrs: {
          width: String(grid?.frameWidth ?? 16),
          height: String(grid?.frameHeight ?? 16),
          'aria-hidden': 'true',
        },
      });
      this.paintFrameThumb(thumb, frameIndex);
      const button = el(
        'button',
        {
          class: `px-frame-btn an-timeline-btn${position === shownIndex && !this.playing ? ' is-active' : ''}${
            this.playing && position === this.playIndex ? ' is-playing' : ''
          }`,
          attrs: {
            type: 'button',
            'aria-label': `Fotograma ${position + 1} de la línea de tiempo: índice ${frameIndex}`,
            title: `Fotograma de la hoja #${frameIndex + 1}`,
          },
        },
        thumb,
        el('span', { class: 'px-frame-num', text: `${position + 1}` }),
        el('span', { class: 'an-timeline-src', text: `#${frameIndex + 1}` }),
      );
      button.addEventListener('click', () => this.selectTimelineFrame(position));
      this.timelineEl.append(button);
    });
    const blocked = this.isSelectedUsedByPlayer();
    this.removeFrameBtn.disabled = animation.frames.length <= 1;
    this.moveLeftBtn.disabled = this.activeIndex <= 0;
    this.moveRightBtn.disabled = this.activeIndex >= animation.frames.length - 1;
    this.removeFrameBtn.title = blocked ? 'La animación está asignada al protagonista' : '';
  }

  private paintFrameThumb(canvas: HTMLCanvasElement, frameIndex: number): void {
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const frame = this.animationFrameBuffer(frameIndex);
    if (!frame) return;
    const source = document.createElement('canvas');
    source.width = frame.width;
    source.height = frame.height;
    const sourceContext = source.getContext('2d');
    if (!sourceContext) return;
    const clamped = new Uint8ClampedArray(frame.data.length);
    clamped.set(frame.data);
    sourceContext.putImageData(new ImageData(clamped, frame.width, frame.height), 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  }

  private renderPicker(): void {
    const animation = this.selectedAnimation();
    this.pickerEl.replaceChildren();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    const ready = animation !== null && grid !== null && this.sheetBuffer !== null;
    this.addFrameBtn.disabled = !ready;
    this.replaceFrameBtn.disabled = !ready;
    if (!animation) {
      this.pickerLabel.textContent = 'Crea una animación para ver los fotogramas de la hoja.';
      return;
    }
    if (!grid) {
      this.pickerLabel.textContent = 'La hoja de sprites no está disponible.';
      return;
    }
    if (!this.sheetBuffer) {
      this.pickerLabel.textContent =
        this.loadingResourceId === animation.resourceId
          ? 'Cargando hoja de sprites…'
          : 'No se pudo cargar la hoja de sprites.';
      return;
    }
    const count = gridFrameCount(grid);
    this.pickedFrame = clamp(this.pickedFrame, 0, count - 1);
    this.pickerLabel.textContent = `${count} fotogramas en la hoja (${grid.frameWidth}×${grid.frameHeight} px). Toca uno para elegirlo y añádelo o reemplaza el activo.`;
    for (let index = 0; index < count; index += 1) {
      const thumb = el('canvas', {
        class: 'px-frame-thumb',
        attrs: {
          width: String(grid.frameWidth),
          height: String(grid.frameHeight),
          'aria-hidden': 'true',
        },
      });
      this.paintFrameThumb(thumb, index);
      const active = index === this.pickedFrame;
      const button = el(
        'button',
        {
          class: `px-frame-btn an-picker-btn${active ? ' is-active' : ''}`,
          attrs: {
            type: 'button',
            'aria-pressed': String(active),
            'aria-label': `Elegir fotograma ${frameLabelInGrid(grid, index)}`,
            title: frameLabelInGrid(grid, index),
          },
        },
        thumb,
        el('span', { class: 'px-frame-num', text: String(index + 1) }),
      );
      button.addEventListener('click', () => {
        this.pickedFrame = index;
        this.renderPicker();
        this.emitState();
      });
      this.pickerEl.append(button);
    }
  }

  private updatePreviewControls(): void {
    const animation = this.selectedAnimation();
    this.playBtn.disabled = !animation;
    this.playBtn.textContent = this.playing ? '⏸ Pausar' : '▶ Reproducir';
    this.playBtn.setAttribute('aria-pressed', String(this.playing));
    this.onionCheckbox.disabled = !animation;
    if (!animation) {
      this.previewLabel.textContent = '—';
      this.previewMetaEl.textContent = 'Sin animación seleccionada.';
      return;
    }
    const shown = this.previewFrameIndex();
    this.previewLabel.textContent = `${animation.key} · ${shown + 1}/${animation.frames.length}`;
    const repeatText = animation.repeat === -1 ? 'bucle infinito' : `${animation.repeat} repeticiones`;
    this.previewMetaEl.textContent = `${animation.frameRate} fps · ${repeatText} · ${animationDurationMs(animation)} ms por ciclo · hoja ${
      this.itemFor(animation.resourceId)?.name ?? animation.resourceId
    }`;
  }

  private checkerFill(context: CanvasRenderingContext2D, width: number, height: number): void {
    const size = 8;
    for (let y = 0; y < height; y += size) {
      for (let x = 0; x < width; x += size) {
        context.fillStyle = ((x / size + y / size) % 2 === 0) ? '#1c2634' : '#131c28';
        context.fillRect(x, y, size, size);
      }
    }
  }

  private drawPreview(): void {
    const canvas = this.previewCanvas;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    this.checkerFill(context, canvas.width, canvas.height);
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid || !this.sheetBuffer) return;
    const scale = Math.max(1, Math.floor(Math.min(canvas.width / grid.frameWidth, canvas.height / grid.frameHeight)));
    const drawWidth = grid.frameWidth * scale;
    const drawHeight = grid.frameHeight * scale;
    const offsetX = Math.floor((canvas.width - drawWidth) / 2);
    const offsetY = Math.floor((canvas.height - drawHeight) / 2);
    const paint = (frameIndex: number, alpha: number): void => {
      const frame = this.animationFrameBuffer(frameIndex);
      if (!frame) return;
      const source = document.createElement('canvas');
      source.width = frame.width;
      source.height = frame.height;
      const sourceContext = source.getContext('2d');
      if (!sourceContext) return;
      const clamped = new Uint8ClampedArray(frame.data.length);
      clamped.set(frame.data);
      sourceContext.putImageData(new ImageData(clamped, frame.width, frame.height), 0, 0);
      context.save();
      context.globalAlpha = alpha;
      context.imageSmoothingEnabled = false;
      context.drawImage(source, offsetX, offsetY, drawWidth, drawHeight);
      context.restore();
    };
    const shown = this.previewFrameIndex();
    if (this.onion && animation.frames.length > 1) {
      const prevPosition = shown > 0 ? shown - 1 : animation.repeat === -1 ? animation.frames.length - 1 : -1;
      if (prevPosition >= 0) {
        const prevIndex = animation.frames[prevPosition];
        if (prevIndex !== undefined) paint(prevIndex, 0.35);
      }
    }
    const currentIndex = animation.frames[shown];
    if (currentIndex !== undefined) paint(currentIndex, 1);
  }

  private emitState(): void {
    this.options.onStateChange?.();
  }

  private setStatus(message: string | null, tone: StatusTone): void {
    if (!this.statusEl) return;
    if (!message) {
      this.statusEl.hidden = true;
      this.statusEl.textContent = '';
      this.statusEl.classList.remove('is-ok', 'is-error');
      return;
    }
    this.statusEl.hidden = false;
    this.statusEl.textContent = message;
    this.statusEl.classList.toggle('is-ok', tone === 'ok');
    this.statusEl.classList.toggle('is-error', tone === 'error');
  }

  private log(message: string, tone: 'info' | 'ok' | 'error'): void {
    this.options.onLog?.(message, tone);
  }

  // -------------------------------------------------------------------------
  // Reproducción
  // -------------------------------------------------------------------------

  private startPlayback(): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    this.stopPlayback();
    this.playing = true;
    this.playIndex = this.activeIndex;
    this.playPasses = 0;
    const maxPlays = animation.repeat === -1 ? Number.POSITIVE_INFINITY : animation.repeat + 1;
    const interval = Math.max(16, Math.round(1000 / animation.frameRate));
    this.playTimer = window.setInterval(() => {
      const current = this.selectedAnimation();
      if (!current) {
        this.stopPlayback();
        this.drawPreview();
        return;
      }
      const nextIndex = this.playIndex + 1;
      if (nextIndex >= current.frames.length) {
        this.playPasses += 1;
        if (this.playPasses >= maxPlays) {
          this.stopPlayback();
          this.drawPreview();
          return;
        }
        this.playIndex = 0;
      } else {
        this.playIndex = nextIndex;
      }
      this.renderTimeline();
      this.updatePreviewControls();
      this.drawPreview();
    }, interval);
    this.renderTimeline();
    this.updatePreviewControls();
    this.drawPreview();
    this.emitState();
  }

  private stopPlayback(): void {
    if (this.playTimer !== null) {
      window.clearInterval(this.playTimer);
      this.playTimer = null;
    }
    if (!this.playing) return;
    this.playing = false;
    this.playIndex = this.activeIndex;
    this.updatePreviewControls();
    this.drawPreview();
    this.renderTimeline();
  }

  // -------------------------------------------------------------------------
  // Acciones de lista y formulario
  // -------------------------------------------------------------------------

  private selectAnimation(key: string): void {
    if (this.selectedKey === key) return;
    this.stopPlayback();
    this.selectedKey = key;
    this.activeIndex = 0;
    this.playIndex = 0;
    this.pickedFrame = 0;
    this.confirmDelete = false;
    this.sheetBuffer = null;
    this.setStatus(null, null);
    this.renderAll();
    this.ensureSheetLoaded();
  }

  private isSelectedUsedByPlayer(): boolean {
    const key = this.selectedKey;
    if (!key || !this.project) return false;
    return Object.values(this.project.player.walkAnimations).includes(key);
  }

  private fail(message: string): void {
    this.setStatus(message, 'error');
    this.log(message, 'error');
  }

  private succeed(message: string): void {
    this.setStatus(message, 'ok');
    this.log(message, 'ok');
    this.options.onStateChange?.();
  }

  private applyAnimations(animations: readonly AnimationDef[], message: string): boolean {
    const outcome = this.options.applyAnimations(animations, message);
    if (!outcome.ok) {
      this.fail(outcome.error ?? 'No se pudo actualizar la animación.');
      return false;
    }
    this.syncFromProject();
    this.succeed(message);
    this.renderAll();
    return true;
  }

  private createNewAnimation(): void {
    const animations = this.animations();
    const items = this.pngItems();
    const current = this.selectedAnimation();
    const resourceId = current?.resourceId ?? items[0]?.id ?? '';
    if (resourceId.trim().length === 0) {
      this.fail('No hay ningún spritesheet PNG en la biblioteca para crear la animación.');
      return;
    }
    const grid = this.gridForResource(resourceId);
    const frame = grid ? clamp(this.pickedFrame, 0, gridFrameCount(grid) - 1) : 0;
    const result = createAnimation(animations, {
      key: uniqueAnimationKey(animations, 'animacion'),
      resourceId,
      frames: [frame],
      frameRate: current?.frameRate ?? 8,
      repeat: -1,
    });
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    this.selectedKey = result.animation.key;
    this.activeIndex = 0;
    this.playIndex = 0;
    this.confirmDelete = false;
    if (this.applyAnimations(result.animations, `Animación «${result.animation.key}» creada.`)) {
      this.sheetBuffer = null;
      this.ensureSheetLoaded();
    }
  }

  private duplicateSelected(): void {
    const key = this.selectedKey;
    if (!key) return;
    const result = duplicateAnimation(this.animations(), key);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    this.selectedKey = result.animation.key;
    this.activeIndex = 0;
    this.playIndex = 0;
    this.applyAnimations(result.animations, `Animación duplicada como «${result.animation.key}».`);
  }

  private deleteSelected(): void {
    const key = this.selectedKey;
    if (!key) return;
    if (this.isSelectedUsedByPlayer()) {
      this.fail('No se puede eliminar: la animación está asignada al protagonista. Asigna otras antes de eliminarla.');
      return;
    }
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      this.renderList();
      this.setStatus(`Pulsa «Confirmar eliminar» para borrar «${key}».`, null);
      return;
    }
    this.confirmDelete = false;
    const result = removeAnimation(this.animations(), key);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    const remaining = result.animations;
    this.selectedKey = remaining[0]?.key ?? null;
    this.activeIndex = 0;
    this.playIndex = 0;
    this.stopPlayback();
    this.applyAnimations(remaining, `Animación «${key}» eliminada.`);
  }

  private saveForm(): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    const key = this.keyInput.value.trim();
    const resourceId = this.sheetSelect.value;
    const frameRate = Number(this.frameRateInput.value);
    const repeat = this.loopCheckbox.checked ? -1 : Number(this.repeatInput.value);
    const grid = this.gridForResource(resourceId);
    if (grid) {
      const count = gridFrameCount(grid);
      const outOfRange = animation.frames.find((frame) => frame < 0 || frame >= count);
      if (outOfRange !== undefined) {
        this.fail(
          `El fotograma de la hoja #${outOfRange + 1} no existe en «${this.itemFor(resourceId)?.name ?? resourceId}» (${count} fotogramas con la rejilla actual).`,
        );
        return;
      }
    }
    const result = updateAnimation(this.animations(), animation.key, {
      key,
      resourceId,
      frames: animation.frames,
      frameRate,
      repeat,
    });
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    const previousKey = animation.key;
    this.selectedKey = result.animation.key;
    if (resourceId !== animation.resourceId) this.sheetBuffer = null;
    const message =
      previousKey === result.animation.key
        ? `Animación «${result.animation.key}» actualizada.`
        : `Animación «${previousKey}» renombrada a «${result.animation.key}».`;
    if (this.applyAnimations(result.animations, message)) this.ensureSheetLoaded();
  }

  private applyGridFromInputs(): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    const buffer = this.sheetBuffer;
    if (!buffer) {
      this.fail('La hoja de sprites aún no está cargada.');
      return;
    }
    const frameWidth = Number(this.gridWidthInput.value);
    const frameHeight = Number(this.gridHeightInput.value);
    const problem = gridProblem(buffer.width, buffer.height, frameWidth, frameHeight);
    const next = problem ? null : gridForSize(buffer.width, buffer.height, frameWidth, frameHeight);
    if (problem || !next) {
      this.fail(problem ?? 'La rejilla no es válida.');
      return;
    }
    const count = gridFrameCount(next);
    const outOfRange = animation.frames.find((frame) => frame < 0 || frame >= count);
    if (outOfRange !== undefined) {
      this.fail(
        `No se aplicó la rejilla: el fotograma #${outOfRange + 1} no existe en la nueva rejilla (${count} fotogramas).`,
      );
      this.renderForm();
      return;
    }
    this.grids.set(animation.resourceId, next);
    this.pickedFrame = clamp(this.pickedFrame, 0, count - 1);
    this.stopPlayback();
    const message = `Rejilla de la hoja aplicada: ${gridLabel(next)}.`;
    this.setStatus(message, 'ok');
    this.log(message, 'info');
    this.renderAll();
    this.ensureSheetLoaded();
  }

  // -------------------------------------------------------------------------
  // Línea de tiempo y selector de fotogramas
  // -------------------------------------------------------------------------

  private selectTimelineFrame(position: number): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    this.stopPlayback();
    this.activeIndex = clamp(position, 0, Math.max(0, animation.frames.length - 1));
    this.playIndex = this.activeIndex;
    this.renderTimeline();
    this.updatePreviewControls();
    this.drawPreview();
    this.emitState();
  }

  private commitTimeline(updated: AnimationDef, message: string, nextActive: number): void {
    const list = replaceAnimation(this.animations(), updated);
    if (!list.ok) {
      this.fail(list.error);
      return;
    }
    this.stopPlayback();
    if (this.applyAnimations(list.animations, message)) {
      this.activeIndex = clamp(nextActive, 0, Math.max(0, updated.frames.length - 1));
      this.playIndex = this.activeIndex;
      this.renderTimeline();
      this.updatePreviewControls();
      this.drawPreview();
      this.emitState();
    }
  }

  private addPickedFrame(): void {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid) return;
    const count = gridFrameCount(grid);
    const frameIndex = clamp(this.pickedFrame, 0, count - 1);
    const result: AnimationOpResult = addAnimationFrame(animation, frameIndex);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    const next = result.animation;
    this.commitTimeline(next, `Fotograma #${frameIndex + 1} añadido a «${animation.key}».`, next.frames.length - 1);
  }

  private replaceActiveFrame(): void {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid) return;
    const count = gridFrameCount(grid);
    const frameIndex = clamp(this.pickedFrame, 0, count - 1);
    const replaced = animation.frames[this.activeIndex];
    if (replaced === frameIndex) {
      this.setStatus('El fotograma activo ya usa ese índice de la hoja.', null);
      return;
    }
    const result: AnimationOpResult = setAnimationFrameAt(animation, this.activeIndex, frameIndex);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    this.commitTimeline(
      result.animation,
      `Fotograma ${this.activeIndex + 1} de «${animation.key}» reemplazado por #${frameIndex + 1}.`,
      this.activeIndex,
    );
  }

  private removeActiveFrame(): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    if (this.isSelectedUsedByPlayer()) {
      this.fail('La animación está asignada al protagonista: puedes editar sus fotogramas pero no quitarlos todos.');
    }
    const result: AnimationOpResult = removeAnimationFrame(animation, this.activeIndex);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    this.commitTimeline(
      result.animation,
      `Fotograma ${this.activeIndex + 1} quitado de «${animation.key}».`,
      Math.min(this.activeIndex, result.animation.frames.length - 1),
    );
  }

  private moveActiveFrame(delta: number): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    const target = this.activeIndex + delta;
    const result: AnimationOpResult = moveAnimationFrame(animation, this.activeIndex, target);
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    this.commitTimeline(
      result.animation,
      `Fotograma movido a la posición ${target + 1}.`,
      target,
    );
  }

  // -------------------------------------------------------------------------
  // Cuatro direcciones, protagonista y exportación
  // -------------------------------------------------------------------------

  private createFourDirections(): void {
    const animation = this.selectedAnimation();
    if (!animation) return;
    const grid = this.gridForResource(animation.resourceId);
    if (!grid) {
      this.fail('La hoja de sprites no está disponible.');
      return;
    }
    const prefix = animationKeyPrefix(animation.key);
    const result = createWalkDirectionAnimations(
      this.animations(),
      prefix,
      animation.resourceId,
      animation.frameRate,
      animation.repeat,
      grid,
    );
    if (!result.ok) {
      this.fail(result.error);
      return;
    }
    const message = `Animaciones de caminar creadas para «${prefix}» en las cuatro direcciones.`;
    if (this.applyAnimations(result.animations, message)) {
      this.selectedKey = `${prefix}-walk-down`;
      this.activeIndex = 0;
      this.playIndex = 0;
      this.renderAll();
      this.ensureSheetLoaded();
    }
  }

  private assignPlayerWalk(): void {
    const key = this.selectedKey;
    if (!key) return;
    const map = directionSiblingsForAnimation(this.animations(), key);
    if (!map) {
      this.fail(
        'Para asignar el protagonista, la animación debe terminar en -down, -left, -right o -up y deben existir las cuatro variantes con el mismo prefijo (crea las cuatro direcciones primero).',
      );
      return;
    }
    const outcome = this.options.applyPlayerWalk(map, `Animaciones de caminar del protagonista: ${map.down} (4 direcciones).`);
    if (!outcome.ok) {
      this.fail(outcome.error ?? 'No se pudo asignar al protagonista.');
      return;
    }
    this.syncFromProject();
    this.succeed('El protagonista usa las cuatro animaciones seleccionadas.');
    this.renderAll();
  }

  private exportSheetPng(): void {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid) return;
    if (!this.sheetBuffer) {
      this.fail('La hoja de sprites aún no está cargada.');
      return;
    }
    const strip = composeAnimationStrip(this.sheetBuffer, grid, animation.frames);
    if (!strip) {
      this.fail('No se pudo componer la tira: revisa que los fotogramas existan en la rejilla y que el ancho no supere 4096 px.');
      return;
    }
    try {
      const png = encodePixelBufferPng(strip);
      const baseName = slugifyResourceName(animation.key) || 'animacion';
      triggerDownload(png, 'image/png', `${baseName}-spritesheet.png`);
      const message = `Spritesheet exportado: ${strip.width}×${strip.height} px (${animation.frames.length} fotogramas en fila).`;
      this.setStatus(message, 'ok');
      this.log(message, 'info');
    } catch {
      this.fail('No se pudo generar el PNG de la animación.');
    }
  }

  private exportMetadataJson(): void {
    const animation = this.selectedAnimation();
    const grid = animation ? this.gridForResource(animation.resourceId) : null;
    if (!animation || !grid) return;
    try {
      const metadata = {
        format: 'pokemon-rpg-studio-animation',
        version: 1,
        ...animationMetadata(animation, grid),
        sheetResourceId: animation.resourceId,
        sheetName: this.itemFor(animation.resourceId)?.name ?? animation.resourceId,
      };
      const text = JSON.stringify(metadata, null, 2);
      const bytes = new TextEncoder().encode(text);
      const baseName = slugifyResourceName(animation.key) || 'animacion';
      triggerDownload(bytes, 'application/json', `${baseName}-animation.json`);
      const message = `Metadatos de «${animation.key}» exportados como JSON.`;
      this.setStatus(message, 'ok');
      this.log(message, 'info');
    } catch {
      this.fail('No se pudieron generar los metadatos JSON.');
    }
  }
}
