// Capa de aplicacion (UI): construye el shell DOM y conecta juego, guardado y
// biblioteca. No conoce Phaser: solo usa el bus de eventos y el handle del juego.

import type { StudioEvents } from '../engine/events';
import { createRpgGame, type EngineResourceSource, type RpgGameHandle } from '../engine/rpgGame';
import { FavoritesStore } from '../library/favorites';
import { IndexedDbLibraryStore, isIndexedDbAvailable } from '../library/indexedDbStore';
import { LibraryService } from '../library/libraryService';
import { MemoryLibraryStore, type LibraryStore } from '../library/stores';
import type { Project } from '../projects/model';
import {
  EMPTY_OVERRIDES,
  applyProjectOverrides,
  isEmptyOverrides,
  type ProjectOverrides,
} from '../projects/overrides';
import { MemoryProjectStore, type ProjectStore } from '../projects/projectStore';
import { createSampleProject } from '../projects/sampleProject';
import { validateProject, type KnownProjectResource } from '../projects/validate';
import { Emitter } from '../shared/emitter';
import { isDirection, type Direction } from '../shared/grid';
import { createSave, type GameSave } from '../storage/saveCodec';
import { SaveStore, getBrowserStorage, type KeyValueStorage } from '../storage/saveStore';
import { IndexedDbProjectStore } from '../storage/indexedDbProjectStore';
import { LibraryView } from './LibraryView';
import { MapEditorView } from './MapEditorView';

type StudioView = 'game' | 'map' | 'library';

const APP_TEMPLATE = `
  <div class="studio">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot" aria-hidden="true"></span>
        <span class="brand-name">Pokémon RPG Studio</span>
        <span class="badge">Fase 3 · Editor de mapas</span>
      </div>
      <nav class="view-tabs" role="tablist" aria-label="Secciones del estudio">
        <button type="button" class="tab is-active" data-view="game" role="tab" aria-selected="true">Jugar</button>
        <button type="button" class="tab" data-view="map" role="tab" aria-selected="false">Mapa</button>
        <button type="button" class="tab" data-view="library" role="tab" aria-selected="false">Biblioteca</button>
      </nav>
      <div class="toolbar" data-role="game-toolbar">
        <button type="button" class="btn btn-primary" data-action="save">Guardar</button>
        <button type="button" class="btn" data-action="reset">Reiniciar</button>
      </div>
    </header>
    <main class="content">
      <section class="stage game-view" data-role="game-view" aria-label="Juego">
        <div class="game-frame">
          <div class="game-container" data-role="game"></div>
          <div class="dialogue" data-role="dialogue" hidden>
            <span class="dialogue-speaker" data-role="speaker"></span>
            <p class="dialogue-text" data-role="dialogue-text"></p>
            <button type="button" class="dialogue-continue" data-role="dialogue-continue" hidden>
              Continuar ▸
            </button>
          </div>
          <div class="toast" data-role="toast" role="status" aria-live="polite" hidden></div>
        </div>
        <section class="touch-controls" data-role="touch-controls" aria-label="Controles táctiles">
          <div class="dpad" role="group" aria-label="Movimiento">
            <button type="button" class="pad pad-up" data-dir="up" aria-label="Arriba">▲</button>
            <button type="button" class="pad pad-left" data-dir="left" aria-label="Izquierda">◀</button>
            <button type="button" class="pad pad-right" data-dir="right" aria-label="Derecha">▶</button>
            <button type="button" class="pad pad-down" data-dir="down" aria-label="Abajo">▼</button>
          </div>
          <button type="button" class="btn-interact" data-action="interact" aria-label="Interactuar">
            <span class="btn-interact-key">E</span>
            <small>Interactuar</small>
          </button>
        </section>
        <p class="help">
          Toca la cruceta para moverte y <strong>Interactuar</strong> para hablar o examinar ·
          Con teclado: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> y <kbd>E</kbd>/<kbd>Espacio</kbd> ·
          El guardado se conserva en este navegador · Abre <strong>Mapa</strong> para editar el mundo y
          <strong>Biblioteca</strong> para explorar e importar recursos
        </p>
      </section>
      <section class="library-view map-view" data-role="map-view" aria-label="Editor de mapas" hidden></section>
      <section class="library-view" data-role="library-view" aria-label="Biblioteca de recursos" hidden></section>
    </main>
  </div>
`;

