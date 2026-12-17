// Vista del editor de mapas (Fase 3). Solo DOM y Canvas 2D: no conoce Phaser.
// Trabaja sobre un borrador del proyecto base; cada cambio usa las operaciones
// puras de src/editor/mapOps.ts y se valida antes de aplicarse o guardarse.

import type { LibraryItem } from '../library/model';
import type { MapNpc, MapSign, Project, ProjectMap } from '../projects/model';
import { validateProject, type KnownProjectResource } from '../projects/validate';
import {
  addLayerToMap,
  addNpcToMap,
  addSignToMap,
  copySelectionFromMap,
  createMapInProject,
  deleteMapFromProject,
  isCellBlocked,
  moveLayerInMap,
  moveNpcInMap,
  moveSignInMap,
  normalizeSelection,
  pasteClipboardInMap,
  removeLayerFromMap,
  removeMapConnection,
  removeNpcFromMap,
  removeSignFromMap,
  renameMapInProject,
  resizeMapInProject,
  setMapConnection,
  setPlayerSpawnInMap,
  setStartMapInProject,
  setTileInMap,
  tilesetForMap,
  toggleTileCollision,
  updateNpcInMap,
  updateSignInMap,
  type MapOpResult,
  type TileClipboard,
  type TileSelection,
} from '../editor/mapOps';
import { DIRECTIONS, isDirection, isInsideMap, type Direction } from '../shared/grid';

type Child = Node | string | null | undefined | false;
type EditorTool = 'paint' | 'erase' | 'select' | 'paste' | 'npc' | 'sign' | 'spawn' | 'collision' | 'pan';
type StatusTone = 'ok' | 'error' | null;

const MIN_ZOOM = 12;
const MAX_ZOOM = 40;
const ZOOM_STEP = 4;
const DEFAULT_ZOOM = 20;

const DIRECTION_LABELS: Readonly<Record<Direction, string>> = {
  up: 'Arriba',
  down: 'Abajo',
  left: 'Izquierda',
  right: 'Derecha',
};

const CONNECTION_ORDER: readonly Direction[] = ['up', 'down', 'left', 'right'];

const DIRECTION_ARROWS: Readonly<Record<Direction, string>> = {
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
};

const TOOLS: readonly { readonly id: EditorTool; readonly label: string; readonly hint: string }[] = [
  { id: 'paint', label: 'Pincel', hint: 'Toca o arrastra sobre el mapa para pintar el tile elegido en la capa activa.' },
  { id: 'erase', label: 'Borrar', hint: 'Toca o arrastra para vaciar casillas de la capa activa.' },
  { id: 'select', label: 'Seleccionar', hint: 'Arrastra para marcar un rectángulo; después puedes copiarlo.' },
  { id: 'paste', label: 'Pegar', hint: 'Toca el mapa para pegar lo copiado con su esquina superior izquierda ahí.' },
  { id: 'npc', label: 'NPC', hint: 'Toca una casilla para crear un NPC, o uno existente para editarlo.' },
  { id: 'sign', label: 'Cartel', hint: 'Toca una casilla para crear un cartel, o uno existente para editarlo.' },
  { id: 'spawn', label: 'Inicio', hint: 'Toca una casilla transitable y libre para mover el inicio del jugador.' },
  { id: 'collision', label: 'Colisiones', hint: 'Toca un tile de la paleta para marcarlo o desmarcarlo como sólido.' },
  { id: 'pan', label: 'Mover vista', hint: 'Arrastra sobre el lienzo para desplazarte sin modificar el mapa (útil con zoom alto).' },
];

const TOOL_HINTS: Readonly<Record<EditorTool, string>> = Object.fromEntries(
  TOOLS.map((tool) => [tool.id, tool.hint]),
) as Record<EditorTool, string>;

const TILE_FALLBACK_COLORS: readonly string[] = [
  '#3f7a3a',
  '#b99a63',
  '#2f6fb3',
  '#24522c',
  '#7f8790',
  '#6fa84f',
  '#6d6f75',
  '#b0813f',
];

interface EntityFormState {
  readonly type: 'npc' | 'sign';
  readonly mode: 'create' | 'edit';
  readonly entityId: string | null;
  readonly tileX: number;
  readonly tileY: number;
}

export interface MapEditorContext {
  readonly mapId: string;
  readonly mapName: string;
  readonly width: number;
  readonly height: number;
  readonly layers: number;
  readonly activeLayerName: string;
  readonly npcs: number;
  readonly signs: number;
  readonly connections: number;
  readonly dirty: boolean;
  readonly valid: boolean;
  readonly error: string | null;
}

