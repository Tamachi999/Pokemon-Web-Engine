// Vista de la biblioteca de recursos (Fase 2). Solo DOM: no conoce Phaser.
// Modos: lista (busqueda, filtros, favoritos, miniaturas), detalle (vista previa,
// metadatos, uso en el proyecto) e importacion (PNG y audio con metadatos).

import {
  formatMimeType,
  isAudioFormat,
  type ResourceCategory,
  type ResourceFormat,
} from '../assets/library';
import { categoryLabel } from '../library/catalog';
import type { FavoritesStore } from '../library/favorites';
import {
  ACCEPTED_IMPORT_ACCEPT,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_BYTES_LABEL,
  MAX_AUDIO_SECONDS,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  formatBytes,
  inspectResourceFile,
  type FileInspection,
  type ImportMetadataInput,
} from '../library/importResource';
import type { LibraryService } from '../library/libraryService';
import type { LibraryItem } from '../library/model';
import {
  DEFAULT_LIBRARY_FILTER,
  collectTags,
  filterLibraryItems,
  normalizeSearchText,
  type LibraryFilter,
} from '../library/query';
import type { Project } from '../projects/model';
import {
  EMPTY_OVERRIDES,
  PROJECT_SLOTS,
  SLOT_LABELS,
  overriddenSlots,
  slotIncompatibility,
  slotResourceId,
  withSlotOverride,
  type ProjectOverrides,
  type ProjectSlot,
} from '../projects/overrides';
import { createImageThumbnailDataUrl } from './thumbnails';

type LibraryMode = 'list' | 'detail' | 'import';
type FeedbackTone = 'ok' | 'error';

interface Feedback {
  readonly text: string;
  readonly tone: FeedbackTone;
}

interface ImportDraft {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly info: FileInspection;
  readonly imageUrl: string | null;
  readonly thumbnailDataUrl: string | null;
  readonly durationSeconds?: number;
}

export interface LibraryViewOptions {
  readonly service: LibraryService;
  readonly favoritesStore: FavoritesStore | null;
  /** Proyecto tal como se esta ejecutando ahora (con ajustes aplicados). */
  readonly getProject: () => Project;
  /** Proyecto de ejemplo sin ajustes. */
  readonly getBaseProject: () => Project;
  readonly applyOverrides: (overrides: ProjectOverrides) => Promise<{ ok: boolean; message: string }>;
  /** Aviso tras importar o eliminar un recurso (p. ej. para refrescar paneles del shell). */
  readonly onLibraryChange?: (message: string) => void;
  /** Abre un recurso PNG en el editor de pixel art (pestana Pixel). */
  readonly onEditInEditor?: (itemId: string) => void;
  /** Abre un PNG en el editor de sprites (pestana Sprite) con rejilla de fotogramas. */
  readonly onEditSprite?: (itemId: string) => void;
  /** Abre un PNG en el editor de tilesets (pestana Tileset) con rejilla de tiles. */
  readonly onEditTileset?: (itemId: string) => void;
  /** Un recurso incluido restaurado a su version original (p. ej. para reiniciar el juego). */
  readonly onResourceReverted?: (item: LibraryItem) => void;
  /** Exporta el proyecto actual a un archivo portable (proyecto + ajustes + recursos). */
  readonly onExportProject?: () => Promise<{ ok: boolean; message: string }>;
  /** Importa un proyecto desde un archivo portable (se valida antes de aplicarlo). */
  readonly onImportProjectFile?: (file: File) => Promise<{ ok: boolean; message: string }>;
}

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

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

/**
 * Comprueba en el navegador que un audio se puede decodificar y obtiene su duración.
 * La validación pura de archivos comprimidos no puede medir la duración sin decodificar.
 */
function probeAudioMetadata(
  url: string,
): Promise<{ readonly ok: true; readonly durationSeconds?: number } | { readonly ok: false }> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    let settled = false;
    const finish = (result: { readonly ok: true; readonly durationSeconds?: number } | { readonly ok: false }): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      resolve(result);
    };
    const timer = window.setTimeout(() => finish({ ok: false }), 8000);
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => {
      const duration =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 100) / 100
          : undefined;
      finish(duration !== undefined ? { ok: true, durationSeconds: duration } : { ok: true });
    });
    audio.addEventListener('error', () => finish({ ok: false }));
    audio.src = url;
    audio.load();
  });
}

function formatDuration(seconds: number): string {
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds % 60);
    return `${minutes} min ${rest} s`;
  }
  const rounded = Math.round(seconds * 100) / 100;
  return `${String(rounded).replace('.', ',')} s`;
}