async function readPublicAssetBytes(path: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(path);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

export class StudioApp {
  private readonly bus = new Emitter<StudioEvents>();
  /** Proyecto guardado (o el de ejemplo si no hay ninguno válido); sin ajustes de biblioteca. */
  private baseProject: Project = createSampleProject();
  private project: Project = this.baseProject;
  private game: RpgGameHandle | null = null;
  private store: SaveStore | null = null;
  private projectStore: ProjectStore | null = null;
  private projectStoragePersistent = false;
  private libraryService: LibraryService | null = null;
  private libraryView: LibraryView | null = null;
  private mapEditorView: MapEditorView | null = null;
  private activeView: StudioView = 'game';
  private suppressReadyToast = false;
  private resetTouchDirections: () => void = () => undefined;

  private gameView!: HTMLElement;
  private mapViewEl!: HTMLElement;
  private libraryViewEl!: HTMLElement;
  private gameToolbar!: HTMLDivElement;
  private viewTabs: HTMLButtonElement[] = [];
  private gameContainer!: HTMLDivElement;
  private dirButtons: HTMLButtonElement[] = [];
  private dialogue!: HTMLDivElement;
  private speakerEl!: HTMLSpanElement;
  private dialogueTextEl!: HTMLParagraphElement;
  private dialogueContinueEl!: HTMLButtonElement;
  private toastEl!: HTMLDivElement;

  private dialogueTimer: number | null = null;
  private toastTimer: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly storage: KeyValueStorage | null = getBrowserStorage(),
  ) {}

  async start(): Promise<void> {
    this.root.innerHTML = APP_TEMPLATE;

    this.gameView = this.mustQuery<HTMLElement>('[data-role="game-view"]');
    this.mapViewEl = this.mustQuery<HTMLElement>('[data-role="map-view"]');
    this.libraryViewEl = this.mustQuery<HTMLElement>('[data-role="library-view"]');
    this.gameToolbar = this.mustQuery<HTMLDivElement>('[data-role="game-toolbar"]');
    this.viewTabs = [...this.root.querySelectorAll<HTMLButtonElement>('[data-view]')];
    this.gameContainer = this.mustQuery<HTMLDivElement>('[data-role="game"]');
    this.dirButtons = [...this.root.querySelectorAll<HTMLButtonElement>('[data-dir]')];
    this.dialogue = this.mustQuery<HTMLDivElement>('[data-role="dialogue"]');
    this.speakerEl = this.mustQuery<HTMLSpanElement>('[data-role="speaker"]');
    this.dialogueTextEl = this.mustQuery<HTMLParagraphElement>('[data-role="dialogue-text"]');
    this.dialogueContinueEl = this.mustQuery<HTMLButtonElement>('[data-role="dialogue-continue"]');
    this.toastEl = this.mustQuery<HTMLDivElement>('[data-role="toast"]');

    this.setupViewTabs();
    this.dialogue.addEventListener('click', () => {
      if (this.dialogueContinueEl.hidden) return;
      this.game?.dismissDialogue();
    });

    // Biblioteca: IndexedDB si esta disponible; si no, respaldo en memoria para la sesion.
    const libraryStore = this.createLibraryStore();
    this.libraryService = new LibraryService({
      store: libraryStore,
      fallbackStore: new MemoryLibraryStore(),
      projectId: this.baseProject.projectId,
      readBuiltinBytes: readPublicAssetBytes,
    });
    await this.libraryService.init();

    // Proyecto editado: se guarda en IndexedDB (almacén "projects"); si no hay
    // IndexedDB se usa un respaldo en memoria y se avisa en el editor.
    const loadedProject = await this.loadProjectFromStorage();
    if (loadedProject) this.baseProject = loadedProject;
    this.project = applyProjectOverrides(this.baseProject, this.libraryService.getOverrides());

    this.store = this.storage ? new SaveStore(this.storage, this.project.projectId) : null;
    const initialSave = this.store?.load() ?? null;

    this.bus.on('hud:message', ({ speaker, text, blocking }) => this.showMessage(speaker, text, blocking));
    this.bus.on('hud:dismiss', () => this.hideDialogue());
    this.bus.on('game:ready', () => {
      // Sincroniza el control con la pestana activa (por si el juego tardo en arrancar).
      this.game?.setInputEnabled(this.activeView === 'game');
      if (this.suppressReadyToast) {
        this.suppressReadyToast = false;
        return;
      }
      this.showToast(initialSave ? 'Partida cargada' : 'Nueva partida: explora y habla con Bruno');
      if (!this.store) {
        this.showMessage(null, 'Tu navegador no permite almacenamiento local: no se podrán guardar partidas.', false);
      }
    });

    const saveButton = this.mustQuery<HTMLButtonElement>('[data-action="save"]');
    const resetButton = this.mustQuery<HTMLButtonElement>('[data-action="reset"]');
    saveButton.addEventListener('click', () => this.saveGame());
    resetButton.addEventListener('click', () => this.resetGame());

    this.mountGame(initialSave);
    this.setupTouchControls();

    const favoritesStore = this.storage ? new FavoritesStore(this.storage) : null;
    this.libraryView = new LibraryView(this.libraryViewEl, {
      service: this.libraryService,
      favoritesStore,
      getProject: () => this.project,
      getBaseProject: () => this.baseProject,
      applyOverrides: (overrides) => this.applyLibraryOverrides(overrides),
    });
    this.libraryView.init();
    if (!this.libraryService.hasPersistentStorage()) {
      this.libraryView.showListNotice(
        'El almacenamiento de la biblioteca (IndexedDB) no está disponible: los recursos importados y los ajustes del proyecto solo durarán esta sesión.',
        'error',
      );
    }

    this.mapEditorView = new MapEditorView(this.mapViewEl, {
      getBaseProject: () => this.baseProject,
      getEffectiveProject: (project) =>
        applyProjectOverrides(project, this.libraryService?.getOverrides() ?? EMPTY_OVERRIDES),
      getLibraryItems: () => this.libraryService?.items ?? [],
      saveProject: (project, previewMapId) => this.saveProjectFromEditor(project, previewMapId),
    });
    this.mapEditorView.init();
    if (!this.projectStoragePersistent) {
      this.mapEditorView.showNotice(
        'El almacenamiento de proyectos (IndexedDB) no está disponible: los cambios del editor solo durarán esta sesión.',
      );
    }

    window.addEventListener('beforeunload', (event) => {
      if (!this.mapEditorView?.hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = '';
    });
  }

  private createLibraryStore(): LibraryStore {
    if (!isIndexedDbAvailable()) return new MemoryLibraryStore();
    try {
      return new IndexedDbLibraryStore();
    } catch {
      return new MemoryLibraryStore();
    }
  }

  private knownResources(): KnownProjectResource[] {
    const items = this.libraryService?.items ?? [];
    return items.map((item) => ({
      id: item.id,
      category: item.category,
      ...(item.dimensions ? { dimensions: item.dimensions } : {}),
    }));
  }

  private async loadProjectFromStorage(): Promise<Project | null> {
    if (isIndexedDbAvailable()) {
      try {
        this.projectStore = new IndexedDbProjectStore();
        this.projectStoragePersistent = true;
      } catch {
        this.projectStore = null;
      }
    }
    if (!this.projectStore) {
      this.projectStore = new MemoryProjectStore();
      this.projectStoragePersistent = false;
    }
    try {
      return await this.projectStore.load(this.baseProject.projectId, this.knownResources());
    } catch {
      // Si IndexedDB falla al leer (p. ej. bloqueada), seguir con el proyecto de ejemplo.
      this.projectStoragePersistent = false;
      this.projectStore = new MemoryProjectStore();
      return null;
    }
  }

  private async saveProjectFromEditor(
    project: Project,
    previewMapId: string | null,
  ): Promise<{ readonly ok: boolean; readonly message: string }> {
    const validation = validateProject(project, this.knownResources());
    if (!validation.ok) {
      return { ok: false, message: `No se puede guardar: ${validation.errors[0] ?? 'proyecto inválido'}` };
    }
    const store = this.projectStore;
    if (!store) return { ok: false, message: 'El almacenamiento de proyectos todavía no está listo.' };
    try {
      await store.save(project);
    } catch {
      return { ok: false, message: 'No se pudo guardar el proyecto en este navegador.' };
    }

    this.baseProject = project;
    this.project = applyProjectOverrides(project, this.libraryService?.getOverrides() ?? EMPTY_OVERRIDES);
    // La geometría del mundo puede haber cambiado: se reinicia la partida guardada.
    this.store?.clear();
    this.hideDialogue();
    this.suppressReadyToast = true;
    this.mountGame(null, previewMapId ?? undefined);

    const testedMap = previewMapId !== null ? project.maps.find((map) => map.id === previewMapId) : undefined;
    if (previewMapId !== null) {
      if (this.activeView !== 'game') this.switchView('game');
      this.showToast(`Probando «${testedMap?.name ?? previewMapId}»`);
      const persistence = this.projectStoragePersistent
        ? ''
        : ' (sin IndexedDB: solo durará esta sesión)';
      return {
        ok: true,
        message: `Proyecto guardado${persistence}. Probando «${testedMap?.name ?? previewMapId}» en la pestaña Jugar.`,
      };
    }
    const persistence = this.projectStoragePersistent ? '' : ' Sin IndexedDB, solo durará esta sesión.';
    return {
      ok: true,
      message: `Proyecto guardado y aplicado al juego. La partida guardada se reinició.${persistence}`,
    };
  }

  private setupViewTabs(): void {
    for (const tab of this.viewTabs) {
      tab.addEventListener('click', () => {
        const view = tab.dataset.view;
        if (view === 'game' || view === 'map' || view === 'library') this.switchView(view);
      });
    }
  }

  private switchView(view: StudioView): void {
    if (view === this.activeView) return;
    const previous = this.activeView;
    this.activeView = view;

    if (previous === 'library') this.libraryView?.onHide();
    if (previous === 'map') this.mapEditorView?.onHide();

    this.gameView.hidden = view !== 'game';
    this.mapViewEl.hidden = view !== 'map';
    this.libraryViewEl.hidden = view !== 'library';
    this.gameToolbar.hidden = view !== 'game';
    for (const tab of this.viewTabs) {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }

    if (view === 'library') this.libraryView?.onShow();
    if (view === 'map') this.mapEditorView?.onShow();

    if (view === 'game') {
      this.game?.setInputEnabled(true);
    } else {
      this.resetTouchDirections();
      this.game?.setInputEnabled(false);
    }
  }

  private resolveEngineResource(resourceId: string): EngineResourceSource | null {
    const item = this.libraryService?.findItem(resourceId);
    if (!item || item.previewUrl.length === 0) return null;
    return {
      id: item.id,
      category: item.category,
      url: item.previewUrl,
      ...(item.dimensions?.frameWidth ? { frameWidth: item.dimensions.frameWidth } : {}),
      ...(item.dimensions?.frameHeight ? { frameHeight: item.dimensions.frameHeight } : {}),
    };
  }

  private mountGame(save: GameSave | null, startMapId?: string): void {
    this.game?.destroy();
    this.game = createRpgGame({
      container: this.gameContainer,
      project: this.project,
      save,
      bus: this.bus,
      resolveResource: (resourceId) => this.resolveEngineResource(resourceId),
      inputEnabled: this.activeView === 'game',
      ...(startMapId !== undefined ? { startMapId } : {}),
    });
  }

  /** Aplica y persiste los ajustes de biblioteca; reinicia el juego conservando la posicion. */
  private async applyLibraryOverrides(overrides: ProjectOverrides): Promise<{ ok: boolean; message: string }> {
    const service = this.libraryService;
    if (!service) return { ok: false, message: 'La biblioteca todavía no está lista.' };

    const nextOverrides = isEmptyOverrides(overrides) ? EMPTY_OVERRIDES : overrides;
    const saved = await service.setOverride(nextOverrides);
    if (!saved) {
      return { ok: false, message: 'No se pudo guardar la configuración del proyecto en este navegador.' };
    }

    // Se aplica sobre el proyecto editado guardado (baseProject), no sobre el de ejemplo.
    const nextProject = applyProjectOverrides(this.baseProject, nextOverrides);
    const snapshot = this.game?.getSnapshot() ?? null;
    const save = snapshot ? createSave(this.project.projectId, snapshot, new Date().toISOString()) : null;

    this.project = nextProject;
    this.hideDialogue();
    this.suppressReadyToast = true;
    this.mountGame(save);

    return {
      ok: true,
      message: isEmptyOverrides(nextOverrides)
        ? 'Proyecto original restaurado. El juego se reinició con los recursos incluidos.'
        : 'Aplicado al proyecto. El juego se reinició con los cambios.',
    };
  }

  private setupTouchControls(): void {
    const activeDirections = new Map<number, Direction>();

    const syncDirection = (): void => {
      let current: Direction | null = null;
      for (const direction of activeDirections.values()) current = direction;
      this.game?.setVirtualDirection(current);
      for (const button of this.dirButtons) {
        const direction = button.dataset.dir;
        button.classList.toggle('is-pressed', current !== null && direction === current);
      }
    };
    this.resetTouchDirections = () => {
      activeDirections.clear();
      syncDirection();
    };

    for (const button of this.dirButtons) {
      const rawDirection = button.dataset.dir;
      if (!isDirection(rawDirection)) continue;
      const direction: Direction = rawDirection;

      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        activeDirections.set(event.pointerId, direction);
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          // Algunos navegadores antiguos no admiten captura de puntero.
        }
        syncDirection();
      });

      const release = (event: PointerEvent): void => {
        if (!activeDirections.has(event.pointerId)) return;
        activeDirections.delete(event.pointerId);
        syncDirection();
      };

      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
      button.addEventListener('contextmenu', (event) => event.preventDefault());
    }

    const interactButton = this.mustQuery<HTMLButtonElement>('[data-action="interact"]');
    interactButton.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      interactButton.classList.add('is-pressed');
      this.game?.triggerInteract();
    });
    const releaseInteract = (): void => interactButton.classList.remove('is-pressed');
    interactButton.addEventListener('pointerup', releaseInteract);
    interactButton.addEventListener('pointercancel', releaseInteract);
    interactButton.addEventListener('pointerleave', releaseInteract);
    interactButton.addEventListener('contextmenu', (event) => event.preventDefault());

    window.addEventListener('blur', () => {
      activeDirections.clear();
      syncDirection();
      releaseInteract();
    });
  }

  private saveGame(): void {
    if (!this.store) {
      this.showToast('Almacenamiento local no disponible');
      return;
    }
    const snapshot = this.game?.getSnapshot() ?? null;
    if (!snapshot) {
      this.showToast('El juego todavía no está listo');
      return;
    }
    const save = createSave(this.project.projectId, snapshot, new Date().toISOString());
    if (this.store.save(save)) {
      this.game?.playSaveSfx();
      this.showToast('Partida guardada');
    } else {
      this.showToast('No se pudo guardar la partida');
    }
  }

  private resetGame(): void {
    this.store?.clear();
    this.game?.resetToSpawn();
    this.hideDialogue();
    this.showToast('Progreso reiniciado');
  }

  private showMessage(speaker: string | null, text: string, blocking: boolean): void {
    this.speakerEl.textContent = speaker ?? 'Aviso';
    this.speakerEl.classList.toggle('is-system', speaker === null);
    this.dialogueTextEl.textContent = text;
    this.dialogue.classList.toggle('is-blocking', blocking);
    this.dialogueContinueEl.hidden = !blocking;
    this.dialogue.hidden = false;

    if (this.dialogueTimer !== null) {
      window.clearTimeout(this.dialogueTimer);
      this.dialogueTimer = null;
    }
    if (!blocking) {
      // Avisos del sistema: se ocultan solos. Los dialogos bloqueantes esperan
      // a que el jugador pulse Interactuar o toque el cuadro.
      this.dialogueTimer = window.setTimeout(() => this.hideDialogue(), 3000);
    }
  }

  private hideDialogue(): void {
    if (this.dialogueTimer !== null) {
      window.clearTimeout(this.dialogueTimer);
      this.dialogueTimer = null;
    }
    this.dialogue.hidden = true;
  }

  private showToast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
      this.toastTimer = null;
    }, 2600);
  }

  private mustQuery<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`No se encontró el elemento ${selector} en la interfaz.`);
    return element;
  }
}