export interface MapEditorViewOptions {
  /** Proyecto guardado (sin ajustes de biblioteca). */
  readonly getBaseProject: () => Project;
  /** Aplica los ajustes de biblioteca sobre un proyecto base. */
  readonly getEffectiveProject: (project: Project) => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  /** Persiste el proyecto base y, si previewMapId no es null, abre el juego en ese mapa. */
  readonly saveProject: (
    project: Project,
    previewMapId: string | null,
  ) => Promise<{ readonly ok: boolean; readonly message: string }>;
  /** Avisa de cambios en el borrador, el mapa activo o el estado de guardado. */
  readonly onStateChange?: () => void;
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

function numberInput(attrs: Record<string, string>, value: number | string = ''): HTMLInputElement {
  const input = el('input', { class: 'lib-input', attrs: { type: 'number', inputmode: 'numeric', ...attrs } });
  input.value = String(value);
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

function parseInteger(raw: string): number | null {
  if (!/^-?\d+$/.test(raw.trim())) return null;
  const value = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const MAX_MAP_UNDO = 40;

export class MapEditorView {
  private draft: Project;
  private dirty = false;
  private mapId: string;
  private activeLayerId: string;
  private tool: EditorTool = 'paint';
  private tileIndex = 0;
  private zoomPx = DEFAULT_ZOOM;
  private showSolids = true;
  private isolateLayer = false;
  private selection: TileSelection | null = null;
  private clipboard: TileClipboard | null = null;
  private painting = false;
  private lastPaintCell: string | null = null;
  private dragStart: { readonly x: number; readonly y: number } | null = null;
  private panStart:
    | { readonly clientX: number; readonly clientY: number; readonly scrollLeft: number; readonly scrollTop: number }
    | null = null;
  private entityForm: EntityFormState | null = null;
  private undoStack: Project[] = [];
  private redoStack: Project[] = [];
  private strokeStartDraft: Project | null = null;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;

  private tilesetImageUrl: string | null = null;
  private tilesetImage: HTMLImageElement | null = null;

  // Elementos del shell
  private mapSelect!: HTMLSelectElement;
  private mapNameInput!: HTMLInputElement;
  private mapWidthInput!: HTMLInputElement;
  private mapHeightInput!: HTMLInputElement;
  private newMapNameInput!: HTMLInputElement;
  private newMapWidthInput!: HTMLInputElement;
  private newMapHeightInput!: HTMLInputElement;
  private dirtyEl!: HTMLSpanElement;
  private saveBtn!: HTMLButtonElement;
  private probeBtn!: HTMLButtonElement;
  private discardBtn!: HTMLButtonElement;
  private statusEl!: HTMLParagraphElement;
  private validationEl!: HTMLParagraphElement;
  private noticeEl!: HTMLParagraphElement;
  private toolsEl!: HTMLDivElement;
  private toolHintEl!: HTMLParagraphElement;
  private zoomLabelEl!: HTMLSpanElement;
  private canvasScroll!: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private copyBtn!: HTMLButtonElement;
  private clearSelectionBtn!: HTMLButtonElement;
  private solidsChip!: HTMLButtonElement;
  private isolateChip!: HTMLButtonElement;
  private selectionInfoEl!: HTMLSpanElement;
  private paletteTitleEl!: HTMLParagraphElement;
  private paletteEl!: HTMLDivElement;
  private layersEl!: HTMLDivElement;
  private entitiesEl!: HTMLDivElement;
  private entityFormEl!: HTMLDivElement;
  private spawnInfoEl!: HTMLParagraphElement;
  private spawnDirSelect!: HTMLSelectElement;
  private connectionsEl!: HTMLDivElement;
  private connectionDirSelect!: HTMLSelectElement;
  private connectionTargetSelect!: HTMLSelectElement;
  private connectionXInput!: HTMLInputElement;
  private connectionYInput!: HTMLInputElement;
  private connectionErrorEl!: HTMLParagraphElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: MapEditorViewOptions,
  ) {
    this.draft = options.getBaseProject();
    const firstMapId = this.draft.startMapId || this.draft.maps[0]?.id || '';
    this.mapId = firstMapId;
    this.activeLayerId = this.initialLayerIdFor(firstMapId);
  }

  init(): void {
    this.buildShell();
    this.syncMapInputs();
    this.render();
  }

  /** La pestaña del editor pasa a estar visible. */
  onShow(): void {
    this.render();
  }

  onHide(): void {
    this.painting = false;
    this.dragStart = null;
    this.panStart = null;
  }

  hasUnsavedChanges(): boolean {
    return this.dirty;
  }

  /** Contexto del borrador para el Inspector del espacio de trabajo. */
  getContext(): MapEditorContext | null {
    const map = this.currentMap();
    if (!map) return null;
    const errors = this.validateProjectForDraft(this.draft);
    const activeLayer = this.currentLayer(map);
    return {
      mapId: map.id,
      mapName: map.name,
      width: map.width,
      height: map.height,
      layers: map.layers.length,
      activeLayerName: activeLayer?.name ?? '—',
      npcs: map.npcs.length,
      signs: map.signs.length,
      connections: map.connections.length,
      dirty: this.dirty,
      valid: errors.length === 0,
      error: errors[0] ?? null,
    };
  }

  /** Selecciona un mapa del borrador (desde la Jerarquía). */
  selectMapById(mapId: string): void {
    this.selectMap(mapId, true);
  }

  /** Mapa abierto en el editor con su música propia (para el editor de audio). */
  getCurrentMapInfo(): { readonly id: string; readonly name: string; readonly musicResourceId: string | null } | null {
    const map = this.currentMap();
    if (!map) return null;
    return { id: map.id, name: map.name, musicResourceId: map.musicResourceId ?? null };
  }

  /** Borrador actual del proyecto (lo comparten los editores de mapa y animaciones). */
  getDraftProject(): Project {
    return this.draft;
  }

  /**
   * Adopta un proyecto candidato ya construido por otro editor (criaturas,
   * etc.): lo valida, lo guarda en el historial y vuelve a pintar el mapa.
   */
  applyProjectCandidate(
    project: Project,
    message: string,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    if (project === this.draft) return { ok: true };
    const problem = this.commitCandidate(project, message);
    if (problem !== null) return { ok: false, error: problem };
    this.render();
    return { ok: true };
  }

  /**
   * Sustituye las animaciones del borrador (editor de animaciones) y declara en
   * `resources` los spritesheets nuevos que referencien. Entra en el historial.
   */
  applyAnimations(
    animations: Project['animations'],
    message: string,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    const referenced = new Set<string>(animations.map((animation) => animation.resourceId));
    const extra = [...referenced].filter((id) => !this.draft.resources.includes(id));
    const candidate: Project = {
      ...this.draft,
      resources: extra.length > 0 ? [...this.draft.resources, ...extra] : this.draft.resources,
      animations,
    };
    const problem = this.commitCandidate(candidate, message);
    if (problem !== null) return { ok: false, error: problem };
    this.render();
    return { ok: true };
  }

  /** Asigna (o quita, con null) la musica propia de un mapa en el borrador. */
  applyMapMusic(
    mapId: string,
    resourceId: string | null,
    message: string,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    const map = this.draft.maps.find((item) => item.id === mapId);
    if (!map) return { ok: false, error: 'El mapa seleccionado no existe en el borrador.' };
    const resources =
      resourceId && !this.draft.resources.includes(resourceId)
        ? [...this.draft.resources, resourceId]
        : this.draft.resources;
    const nextMap: ProjectMap = resourceId
      ? { ...map, musicResourceId: resourceId }
      : (() => {
          const { musicResourceId: _removed, ...rest } = map;
          return rest;
        })();
    const candidate: Project = {
      ...this.draft,
      resources,
      maps: this.draft.maps.map((item) => (item.id === mapId ? nextMap : item)),
    };
    const problem = this.commitCandidate(candidate, message);
    if (problem !== null) return { ok: false, error: problem };
    this.render();
    return { ok: true };
  }

  /** Asigna las animaciones de caminar del protagonista en el borrador. */
  applyPlayerWalkAnimations(
    walk: Project['player']['walkAnimations'],
    message: string,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    const candidate: Project = {
      ...this.draft,
      player: { ...this.draft.player, walkAnimations: walk },
    };
    const problem = this.commitCandidate(candidate, message);
    if (problem !== null) return { ok: false, error: problem };
    this.render();
    return { ok: true };
  }

  /** Recarga el borrador desde el proyecto base (tras importar un proyecto o descartar). */
  reloadBaseProject(): void {
    this.draft = this.options.getBaseProject();
    if (!this.draft.maps.some((map) => map.id === this.mapId)) {
      this.mapId = this.draft.startMapId || this.draft.maps[0]?.id || '';
      this.activeLayerId = this.initialLayerIdFor(this.mapId);
    } else {
      const map = this.currentMap();
      if (map && !map.layers.some((layer) => layer.id === this.activeLayerId)) {
        this.activeLayerId = map.layers[0]?.id ?? '';
      }
    }
    this.selection = null;
    this.clipboard = null;
    this.entityForm = null;
    this.dragStart = null;
    this.panStart = null;
    this.strokeStartDraft = null;
    this.painting = false;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.setConnectionError(null);
    this.syncMapInputs();
    this.render();
  }

  /** Aviso permanente (p. ej. si IndexedDB no está disponible y no se puede guardar de forma persistente). */
  showNotice(text: string): void {
    this.noticeEl.hidden = false;
    this.noticeEl.textContent = text;
  }

  // -------------------------------------------------------------------------
  // Shell
  // -------------------------------------------------------------------------

  private buildShell(): void {
    this.root.replaceChildren();

    this.mapSelect = el('select', {
      class: 'lib-input ed-map-select',
      attrs: { 'aria-label': 'Mapa seleccionado' },
    });
    this.mapSelect.addEventListener('change', () => {
      // Cambiar de mapa solo cambia la vista del borrador; los cambios siguen en memoria.
      this.selectMap(this.mapSelect.value, true);
    });

    const header = el(
      'div',
      { class: 'ed-head' },
      el('div', { class: 'ed-head-row' }, el('span', { class: 'ed-label', text: 'Mapa' }), this.mapSelect),
      el(
        'div',
        { class: 'ed-head-actions' },
        this.dirtyEl = el('span', { class: 'ed-dirty', text: 'Guardado' }),
        this.undoBtn = el('button', {
          class: 'btn btn-small',
          text: '↶ Deshacer',
          attrs: { type: 'button', 'aria-label': 'Deshacer el último cambio del mapa' },
        }),
        this.redoBtn = el('button', {
          class: 'btn btn-small',
          text: '↷ Rehacer',
          attrs: { type: 'button', 'aria-label': 'Rehacer el último cambio deshecho' },
        }),
        this.saveBtn = el('button', { class: 'btn btn-primary btn-small', text: 'Guardar', attrs: { type: 'button' } }),
        this.probeBtn = el('button', { class: 'btn btn-small', text: 'Probar mapa', attrs: { type: 'button' } }),
        this.discardBtn = el('button', { class: 'btn btn-small', text: 'Descartar', attrs: { type: 'button' } }),
      ),
    );
    this.undoBtn.addEventListener('click', () => this.undo());
    this.redoBtn.addEventListener('click', () => this.redo());
    this.saveBtn.addEventListener('click', () => void this.saveDraft(null));
    this.probeBtn.addEventListener('click', () => void this.saveDraft(this.mapId));
    this.discardBtn.addEventListener('click', () => this.discardDraft());

    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'editor-status', hidden: '' },
    });
    this.validationEl = el('p', {
      class: 'lib-status is-error ed-validation',
      attrs: { 'data-role': 'editor-validation', hidden: '' },
    });
    this.noticeEl = el('p', {
      class: 'lib-status is-error',
      attrs: { 'data-role': 'editor-storage-notice', hidden: '' },
    });

    const workspace = el(
      'div',
      { class: 'ed-workspace' },
      this.buildMapPanel(),
      this.buildCanvasPanel(),
      this.buildSidePanels(),
    );