function formatDate(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

function formatSummary(item: LibraryItem): string {
  if (item.format === 'png') {
    const dimensions = item.dimensions;
    const size = dimensions ? ` · ${dimensions.width}×${dimensions.height} px` : '';
    return `PNG${size}`;
  }
  const duration = item.durationSeconds !== undefined ? ` · ${formatDuration(item.durationSeconds)}` : '';
  return `${item.format.toUpperCase()}${duration}`;
}

function categoryOptionsForFormat(format: ResourceFormat): { value: ResourceCategory; label: string }[] {
  if (isAudioFormat(format)) return [{ value: 'audio', label: categoryLabel('audio') }];
  return [
    { value: 'spritesheet', label: categoryLabel('spritesheet') },
    { value: 'tileset', label: categoryLabel('tileset') },
  ];
}

export class LibraryView {
  private mode: LibraryMode = 'list';
  private filter: LibraryFilter = DEFAULT_LIBRARY_FILTER;
  private readonly favorites: Set<string>;
  private selectedId: string | null = null;
  private importDraft: ImportDraft | null = null;

  private previewAudio: HTMLAudioElement | null = null;
  private previewPlaying = false;

  private viewList!: HTMLDivElement;
  private viewDetail!: HTMLDivElement;
  private viewImport!: HTMLDivElement;
  private searchInput!: HTMLInputElement;
  private categoriesEl!: HTMLDivElement;
  private tagsEl!: HTMLDivElement;
  private countEl!: HTMLSpanElement;
  private favFilterBtn!: HTMLButtonElement;
  private gridEl!: HTMLDivElement;
  private emptyEl!: HTMLParagraphElement;
  private listStatusEl!: HTMLParagraphElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: LibraryViewOptions,
  ) {
    this.favorites = options.favoritesStore?.load() ?? new Set<string>();
  }

  init(): void {
    this.root.replaceChildren();
    this.buildListPane();
    this.viewDetail = el('div', { class: 'lib-detail', attrs: { hidden: '' } });
    this.viewImport = el('div', { class: 'lib-import', attrs: { hidden: '' } });
    this.root.append(this.viewList, this.viewDetail, this.viewImport);
    this.renderList();
  }

  /** Aviso visible en la lista (p. ej. si IndexedDB no esta disponible). */
  showListNotice(text: string, tone: FeedbackTone): void {
    this.setStatusElement(this.listStatusEl, text, tone);
  }

  /** La biblioteca pasa a estar visible. */
  onShow(): void {
    if (this.mode === 'list') this.renderList();
  }

  /** Refresca la vista tras cambios hechos desde otro editor (p. ej. pixel art). */
  refresh(): void {
    if (this.mode === 'list') {
      this.renderList();
      return;
    }
    if (this.mode === 'detail' && this.selectedId) {
      const item = this.options.service.findItem(this.selectedId);
      if (item) this.renderDetail(item, null);
      else this.backToList();
    }
  }

  /** La biblioteca deja de estar visible: detener la reproduccion de vista previa. */
  onHide(): void {
    this.stopPreview();
  }

  // -------------------------------------------------------------------------
  // Lista
  // -------------------------------------------------------------------------

  private buildListPane(): void {
    this.searchInput = el('input', {
      class: 'lib-search',
      attrs: {
        type: 'search',
        placeholder: 'Buscar por nombre o etiqueta…',
        'aria-label': 'Buscar recursos',
        autocomplete: 'off',
        spellcheck: 'false',
      },
    });
    this.searchInput.addEventListener('input', () => {
      this.filter = { ...this.filter, query: this.searchInput.value };
      this.clearStatusElement(this.listStatusEl);
      this.renderGrid();
    });

    const importButton = el('button', {
      class: 'btn btn-primary',
      text: '＋ Importar',
      attrs: { type: 'button' },
    });
    importButton.addEventListener('click', () => this.openImport());

    this.categoriesEl = el('div', {
      class: 'chip-row',
      attrs: { role: 'group', 'aria-label': 'Filtrar por categoría' },
    });
    this.tagsEl = el('div', {
      class: 'chip-row chip-row-tags',
      attrs: { role: 'group', 'aria-label': 'Filtrar por etiqueta' },
    });

    this.countEl = el('span', { class: 'lib-count' });
    this.favFilterBtn = el('button', {
      class: 'chip chip-fav-filter',
      text: '★ Solo favoritos',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.favFilterBtn.addEventListener('click', () => {
      this.filter = { ...this.filter, favoritesOnly: !this.filter.favoritesOnly };
      this.clearStatusElement(this.listStatusEl);
      this.renderGrid();
    });

    this.gridEl = el('div', { class: 'lib-grid' });
    this.emptyEl = el('p', { class: 'lib-empty', attrs: { hidden: '' } });
    this.listStatusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'lib-list-status', hidden: '' },
    });

    const projectActions: HTMLElement[] = [];
    if (this.options.onExportProject) {
      const exportBtn = el('button', {
        class: 'btn btn-small',
        text: 'Exportar proyecto',
        attrs: {
          type: 'button',
          title: 'Descarga un archivo con el proyecto, los ajustes y los recursos importados que usa',
        },
      });
      exportBtn.addEventListener('click', () => {
        const run = this.options.onExportProject;
        if (!run) return;
        exportBtn.disabled = true;
        void run()
          .then((result) => {
            exportBtn.disabled = false;
            this.setStatusElement(this.listStatusEl, result.message, result.ok ? 'ok' : 'error');
          })
          .catch(() => {
            exportBtn.disabled = false;
            this.setStatusElement(this.listStatusEl, 'No se pudo exportar el proyecto.', 'error');
          });
      });
      projectActions.push(exportBtn);
    }
    if (this.options.onImportProjectFile) {
      const fileInput = el('input', {
        attrs: { type: 'file', accept: '.json,application/json', hidden: '', 'aria-label': 'Archivo de proyecto portable' },
      });
      const importProjectBtn = el('button', {
        class: 'btn btn-small',
        text: 'Importar proyecto…',
        attrs: { type: 'button', title: 'Sustituye el proyecto actual por uno exportado (se valida antes)' },
      });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        const run = this.options.onImportProjectFile;
        if (!file || !run) return;
        importProjectBtn.disabled = true;
        this.setStatusElement(this.listStatusEl, 'Importando proyecto…', 'ok');
        void run(file)
          .then((result) => {
            importProjectBtn.disabled = false;
            this.setStatusElement(this.listStatusEl, result.message, result.ok ? 'ok' : 'error');
          })
          .catch(() => {
            importProjectBtn.disabled = false;
            this.setStatusElement(this.listStatusEl, 'No se pudo importar el proyecto.', 'error');
          });
      });
      importProjectBtn.addEventListener('click', () => fileInput.click());
      projectActions.push(importProjectBtn, fileInput);
    }
    const projectBar =
      projectActions.length > 0
        ? el(
            'div',
            { class: 'lib-project-bar' },
            el('span', { class: 'lib-project-label', text: 'Proyecto portable:' }),
            ...projectActions,
          )
        : null;

    this.viewList = el(
      'div',
      { class: 'lib-list' },
      el(
        'div',
        { class: 'lib-head' },
        el(
          'div',
          { class: 'lib-search-wrap' },
          el('span', { class: 'lib-search-icon', text: '⌕', attrs: { 'aria-hidden': 'true' } }),
          this.searchInput,
        ),
        importButton,
      ),
      el('div', { class: 'lib-filters' }, this.categoriesEl, this.tagsEl),
      el('div', { class: 'lib-summary' }, this.countEl, this.favFilterBtn),
      projectBar,
      this.listStatusEl,
      this.gridEl,
      this.emptyEl,
    );
  }

  private renderList(): void {
    const items = this.options.service.items;
    const tags = collectTags(items);
    if (
      this.filter.tag &&
      !tags.some((tag) => normalizeSearchText(tag) === normalizeSearchText(this.filter.tag ?? ''))
    ) {
      this.filter = { ...this.filter, tag: null };
    }
    this.renderCategoryChips(items);
    this.renderTagChips(tags);
    this.renderGrid();
  }

  private renderCategoryChips(items: readonly LibraryItem[]): void {
    const counts = new Map<ResourceCategory, number>();
    for (const item of items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);

    const definitions: { value: ResourceCategory | 'all'; label: string }[] = [
      { value: 'all', label: 'Todos' },
      { value: 'spritesheet', label: categoryLabel('spritesheet') },
      { value: 'tileset', label: categoryLabel('tileset') },
      { value: 'audio', label: categoryLabel('audio') },
    ];

    this.categoriesEl.replaceChildren(
      ...definitions.map((definition) => {
        const count = definition.value === 'all' ? items.length : (counts.get(definition.value) ?? 0);
        const active = this.filter.category === definition.value;
        const chip = el(
          'button',
          {
            class: `chip${active ? ' is-active' : ''}`,
            attrs: { type: 'button', 'aria-pressed': String(active) },
          },
          definition.label,
          el('span', { class: 'chip-count', text: String(count) }),
        );
        chip.addEventListener('click', () => {
          this.filter = { ...this.filter, category: definition.value };
          this.clearStatusElement(this.listStatusEl);
          this.renderList();
        });
        return chip;
      }),
    );
  }

  private renderTagChips(tags: readonly string[]): void {
    this.tagsEl.hidden = tags.length === 0;
    if (tags.length === 0) {
      this.tagsEl.replaceChildren();
      return;
    }

    const allActive = this.filter.tag === null;
    const allChip = el('button', {
      class: `chip chip-tag${allActive ? ' is-active' : ''}`,
      text: 'Todas',
      attrs: { type: 'button', 'aria-pressed': String(allActive) },
    });
    allChip.addEventListener('click', () => {
      this.filter = { ...this.filter, tag: null };
      this.clearStatusElement(this.listStatusEl);
      this.renderList();
    });

    const activeTagKey = this.filter.tag ? normalizeSearchText(this.filter.tag) : null;
    const tagChips = tags.map((tag) => {
      const active = activeTagKey === normalizeSearchText(tag);
      const chip = el('button', {
        class: `chip chip-tag${active ? ' is-active' : ''}`,
        text: `#${tag}`,
        attrs: { type: 'button', 'aria-pressed': String(active) },
      });
      chip.addEventListener('click', () => {
        this.filter = { ...this.filter, tag: active ? null : tag };
        this.clearStatusElement(this.listStatusEl);
        this.renderList();
      });
      return chip;
    });

    this.tagsEl.replaceChildren(allChip, ...tagChips);
  }

  private renderGrid(): void {
    const items = this.options.service.items;
    const visible = filterLibraryItems(items, this.filter, this.favorites);

    this.favFilterBtn.classList.toggle('is-active', this.filter.favoritesOnly);
    this.favFilterBtn.setAttribute('aria-pressed', String(this.filter.favoritesOnly));

    if (visible.length === items.length) {
      this.countEl.textContent = `${items.length} ${items.length === 1 ? 'recurso' : 'recursos'}`;
    } else {
      this.countEl.textContent = `${visible.length} de ${items.length} recursos`;
    }

    this.gridEl.replaceChildren(...visible.map((item) => this.createCard(item)));
    this.gridEl.hidden = visible.length === 0;
    this.emptyEl.hidden = visible.length > 0;
    this.emptyEl.textContent = visible.length === 0 ? this.emptyMessage(items.length) : '';
  }

  private emptyMessage(total: number): string {
    if (total === 0) return 'La biblioteca está vacía.';
    const query = this.filter.query.trim();
    if (query) return `Sin resultados para «${query}». Prueba con otro término o quita los filtros.`;
    if (this.filter.favoritesOnly) return 'No hay favoritos que coincidan con estos filtros.';
    return 'Ningún recurso coincide con los filtros seleccionados.';
  }

  private createThumb(item: LibraryItem, className: string): HTMLElement {
    if (item.thumbnailUrl) {
      return el('img', {
        class: className,
        attrs: { src: item.thumbnailUrl, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' },
      });
    }
    return el('span', {
      class: `${className} lib-thumb-fallback`,
      text: item.category === 'audio' ? '♪' : '▦',
      attrs: { 'aria-hidden': 'true' },
    });
  }

  private createCard(item: LibraryItem): HTMLElement {
    const isFavorite = this.favorites.has(item.id);

    const openButton = el(
      'button',
      {
        class: 'lib-card-open',
        attrs: { type: 'button', 'aria-label': `Ver detalle de ${item.name}` },
      },
      this.createThumb(item, 'lib-thumb'),
      el(
        'span',
        { class: 'lib-card-info' },
        el('span', { class: 'lib-card-name', text: item.name }),
        el('span', {
          class: 'lib-card-sub',
          text: `${categoryLabel(item.category)} · ${formatSummary(item)}${item.origin === 'imported' ? ' · Importado' : ''}`,
        }),
        el(
          'span',
          { class: 'lib-card-tags', text: item.tags.slice(0, 3).map((tag) => `#${tag}`).join(' ') },
        ),
      ),
    );
    openButton.addEventListener('click', () => this.openDetail(item.id));

    const favButton = el('button', {
      class: `lib-fav-btn${isFavorite ? ' is-active' : ''}`,
      text: isFavorite ? '★' : '☆',
      attrs: {
        type: 'button',
        'aria-pressed': String(isFavorite),
        'aria-label': isFavorite ? `Quitar ${item.name} de favoritos` : `Añadir ${item.name} a favoritos`,
      },
    });
    favButton.addEventListener('click', () => this.toggleFavorite(item.id));

    return el('article', { class: 'lib-card' }, openButton, favButton);
  }

  private toggleFavorite(id: string): void {
    if (this.favorites.has(id)) this.favorites.delete(id);
    else this.favorites.add(id);
    const saved = this.options.favoritesStore?.save(this.favorites) ?? false;

    if (this.mode === 'list') {
      this.renderGrid();
      if (this.options.favoritesStore && !saved) {
        this.setStatusElement(this.listStatusEl, 'No se pudieron guardar los favoritos en este navegador.', 'error');
      }
    } else if (this.mode === 'detail' && this.selectedId) {
      const item = this.options.service.findItem(this.selectedId);
      if (item) {
        this.renderDetail(item, saved || !this.options.favoritesStore
          ? null
          : { text: 'No se pudieron guardar los favoritos en este navegador.', tone: 'error' });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Detalle
  // -------------------------------------------------------------------------

  private openDetail(id: string): void {
    const item = this.options.service.findItem(id);
    if (!item) return;
    this.selectedId = id;
    this.setMode('detail');
    this.renderDetail(item, null);
    this.scrollToTop();
  }

  private backToList(): void {
    this.selectedId = null;
    this.setMode('list');
    this.renderList();
    this.scrollToTop();
  }

  private scrollToTop(): void {
    try {
      this.root.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch {
      // Navegadores antiguos sin scrollIntoView con opciones.
    }
  }

  private renderDetail(item: LibraryItem, feedback: Feedback | null): void {
    // Si habia una vista previa de audio sonando, se detiene al repintar el detalle.
    this.stopPreview();
    const backButton = el('button', { class: 'btn lib-back', text: '← Biblioteca', attrs: { type: 'button' } });
    backButton.addEventListener('click', () => this.backToList());

    const statusEl = el('p', {
      class: 'lib-status',
      text: feedback?.text ?? '',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'lib-detail-status', hidden: '' },
    });
    if (feedback) this.applyStatusTone(statusEl, feedback.tone);

    const isFavorite = this.favorites.has(item.id);
    const favButton = el('button', {
      class: 'btn lib-fav-toggle',
      text: isFavorite ? '★ Quitar de favoritos' : '☆ Añadir a favoritos',
      attrs: { type: 'button' },
    });
    favButton.addEventListener('click', () => this.toggleFavorite(item.id));

    const meta = el('dl', { class: 'lib-meta' });
    const addMeta = (label: string, value: string): void => {
      meta.append(el('div', { class: 'lib-meta-row' }, el('dt', { text: label }), el('dd', { text: value })));
    };
    addMeta('ID', item.id);
    addMeta('Formato', formatSummary(item) + this.formatDetails(item));
    if (item.sizeBytes !== undefined) addMeta('Tamaño', formatBytes(item.sizeBytes));
    if (item.importedAt) addMeta('Importado', formatDate(item.importedAt));
    addMeta('Versión', item.version);

    const tagsRow = el('div', { class: 'lib-detail-tags' });
    if (item.tags.length > 0) {
      tagsRow.append(...item.tags.map((tag) => el('span', { class: 'lib-tag', text: `#${tag}` })));
    } else {
      tagsRow.append(el('span', { class: 'lib-muted', text: 'Sin etiquetas' }));
    }

    const card = el(
      'article',
      { class: 'lib-detail-card' },
      this.createDetailPreview(item),
      el(
        'div',
        { class: 'lib-detail-body' },
        el('h2', { class: 'lib-detail-title', text: item.name }),
        el(
          'div',
          { class: 'lib-detail-badges' },
          el('span', { class: 'lib-badge', text: categoryLabel(item.category) }),
          el('span', {
            class: `lib-badge ${item.origin === 'imported' ? 'lib-badge-imported' : 'lib-badge-builtin'}`,
            text:
              item.origin === 'imported'
                ? 'Importado'
                : item.modified
                  ? 'Incluido · modificado'
                  : 'Incluido',
          }),
        ),
        el('p', { class: 'lib-detail-desc', text: item.description || 'Sin descripción.' }),
        tagsRow,
        meta,
        favButton,
        this.createEditButtons(item),
        this.createRestoreBuiltinButton(item),
        this.createUseSection(item),
        this.createDeleteButton(item),
      ),
    );

    this.viewDetail.replaceChildren(el('div', { class: 'lib-pane-inner' }, backButton, statusEl, card));
  }

  private formatDetails(item: LibraryItem): string {
    const dimensions = item.dimensions;
    if (item.format !== 'png' || !dimensions) return '';
    if (dimensions.frameWidth && dimensions.frameHeight && dimensions.frameCount) {
      return ` · ${dimensions.frameCount} fotogramas de ${dimensions.frameWidth}×${dimensions.frameHeight} px`;
    }
    if (dimensions.tileWidth && dimensions.tileHeight) {
      return ` · tiles de ${dimensions.tileWidth}×${dimensions.tileHeight} px`;
    }
    return '';
  }

  private createDetailPreview(item: LibraryItem): HTMLElement {
    if (item.format === 'png') {
      // Carga bajo demanda: la imagen completa solo se pide al abrir el detalle.
      const image = el('img', {
        class: 'lib-preview-img',
        attrs: { alt: `Vista previa de ${item.name}`, draggable: 'false' },
      });
      image.src = item.previewUrl;
      return el('div', { class: 'lib-preview' }, image);
    }

    const playButton = el('button', {
      class: 'btn btn-primary lib-play-btn',
      text: '▶ Escuchar',
      attrs: { type: 'button' },
    });
    playButton.addEventListener('click', () => {
      void this.togglePreview(item, playButton);
    });

    return el(
      'div',
      { class: 'lib-preview lib-preview-audio' },
      this.createThumb(item, 'lib-preview-wave'),
      el('span', { class: 'lib-audio-hint', text: 'Vista previa de audio' }),
      playButton,
    );
  }

  private createEditButtons(item: LibraryItem): HTMLElement | null {
    if (item.format !== 'png') return null;
    const buttons: HTMLElement[] = [];
    if (this.options.onEditSprite) {
      const spriteButton = el('button', {
        class: 'btn btn-small btn-primary lib-edit-sprite',
        text: 'Abrir en editor de sprites',
        attrs: { type: 'button' },
      });
      spriteButton.addEventListener('click', () => {
        this.options.onEditSprite?.(item.id);
      });
      buttons.push(spriteButton);
    }
    if (this.options.onEditTileset) {
      const tilesetButton = el('button', {
        class: 'btn btn-small lib-edit-tileset',
        text: 'Abrir en editor de tilesets',
        attrs: { type: 'button' },
      });
      tilesetButton.addEventListener('click', () => {
        this.options.onEditTileset?.(item.id);
      });
      buttons.push(tilesetButton);
    }
    if (this.options.onEditInEditor) {
      const pixelButton = el('button', {
        class: 'btn btn-small lib-edit-pixel',
        text: 'Abrir en editor de pixel art',
        attrs: { type: 'button' },
      });
      pixelButton.addEventListener('click', () => {
        this.options.onEditInEditor?.(item.id);
      });
      buttons.push(pixelButton);
    }
    if (buttons.length === 0) return null;
    return el('div', { class: 'lib-edit-actions' }, ...buttons);
  }

  private createRestoreBuiltinButton(item: LibraryItem): HTMLElement | null {
    if (item.origin !== 'builtin' || !item.modified) return null;
    const button = el('button', {
      class: 'btn btn-small lib-restore-builtin',
      text: 'Restaurar versión original',
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () => {
      void this.restoreBuiltin(item);
    });
    return button;
  }

  private async restoreBuiltin(item: LibraryItem): Promise<void> {
    this.stopPreview();
    const confirmed = window.confirm(
      `¿Descartar tus cambios de «${item.name}» y restaurar la versión original?`,
    );
    if (!confirmed) return;

    const outcome = await this.options.service.restoreBuiltin(item.id);
    if (!outcome.ok) {
      this.renderDetail(item, { text: outcome.errors[0] ?? 'No se pudo restaurar el recurso.', tone: 'error' });
      this.revealDetailStatus();
      return;
    }
    const message = `Recurso «${outcome.item.name}» restaurado a su versión original.`;
    this.options.onResourceReverted?.(outcome.item);
    this.options.onLibraryChange?.(message);
    this.renderDetail(outcome.item, { text: message, tone: 'ok' });
    this.revealDetailStatus();
  }

  private createUseSection(item: LibraryItem): HTMLElement {
    const project = this.options.getProject();

    const section = el(
      'section',
      { class: 'lib-use' },
      el('h3', { class: 'lib-use-title', text: 'Usar en el proyecto' }),
      el('p', {
        class: 'lib-use-hint',
        text: 'Los cambios se aplican al juego y se recuerdan en este navegador.',
      }),
    );

    for (const slot of PROJECT_SLOTS) {
      const currentId = slotResourceId(project, slot);
      const currentItem = this.options.service.findItem(currentId);
      const inUse = currentId === item.id;
      const incompatibility = slotIncompatibility(item, slot);

      const info = el(
        'div',
        { class: 'lib-slot-info' },
        el('span', { class: 'lib-slot-name', text: SLOT_LABELS[slot] }),
        el('span', { class: 'lib-slot-current', text: `Actual: ${currentItem?.name ?? currentId}` }),
        incompatibility ? el('span', { class: 'lib-slot-req', text: incompatibility }) : null,
      );

      const action = el('button', {
        class: `btn btn-small${inUse || incompatibility ? '' : ' btn-primary'}`,
        text: inUse ? 'En uso' : incompatibility ? 'No compatible' : 'Usar aquí',
        attrs: { type: 'button' },
      });
      action.disabled = inUse || incompatibility !== null;
      if (!action.disabled) {
        action.addEventListener('click', () => {
          void this.applySlot(slot, item);
        });
      }
      section.append(el('div', { class: 'lib-slot' }, info, action));
    }

    if (overriddenSlots(this.options.service.getOverrides()).length > 0) {
      const restoreButton = el('button', {
        class: 'btn btn-small lib-restore',
        text: 'Restaurar proyecto original',
        attrs: { type: 'button' },
      });
      restoreButton.addEventListener('click', () => {
        void this.restoreProject();
      });
      section.append(restoreButton);
    }

    return section;
  }

  private createDeleteButton(item: LibraryItem): HTMLElement | null {
    if (item.origin !== 'imported') return null;
    const button = el('button', {
      class: 'btn btn-small btn-danger lib-delete',
      text: 'Eliminar de la biblioteca',
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () => {
      void this.deleteImported(item);
    });
    return button;
  }

  private async applySlot(slot: ProjectSlot, item: LibraryItem): Promise<void> {
    const overrides = this.options.service.getOverrides();
    const next = withSlotOverride(overrides, this.options.getBaseProject(), slot, item.id);
    const result = await this.options.applyOverrides(next);
    const fresh = this.options.service.findItem(item.id) ?? item;
    this.renderDetail(fresh, { text: result.message, tone: result.ok ? 'ok' : 'error' });
    this.revealDetailStatus();
  }

  private async restoreProject(): Promise<void> {
    const selectedId = this.selectedId;
    const item = selectedId ? this.options.service.findItem(selectedId) : undefined;
    const result = await this.options.applyOverrides(EMPTY_OVERRIDES);
    if (!item) return;
    this.renderDetail(item, { text: result.message, tone: result.ok ? 'ok' : 'error' });
    this.revealDetailStatus();
  }

  private async deleteImported(item: LibraryItem): Promise<void> {
    this.stopPreview();
    const confirmed = window.confirm(
      `¿Eliminar «${item.name}» de la biblioteca? Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;

    const outcome = await this.options.service.deleteImported(item.id);
    if (!outcome.ok) {
      this.renderDetail(item, { text: outcome.error, tone: 'error' });
      this.revealDetailStatus();
      return;
    }

    if (this.favorites.delete(item.id)) this.options.favoritesStore?.save(this.favorites);
    this.selectedId = null;
    this.setMode('list');
    this.renderList();
    this.setStatusElement(this.listStatusEl, `Recurso «${item.name}» eliminado de la biblioteca.`, 'ok');
    this.options.onLibraryChange?.(`Recurso «${item.name}» eliminado de la biblioteca.`);
    this.scrollToTop();
  }

  private revealDetailStatus(): void {
    const status = this.viewDetail.querySelector<HTMLElement>('[data-role="lib-detail-status"]');
    if (!status) return;
    try {
      status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch {
      // Navegadores antiguos sin scrollIntoView con opciones.
    }
  }

  private async togglePreview(item: LibraryItem, button: HTMLButtonElement): Promise<void> {
    const status = this.viewDetail.querySelector<HTMLElement>('[data-role="lib-detail-status"]');
    if (this.previewAudio && this.previewPlaying) {
      this.stopPreview();
      button.textContent = '▶ Escuchar';
      return;
    }

    this.stopPreview();
    try {
      const audio = new Audio(item.previewUrl);
      this.previewAudio = audio;
      const finish = (): void => {
        if (this.previewAudio === audio) {
          this.previewAudio = null;
          this.previewPlaying = false;
        }
        button.textContent = '▶ Escuchar';
      };
      audio.addEventListener('ended', finish);
      audio.addEventListener('error', () => {
        finish();
        this.setStatusElement(status, 'No se pudo reproducir el audio en este navegador.', 'error');
      });
      await audio.play();
      if (this.previewAudio !== audio) {
        audio.pause();
        return;
      }
      this.previewPlaying = true;
      button.textContent = '⏸ Pausar';
    } catch {
      this.previewAudio = null;
      this.previewPlaying = false;
      button.textContent = '▶ Escuchar';
      this.setStatusElement(status, 'No se pudo reproducir el audio en este navegador.', 'error');
    }
  }

  private stopPreview(): void {
    if (this.previewAudio) {
      try {
        this.previewAudio.pause();
      } catch {
        // El elemento de audio ya no esta disponible.
      }
      this.previewAudio = null;
    }
    this.previewPlaying = false;
    const button = this.viewDetail.querySelector<HTMLButtonElement>('.lib-play-btn');
    if (button) button.textContent = '▶ Escuchar';
  }

  // -------------------------------------------------------------------------
  // Importacion
  // -------------------------------------------------------------------------

  private openImport(): void {
    this.setMode('import');
    this.importDraft = null;
    this.renderImportIntro();
    this.scrollToTop();
  }

  private buildImportShell(panel: HTMLElement): void {
    const backButton = el('button', { class: 'btn lib-back', text: '← Biblioteca', attrs: { type: 'button' } });
    backButton.addEventListener('click', () => this.backToList());
    this.viewImport.replaceChildren(el('div', { class: 'lib-pane-inner' }, backButton, panel));
  }

  private renderImportIntro(): void {
    const fileInput = el('input', {
      class: 'lib-file-input',
      attrs: { type: 'file', accept: ACCEPTED_IMPORT_ACCEPT, 'aria-label': 'Elegir archivo de imagen o audio' },
    });
    const statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'lib-import-status', hidden: '' },
    });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) void this.handleFile(file);
    });

    const panel = el(
      'article',
      { class: 'lib-detail-card lib-import-card' },
      el('h2', { class: 'lib-detail-title', text: 'Importar recurso' }),
      el('p', {
        class: 'lib-detail-desc',
        text: 'Añade un archivo a la biblioteca. Formatos admitidos: PNG (spritesheets de 48×64 o tilesets de 64×32 para usar en el juego, u otras imágenes de hasta 1024×1024 px y 2 MB) y audio WAV, MP3, OGG, M4A o FLAC (hasta 24 MB y 120 s).',
      }),
      field('Archivo', fileInput, 'Se comprobarán el formato, el tamaño y que no sea un duplicado.'),
      el('p', {
        class: 'lib-use-hint',
        text: 'Los recursos importados se guardan en este navegador (IndexedDB) y se pueden usar como música, sprite del protagonista o tileset del mapa.',
      }),
      statusEl,
    );
    this.buildImportShell(panel);
  }

  private async handleFile(file: File): Promise<void> {
    this.discardImportDraft();
    const status = this.importStatus();

    if (file.size > MAX_AUDIO_BYTES) {
      this.setStatusElement(
        status,
        `El archivo pesa ${formatBytes(file.size)} y supera el límite de ${MAX_AUDIO_BYTES_LABEL}.`,
        'error',
      );
      return;
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      this.setStatusElement(status, 'No se pudo leer el archivo.', 'error');
      return;
    }

    const inspection = inspectResourceFile(bytes, file.name);
    if (!inspection.ok) {
      this.setStatusElement(status, inspection.error, 'error');
      return;
    }

    let imageUrl: string | null = null;
    let thumbnailDataUrl: string | null = null;
    let durationSeconds: number | undefined;
    if (inspection.info.format === 'png') {
      const blob = new Blob([copyBytes(bytes)], { type: 'image/png' });
      imageUrl = URL.createObjectURL(blob);
      thumbnailDataUrl = await createImageThumbnailDataUrl(
        imageUrl,
        inspection.info.dimensions?.width ?? 0,
        inspection.info.dimensions?.height ?? 0,
      ).catch(() => null);
    } else {
      const blob = new Blob([copyBytes(bytes)], { type: formatMimeType(inspection.info.format) });
      const probeUrl = URL.createObjectURL(blob);
      const probe = await probeAudioMetadata(probeUrl);
      try {
        URL.revokeObjectURL(probeUrl);
      } catch {
        // La URL temporal ya no es valida.
      }
      if (!probe.ok) {
        this.setStatusElement(
          status,
          'El navegador no pudo leer este audio. Prueba con otro archivo WAV, MP3, OGG, M4A o FLAC.',
          'error',
        );
        return;
      }
      durationSeconds = inspection.info.durationSeconds ?? probe.durationSeconds;
      if (durationSeconds !== undefined && durationSeconds > MAX_AUDIO_SECONDS) {
        this.setStatusElement(
          status,
          `El audio dura ${durationSeconds.toFixed(1)} s y supera el máximo de ${MAX_AUDIO_SECONDS} s.`,
          'error',
        );
        return;
      }
    }

    this.importDraft = {
      bytes,
      fileName: file.name,
      info: inspection.info,
      imageUrl,
      thumbnailDataUrl,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    };
    this.renderImportForm();
  }

  private renderImportForm(): void {
    const draft = this.importDraft;
    if (!draft) return;
    const info = draft.info;

    const nameInput = textInput({ maxlength: String(MAX_NAME_LENGTH), placeholder: 'Nombre del recurso' }, info.displayName);
    const categorySelect = selectInput(categoryOptionsForFormat(info.format), info.defaultCategory);
    const tagsInput = textInput({ placeholder: 'ej.: personaje, héroe, 16x16' });
    const descriptionInput = el('textarea', {
      class: 'lib-input lib-textarea',
      attrs: { rows: '2', maxlength: String(MAX_DESCRIPTION_LENGTH), placeholder: 'Descripción breve (opcional)' },
    });

    const statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'lib-import-status', hidden: '' },
    });

    const preview =
      draft.imageUrl !== null
        ? el(
            'div',
            { class: 'lib-preview' },
            el('img', {
              class: 'lib-preview-img',
              attrs: { src: draft.imageUrl, alt: `Vista previa de ${info.displayName}`, draggable: 'false' },
            }),
          )
        : el(
            'div',
            { class: 'lib-preview lib-preview-audio' },
            el('span', { class: 'lib-preview-wave lib-thumb-fallback', text: '♪', attrs: { 'aria-hidden': 'true' } }),
            el('span', {
              class: 'lib-audio-hint',
              text: `Audio ${info.format.toUpperCase()}${
                (draft.durationSeconds ?? info.durationSeconds) !== undefined
                  ? ` · ${formatDuration(draft.durationSeconds ?? info.durationSeconds ?? 0)}`
                  : ''
              }`,
            }),
          );

    const submitButton = el('button', {
      class: 'btn btn-primary',
      text: 'Importar a la biblioteca',
      attrs: { type: 'submit' },
    });
    const cancelButton = el('button', { class: 'btn', text: 'Cancelar', attrs: { type: 'button' } });
    cancelButton.addEventListener('click', () => this.backToList());

    const form = el(
      'form',
      { class: 'lib-form' },
      field('Nombre', nameInput),
      field('Categoría', categorySelect, 'Los spritesheets de 48×64 sirven como sprite del protagonista; los tilesets de 64×32, como tileset del mapa.'),
      field('Etiquetas', tagsInput, 'Separadas por comas (máximo 8).'),
      field('Descripción', descriptionInput),
      statusEl,
      el('div', { class: 'lib-form-actions' }, submitButton, cancelButton),
    );

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const metadata: ImportMetadataInput = {
        name: nameInput.value,
        description: descriptionInput.value,
        category: categorySelect.value as ResourceCategory,
        tagsInput: tagsInput.value,
      };
      void this.submitImport(metadata);
    });

    const panel = el(
      'article',
      { class: 'lib-detail-card lib-import-card' },
      el('h2', { class: 'lib-detail-title', text: 'Importar recurso' }),
      el('p', {
        class: 'lib-detail-meta-line',
        text: `${draft.fileName} · ${info.format.toUpperCase()} · ${formatBytes(info.sizeBytes)}`,
      }),
      preview,
      form,
    );
    this.buildImportShell(panel);
  }

  private async submitImport(metadata: ImportMetadataInput): Promise<void> {
    const draft = this.importDraft;
    if (!draft) return;
    const status = this.importStatus();

    const outcome = await this.options.service.importResource({
      bytes: draft.bytes,
      fileName: draft.fileName,
      metadata,
      thumbnailDataUrl: draft.thumbnailDataUrl,
      ...(draft.durationSeconds !== undefined ? { durationSeconds: draft.durationSeconds } : {}),
    });

    if (!outcome.ok) {
      this.setStatusElement(status, outcome.errors.join(' '), 'error');
      return;
    }

    if (draft.imageUrl) {
      try {
        URL.revokeObjectURL(draft.imageUrl);
      } catch {
        // La URL temporal ya no es valida.
      }
    }
    this.importDraft = null;
    this.selectedId = outcome.item.id;
    this.setMode('detail');
    this.renderDetail(outcome.item, {
      text: `«${outcome.item.name}» se añadió a la biblioteca.`,
      tone: 'ok',
    });
    this.options.onLibraryChange?.(`Recurso «${outcome.item.name}» importado a la biblioteca.`);
    this.scrollToTop();
  }

  // -------------------------------------------------------------------------
  // Utilidades internas
  // -------------------------------------------------------------------------

  private setMode(mode: LibraryMode): void {
    this.stopPreview();
    if (this.mode === 'import' && mode !== 'import') this.discardImportDraft();
    this.mode = mode;
    this.viewList.hidden = mode !== 'list';
    this.viewDetail.hidden = mode !== 'detail';
    this.viewImport.hidden = mode !== 'import';
  }

  private discardImportDraft(): void {
    if (this.importDraft?.imageUrl) {
      try {
        URL.revokeObjectURL(this.importDraft.imageUrl);
      } catch {
        // La URL temporal ya no es valida.
      }
    }
    this.importDraft = null;
  }

  private importStatus(): HTMLElement | null {
    return this.viewImport.querySelector<HTMLElement>('[data-role="lib-import-status"]');
  }

  private applyStatusTone(element: HTMLElement, tone: FeedbackTone): void {
    element.classList.toggle('is-error', tone === 'error');
    element.classList.toggle('is-ok', tone === 'ok');
    element.hidden = false;
  }

  private setStatusElement(element: HTMLElement | null, text: string, tone: FeedbackTone): void {
    if (!element) return;
    element.textContent = text;
    this.applyStatusTone(element, tone);
  }

  private clearStatusElement(element: HTMLElement | null): void {
    if (!element) return;
    element.hidden = true;
    element.textContent = '';
    element.classList.remove('is-error', 'is-ok');
  }
}