    this.root.append(header, this.statusEl, this.validationEl, this.noticeEl, workspace);
  }

  private buildMapPanel(): HTMLElement {
    this.mapNameInput = textInput({ maxlength: '60', placeholder: 'Nombre del mapa', 'aria-label': 'Nombre del mapa' });
    this.mapWidthInput = numberInput({ min: '1', max: '64', step: '1', 'aria-label': 'Ancho del mapa' });
    this.mapHeightInput = numberInput({ min: '1', max: '64', step: '1', 'aria-label': 'Alto del mapa' });

    const renameBtn = el('button', { class: 'btn btn-small', text: 'Renombrar', attrs: { type: 'button' } });
    renameBtn.addEventListener('click', () => {
      const result = renameMapInProject(this.draft, this.mapId, this.mapNameInput.value);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      if (this.commitCandidate(result.project, 'Mapa renombrado.')) {
        this.syncMapInputs();
        this.render();
      }
    });

    const resizeBtn = el('button', { class: 'btn btn-small', text: 'Redimensionar', attrs: { type: 'button' } });
    resizeBtn.addEventListener('click', () => {
      const width = parseInteger(this.mapWidthInput.value);
      const height = parseInteger(this.mapHeightInput.value);
      if (width === null || height === null) {
        this.setStatus('Ancho y alto deben ser números enteros.', 'error');
        return;
      }
      const result = resizeMapInProject(this.draft, this.mapId, width, height);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      if (this.commitCandidate(result.project, `Mapa redimensionado a ${width}×${height}.`)) {
        this.selection = null;
        this.syncMapInputs();
        this.render();
      }
    });

    const startBtn = el('button', { class: 'btn btn-small', text: 'Marcar como inicial', attrs: { type: 'button' } });
    startBtn.addEventListener('click', () => {
      const result = setStartMapInProject(this.draft, this.mapId);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      if (this.commitCandidate(result.project, 'Mapa inicial actualizado.')) {
        this.syncMapInputs();
        this.render();
      }
    });

    const deleteBtn = el('button', { class: 'btn btn-small btn-danger', text: 'Borrar mapa', attrs: { type: 'button' } });
    deleteBtn.addEventListener('click', () => {
      const map = this.currentMap();
      if (!map) return;
      if (!window.confirm(`¿Borrar el mapa «${map.name}»? Puedes recuperarlo con Deshacer mientras no guardes ni descartes.`)) return;
      const result = deleteMapFromProject(this.draft, this.mapId);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      if (!this.commitCandidate(result.project, `Mapa «${map.name}» borrado.`)) return;
      this.selectMap(this.draft.maps[0]?.id ?? '', true);
    });

    this.newMapNameInput = textInput({ maxlength: '60', placeholder: 'Nombre del nuevo mapa', 'aria-label': 'Nombre del nuevo mapa' });
    this.newMapWidthInput = numberInput({ min: '1', max: '64', step: '1', 'aria-label': 'Ancho del nuevo mapa' }, 12);
    this.newMapHeightInput = numberInput({ min: '1', max: '64', step: '1', 'aria-label': 'Alto del nuevo mapa' }, 10);
    const createBtn = el('button', { class: 'btn btn-small btn-primary', text: 'Crear mapa', attrs: { type: 'button' } });
    createBtn.addEventListener('click', () => {
      const width = parseInteger(this.newMapWidthInput.value);
      const height = parseInteger(this.newMapHeightInput.value);
      if (width === null || height === null) {
        this.setStatus('Ancho y alto deben ser números enteros.', 'error');
        return;
      }
      const result = createMapInProject(this.draft, {
        name: this.newMapNameInput.value,
        width,
        height,
      });
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      // El mapa nuevo se rellena con un tile transitable: debe validar sin problemas.
      if (!this.commitCandidate(result.project, `Mapa «${this.newMapNameInput.value.trim()}» creado.`)) return;
      this.newMapNameInput.value = '';
      this.selectMap(result.mapId, true);
    });

    return el(
      'details',
      { class: 'ed-panel', attrs: { open: '' } },
      el('summary', { class: 'ed-panel-title', text: 'Mapa y tamaño' }),
      el(
        'div',
        { class: 'ed-panel-body' },
        field('Nombre', this.mapNameInput),
        el(
          'div',
          { class: 'ed-inline-row' },
          field('Ancho (casillas)', this.mapWidthInput),
          field('Alto (casillas)', this.mapHeightInput),
        ),
        el(
          'div',
          { class: 'ed-button-row' },
          renameBtn,
          resizeBtn,
          startBtn,
          deleteBtn,
        ),
        el('hr', { class: 'ed-sep' }),
        el('p', { class: 'ed-subtitle', text: 'Nuevo mapa' }),
        field('Nombre', this.newMapNameInput, 'Se crea con una capa de terreno transitable y sin entidades.'),
        el(
          'div',
          { class: 'ed-inline-row' },
          field('Ancho', this.newMapWidthInput),
          field('Alto', this.newMapHeightInput),
        ),
        createBtn,
      ),
    );
  }

  private buildCanvasPanel(): HTMLElement {
    this.toolsEl = el('div', { class: 'chip-row', attrs: { role: 'group', 'aria-label': 'Herramientas del editor' } });
    for (const tool of TOOLS) {
      const button = el('button', {
        class: 'chip ed-tool',
        text: tool.label,
        attrs: { type: 'button', 'data-tool': tool.id, 'aria-pressed': 'false' },
      });
      button.addEventListener('click', () => {
        if (tool.id === 'paste' && !this.clipboard) {
          this.setStatus('No hay nada copiado todavía. Selecciona una zona y pulsa Copiar.', 'error');
          return;
        }
        this.tool = tool.id;
        this.render();
      });
      this.toolsEl.append(button);
    }

    this.toolHintEl = el('p', { class: 'ed-hint' });

    const zoomOut = el('button', {
      class: 'btn btn-small',
      text: '−',
      attrs: { type: 'button', 'aria-label': 'Reducir zoom' },
    });
    const zoomIn = el('button', {
      class: 'btn btn-small',
      text: '＋',
      attrs: { type: 'button', 'aria-label': 'Aumentar zoom' },
    });
    this.zoomLabelEl = el('span', { class: 'ed-zoom-label' });
    zoomOut.addEventListener('click', () => {
      this.zoomPx = clamp(this.zoomPx - ZOOM_STEP, MIN_ZOOM, MAX_ZOOM);
      this.render();
    });
    zoomIn.addEventListener('click', () => {
      this.zoomPx = clamp(this.zoomPx + ZOOM_STEP, MIN_ZOOM, MAX_ZOOM);
      this.render();
    });

    this.solidsChip = el('button', {
      class: 'chip ed-toggle',
      text: 'Sólidos',
      attrs: { type: 'button', 'aria-pressed': 'true' },
    });
    this.solidsChip.addEventListener('click', () => {
      this.showSolids = !this.showSolids;
      this.render();
    });
    this.isolateChip = el('button', {
      class: 'chip ed-toggle',
      text: 'Aislar capa',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.isolateChip.addEventListener('click', () => {
      this.isolateLayer = !this.isolateLayer;
      this.render();
    });

    this.canvas = el('canvas', { class: 'ed-canvas', attrs: { 'aria-label': 'Lienzo del mapa' } });
    this.canvas.addEventListener('pointerdown', (event) => this.onCanvasPointerDown(event));
    this.canvas.addEventListener('pointermove', (event) => this.onCanvasPointerMove(event));
    this.canvas.addEventListener('pointerup', () => this.endCanvasPointer());
    this.canvas.addEventListener('pointercancel', () => this.endCanvasPointer());
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.canvasScroll = el('div', { class: 'ed-canvas-scroll' }, this.canvas);

    this.copyBtn = el('button', { class: 'btn btn-small', text: 'Copiar selección', attrs: { type: 'button' } });
    this.copyBtn.addEventListener('click', () => this.copySelection());
    this.clearSelectionBtn = el('button', { class: 'btn btn-small', text: 'Quitar selección', attrs: { type: 'button' } });
    this.clearSelectionBtn.addEventListener('click', () => {
      this.selection = null;
      this.render();
    });
    this.selectionInfoEl = el('span', { class: 'ed-selection-info' });

    this.paletteTitleEl = el('p', { class: 'ed-subtitle' });
    this.paletteEl = el('div', { class: 'ed-palette', attrs: { role: 'group', 'aria-label': 'Tiles del tileset' } });

    return el(
      'section',
      { class: 'ed-panel ed-canvas-panel' },
      el('h2', { class: 'ed-panel-title', text: 'Lienzo' }),
      el('div', { class: 'ed-panel-body' }, this.toolsEl, this.toolHintEl),
      el(
        'div',
        { class: 'ed-canvas-tools' },
        el('div', { class: 'ed-zoom' }, zoomOut, this.zoomLabelEl, zoomIn),
        el('div', { class: 'ed-toggles' }, this.solidsChip, this.isolateChip),
      ),
      this.canvasScroll,
      el(
        'div',
        { class: 'ed-selection-row' },
        this.copyBtn,
        this.clearSelectionBtn,
        this.selectionInfoEl,
      ),
      this.paletteTitleEl,
      this.paletteEl,
    );
  }

  private buildSidePanels(): HTMLElement {
    // Capas
    this.layersEl = el('div', { class: 'ed-list' });
    const addLayerBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir capa', attrs: { type: 'button' } });
    addLayerBtn.addEventListener('click', () => {
      const result = addLayerToMap(this.draft, this.mapId);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      const map = result.project.maps.find((item) => item.id === this.mapId);
      const added = map?.layers[map.layers.length - 1];
      if (!this.commitCandidate(result.project, 'Capa añadida.')) return;
      if (added) this.activeLayerId = added.id;
      this.render();
    });
    const layersPanel = el(
      'details',
      { class: 'ed-panel', attrs: { open: '' } },
      el('summary', { class: 'ed-panel-title', text: 'Capas' }),
      el(
        'div',
        { class: 'ed-panel-body' },
        el('p', { class: 'ed-hint', text: 'La capa superior se dibuja encima. El suelo debe ser la capa inferior (índice 0).' }),
        this.layersEl,
        addLayerBtn,
      ),
    );

    // Entidades
    this.entitiesEl = el('div', { class: 'ed-list' });
    this.entityFormEl = el('div', { class: 'ed-entity-form' });
    const entitiesPanel = el(
      'details',
      { class: 'ed-panel', attrs: { open: '' } },
      el('summary', { class: 'ed-panel-title', text: 'NPC, carteles e inicio' }),
      el(
        'div',
        { class: 'ed-panel-body' },
        this.entitiesEl,
        this.entityFormEl,
        el('hr', { class: 'ed-sep' }),
        el('p', { class: 'ed-subtitle', text: 'Aparición del jugador' }),
        this.spawnInfoEl = el('p', { class: 'ed-hint' }),
        field(
          'Dirección inicial',
          this.spawnDirSelect = selectInput(
            DIRECTIONS.map((direction) => ({ value: direction, label: DIRECTION_LABELS[direction] })),
            'down',
          ),
        ),
      ),
    );
    this.spawnDirSelect.addEventListener('change', () => {
      const map = this.currentMap();
      if (!map) return;
      const direction = this.spawnDirSelect.value;
      if (!isDirection(direction)) return;
      const result = setPlayerSpawnInMap(this.draft, this.mapId, map.playerSpawn.tileX, map.playerSpawn.tileY, direction);
      if (!result.ok || !this.commitCandidate(result.project, 'Dirección inicial actualizada.')) {
        this.spawnDirSelect.value = map.playerSpawn.direction;
        return;
      }
      this.render();
    });

    // Conexiones
    this.connectionsEl = el('div', { class: 'ed-list' });
    this.connectionDirSelect = selectInput(
      CONNECTION_ORDER.map((direction) => ({ value: direction, label: DIRECTION_LABELS[direction] })),
      'right',
    );
    this.connectionTargetSelect = el('select', { class: 'lib-input', attrs: { 'aria-label': 'Mapa de destino' } });
    this.connectionXInput = numberInput({ min: '0', step: '1', 'aria-label': 'Casilla X de destino' }, 0);
    this.connectionYInput = numberInput({ min: '0', step: '1', 'aria-label': 'Casilla Y de destino' }, 0);
    this.connectionErrorEl = el('p', { class: 'lib-status is-error', attrs: { hidden: '' } });

    const fillFromSpawnBtn = el('button', {
      class: 'btn btn-small',
      text: 'Usar inicio del destino',
      attrs: { type: 'button' },
    });
    fillFromSpawnBtn.addEventListener('click', () => {
      const target = this.draft.maps.find((map) => map.id === this.connectionTargetSelect.value);
      if (!target) return;
      this.connectionXInput.value = String(target.playerSpawn.tileX);
      this.connectionYInput.value = String(target.playerSpawn.tileY);
    });

    const addConnectionBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Guardar conexión',
      attrs: { type: 'button' },
    });
    addConnectionBtn.addEventListener('click', () => {
      const direction = this.connectionDirSelect.value;
      const x = parseInteger(this.connectionXInput.value);
      const y = parseInteger(this.connectionYInput.value);
      if (!isDirection(direction) || x === null || y === null) {
        this.setConnectionError('Indica una dirección y coordenadas enteras de destino.');
        return;
      }
      const result = setMapConnection(this.draft, this.mapId, {
        direction,
        targetMapId: this.connectionTargetSelect.value,
        targetTileX: x,
        targetTileY: y,
      });
      if (!result.ok) {
        this.setConnectionError(result.error);
        return;
      }
      if (!this.commitCandidate(result.project, `Conexión ${DIRECTION_LABELS[direction].toLowerCase()} guardada.`)) {
        this.setConnectionError(this.statusEl.textContent ?? 'No se pudo guardar la conexión.');
        return;
      }
      this.setConnectionError(null);
      this.render();
    });

    const connectionsPanel = el(
      'details',
      { class: 'ed-panel', attrs: { open: '' } },
      el('summary', { class: 'ed-panel-title', text: 'Conexiones entre mapas' }),
      el(
        'div',
        { class: 'ed-panel-body' },
        el('p', {
          class: 'ed-hint',
          text: 'Al salir por el borde indicado se viaja al mapa de destino en la casilla indicada (debe ser transitable y estar libre).',
        }),
        this.connectionsEl,
        el('hr', { class: 'ed-sep' }),
        field('Borde de salida', this.connectionDirSelect),
        field('Mapa de destino', this.connectionTargetSelect),
        el('div', { class: 'ed-inline-row' }, field('Casilla X', this.connectionXInput), field('Casilla Y', this.connectionYInput)),
        el('div', { class: 'ed-button-row' }, fillFromSpawnBtn, addConnectionBtn),
        this.connectionErrorEl,
      ),
    );

    return el('div', { class: 'ed-side' }, layersPanel, entitiesPanel, connectionsPanel);
  }

  // -------------------------------------------------------------------------
  // Estado y render
  // -------------------------------------------------------------------------

  private currentMap(): ProjectMap | null {
    return this.draft.maps.find((map) => map.id === this.mapId) ?? null;
  }

  private currentLayer(map: ProjectMap) {
    return map.layers.find((layer) => layer.id === this.activeLayerId) ?? map.layers[0];
  }

  private initialLayerIdFor(mapId: string): string {
    const map = this.draft.maps.find((item) => item.id === mapId);
    return map?.layers[0]?.id ?? '';
  }

  private selectMap(mapId: string, force: boolean): void {
    const map = this.draft.maps.find((item) => item.id === mapId);
    if (!map) return;
    if (!force && mapId === this.mapId) return;
    this.mapId = mapId;
    this.activeLayerId = map.layers[0]?.id ?? '';
    this.selection = null;
    this.dragStart = null;
    this.entityForm = null;
    this.syncMapInputs();
    this.render();
  }

  private syncMapInputs(): void {
    this.mapSelect.replaceChildren(
      ...this.draft.maps.map((map) =>
        el('option', {
          text: `${map.name} (${map.width}×${map.height})${map.id === this.draft.startMapId ? ' ★' : ''}`,
          attrs: { value: map.id },
        }),
      ),
    );
    this.mapSelect.value = this.mapId;
    const map = this.currentMap();
    if (!map) return;
    this.mapNameInput.value = map.name;
    this.mapWidthInput.value = String(map.width);
    this.mapHeightInput.value = String(map.height);
  }

  private knownResources(): KnownProjectResource[] {
    return this.options.getLibraryItems().map((item) => ({
      id: item.id,
      category: item.category,
      ...(item.dimensions ? { dimensions: item.dimensions } : {}),
    }));
  }

  private validateProjectForDraft(project: Project): string[] {
    const result = validateProject(project, this.knownResources());
    return result.ok ? [] : [...result.errors];
  }

  /**
   * Valida y adopta un proyecto candidato. Devuelve null si se aplicó o el
   * primer error si no. No llama a render(): lo decidirá quien invoca.
   */
  private commitCandidate(project: Project, statusText: string | null, tone: StatusTone = 'ok'): string | null {
    const errors = this.validateProjectForDraft(project);
    if (errors.length > 0) {
      const message = errors[0] ?? 'Proyecto inválido.';
      this.setStatus(`No se aplicó: ${message}`, 'error');
      return message;
    }
    this.pushUndo(this.draft);
    this.draft = project;
    this.dirty = true;
    if (statusText) this.setStatus(statusText, tone);
    return null;
  }

  private applyOp(result: MapOpResult, okMessage: string): boolean {
    if (!result.ok) {
      this.setStatus(result.error, 'error');
      return false;
    }
    if (this.commitCandidate(result.project, okMessage) !== null) return false;
    this.render();
    return true;
  }

  private render(): void {
    this.ensureTilesetImage();
    this.renderHeaderState();
    this.renderValidation();
    this.renderTools();
    this.renderPalette();
    this.renderLayers();
    this.renderEntities();
    this.renderSpawn();
    this.renderConnections();
    this.renderSelectionControls();
    this.drawCanvas();
    this.notifyStateChange();
  }

  private notifyStateChange(): void {
    this.options.onStateChange?.();
  }

  private renderHeaderState(): void {
    this.dirtyEl.textContent = this.dirty ? 'Cambios sin guardar' : 'Guardado';
    this.dirtyEl.classList.toggle('is-dirty', this.dirty);
    this.saveBtn.disabled = !this.dirty;
    this.probeBtn.disabled = !this.dirty;
    this.discardBtn.disabled = !this.dirty;
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
    const map = this.currentMap();
    this.mapSelect.value = this.mapId;
    if (map) {
      this.mapSelect.setAttribute('aria-label', `Mapa seleccionado: ${map.name}`);
    }
  }

  private renderValidation(): void {
    const errors = this.validateProjectForDraft(this.draft);
    if (errors.length === 0) {
      this.validationEl.hidden = true;
      this.validationEl.textContent = '';
      return;
    }
    this.validationEl.hidden = false;
    this.validationEl.textContent = `El borrador tiene ${errors.length} ${errors.length === 1 ? 'problema' : 'problemas'}: ${errors[0] ?? ''}`;
  }

  private renderTools(): void {
    for (const button of this.toolsEl.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      const active = button.dataset.tool === this.tool;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const pasteButton = this.toolsEl.querySelector<HTMLButtonElement>('[data-tool="paste"]');
    if (pasteButton) pasteButton.classList.toggle('is-unavailable', this.clipboard === null);
    this.toolHintEl.textContent = TOOL_HINTS[this.tool];
    this.zoomLabelEl.textContent = `${this.zoomPx} px/casilla`;
    this.solidsChip.classList.toggle('is-active', this.showSolids);
    this.solidsChip.setAttribute('aria-pressed', String(this.showSolids));
    this.isolateChip.classList.toggle('is-active', this.isolateLayer);
    this.isolateChip.setAttribute('aria-pressed', String(this.isolateLayer));
    this.canvas.classList.toggle('is-pan', this.tool === 'pan');
  }

  private renderSelectionControls(): void {
    const map = this.currentMap();
    const hasSelection = this.selection !== null && map !== null;
    this.copyBtn.disabled = !hasSelection;
    this.clearSelectionBtn.disabled = !hasSelection;
    if (this.selection) {
      this.selectionInfoEl.textContent = `Selección: ${this.selection.width}×${this.selection.height} en (${this.selection.x}, ${this.selection.y})`;
    } else if (this.clipboard) {
      this.selectionInfoEl.textContent = `Portapapeles: ${this.clipboard.width}×${this.clipboard.height}`;
    } else {
      this.selectionInfoEl.textContent = 'Sin selección';
    }
  }

  private renderPalette(): void {
    const map = this.currentMap();
    if (!map) {
      this.paletteEl.replaceChildren();
      return;
    }
    const tileset = tilesetForMap(this.draft, map);
    if (!tileset) {
      this.paletteEl.replaceChildren(el('p', { class: 'ed-hint', text: 'El mapa usa un tileset inexistente.' }));
      return;
    }
    const effective = this.options.getEffectiveProject(this.draft);
    const effectiveTileset = effective.tilesets.find((item) => item.id === map.tilesetId);
    const resource = this.options.getLibraryItems().find((item) => item.id === effectiveTileset?.resourceId);
    const solidNames = tileset.collides.map((index) => `#${index}`).join(', ');
    this.paletteTitleEl.textContent =
      `Paleta · ${tileset.name} (${tileset.resourceId}${resource ? `: ${resource.name}` : ''})` +
      (solidNames ? ` · Sólidos: ${solidNames}` : '');
    const tileCount = tileset.columns * tileset.rows;
    const buttons: HTMLButtonElement[] = [];
    for (let index = 0; index < tileCount; index += 1) {
      const solid = tileset.collides.includes(index);
      const selected = index === this.tileIndex;
      const active = this.tool === 'collision' ? false : selected;
      const button = el('button', {
        class: `ed-tile${active ? ' is-active' : ''}${solid ? ' is-solid' : ''}`,
        attrs: {
          type: 'button',
          'aria-pressed': String(active),
          'aria-label': `Tile ${index}: ${solid ? 'sólido' : 'transitable'}`,
        },
      });
      button.append(this.createTilePreview(tileset.columns, tileset.tileWidth, tileset.tileHeight, index));
      button.append(el('span', { class: 'ed-tile-label', text: `#${index} · ${solid ? 'Sólido' : 'Paso'}` }));
      button.addEventListener('click', () => {
        if (this.tool === 'collision') {
          const result = toggleTileCollision(this.draft, map.tilesetId, index);
          this.applyOp(result, `Tile #${index}: ${tileset.collides.includes(index) ? 'ahora transitable' : 'ahora sólido'}.`);
          return;
        }
        this.tileIndex = index;
        this.tool = 'paint';
        this.setStatus(`Tile #${index} elegido para pintar.`, null);
        this.render();
      });
      buttons.push(button);
    }
    this.paletteEl.replaceChildren(...buttons);
  }

  private createTilePreview(columns: number, tileWidth: number, tileHeight: number, index: number): HTMLCanvasElement {
    const size = 36;
    const preview = el('canvas', { class: 'ed-tile-img', attrs: { width: String(size), height: String(size), 'aria-hidden': 'true' } });
    const ctx = preview.getContext('2d');
    if (!ctx) return preview;
    this.paintTile(ctx, columns, tileWidth, tileHeight, index, 0, 0, size);
    return preview;
  }

  private renderLayers(): void {
    const map = this.currentMap();
    if (!map) {
      this.layersEl.replaceChildren();
      return;
    }
    const rows: HTMLElement[] = [];
    const indexed = map.layers.map((layer, index) => ({ layer, index })).reverse();
    for (const { layer, index } of indexed) {
      const active = layer.id === this.activeLayerId;
      const selectBtn = el(
        'button',
        {
          class: `ed-layer-btn${active ? ' is-active' : ''}`,
          attrs: { type: 'button', 'aria-pressed': String(active) },
        },
        el('span', { class: 'ed-layer-name', text: layer.name }),
        el('span', { class: 'ed-layer-meta', text: `${index === 0 ? 'suelo · ' : ''}capa ${index + 1}` }),
      );
      selectBtn.addEventListener('click', () => {
        this.activeLayerId = layer.id;
        this.render();
      });

      const upBtn = el('button', {
        class: 'btn btn-small ed-icon-btn',
        text: '▲',
        attrs: { type: 'button', 'aria-label': `Subir ${layer.name}`, title: 'Dibujar encima' },
      });
      upBtn.disabled = index === map.layers.length - 1;
      upBtn.addEventListener('click', () => {
        this.applyOp(moveLayerInMap(this.draft, this.mapId, layer.id, 1), `Capa «${layer.name}» subida.`);
      });

      const downBtn = el('button', {
        class: 'btn btn-small ed-icon-btn',
        text: '▼',
        attrs: { type: 'button', 'aria-label': `Bajar ${layer.name}`, title: 'Dibujar debajo' },
      });
      downBtn.disabled = index === 0;
      downBtn.addEventListener('click', () => {
        const result = moveLayerInMap(this.draft, this.mapId, layer.id, -1);
        if (!result.ok) {
          this.setStatus(result.error, 'error');
          return;
        }
        if (this.commitCandidate(result.project, `Capa «${layer.name}» bajada.`) !== null) return;
        // Si la capa de suelo deja de estar en el indice 0, el editor lo avisa en la validacion.
        this.render();
      });

      const deleteBtn = el('button', {
        class: 'btn btn-small btn-danger ed-icon-btn',
        text: '✕',
        attrs: { type: 'button', 'aria-label': `Eliminar ${layer.name}` },
      });
      deleteBtn.disabled = map.layers.length <= 1;
      deleteBtn.addEventListener('click', () => {
        if (!window.confirm(`¿Eliminar la capa «${layer.name}» y todos sus tiles?`)) return;
        const result = removeLayerFromMap(this.draft, this.mapId, layer.id);
        if (!result.ok) {
          this.setStatus(result.error, 'error');
          return;
        }
        if (this.commitCandidate(result.project, `Capa «${layer.name}» eliminada.`) !== null) return;
        if (this.activeLayerId === layer.id) {
          const updatedMap = this.currentMap();
          this.activeLayerId = updatedMap?.layers[0]?.id ?? '';
        }
        this.selection = null;
        this.render();
      });

      rows.push(el('div', { class: 'ed-layer' }, selectBtn, el('div', { class: 'ed-layer-actions' }, upBtn, downBtn, deleteBtn)));
    }
    this.layersEl.replaceChildren(...rows);
  }

  private renderEntities(): void {
    const map = this.currentMap();
    if (!map) {
      this.entitiesEl.replaceChildren();
      return;
    }
    const rows: HTMLElement[] = [];

    if (map.npcs.length === 0 && map.signs.length === 0) {
      rows.push(
        el('p', {
          class: 'ed-hint',
          text: 'No hay NPC ni carteles. Usa las herramientas NPC o Cartel y toca el lienzo.',
        }),
      );
    }

    for (const npc of map.npcs) {
      const editBtn = el('button', { class: 'btn btn-small', text: 'Editar', attrs: { type: 'button' } });
      editBtn.addEventListener('click', () => this.openEntityForm('npc', 'edit', npc.id, npc.tileX, npc.tileY));
      rows.push(
        el(
          'div',
          { class: 'ed-entity-row' },
          el(
            'div',
            { class: 'ed-entity-info' },
            el('span', { class: 'ed-entity-name', text: `NPC · ${npc.name}` }),
            el('span', {
              class: 'ed-entity-meta',
              text: `(${npc.tileX}, ${npc.tileY}) · ${DIRECTION_LABELS[npc.direction]} · ${npc.lines.length} ${npc.lines.length === 1 ? 'línea' : 'líneas'}`,
            }),
          ),
          editBtn,
        ),
      );
    }

    for (const sign of map.signs) {
      const editBtn = el('button', { class: 'btn btn-small', text: 'Editar', attrs: { type: 'button' } });
      editBtn.addEventListener('click', () => this.openEntityForm('sign', 'edit', sign.id, sign.tileX, sign.tileY));
      const preview = sign.text.length > 42 ? `${sign.text.slice(0, 42)}…` : sign.text;
      rows.push(
        el(
          'div',
          { class: 'ed-entity-row' },
          el(
            'div',
            { class: 'ed-entity-info' },
            el('span', { class: 'ed-entity-name', text: `Cartel · «${preview}»` }),
            el('span', { class: 'ed-entity-meta', text: `(${sign.tileX}, ${sign.tileY})` }),
          ),
          editBtn,
        ),
      );
    }

    this.entitiesEl.replaceChildren(...rows);
    this.renderEntityForm();
  }

  private renderSpawn(): void {
    const map = this.currentMap();
    if (!map) return;
    this.spawnInfoEl.textContent = `Posición actual: (${map.playerSpawn.tileX}, ${map.playerSpawn.tileY}). Usa la herramienta Inicio para moverla en el lienzo.`;
    this.spawnDirSelect.value = map.playerSpawn.direction;
  }

  private renderConnections(): void {
    const map = this.currentMap();
    if (!map) {
      this.connectionsEl.replaceChildren();
      return;
    }
    const mapIds = new Set(this.draft.maps.map((item) => item.id));
    const rows: HTMLElement[] = [];
    if (map.connections.length === 0) {
      rows.push(el('p', { class: 'ed-hint', text: 'Este mapa no tiene conexiones.' }));
    }
    for (const connection of map.connections) {
      const target = this.draft.maps.find((item) => item.id === connection.targetMapId);
      const removeBtn = el('button', { class: 'btn btn-small btn-danger', text: 'Quitar', attrs: { type: 'button' } });
      removeBtn.addEventListener('click', () => {
        const result = removeMapConnection(this.draft, this.mapId, connection.direction);
        this.applyOp(result, `Conexión ${DIRECTION_LABELS[connection.direction].toLowerCase()} eliminada.`);
      });
      const loadBtn = el('button', { class: 'btn btn-small', text: 'Usar datos', attrs: { type: 'button' } });
      loadBtn.addEventListener('click', () => {
        this.connectionDirSelect.value = connection.direction;
        this.connectionTargetSelect.value = connection.targetMapId;
        this.connectionXInput.value = String(connection.targetTileX);
        this.connectionYInput.value = String(connection.targetTileY);
        this.setConnectionError(null);
      });
      rows.push(
        el(
          'div',
          { class: 'ed-entity-row' },
          el(
            'div',
            { class: 'ed-entity-info' },
            el('span', {
              class: 'ed-entity-name',
              text: `${DIRECTION_ARROWS[connection.direction]} ${DIRECTION_LABELS[connection.direction]} → ${target?.name ?? connection.targetMapId}`,
            }),
            el('span', {
              class: 'ed-entity-meta',
              text: `Llega a (${connection.targetTileX}, ${connection.targetTileY})`,
            }),
          ),
          el('div', { class: 'ed-row-actions' }, loadBtn, removeBtn),
        ),
      );
    }
    this.connectionsEl.replaceChildren(...rows);

    const options = this.draft.maps
      .filter((item) => mapIds.has(item.id))
      .map((item) => ({ value: item.id, label: item.name + (item.id === map.id ? ' (este mapa)' : '') }));
    const currentValue = options.some((option) => option.value === this.connectionTargetSelect.value)
      ? this.connectionTargetSelect.value
      : (map.connections[0]?.targetMapId ?? options.find((option) => option.value !== map.id)?.value ?? map.id);
    this.connectionTargetSelect.replaceChildren(
      ...options.map((option) => el('option', { text: option.label, attrs: { value: option.value } })),
    );
    this.connectionTargetSelect.value = currentValue;
  }

  private setConnectionError(text: string | null): void {
    if (!text) {
      this.connectionErrorEl.hidden = true;
      this.connectionErrorEl.textContent = '';
      return;
    }
    this.connectionErrorEl.hidden = false;
    this.connectionErrorEl.textContent = text;
  }

  private setStatus(text: string, tone: StatusTone): void {
    if (!text) {
      this.statusEl.hidden = true;
      this.statusEl.textContent = '';
      this.statusEl.classList.remove('is-ok', 'is-error');
      return;
    }
    this.statusEl.hidden = false;
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-ok', tone === 'ok');
    this.statusEl.classList.toggle('is-error', tone === 'error');
  }

  // -------------------------------------------------------------------------
  // Canvas
  // -------------------------------------------------------------------------

  private ensureTilesetImage(): void {
    const map = this.currentMap();
    const effective = this.options.getEffectiveProject(this.draft);
    const effectiveMap = effective.maps.find((item) => item.id === this.mapId);
    const tileset = effectiveMap
      ? effective.tilesets.find((item) => item.id === effectiveMap.tilesetId)
      : undefined;
    const item = tileset
      ? this.options.getLibraryItems().find((candidate) => candidate.id === tileset.resourceId)
      : undefined;
    const url = item && item.format === 'png' && item.previewUrl ? item.previewUrl : null;
    if (!map) return;
    if (url === this.tilesetImageUrl) return;
    this.tilesetImageUrl = url;
    this.tilesetImage = null;
    if (!url) return;
    const image = new Image();
    image.addEventListener('load', () => {
      if (this.tilesetImageUrl !== url) return;
      this.tilesetImage = image;
      this.drawCanvas();
      this.renderPalette();
    });
    image.addEventListener('error', () => {
      if (this.tilesetImageUrl !== url) return;
      this.tilesetImage = null;
      this.drawCanvas();
    });
    image.src = url;
  }

  private paintTile(
    ctx: CanvasRenderingContext2D,
    columns: number,
    tileWidth: number,
    tileHeight: number,
    index: number,
    dx: number,
    dy: number,
    size: number,
  ): void {
    if (index === -1) return;
    const image = this.tilesetImage;
    if (image) {
      const sx = (index % columns) * tileWidth;
      const sy = Math.floor(index / columns) * tileHeight;
      ctx.drawImage(image, sx, sy, tileWidth, tileHeight, dx, dy, size, size);
      return;
    }
    const color = TILE_FALLBACK_COLORS[index % TILE_FALLBACK_COLORS.length] ?? '#44556a';
    ctx.fillStyle = color;
    ctx.fillRect(dx, dy, size, size);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = `bold ${Math.max(9, Math.floor(size * 0.45))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index), dx + size / 2, dy + size / 2 + 1);
  }

  private drawCanvas(): void {
    const map = this.currentMap();
    if (!map) return;
    const tileset = tilesetForMap(this.draft, map);
    if (!tileset) return;

    const cell = this.zoomPx;
    const logicalWidth = map.width * cell;
    const logicalHeight = map.height * cell;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const dpr = Math.max(1, Math.min(ratio, 4096 / Math.max(logicalWidth, logicalHeight)));
    this.canvas.width = Math.round(logicalWidth * dpr);
    this.canvas.height = Math.round(logicalHeight * dpr);
    this.canvas.style.width = `${logicalWidth}px`;
    this.canvas.style.height = `${logicalHeight}px`;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0b121b';
    ctx.fillRect(0, 0, logicalWidth, logicalHeight);

    const activeLayer = this.currentLayer(map);
    const layers = this.isolateLayer && activeLayer ? [activeLayer] : map.layers;
    for (const layer of layers) {
      for (let y = 0; y < map.height; y += 1) {
        const row = layer.data[y];
        if (!row) continue;
        for (let x = 0; x < map.width; x += 1) {
          const tile = row[x];
          if (tile === undefined || tile === -1) continue;
          this.paintTile(ctx, tileset.columns, tileset.tileWidth, tileset.tileHeight, tile, x * cell, y * cell, cell);
        }
      }
    }

    // Cuadricula
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= map.width; x += 1) {
      ctx.moveTo(x * cell + 0.5, 0);
      ctx.lineTo(x * cell + 0.5, logicalHeight);
    }
    for (let y = 0; y <= map.height; y += 1) {
      ctx.moveTo(0, y * cell + 0.5);
      ctx.lineTo(logicalWidth, y * cell + 0.5);
    }
    ctx.stroke();

    // Solidos (en cualquier capa)
    if (this.showSolids) {
      for (let y = 0; y < map.height; y += 1) {
        for (let x = 0; x < map.width; x += 1) {
          if (!isCellBlocked(this.draft, map, x, y)) continue;
          ctx.fillStyle = 'rgba(255, 107, 107, 0.24)';
          ctx.fillRect(x * cell, y * cell, cell, cell);
          ctx.strokeStyle = 'rgba(255, 107, 107, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x * cell + 3, y * cell + 3);
          ctx.lineTo((x + 1) * cell - 3, (y + 1) * cell - 3);
          ctx.moveTo((x + 1) * cell - 3, y * cell + 3);
          ctx.lineTo(x * cell + 3, (y + 1) * cell - 3);
          ctx.stroke();
        }
      }
    }

    // Marcadores de entidades
    const badge = (tileX: number, tileY: number, letter: string, color: string): void => {
      const size = Math.max(12, Math.min(18, cell - 8));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tileX * cell + cell - size / 2 - 3, tileY * cell + size / 2 + 3, size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#06121f';
      ctx.font = `bold ${Math.floor(size * 0.72)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, tileX * cell + cell - size / 2 - 3, tileY * cell + size / 2 + 4);
    };
    const spawn = map.playerSpawn;
    badge(spawn.tileX, spawn.tileY, 'I', '#ffd76a');
    for (const npc of map.npcs) badge(npc.tileX, npc.tileY, 'N', '#65d38a');
    for (const sign of map.signs) badge(sign.tileX, sign.tileY, 'C', '#6ea8ff');

    // Conexiones: franja en el borde y flecha
    for (const connection of map.connections) {
      const arrow = DIRECTION_ARROWS[connection.direction];
      ctx.fillStyle = 'rgba(101, 211, 138, 0.9)';
      if (connection.direction === 'up') ctx.fillRect(0, 0, logicalWidth, 4);
      else if (connection.direction === 'down') ctx.fillRect(0, logicalHeight - 4, logicalWidth, 4);
      else if (connection.direction === 'left') ctx.fillRect(0, 0, 4, logicalHeight);
      else ctx.fillRect(logicalWidth - 4, 0, 4, logicalHeight);

      let ax = logicalWidth / 2;
      let ay = logicalHeight / 2;
      if (connection.direction === 'up') ay = 16;
      else if (connection.direction === 'down') ay = logicalHeight - 16;
      else if (connection.direction === 'left') ax = 16;
      else ax = logicalWidth - 16;
      ctx.fillStyle = 'rgba(9, 14, 21, 0.85)';
      ctx.beginPath();
      ctx.arc(ax, ay, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9fe6b6';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(arrow, ax, ay + 1);
    }

    // Seleccion
    if (this.selection) {
      ctx.fillStyle = 'rgba(76, 141, 255, 0.18)';
      ctx.fillRect(
        this.selection.x * cell,
        this.selection.y * cell,
        this.selection.width * cell,
        this.selection.height * cell,
      );
      ctx.strokeStyle = '#6ea8ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        this.selection.x * cell + 1,
        this.selection.y * cell + 1,
        this.selection.width * cell - 2,
        this.selection.height * cell - 2,
      );
    }
  }

  private cellFromEvent(event: PointerEvent): { readonly x: number; readonly y: number } | null {
    const map = this.currentMap();
    if (!map) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * map.width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * map.height);
    if (!isInsideMap(x, y, map.width, map.height)) return null;
    return { x, y };
  }

  private onCanvasPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    const map = this.currentMap();
    if (!map) return;
    const cell = this.cellFromEvent(event);
    if (!cell) return;

    switch (this.tool) {
      case 'paint':
      case 'erase': {
        this.painting = true;
        this.strokeStartDraft = this.draft;
        this.lastPaintCell = null;
        try {
          this.canvas.setPointerCapture(event.pointerId);
        } catch {
          // Algunos navegadores antiguos no admiten captura de puntero.
        }
        this.paintCell(cell.x, cell.y);
        break;
      }
      case 'select': {
        this.dragStart = cell;
        this.selection = { x: cell.x, y: cell.y, width: 1, height: 1 };
        try {
          this.canvas.setPointerCapture(event.pointerId);
        } catch {
          // Sin captura el arrastre funciona mientras el puntero siga sobre el canvas.
        }
        this.drawCanvas();
        this.renderSelectionControls();
        break;
      }
      case 'paste':
        this.pasteAt(cell.x, cell.y);
        break;
      case 'spawn': {
        const result = setPlayerSpawnInMap(this.draft, this.mapId, cell.x, cell.y);
        this.applyOp(result, `Inicio movido a (${cell.x}, ${cell.y}).`);
        break;
      }
      case 'npc':
        this.openNpcAtCell(cell.x, cell.y);
        break;
      case 'sign':
        this.openSignAtCell(cell.x, cell.y);
        break;
      case 'collision':
        this.setStatus('Toca un tile de la paleta para marcarlo o desmarcarlo como sólido.', null);
        break;
      case 'pan': {
        this.panStart = {
          clientX: event.clientX,
          clientY: event.clientY,
          scrollLeft: this.canvasScroll.scrollLeft,
          scrollTop: this.canvasScroll.scrollTop,
        };
        try {
          this.canvas.setPointerCapture(event.pointerId);
        } catch {
          // Sin captura el desplazamiento funciona mientras el puntero siga sobre el canvas.
        }
        break;
      }
    }
  }

  private onCanvasPointerMove(event: PointerEvent): void {
    if (this.panStart) {
      this.canvasScroll.scrollLeft = this.panStart.scrollLeft - (event.clientX - this.panStart.clientX);
      this.canvasScroll.scrollTop = this.panStart.scrollTop - (event.clientY - this.panStart.clientY);
      return;
    }
    if (this.dragStart && this.tool === 'select') {
      const map = this.currentMap();
      if (!map) return;
      const cell = this.cellFromEvent(event);
      if (!cell) return;
      const normalized = normalizeSelection(this.dragStart.x, this.dragStart.y, cell.x, cell.y, map.width, map.height);
      if (normalized) {
        this.selection = normalized;
        this.drawCanvas();
      }
      return;
    }
    if (!this.painting) return;
    const cell = this.cellFromEvent(event);
    if (!cell) return;
    const key = `${cell.x},${cell.y}`;
    if (key === this.lastPaintCell) return;
    this.paintCell(cell.x, cell.y);
  }

  private endCanvasPointer(): void {
    const wasDragging = this.dragStart !== null;
    const strokeStart = this.strokeStartDraft;
    this.strokeStartDraft = null;
    this.painting = false;
    this.lastPaintCell = null;
    this.dragStart = null;
    this.panStart = null;
    // Un trazo completo (aunque pinte varias casillas) es una sola entrada de historial.
    if (strokeStart !== null && strokeStart !== this.draft) {
      this.pushUndo(strokeStart);
      this.renderHeaderState();
      this.notifyStateChange();
    }
    if (wasDragging) this.render();
  }

  // -------------------------------------------------------------------------
  // Deshacer / rehacer
  // -------------------------------------------------------------------------

  private pushUndo(previous: Project): void {
    this.undoStack.push(previous);
    if (this.undoStack.length > MAX_MAP_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  private undo(): void {
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(this.draft);
    this.adoptHistoryProject(previous, 'Último cambio deshecho.');
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.draft);
    this.adoptHistoryProject(next, 'Cambio rehecho.');
  }

  private adoptHistoryProject(project: Project, message: string): void {
    this.draft = project;
    const mapExists = this.draft.maps.some((map) => map.id === this.mapId);
    if (!mapExists) {
      this.mapId = this.draft.maps[0]?.id ?? '';
      this.activeLayerId = this.initialLayerIdFor(this.mapId);
    } else {
      const map = this.currentMap();
      if (map && !map.layers.some((layer) => layer.id === this.activeLayerId)) {
        this.activeLayerId = map.layers[0]?.id ?? '';
      }
    }
    this.selection = null;
    this.clipboard = null;
    this.entityForm = null;
    this.dragStart = null;
    this.panStart = null;
    this.strokeStartDraft = null;
    this.painting = false;
    this.dirty = true;
    this.setConnectionError(null);
    this.setStatus(message, null);
    this.syncMapInputs();
    this.render();
  }

  private paintCell(x: number, y: number): void {
    const key = `${x},${y}`;
    if (this.lastPaintCell === key) return;
    const map = this.currentMap();
    if (!map) return;
    const tile = this.tool === 'erase' ? -1 : this.tileIndex;
    const result = setTileInMap(this.draft, this.mapId, this.activeLayerId, x, y, tile);
    if (!result.ok) {
      this.painting = false;
      this.setStatus(result.error, 'error');
      return;
    }
    const errors = this.validateProjectForDraft(result.project);
    if (errors.length > 0) {
      this.painting = false;
      this.lastPaintCell = null;
      this.setStatus(`No se pintó (${x}, ${y}): ${errors[0] ?? 'proyecto inválido'}`, 'error');
      return;
    }
    this.lastPaintCell = key;
    this.draft = result.project;
    this.dirty = true;
    this.renderHeaderState();
    this.renderValidation();
    this.drawCanvas();
    this.notifyStateChange();
  }

  private pasteAt(x: number, y: number): void {
    const clipboard = this.clipboard;
    if (!clipboard) {
      this.setStatus('No hay nada copiado todavía.', 'error');
      return;
    }
    const map = this.currentMap();
    if (!map) return;
    const result = pasteClipboardInMap(this.draft, this.mapId, this.activeLayerId, clipboard, x, y);
    if (!result.ok) {
      this.setStatus(result.error, 'error');
      return;
    }
    if (this.commitCandidate(result.project, `Contenido pegado en (${x}, ${y}).`) !== null) return;
    const normalized = normalizeSelection(
      x,
      y,
      x + clipboard.width - 1,
      y + clipboard.height - 1,
      map.width,
      map.height,
    );
    if (normalized) this.selection = normalized;
    this.render();
  }

  private copySelection(): void {
    const map = this.currentMap();
    const selection = this.selection;
    if (!map || !selection) return;
    const clipboard = copySelectionFromMap(map, this.activeLayerId, selection);
    if (!clipboard) {
      this.setStatus('No se pudo copiar la selección.', 'error');
      return;
    }
    this.clipboard = clipboard;
    this.tool = 'paste';
    this.setStatus(`Copiado ${clipboard.width}×${clipboard.height}. Toca el mapa para pegarlo.`, 'ok');
    this.render();
  }

  // -------------------------------------------------------------------------
  // Entidades
  // -------------------------------------------------------------------------

  private openNpcAtCell(x: number, y: number): void {
    const map = this.currentMap();
    if (!map) return;
    const existing = map.npcs.find((npc) => npc.tileX === x && npc.tileY === y);
    if (existing) this.openEntityForm('npc', 'edit', existing.id, existing.tileX, existing.tileY);
    else this.openEntityForm('npc', 'create', null, x, y);
  }

  private openSignAtCell(x: number, y: number): void {
    const map = this.currentMap();
    if (!map) return;
    const existing = map.signs.find((sign) => sign.tileX === x && sign.tileY === y);
    if (existing) this.openEntityForm('sign', 'edit', existing.id, existing.tileX, existing.tileY);
    else this.openEntityForm('sign', 'create', null, x, y);
  }

  private openEntityForm(
    type: 'npc' | 'sign',
    mode: 'create' | 'edit',
    entityId: string | null,
    tileX: number,
    tileY: number,
  ): void {
    this.entityForm = { type, mode, entityId, tileX, tileY };
    this.renderEntityForm();
    try {
      this.entityFormEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch {
      // Navegadores antiguos sin scrollIntoView con opciones.
    }
  }

  private closeEntityForm(): void {
    this.entityForm = null;
    this.renderEntityForm();
  }

  private renderEntityForm(): void {
    const form = this.entityForm;
    this.entityFormEl.replaceChildren();
    if (!form) return;
    const map = this.currentMap();
    if (!map) return;

    const errorEl = el('p', { class: 'lib-status is-error', attrs: { hidden: '' } });
    const setFormError = (text: string | null): void => {
      if (!text) {
        errorEl.hidden = true;
        errorEl.textContent = '';
        return;
      }
      errorEl.hidden = false;
      errorEl.textContent = text;
    };

    if (form.type === 'npc') {
      const existing = form.mode === 'edit' ? map.npcs.find((npc) => npc.id === form.entityId) : undefined;
      if (form.mode === 'edit' && !existing) {
        this.entityForm = null;
        return;
      }
      this.renderNpcForm(form, existing ?? null, setFormError, errorEl);
      return;
    }
    const existingSign = form.mode === 'edit' ? map.signs.find((sign) => sign.id === form.entityId) : undefined;
    if (form.mode === 'edit' && !existingSign) {
      this.entityForm = null;
      return;
    }
    this.renderSignForm(form, existingSign ?? null, setFormError, errorEl);
  }

  private renderNpcForm(
    form: EntityFormState,
    existing: MapNpc | null,
    setFormError: (text: string | null) => void,
    errorEl: HTMLElement,
  ): void {
    const spritesheets = this.options.getLibraryItems().filter((item) => item.category === 'spritesheet');
    const spriteOptions: { value: string; label: string }[] = spritesheets.map((item) => ({
      value: item.id,
      label: `${item.name}${item.dimensions?.frameCount ? ` (${item.dimensions.frameCount} fotogramas)` : ''}`,
    }));
    if (existing && !spriteOptions.some((option) => option.value === existing.spriteResourceId)) {
      spriteOptions.unshift({ value: existing.spriteResourceId, label: `${existing.spriteResourceId} (no está en la biblioteca)` });
    }
    if (spriteOptions.length === 0) {
      spriteOptions.push({ value: '', label: 'Sin spritesheets en la biblioteca' });
    }
    const defaultSprite = existing?.spriteResourceId ?? spriteOptions[0]?.value ?? '';
    const shopOptions: { value: string; label: string }[] = [
      { value: '', label: 'Sin tienda' },
      ...this.draft.shops.map((shop) => ({ value: shop.id, label: `${shop.name} (${shop.id})` })),
    ];
    if (existing?.shopId && !shopOptions.some((option) => option.value === existing.shopId)) {
      shopOptions.push({ value: existing.shopId, label: `${existing.shopId} (no existe en el borrador)` });
    }

    const nameInput = textInput({ maxlength: '60', placeholder: 'Nombre del NPC' }, existing?.name ?? '');
    const shopSelect = selectInput(shopOptions, existing?.shopId ?? '');
    const spriteSelect = selectInput(spriteOptions, defaultSprite);
    const directionSelect = selectInput(
      DIRECTIONS.map((direction) => ({ value: direction, label: DIRECTION_LABELS[direction] })),
      existing?.direction ?? 'down',
    );
    const idleInput = numberInput({ min: '0', step: '1' }, existing?.idleFrame ?? 0);
    const xInput = numberInput({ min: '0', step: '1' }, existing?.tileX ?? form.tileX);
    const yInput = numberInput({ min: '0', step: '1' }, existing?.tileY ?? form.tileY);
    const linesInput = el('textarea', {
      class: 'lib-input lib-textarea',
      attrs: { rows: '3', placeholder: 'Una línea de diálogo por línea' },
    });
    linesInput.value = existing ? existing.lines.join('\n') : 'Hola.';

    const submitBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: existing ? 'Guardar NPC' : 'Añadir NPC',
      attrs: { type: 'submit' },
    });
    const cancelBtn = el('button', { class: 'btn btn-small', text: 'Cancelar', attrs: { type: 'button' } });
    cancelBtn.addEventListener('click', () => this.closeEntityForm());

    const submit = (event: Event): void => {
      event.preventDefault();
      setFormError(null);
      const tileX = parseInteger(xInput.value);
      const tileY = parseInteger(yInput.value);
      const idleFrame = parseInteger(idleInput.value);
      const direction = directionSelect.value;
      if (tileX === null || tileY === null || idleFrame === null) {
        setFormError('Las coordenadas y el fotograma deben ser números enteros.');
        return;
      }
      if (!isDirection(direction)) {
        setFormError('Dirección no válida.');
        return;
      }
      const lines = linesInput.value.split(/\r?\n/);
      const spriteResourceId = spriteSelect.value;
      const shopId = shopSelect.value;

      if (existing) {
        // Operaciones puras encadenadas sobre un candidato: si algo falla no se aplica nada.
        const updated = updateNpcInMap(this.draft, this.mapId, existing.id, {
          name: nameInput.value,
          spriteResourceId,
          direction,
          idleFrame,
          lines,
          shopId,
        });
        if (!updated.ok) {
          setFormError(updated.error);
          return;
        }
        let next = updated.project;
        if (tileX !== existing.tileX || tileY !== existing.tileY) {
          const moved = moveNpcInMap(next, this.mapId, existing.id, tileX, tileY);
          if (!moved.ok) {
            setFormError(moved.error);
            return;
          }
          next = moved.project;
        }
        const problem = this.commitCandidate(next, 'NPC actualizado.');
        if (problem) {
          setFormError(problem);
          this.renderValidation();
          return;
        }
        this.entityForm = null;
        this.render();
        return;
      }

      const added = addNpcToMap(this.draft, this.mapId, {
        name: nameInput.value,
        spriteResourceId,
        tileX,
        tileY,
        direction,
        idleFrame,
        lines,
        shopId,
      });
      if (!added.ok) {
        setFormError(added.error);
        return;
      }
      const problem = this.commitCandidate(added.project, `NPC «${nameInput.value.trim()}» añadido.`);
      if (problem) {
        setFormError(problem);
        this.renderValidation();
        return;
      }
      this.entityForm = null;
      this.render();
    };

    const formEl = el(
      'form',
      { class: 'ed-form' },
      el('h3', { class: 'ed-subtitle', text: existing ? `Editar NPC «${existing.name}»` : 'Nuevo NPC' }),
      field('Nombre', nameInput),
      field('Spritesheet', spriteSelect),
      el('div', { class: 'ed-inline-row' }, field('Dirección', directionSelect), field('Fotograma en reposo', idleInput)),
      el('div', { class: 'ed-inline-row' }, field('Casilla X', xInput), field('Casilla Y', yInput)),
      field('Diálogo', linesInput, 'Una línea por párrafo (máximo 8; las líneas vacías se ignoran).'),
      field('Tienda que abre al hablar', shopSelect, 'Opcional. Se elige entre las tiendas creadas en la pestaña Datos RPG → Tiendas.'),
      errorEl,
      el('div', { class: 'ed-button-row' }, submitBtn, cancelBtn, ...(existing ? [this.createDeleteEntityButton('npc', existing.id, existing.name)] : [])),
    );
    formEl.addEventListener('submit', submit);
    this.entityFormEl.replaceChildren(formEl);
  }

  private renderSignForm(
    form: EntityFormState,
    existing: MapSign | null,
    setFormError: (text: string | null) => void,
    errorEl: HTMLElement,
  ): void {
    const textArea = el('textarea', {
      class: 'lib-input lib-textarea',
      attrs: { rows: '3', maxlength: '240', placeholder: 'Texto del cartel' },
    });
    textArea.value = existing?.text ?? '';
    const xInput = numberInput({ min: '0', step: '1' }, existing?.tileX ?? form.tileX);
    const yInput = numberInput({ min: '0', step: '1' }, existing?.tileY ?? form.tileY);

    const submitBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: existing ? 'Guardar cartel' : 'Añadir cartel',
      attrs: { type: 'submit' },
    });
    const cancelBtn = el('button', { class: 'btn btn-small', text: 'Cancelar', attrs: { type: 'button' } });
    cancelBtn.addEventListener('click', () => this.closeEntityForm());

    const submit = (event: Event): void => {
      event.preventDefault();
      setFormError(null);
      const tileX = parseInteger(xInput.value);
      const tileY = parseInteger(yInput.value);
      if (tileX === null || tileY === null) {
        setFormError('Las coordenadas deben ser números enteros.');
        return;
      }
      if (existing) {
        const updated = updateSignInMap(this.draft, this.mapId, existing.id, { text: textArea.value });
        if (!updated.ok) {
          setFormError(updated.error);
          return;
        }
        let next = updated.project;
        if (tileX !== existing.tileX || tileY !== existing.tileY) {
          const moved = moveSignInMap(next, this.mapId, existing.id, tileX, tileY);
          if (!moved.ok) {
            setFormError(moved.error);
            return;
          }
          next = moved.project;
        }
        const problem = this.commitCandidate(next, 'Cartel actualizado.');
        if (problem) {
          setFormError(problem);
          this.renderValidation();
          return;
        }
        this.entityForm = null;
        this.render();
        return;
      }
      const added = addSignToMap(this.draft, this.mapId, { text: textArea.value, tileX, tileY });
      if (!added.ok) {
        setFormError(added.error);
        return;
      }
      const problem = this.commitCandidate(added.project, 'Cartel añadido.');
      if (problem) {
        setFormError(problem);
        this.renderValidation();
        return;
      }
      this.entityForm = null;
      this.render();
    };

    const formEl = el(
      'form',
      { class: 'ed-form' },
      el('h3', { class: 'ed-subtitle', text: existing ? 'Editar cartel' : 'Nuevo cartel' }),
      field('Texto', textArea),
      el('div', { class: 'ed-inline-row' }, field('Casilla X', xInput), field('Casilla Y', yInput)),
      errorEl,
      el(
        'div',
        { class: 'ed-button-row' },
        submitBtn,
        cancelBtn,
        ...(existing ? [this.createDeleteEntityButton('sign', existing.id, null)] : []),
      ),
    );
    formEl.addEventListener('submit', submit);
    this.entityFormEl.replaceChildren(formEl);
  }

  private createDeleteEntityButton(type: 'npc' | 'sign', entityId: string, name: string | null): HTMLButtonElement {
    const button = el('button', {
      class: 'btn btn-small btn-danger',
      text: type === 'npc' ? 'Eliminar NPC' : 'Eliminar cartel',
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () => {
      const label = name ? `«${name}»` : '';
      if (!window.confirm(`¿Eliminar ${type === 'npc' ? 'el NPC' : 'el cartel'} ${label}?`)) return;
      const result = type === 'npc'
        ? removeNpcFromMap(this.draft, this.mapId, entityId)
        : removeSignFromMap(this.draft, this.mapId, entityId);
      if (!result.ok) {
        this.setStatus(result.error, 'error');
        return;
      }
      if (this.commitCandidate(result.project, type === 'npc' ? 'NPC eliminado.' : 'Cartel eliminado.') !== null) return;
      this.entityForm = null;
      this.render();
    });
    return button;
  }

  // -------------------------------------------------------------------------
  // Guardar, probar y descartar
  // -------------------------------------------------------------------------

  private async saveDraft(previewMapId: string | null): Promise<void> {
    const errors = this.validateProjectForDraft(this.draft);
    if (errors.length > 0) {
      this.setStatus(`No se puede guardar: ${errors[0] ?? 'proyecto inválido'}`, 'error');
      return;
    }
    this.saveBtn.disabled = true;
    this.probeBtn.disabled = true;
    const outcome = await this.options.saveProject(this.draft, previewMapId);
    if (!outcome.ok) {
      this.setStatus(outcome.message, 'error');
      this.renderHeaderState();
      return;
    }
    this.dirty = false;
    this.setStatus(outcome.message, 'ok');
    this.renderHeaderState();
    if (previewMapId !== null) {
      this.render();
      return;
    }
    this.render();
  }

  private discardDraft(): void {
    if (!this.dirty) return;
    if (!window.confirm('¿Descartar todos los cambios sin guardar?')) return;
    this.draft = this.options.getBaseProject();
    const mapId = this.draft.maps.some((map) => map.id === this.mapId)
      ? this.mapId
      : (this.draft.maps[0]?.id ?? '');
    this.mapId = mapId;
    this.activeLayerId = this.initialLayerIdFor(mapId);
    this.selection = null;
    this.clipboard = null;
    this.dragStart = null;
    this.panStart = null;
    this.painting = false;
    this.entityForm = null;
    this.strokeStartDraft = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.setConnectionError(null);
    this.setStatus('Cambios sin guardar descartados.', null);
    this.syncMapInputs();
    this.render();
  }
}
