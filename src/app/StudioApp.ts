// Capa de aplicacion (UI): construye el shell DOM y conecta juego, guardado y
// biblioteca. No conoce Phaser: solo usa el bus de eventos y el handle del juego.

import type { StudioEvents } from '../engine/events';
import { createRpgGame, type EngineResourceSource, type RpgGameHandle } from '../engine/rpgGame';
import { categoryLabel } from '../library/catalog';
import { FavoritesStore } from '../library/favorites';
import { IndexedDbLibraryStore, isIndexedDbAvailable } from '../library/indexedDbStore';
import { LibraryService } from '../library/libraryService';
import type { LibraryItem } from '../library/model';
import { MemoryLibraryStore, type LibraryStore } from '../library/stores';
import type { BattleStatus, Project } from '../projects/model';
import {
  EMPTY_OVERRIDES,
  PROJECT_SLOTS,
  SLOT_LABELS,
  applyProjectOverrides,
  isEmptyOverrides,
  overriddenSlots,
  slotResourceId,
  slotShapeIncompatibility,
  type ProjectOverrides,
} from '../projects/overrides';
import { MemoryProjectStore, type ProjectStore } from '../projects/projectStore';
import { collectProjectResourceIds } from '../projects/resources';
import { createSampleProject } from '../projects/sampleProject';
import { validateProject, type KnownProjectResource } from '../projects/validate';
import { Emitter } from '../shared/emitter';
import { isDirection, type Direction } from '../shared/grid';
import { createSave, type GameSave } from '../storage/saveCodec';
import { SaveStore, getBrowserStorage, type KeyValueStorage } from '../storage/saveStore';
import { IndexedDbProjectStore } from '../storage/indexedDbProjectStore';
import { LibraryView } from './LibraryView';
import { MapEditorView } from './MapEditorView';
import { PixelEditorView, type PixelSaveDraft } from './PixelEditorView';
import { AnimationEditorView } from './AnimationEditorView';
import { AudioEditorView } from './AudioEditorView';
import { CreatureEditorView } from './CreatureEditorView';
import { RpgDataEditorView } from './RpgDataEditorView';
import { EventEditorView } from './EventEditorView';
import { formatBytes, inspectResourceFile, slugifyResourceName, validateImportMetadata } from '../library/importResource';
import { createProjectBundle, parseProjectBundle, serializeProjectBundle } from '../library/projectBundle';
import { RESOURCE_LIBRARY } from '../assets/library';
import { catchChance, experienceProgress } from '../rpg/creatureLogic';
import {
  activeCombatants,
  combatantDisplayName,
  findCombatant,
  type BattleCombatant,
  type BattleState,
} from '../combat/battle';
import type { PlayerBattleCommand } from '../combat/battleFlow';
import { MAX_EGGS } from '../rpg/breeding';
import { objectiveLabel, questEntries } from '../rpg/quests';
import type { RpgState } from '../rpg/gameState';

type StudioView = 'game' | 'map' | 'library' | 'pixel' | 'sprite' | 'tileset' | 'animation' | 'audio' | 'creatures' | 'rpgdata' | 'events';
type DrawerPanel = 'hierarchy' | 'inspector' | 'console';
type ConsoleTab = 'resources' | 'log';
type LogTone = 'info' | 'ok' | 'error';
type RpgPanelTab = 'party' | 'bag' | 'quests' | 'breeding';
interface RpgNotice {
  readonly text: string;
  readonly error: boolean;
}

interface LogEntry {
  readonly time: string;
  readonly text: string;
  readonly tone: LogTone;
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

function isDrawerPanel(value: string | undefined): value is DrawerPanel {
  return value === 'hierarchy' || value === 'inspector' || value === 'console';
}

function logTime(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const APP_TEMPLATE = `
  <div class="studio" data-drawer="">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot" aria-hidden="true"></span>
        <span class="brand-name">Pokémon RPG Studio</span>
        <span class="badge">Fase 6 · Combate y eventos</span>
      </div>
      <nav class="view-tabs" role="tablist" aria-label="Secciones del estudio">
        <button type="button" class="tab is-active" data-view="game" role="tab" aria-selected="true">Jugar</button>
        <button type="button" class="tab" data-view="map" role="tab" aria-selected="false">Mapa</button>
        <button type="button" class="tab" data-view="library" role="tab" aria-selected="false">Biblioteca</button>
        <button type="button" class="tab" data-view="pixel" role="tab" aria-selected="false">Pixel</button>
        <button type="button" class="tab" data-view="sprite" role="tab" aria-selected="false">Sprite</button>
        <button type="button" class="tab" data-view="tileset" role="tab" aria-selected="false">Tileset</button>
        <button type="button" class="tab" data-view="animation" role="tab" aria-selected="false">Animación</button>
        <button type="button" class="tab" data-view="audio" role="tab" aria-selected="false">Audio</button>
        <button type="button" class="tab" data-view="creatures" role="tab" aria-selected="false">Criaturas</button>
        <button type="button" class="tab" data-view="rpgdata" role="tab" aria-selected="false">Datos RPG</button>
        <button type="button" class="tab" data-view="events" role="tab" aria-selected="false">Eventos</button>
      </nav>
      <div class="workspace-panel-toggles" role="group" aria-label="Mostrar u ocultar paneles">
        <button type="button" class="panel-visibility is-active" data-panel-visibility="hierarchy" aria-pressed="true">Jerarquía</button>
        <button type="button" class="panel-visibility is-active" data-panel-visibility="inspector" aria-pressed="true">Inspector</button>
        <button type="button" class="panel-visibility is-active" data-panel-visibility="console" aria-pressed="true">Consola</button>
      </div>
      <div class="toolbar" data-role="game-toolbar">
        <button type="button" class="btn btn-primary" data-action="save">Guardar</button>
        <button type="button" class="btn" data-action="reset">Reiniciar</button>
      </div>
    </header>
    <nav class="workspace-mobile-bar" aria-label="Paneles del espacio de trabajo">
      <button type="button" class="panel-toggle" data-panel-toggle="hierarchy" aria-expanded="false">Jerarquía</button>
      <button type="button" class="panel-toggle" data-panel-toggle="inspector" aria-expanded="false">Inspector</button>
      <button type="button" class="panel-toggle" data-panel-toggle="console" aria-expanded="false">Consola</button>
    </nav>
    <div class="workspace">
      <aside class="panel panel-hierarchy" data-panel="hierarchy" aria-label="Jerarquía">
        <header class="panel-head">
          <span class="panel-title">Jerarquía</span>
          <button type="button" class="panel-close" data-panel-close aria-label="Cerrar Jerarquía">✕</button>
        </header>
        <div class="panel-body" data-role="hierarchy-panel"></div>
      </aside>
      <main class="viewport">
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
            <div class="rpg-modal" data-role="battle" role="dialog" aria-modal="true" aria-label="Combate" hidden></div>
            <div class="rpg-modal" data-role="rpg-panel" role="dialog" aria-modal="true" aria-label="Equipo, mochila y misiones" hidden></div>
            <div class="rpg-modal" data-role="shop" role="dialog" aria-modal="true" aria-label="Tienda" hidden></div>
          </div>
          <section class="rpg-bar" data-role="rpg-bar" aria-label="Estado de la partida"></section>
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
        <section class="library-view pixel-view" data-role="pixel-view" aria-label="Editor de pixel art" hidden></section>
        <section class="library-view pixel-view sprite-view" data-role="sprite-view" aria-label="Editor de sprites" hidden></section>
        <section class="library-view pixel-view tileset-view" data-role="tileset-view" aria-label="Editor de tilesets" hidden></section>
        <section class="library-view animation-view" data-role="animation-view" aria-label="Editor de animaciones" hidden></section>
        <section class="library-view audio-view" data-role="audio-view" aria-label="Editor de audio" hidden></section>
        <section class="library-view creatures-view" data-role="creatures-view" aria-label="Editor de criaturas" hidden></section>
        <section class="library-view creatures-view" data-role="rpgdata-view" aria-label="Datos RPG del proyecto" hidden></section>
        <section class="library-view creatures-view" data-role="events-view" aria-label="Eventos y combates" hidden></section>
      </main>
      <aside class="panel panel-inspector" data-panel="inspector" aria-label="Inspector">
        <header class="panel-head">
          <span class="panel-title">Inspector</span>
          <button type="button" class="panel-close" data-panel-close aria-label="Cerrar Inspector">✕</button>
        </header>
        <div class="panel-body" data-role="inspector-panel"></div>
      </aside>
      <section class="panel panel-console" data-panel="console" aria-label="Recursos y consola">
        <header class="panel-head">
          <span class="panel-title">Recursos y consola</span>
          <button type="button" class="panel-close" data-panel-close aria-label="Cerrar Recursos y consola">✕</button>
        </header>
        <div class="panel-body" data-role="console-panel"></div>
      </section>
    </div>
    <div class="drawer-backdrop" data-role="drawer-backdrop" hidden></div>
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
  private pixelEditorView: PixelEditorView | null = null;
  private spriteEditorView: PixelEditorView | null = null;
  private tilesetEditorView: PixelEditorView | null = null;
  private animationEditorView: AnimationEditorView | null = null;
  private audioEditorView: AudioEditorView | null = null;
  private creatureEditorView: CreatureEditorView | null = null;
  private rpgDataEditorView: RpgDataEditorView | null = null;
  private eventEditorView: EventEditorView | null = null;
  private activeView: StudioView = 'game';
  private suppressReadyToast = false;
  private resetTouchDirections: () => void = () => undefined;

  private studioEl!: HTMLDivElement;
  private gameView!: HTMLElement;
  private mapViewEl!: HTMLElement;
  private libraryViewEl!: HTMLElement;
  private pixelViewEl!: HTMLElement;
  private spriteViewEl!: HTMLElement;
  private tilesetViewEl!: HTMLElement;
  private animationViewEl!: HTMLElement;
  private audioViewEl!: HTMLElement;
  private creaturesViewEl!: HTMLElement;
  private rpgDataViewEl!: HTMLElement;
  private eventsViewEl!: HTMLElement;
  private gameToolbar!: HTMLDivElement;
  private viewTabs: HTMLButtonElement[] = [];
  private hierarchyPanelEl!: HTMLDivElement;
  private inspectorPanelEl!: HTMLDivElement;
  private consolePanelEl!: HTMLDivElement;
  private drawerBackdrop!: HTMLDivElement;
  private panelToggles: HTMLButtonElement[] = [];
  private panelCloseButtons: HTMLButtonElement[] = [];
  private panelVisibilityButtons: HTMLButtonElement[] = [];
  private readonly hiddenPanels: Record<DrawerPanel, boolean> = {
    hierarchy: false,
    inspector: false,
    console: false,
  };
  private openDrawer: DrawerPanel | null = null;
  private consoleTab: ConsoleTab = 'resources';
  private readonly logEntries: LogEntry[] = [];
  private gameContainer!: HTMLDivElement;
  private dirButtons: HTMLButtonElement[] = [];
  private dialogue!: HTMLDivElement;
  private speakerEl!: HTMLSpanElement;
  private dialogueTextEl!: HTMLParagraphElement;
  private dialogueContinueEl!: HTMLButtonElement;
  private toastEl!: HTMLDivElement;
  private rpgBarEl!: HTMLElement;
  private battleEl!: HTMLDivElement;
  private rpgPanelEl!: HTMLDivElement;
  private shopEl!: HTMLDivElement;

  private dialogueTimer: number | null = null;
  private toastTimer: number | null = null;

  private rpgState: RpgState | null = null;
  private activeBattle: BattleState | null = null;
  private battleLog: string[] = [];
  private battleNotice: string | null = null;
  private battlePlan: Record<string, PlayerBattleCommand> = {};
  private openRpgTab: RpgPanelTab | null = null;
  private rpgPanelNotice: RpgNotice | null = null;
  private activeShop: { readonly shopId: string; readonly npcName: string; notice: RpgNotice | null } | null = null;
  private breedingChoice: { a: number; b: number } = { a: 0, b: 1 };

  constructor(
    private readonly root: HTMLElement,
    private readonly storage: KeyValueStorage | null = getBrowserStorage(),
  ) {}

  async start(): Promise<void> {
    this.root.innerHTML = APP_TEMPLATE;

    this.studioEl = this.mustQuery<HTMLDivElement>('.studio');
    this.gameView = this.mustQuery<HTMLElement>('[data-role="game-view"]');
    this.mapViewEl = this.mustQuery<HTMLElement>('[data-role="map-view"]');
    this.libraryViewEl = this.mustQuery<HTMLElement>('[data-role="library-view"]');
    this.pixelViewEl = this.mustQuery<HTMLElement>('[data-role="pixel-view"]');
    this.spriteViewEl = this.mustQuery<HTMLElement>('[data-role="sprite-view"]');
    this.tilesetViewEl = this.mustQuery<HTMLElement>('[data-role="tileset-view"]');
    this.animationViewEl = this.mustQuery<HTMLElement>('[data-role="animation-view"]');
    this.audioViewEl = this.mustQuery<HTMLElement>('[data-role="audio-view"]');
    this.creaturesViewEl = this.mustQuery<HTMLElement>('[data-role="creatures-view"]');
    this.rpgDataViewEl = this.mustQuery<HTMLElement>('[data-role="rpgdata-view"]');
    this.eventsViewEl = this.mustQuery<HTMLElement>('[data-role="events-view"]');
    this.gameToolbar = this.mustQuery<HTMLDivElement>('[data-role="game-toolbar"]');
    this.viewTabs = [...this.root.querySelectorAll<HTMLButtonElement>('[data-view]')];
    this.hierarchyPanelEl = this.mustQuery<HTMLDivElement>('[data-role="hierarchy-panel"]');
    this.inspectorPanelEl = this.mustQuery<HTMLDivElement>('[data-role="inspector-panel"]');
    this.consolePanelEl = this.mustQuery<HTMLDivElement>('[data-role="console-panel"]');
    this.drawerBackdrop = this.mustQuery<HTMLDivElement>('[data-role="drawer-backdrop"]');
    this.panelToggles = [...this.root.querySelectorAll<HTMLButtonElement>('[data-panel-toggle]')];
    this.panelCloseButtons = [...this.root.querySelectorAll<HTMLButtonElement>('[data-panel-close]')];
    this.panelVisibilityButtons = [
      ...this.root.querySelectorAll<HTMLButtonElement>('[data-panel-visibility]'),
    ];
    this.gameContainer = this.mustQuery<HTMLDivElement>('[data-role="game"]');
    this.dirButtons = [...this.root.querySelectorAll<HTMLButtonElement>('[data-dir]')];
    this.dialogue = this.mustQuery<HTMLDivElement>('[data-role="dialogue"]');
    this.speakerEl = this.mustQuery<HTMLSpanElement>('[data-role="speaker"]');
    this.dialogueTextEl = this.mustQuery<HTMLParagraphElement>('[data-role="dialogue-text"]');
    this.dialogueContinueEl = this.mustQuery<HTMLButtonElement>('[data-role="dialogue-continue"]');
    this.toastEl = this.mustQuery<HTMLDivElement>('[data-role="toast"]');
    this.rpgBarEl = this.mustQuery<HTMLElement>('[data-role="rpg-bar"]');
    this.battleEl = this.mustQuery<HTMLDivElement>('[data-role="battle"]');
    this.rpgPanelEl = this.mustQuery<HTMLDivElement>('[data-role="rpg-panel"]');
    this.shopEl = this.mustQuery<HTMLDivElement>('[data-role="shop"]');

    this.setupViewTabs();
    this.setupWorkspacePanels();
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
    this.bus.on('rpg:state', ({ state }) => {
      this.rpgState = state;
      this.renderRpgUi();
    });
    this.bus.on('rpg:battle', ({ battle }) => {
      if (!battle) {
        this.activeBattle = null;
        this.battleLog = [];
        this.battleNotice = null;
        this.battlePlan = {};
      } else {
        if (battle.turn === 0) {
          this.battleLog = battle.intro.length > 0 ? [battle.intro] : [];
          this.battleNotice = null;
          this.battlePlan = {};
        }
        this.activeBattle = battle;
      }
      this.renderBattle();
    });
    this.bus.on('rpg:shop', ({ shopId, npcName }) => this.openShop(shopId, npcName));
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
      onLibraryChange: (message) => {
        this.appendLog(message, 'ok');
        this.renderWorkspacePanels();
      },
      onEditInEditor: (itemId) => {
        this.switchView('pixel');
        void this.pixelEditorView?.openLibraryItem(itemId);
      },
      onEditSprite: (itemId) => {
        this.switchView('sprite');
        void this.spriteEditorView?.openLibraryItem(itemId);
      },
      onEditTileset: (itemId) => {
        this.switchView('tileset');
        void this.tilesetEditorView?.openLibraryItem(itemId);
      },
      onResourceReverted: (item) => {
        this.restartGameIfResourceInUse(item);
      },
      onExportProject: () => this.exportProjectBundle(),
      onImportProjectFile: (file) => this.importProjectBundleFile(file),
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
      onStateChange: () => {
        this.animationEditorView?.syncFromProject();
        this.audioEditorView?.syncFromProject();
        this.creatureEditorView?.syncFromProject();
        this.rpgDataEditorView?.syncFromProject();
        this.eventEditorView?.syncFromProject();
        this.renderWorkspacePanels();
      },
    });
    this.mapEditorView.init();

    this.animationEditorView = new AnimationEditorView(this.animationViewEl, {
      getProject: () => this.mapEditorView?.getDraftProject() ?? this.baseProject,
      getLibraryItems: () => this.libraryService?.items ?? [],
      applyAnimations: (animations, message) =>
        this.mapEditorView?.applyAnimations(animations, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      applyPlayerWalk: (walk, message) =>
        this.mapEditorView?.applyPlayerWalkAnimations(walk, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
    });
    this.animationEditorView.init();

    this.audioEditorView = new AudioEditorView(this.audioViewEl, {
      getProject: () => this.mapEditorView?.getDraftProject() ?? this.baseProject,
      getLibraryItems: () => this.libraryService?.items ?? [],
      importAudio: async (bytes, fileName) => {
        const service = this.libraryService;
        if (!service) return { ok: false, error: 'La biblioteca no está lista.' };
        const inspection = inspectResourceFile(bytes, fileName);
        if (!inspection.ok) return { ok: false, error: inspection.error };
        if (inspection.info.format === 'png') return { ok: false, error: 'El archivo no es de audio.' };
        const baseName = fileName.replace(/\.[^.]+$/, '').trim() || 'Audio';
        const requestMetadata = {
          name: baseName.slice(0, 60),
          description: 'Audio importado o recortado desde el editor de audio.',
          category: 'audio' as const,
          tagsInput: '',
        };
        const metadata = validateImportMetadata(requestMetadata, inspection.info);
        if (!metadata.ok) return { ok: false, error: metadata.errors.join(' ') };
        const outcome = await service.importResource({
          bytes,
          fileName,
          metadata: requestMetadata,
          thumbnailDataUrl: null,
          ...(inspection.info.durationSeconds !== undefined
            ? { durationSeconds: inspection.info.durationSeconds }
            : {}),
        });
        if (!outcome.ok) return { ok: false, error: outcome.errors.join(' ') };
        this.libraryView?.refresh();
        return { ok: true, item: outcome.item };
      },
      getCurrentMap: () => this.mapEditorView?.getCurrentMapInfo() ?? null,
      applyMapMusic: (mapId, resourceId, message) =>
        this.mapEditorView?.applyMapMusic(mapId, resourceId, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
    });
    this.audioEditorView.init();

    this.creatureEditorView = new CreatureEditorView(this.creaturesViewEl, {
      getProject: () => this.mapEditorView?.getDraftProject() ?? this.baseProject,
      getLibraryItems: () => this.libraryService?.items ?? [],
      getKnownResources: () => this.knownResources(),
      applyProject: (project, message) =>
        this.mapEditorView?.applyProjectCandidate(project, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
    });
    this.creatureEditorView.init();

    this.rpgDataEditorView = new RpgDataEditorView(this.rpgDataViewEl, {
      getProject: () => this.mapEditorView?.getDraftProject() ?? this.baseProject,
      getLibraryItems: () => this.libraryService?.items ?? [],
      getKnownResources: () => this.knownResources(),
      applyProject: (project, message) =>
        this.mapEditorView?.applyProjectCandidate(project, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
    });
    this.rpgDataEditorView.init();

    this.eventEditorView = new EventEditorView(this.eventsViewEl, {
      getProject: () => this.mapEditorView?.getDraftProject() ?? this.baseProject,
      getLibraryItems: () => this.libraryService?.items ?? [],
      getKnownResources: () => this.knownResources(),
      applyProject: (project, message) =>
        this.mapEditorView?.applyProjectCandidate(project, message) ?? {
          ok: false,
          error: 'El editor de mapas no está listo.',
        },
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
    });
    this.eventEditorView.init();

    this.pixelEditorView = new PixelEditorView(this.pixelViewEl, {
      getService: () => this.libraryService,
      onSaved: (item, isNew) => this.handlePixelResourceSaved(item, isNew),
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
      validateSave: (draft) => this.pixelSaveBlockReason(draft),
    });
    this.pixelEditorView.init();

    this.spriteEditorView = new PixelEditorView(this.spriteViewEl, {
      mode: 'sprite',
      getService: () => this.libraryService,
      onSaved: (item, isNew) => this.handlePixelResourceSaved(item, isNew),
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
      validateSave: (draft) => this.pixelSaveBlockReason(draft),
    });
    this.spriteEditorView.init();

    this.tilesetEditorView = new PixelEditorView(this.tilesetViewEl, {
      mode: 'tileset',
      getService: () => this.libraryService,
      onSaved: (item, isNew) => this.handlePixelResourceSaved(item, isNew),
      onLog: (message, tone) => {
        this.appendLog(message, tone);
        this.renderWorkspacePanels();
      },
      onStateChange: () => this.renderWorkspacePanels(),
      validateSave: (draft) => this.pixelSaveBlockReason(draft),
    });
    this.tilesetEditorView.init();
    if (!this.projectStoragePersistent) {
      this.mapEditorView.showNotice(
        'El almacenamiento de proyectos (IndexedDB) no está disponible: los cambios del editor solo durarán esta sesión.',
      );
    }

    this.appendLog(
      loadedProject
        ? `Proyecto guardado cargado: ${this.baseProject.name}.`
        : `Proyecto de ejemplo cargado: ${this.baseProject.name}.`,
      'info',
    );
    this.renderWorkspacePanels();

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

  /** Descarga el proyecto actual como archivo portable (proyecto + ajustes + recursos). */
  private async exportProjectBundle(): Promise<{ ok: boolean; message: string }> {
    const service = this.libraryService;
    if (!service) return { ok: false, message: 'La biblioteca todavía no está lista.' };
    const project = this.mapEditorView?.getDraftProject() ?? this.baseProject;
    const overrides = service.getOverrides();
    const needed = new Set<string>(collectProjectResourceIds(project));
    for (const key of ['musicResourceId', 'playerSpriteResourceId', 'tilesetResourceId'] as const) {
      const resourceId = overrides[key];
      if (resourceId) needed.add(resourceId);
    }
    const drafts = await service.exportBundleResources();
    const resources = drafts.filter((draft) => needed.has(draft.id));
    const builtinIds = new Set(RESOURCE_LIBRARY.map((resource) => resource.id));
    const missing = [...needed].filter(
      (id) => !builtinIds.has(id) && !resources.some((resource) => resource.id === id),
    );
    if (missing.length > 0) {
      const message = `No se puede exportar: faltan recursos no incluidos (${missing.join(', ')}).`;
      this.appendLog(message, 'error');
      return { ok: false, message };
    }
    try {
      const bundle = createProjectBundle({
        project,
        overrides,
        resources,
        exportedAt: new Date().toISOString(),
      });
      const bytes = new TextEncoder().encode(serializeProjectBundle(bundle));
      this.downloadBytes(bytes, 'application/json', `proyecto-${slugifyResourceName(project.name)}.json`);
      const count = resources.length;
      const message = `Proyecto «${project.name}» exportado (${count} recurso${count === 1 ? '' : 's'} incluido${
        count === 1 ? '' : 's'
      }, ${formatBytes(bytes.byteLength)}).`;
      this.appendLog(message, 'ok');
      return { ok: true, message };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo exportar el proyecto.';
      this.appendLog(message, 'error');
      return { ok: false, message };
    }
  }

  /** Importa un proyecto portable validado, restaura sus recursos y reinicia el juego. */
  private async importProjectBundleFile(file: File): Promise<{ ok: boolean; message: string }> {
    const service = this.libraryService;
    if (!service) return { ok: false, message: 'La biblioteca todavía no está lista.' };
    const store = this.projectStore;
    if (!store) return { ok: false, message: 'El almacenamiento de proyectos todavía no está listo.' };
    if (file.size > 100 * 1024 * 1024) {
      const message = 'Proyecto no importado: el archivo supera el máximo de 100 MB.';
      this.appendLog(message, 'error');
      return { ok: false, message };
    }
    let projectName = '';
    let resourceCount = 0;
    try {
      const json: unknown = JSON.parse(await file.text());
      const builtinResources = RESOURCE_LIBRARY.map((resource) => ({
        id: resource.id,
        category: resource.category,
        ...(resource.dimensions ? { dimensions: resource.dimensions } : {}),
      }));
      const result = parseProjectBundle(json, {
        builtinResources,
        builtinIds: new Set(RESOURCE_LIBRARY.map((resource) => resource.id)),
      });
      if (!result.ok) {
        const message = `Proyecto no importado: ${result.errors.slice(0, 3).join(' ')}`;
        this.appendLog(message, 'error');
        return { ok: false, message };
      }
      const { bundle } = result;
      const restored = await service.restoreBundleResources(bundle.resources);
      if (!restored.ok) {
        const message = `Proyecto no importado: ${restored.error}`;
        this.appendLog(message, 'error');
        return { ok: false, message };
      }
      if (!(await service.setOverride(bundle.overrides))) {
        const message = 'No se pudieron guardar los ajustes del proyecto importado.';
        this.appendLog(message, 'error');
        return { ok: false, message };
      }
      await store.save(bundle.project);
      projectName = bundle.project.name;
      resourceCount = bundle.resources.length;
      this.baseProject = bundle.project;
      this.project = applyProjectOverrides(bundle.project, bundle.overrides);
    } catch {
      const message = 'Proyecto no importado: el archivo no es un JSON válido o no se pudo guardar.';
      this.appendLog(message, 'error');
      return { ok: false, message };
    }

    this.mapEditorView?.reloadBaseProject();
    this.animationEditorView?.syncFromProject(true);
    this.audioEditorView?.syncFromProject(true);
    this.creatureEditorView?.syncFromProject(true);
    this.rpgDataEditorView?.syncFromProject(true);
    this.eventEditorView?.syncFromProject(true);
    this.libraryView?.refresh();
    this.store?.clear();
    this.hideDialogue();
    this.suppressReadyToast = true;
    this.mountGame(null);
    this.renderWorkspacePanels();
    const message = `Proyecto «${projectName}» importado (${resourceCount} recurso${
      resourceCount === 1 ? '' : 's'
    } del paquete restaurado${resourceCount === 1 ? '' : 's'}). El juego se reinició.`;
    this.appendLog(message, 'ok');
    return { ok: true, message };
  }

  private downloadBytes(bytes: Uint8Array, mime: string, fileName: string): void {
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

  private async saveProjectFromEditor(
    project: Project,
    previewMapId: string | null,
  ): Promise<{ readonly ok: boolean; readonly message: string }> {
    const validation = validateProject(project, this.knownResources());
    if (!validation.ok) {
      const message = `No se puede guardar: ${validation.errors[0] ?? 'proyecto inválido'}`;
      this.appendLog(message, 'error');
      return { ok: false, message };
    }
    const store = this.projectStore;
    if (!store) return { ok: false, message: 'El almacenamiento de proyectos todavía no está listo.' };
    try {
      await store.save(project);
    } catch {
      const message = 'No se pudo guardar el proyecto en este navegador.';
      this.appendLog(message, 'error');
      return { ok: false, message };
    }

    this.baseProject = project;
    this.project = applyProjectOverrides(project, this.libraryService?.getOverrides() ?? EMPTY_OVERRIDES);
    this.appendLog(`Proyecto guardado: ${project.name}.`, 'ok');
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
        if (
          view === 'game' ||
          view === 'map' ||
          view === 'library' ||
          view === 'pixel' ||
          view === 'sprite' ||
          view === 'tileset' ||
          view === 'animation' ||
          view === 'audio' ||
          view === 'creatures' ||
          view === 'rpgdata' ||
          view === 'events'
        ) {
          this.switchView(view);
        }
      });
    }
  }

  private switchView(view: StudioView): void {
    if (view === this.activeView) return;
    const previous = this.activeView;
    this.activeView = view;

    if (previous === 'library') this.libraryView?.onHide();
    if (previous === 'map') this.mapEditorView?.onHide();
    if (previous === 'sprite') this.spriteEditorView?.onHide();
    if (previous === 'tileset') this.tilesetEditorView?.onHide();
    if (previous === 'animation') this.animationEditorView?.onHide();
    if (previous === 'audio') this.audioEditorView?.onHide();
    if (previous === 'creatures') this.creatureEditorView?.onHide();
    if (previous === 'rpgdata') this.rpgDataEditorView?.onHide();
    if (previous === 'events') this.eventEditorView?.onHide();

    this.gameView.hidden = view !== 'game';
    this.mapViewEl.hidden = view !== 'map';
    this.libraryViewEl.hidden = view !== 'library';
    this.pixelViewEl.hidden = view !== 'pixel';
    this.spriteViewEl.hidden = view !== 'sprite';
    this.tilesetViewEl.hidden = view !== 'tileset';
    this.animationViewEl.hidden = view !== 'animation';
    this.audioViewEl.hidden = view !== 'audio';
    this.creaturesViewEl.hidden = view !== 'creatures';
    this.rpgDataViewEl.hidden = view !== 'rpgdata';
    this.eventsViewEl.hidden = view !== 'events';
    this.gameToolbar.hidden = view !== 'game';
    for (const tab of this.viewTabs) {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }

    if (view === 'library') this.libraryView?.onShow();
    if (view === 'map') this.mapEditorView?.onShow();
    if (view === 'pixel') this.pixelEditorView?.onShow();
    if (view === 'sprite') this.spriteEditorView?.onShow();
    if (view === 'tileset') this.tilesetEditorView?.onShow();
    if (view === 'animation') this.animationEditorView?.onShow();
    if (view === 'audio') this.audioEditorView?.onShow();
    if (view === 'creatures') this.creatureEditorView?.onShow();
    if (view === 'rpgdata') this.rpgDataEditorView?.onShow();
    if (view === 'events') this.eventEditorView?.onShow();

    if (view === 'game') {
      this.game?.setInputEnabled(true);
      this.renderRpgUi();
    } else {
      this.closeAllRpgOverlays();
      this.resetTouchDirections();
      this.game?.setInputEnabled(false);
    }
    this.closeDrawer();
    this.renderWorkspacePanels();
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
    this.closeAllRpgOverlays();
    this.rpgState = null;
    this.activeBattle = null;
    this.battleLog = [];
    this.battleNotice = null;
    this.battlePlan = {};
    this.renderRpgUi();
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

    const message = isEmptyOverrides(nextOverrides)
      ? 'Proyecto original restaurado. El juego se reinició con los recursos incluidos.'
      : 'Aplicado al proyecto. El juego se reinició con los cambios.';
    this.appendLog(message, 'ok');
    this.renderWorkspacePanels();
    return { ok: true, message };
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
    if (this.activeBattle && !this.activeBattle.finished) {
      this.showToast('Termina el combate antes de guardar');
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
    this.closeAllRpgOverlays();
    this.game?.resetToSpawn();
    this.hideDialogue();
    this.showToast('Progreso reiniciado');
  }

  // -------------------------------------------------------------------------
  // Interfaz RPG (Fases 5 y 6): HUD, combate, equipo/mochila/misiones/crianza y tienda
  // -------------------------------------------------------------------------

  private renderRpgUi(): void {
    if (!this.rpgBarEl) return;
    this.renderRpgBar();
    this.renderBattle();
    this.renderRpgPanel();
    this.renderShop();
  }

  private closeAllRpgOverlays(): void {
    this.openRpgTab = null;
    this.rpgPanelNotice = null;
    this.activeShop = null;
    if (this.battleEl) this.battleEl.hidden = true;
    if (this.rpgPanelEl) this.rpgPanelEl.hidden = true;
    if (this.shopEl) this.shopEl.hidden = true;
    this.game?.setModalOpen(false);
  }

  private closeRpgOverlays(): void {
    this.openRpgTab = null;
    this.rpgPanelNotice = null;
    this.activeShop = null;
    this.renderRpgUi();
    this.game?.setModalOpen(false);
  }

  private speciesName(speciesId: string, nickname?: string | null): string {
    if (nickname) return nickname;
    return this.project.creatures.find((creature) => creature.id === speciesId)?.name ?? speciesId;
  }

  private itemDef(itemId: string) {
    return this.project.items.find((item) => item.id === itemId);
  }

  private renderRpgBar(): void {
    const state = this.rpgState;
    if (!state) {
      this.rpgBarEl.replaceChildren(el('span', { class: 'rpg-bar-info', text: 'Cargando partida…' }));
      return;
    }
    const active = state.party[state.activeIndex] ?? state.party[0] ?? null;
    const species = active ? this.project.creatures.find((creature) => creature.id === active.speciesId) : undefined;
    const name = active ? this.speciesName(active.speciesId, active.nickname) : 'Sin criatura';
    const hpText = active ? `PS ${active.currentHp}/${active.stats.hp}` : 'Sin equipo';
    const questsDone = Object.values(state.quests).filter((progress) => progress.completed).length;
    const totalQuests = this.project.quests.length;
    const typeNames = species
      ? species.typeIds
          .map((typeId) => this.project.creatureTypes.find((type) => type.id === typeId)?.name ?? typeId)
          .join('/')
      : '';

    const info = el(
      'div',
      { class: 'rpg-bar-info' },
      el('div', { class: 'rpg-bar-line' },
        el('strong', { text: name }),
        el('span', { text: active ? ` Nv. ${active.level} · ${typeNames}` : '' }),
        el('span', { class: 'rpg-bar-hp', text: ` ${hpText}` }),
      ),
      el('div', { class: 'rpg-bar-line rpg-bar-meta' },
        el('span', { text: `${state.bag.money} ${this.project.economy.currencyName}` }),
        el('span', { text: ` · Huevos: ${state.eggs.length}/${MAX_EGGS}` }),
        el('span', { text: ` · Misiones: ${questsDone}/${totalQuests}` }),
      ),
    );
    const buttons: HTMLButtonElement[] = [];
    const entries: readonly { readonly tab: RpgPanelTab; readonly label: string }[] = [
      { tab: 'party', label: 'Equipo' },
      { tab: 'bag', label: 'Mochila' },
      { tab: 'quests', label: 'Misiones' },
      { tab: 'breeding', label: 'Crianza' },
    ];
    for (const entry of entries) {
      const pressed = this.openRpgTab === entry.tab;
      const button = el('button', {
        class: `btn btn-small rpg-bar-btn${pressed ? ' is-active' : ''}`,
        text: entry.label,
        attrs: { type: 'button', 'aria-pressed': String(pressed), 'data-rpg-tab': entry.tab },
      });
      button.addEventListener('click', () => {
        if (this.openRpgTab === entry.tab) this.closeRpgOverlays();
        else this.openRpgPanel(entry.tab);
      });
      buttons.push(button);
    }
    this.rpgBarEl.replaceChildren(info, el('div', { class: 'rpg-bar-actions' }, ...buttons));
  }

  private battleStatusLabel(status: BattleStatus): string {
    switch (status) {
      case 'burn':
        return 'Quemadura';
      case 'poison':
        return 'Veneno';
      case 'paralysis':
        return 'Parálisis';
      case 'sleep':
        return 'Sueño';
    }
  }

  private battleTypeNames(speciesId: string): string {
    const species = this.project.creatures.find((creature) => creature.id === speciesId);
    if (!species) return '';
    return species.typeIds
      .map((typeId) => this.project.creatureTypes.find((type) => type.id === typeId)?.name ?? typeId)
      .join(' / ');
  }

  private battleCombatantCard(combatant: BattleCombatant, active: boolean): HTMLElement {
    const name = combatantDisplayName(this.project, combatant);
    const hpPercent = combatant.maxHp > 0 ? Math.max(0, Math.min(100, (combatant.hp / combatant.maxHp) * 100)) : 0;
    const barFill = el('span', { class: `rpg-hp-fill${hpPercent <= 30 ? ' is-low' : ''}` });
    barFill.style.width = `${hpPercent}%`;
    const chips: Child[] = [
      el('span', { class: 'rpg-chip', text: `Nv. ${combatant.level}` }),
      active ? el('span', { class: 'rpg-chip is-accent', text: 'En campo' }) : false,
      combatant.status ? el('span', { class: 'rpg-chip is-status', text: this.battleStatusLabel(combatant.status) }) : false,
    ];
    return el(
      'div',
      { class: `rpg-battle-unit${active ? ' is-active' : ''}${combatant.hp <= 0 ? ' is-fainted' : ''}` },
      el(
        'div',
        { class: 'rpg-item-title' },
        el('strong', { text: name }),
        ...chips,
      ),
      el('p', { class: 'rpg-hint', text: this.battleTypeNames(combatant.speciesId) }),
      el('div', { class: 'rpg-hp-bar', attrs: { role: 'meter', 'aria-label': `PS de ${name}` } }, barFill),
      el('p', { class: 'rpg-hp-text', text: `PS ${combatant.hp} / ${combatant.maxHp}` }),
    );
  }

  private describeBattlePlan(command: PlayerBattleCommand): string {
    if (command.kind === 'move') {
      const move = this.project.moves.find((entry) => entry.id === command.moveId);
      return move ? `Movimiento: ${move.name}` : 'Movimiento elegido';
    }
    if (command.kind === 'switch') {
      const battle = this.activeBattle;
      const target = battle ? findCombatant(battle, command.targetId) : undefined;
      return target ? `Cambiar a ${combatantDisplayName(this.project, target)}` : 'Cambiar criatura';
    }
    if (command.kind === 'item') {
      const item = this.itemDef(command.itemId);
      return `Objeto: ${item?.name ?? command.itemId}`;
    }
    if (command.kind === 'capture') {
      const item = this.itemDef(command.itemId);
      return `Lanzar: ${item?.name ?? command.itemId}`;
    }
    return 'Huir';
  }

  private queueBattleCommand(command: PlayerBattleCommand): void {
    const battle = this.activeBattle;
    if (!battle || battle.finished) return;
    this.battlePlan = { ...this.battlePlan, [command.actorId]: command };
    this.battleNotice = null;
    const required = battle.active.player.filter((id) => {
      const member = findCombatant(battle, id);
      return member !== undefined && member.hp > 0;
    });
    if (required.every((id) => this.battlePlan[id] !== undefined)) {
      const commands = required.map((id) => this.battlePlan[id]!).filter(Boolean);
      this.submitBattleCommands(commands);
    } else {
      this.renderBattle();
    }
  }

  private submitBattleDirect(command: PlayerBattleCommand): void {
    const commands: PlayerBattleCommand[] = [];
    for (const [actorId, planned] of Object.entries(this.battlePlan)) {
      if (actorId !== command.actorId) commands.push(planned);
    }
    commands.push(command);
    this.submitBattleCommands(commands);
  }

  private submitBattleCommands(commands: readonly PlayerBattleCommand[]): void {
    const result = this.game?.submitBattleTurn(commands);
    this.battlePlan = {};
    if (!result) {
      this.battleNotice = 'El juego todavía no está listo.';
      this.renderBattle();
      return;
    }
    if (!result.ok) {
      this.battleNotice = result.error ?? 'No se pudo resolver el turno.';
      this.renderBattle();
      return;
    }
    this.battleNotice = null;
    if (result.messages) this.battleLog.push(...result.messages);
    if (this.battleLog.length > 40) this.battleLog = this.battleLog.slice(-40);
    this.renderBattle();
  }

  private renderBattle(): void {
    const battle = this.activeBattle;
    this.battleEl.hidden = battle === null;
    if (!battle) {
      this.battleEl.replaceChildren();
      return;
    }
    const card = el('div', { class: 'rpg-modal-card rpg-battle-card' });
    const kindLabel = battle.kind === 'wild' ? 'Combate salvaje' : battle.kind === 'double' ? 'Combate doble' : 'Combate de entrenador';
    card.append(
      el(
        'div',
        { class: 'rpg-modal-head' },
        el('h3', { class: 'rpg-modal-title', text: `⚔ ${battle.enemyName}` }),
        el('span', { class: 'rpg-chip', text: `${kindLabel} · Turno ${battle.turn}` }),
      ),
    );

    const enemyActive = activeCombatants(battle, 'enemy');
    const enemySection = el('div', { class: 'rpg-battle-section' });
    enemySection.append(el('p', { class: 'rpg-battle-section-title', text: `Rival · ${battle.enemyName}` }));
    const enemyGrid = el('div', { class: 'rpg-battle-grid' });
    for (const member of enemyActive) {
      enemyGrid.append(this.battleCombatantCard(member, true));
    }
    enemySection.append(enemyGrid);
    if (battle.teams.enemy.members.length > enemyActive.length) {
      const bench = battle.teams.enemy.members
        .filter((member) => !battle.active.enemy.includes(member.id))
        .map((member) => `${combatantDisplayName(this.project, member)} ${member.hp <= 0 ? '(debilitada)' : `PS ${member.hp}/${member.maxHp}`}`)
        .join(' · ');
      enemySection.append(el('p', { class: 'rpg-hint', text: `Reserva rival: ${bench}` }));
    }
    card.append(enemySection);

    const playerActive = activeCombatants(battle, 'player');
    const playerSection = el('div', { class: 'rpg-battle-section' });
    playerSection.append(el('p', { class: 'rpg-battle-section-title', text: 'Tu equipo' }));
    const playerGrid = el('div', { class: 'rpg-battle-grid' });
    const leader = playerActive.find((member) => member.hp > 0) ?? playerActive[0];
    for (const member of playerActive) {
      const unit = this.battleCombatantCard(member, true);
      if (!battle.finished && member.hp > 0) {
        const plan = this.battlePlan[member.id];
        if (plan) unit.append(el('p', { class: 'rpg-battle-plan', text: this.describeBattlePlan(plan) }));
        const movesRow = el('div', { class: 'rpg-battle-moves' });
        const hasUsableMove = member.moves.some((slot) => slot.pp > 0);
        if (!hasUsableMove) {
          const struggleBtn = el('button', {
            class: 'btn btn-small btn-primary',
            text: 'Forcejeo (sin PP)',
            attrs: { type: 'button', 'data-action': 'battle-move', 'data-move-id': 'forcejeo' },
          });
          struggleBtn.addEventListener('click', () => this.queueBattleCommand({ kind: 'move', actorId: member.id, moveId: 'forcejeo' }));
          movesRow.append(struggleBtn);
        } else {
          for (const slot of member.moves) {
            const move = this.project.moves.find((entry) => entry.id === slot.moveId);
            const label = `${move?.name ?? slot.moveId} · ${slot.pp}/${slot.maxPp} PP`;
            const button = el('button', {
              class: 'btn btn-small',
              text: label,
              attrs: { type: 'button', 'data-action': 'battle-move', 'data-move-id': slot.moveId },
            });
            button.disabled = slot.pp <= 0;
            button.addEventListener('click', () => {
              this.queueBattleCommand({ kind: 'move', actorId: member.id, moveId: slot.moveId });
            });
            movesRow.append(button);
          }
        }
        unit.append(movesRow);
        const bench = battle.teams.player.members.filter((candidate) => candidate.hp > 0 && !battle.active.player.includes(candidate.id));
        if (bench.length > 0) {
          const select = el('select', { class: 'lib-input rpg-battle-select', attrs: { 'aria-label': `Cambiar a ${combatantDisplayName(this.project, member)}` } });
          for (const candidate of bench) {
            select.append(
              el('option', {
                text: `${combatantDisplayName(this.project, candidate)} · PS ${candidate.hp}/${candidate.maxHp}`,
                attrs: { value: candidate.id },
              }),
            );
          }
          const switchBtn = el('button', { class: 'btn btn-small', text: 'Cambiar', attrs: { type: 'button', 'data-action': 'battle-switch' } });
          switchBtn.addEventListener('click', () => {
            this.queueBattleCommand({ kind: 'switch', actorId: member.id, targetId: select.value });
          });
          unit.append(el('div', { class: 'rpg-battle-row' }, select, switchBtn));
        }
      }
      playerGrid.append(unit);
    }
    playerSection.append(playerGrid);
    card.append(playerSection);

    if (!battle.finished && leader) {
      const actionsSection = el('div', { class: 'rpg-battle-section rpg-battle-actions' });
      const balls = (this.rpgState?.bag.items ?? [])
        .map((entry) => ({ entry, item: this.itemDef(entry.itemId) }))
        .filter((pair) => pair.item?.category === 'capture' && pair.item.effect.kind === 'capture' && pair.entry.quantity > 0);
      const healing = (this.rpgState?.bag.items ?? [])
        .map((entry) => ({ entry, item: this.itemDef(entry.itemId) }))
        .filter((pair) => pair.item?.category === 'healing' && pair.item.effect.kind === 'heal' && pair.entry.quantity > 0);
      const targetEnemy = playerActive.length > 0 ? activeCombatants(battle, 'enemy').find((member) => member.hp > 0) : undefined;
      if (battle.captureAllowed) {
        const captureRow = el('div', { class: 'rpg-actions-list' });
        if (balls.length === 0) {
          captureRow.append(el('p', { class: 'rpg-hint', text: 'No tienes esferas de captura.' }));
        }
        for (const { entry, item } of balls) {
          if (!item || item.effect.kind !== 'capture') continue;
          const species = targetEnemy ? this.project.creatures.find((creature) => creature.id === targetEnemy.speciesId) : undefined;
          const chance = species && targetEnemy
            ? Math.round(catchChance(species, { ballBonus: item.effect.bonus, currentHp: targetEnemy.hp, maxHp: targetEnemy.maxHp }) * 100)
            : 0;
          const button = el('button', {
            class: 'btn btn-small btn-primary',
            text: `Lanzar ${item.name} (${entry.quantity}) · ${chance}%`,
            attrs: { type: 'button', 'data-action': 'battle-capture', 'data-item-id': item.id },
          });
          button.addEventListener('click', () => {
            if (!targetEnemy) return;
            this.submitBattleDirect({ kind: 'capture', actorId: leader.id, itemId: item.id, targetId: targetEnemy.id });
          });
          captureRow.append(button);
        }
        actionsSection.append(captureRow);
      }
      if (healing.length > 0) {
        const healRow = el('div', { class: 'rpg-actions-list' });
        const anyoneHurt = playerActive.some((member) => member.hp > 0 && member.hp < member.maxHp);
        for (const { entry, item } of healing) {
          const button = el('button', {
            class: 'btn btn-small',
            text: `Usar ${item?.name ?? entry.itemId} (${entry.quantity})`,
            attrs: { type: 'button', 'data-action': 'battle-item', 'data-item-id': entry.itemId },
          });
          button.disabled = !anyoneHurt;
          button.addEventListener('click', () => {
            this.submitBattleDirect({ kind: 'item', actorId: leader.id, itemId: entry.itemId });
          });
          healRow.append(button);
        }
        actionsSection.append(healRow);
      }
      if (!battle.captureAllowed) {
        actionsSection.append(el('p', { class: 'rpg-hint', text: 'No puedes capturar ni huir en un combate de entrenador.' }));
      }
      if (battle.escapeAllowed) {
        const fleeBtn = el('button', { class: 'btn btn-small', text: 'Huir', attrs: { type: 'button', 'data-action': 'battle-flee' } });
        fleeBtn.addEventListener('click', () => this.submitBattleDirect({ kind: 'flee', actorId: leader.id }));
        actionsSection.append(el('div', { class: 'rpg-modal-footer' }, fleeBtn));
      }
      if (Object.keys(this.battlePlan).length > 0) {
        const hint = el('p', {
          class: 'rpg-hint',
          text: `Acciones elegidas: ${Object.keys(this.battlePlan).length} de ${playerActive.filter((m) => m.hp > 0).length}. Elige las restantes para resolver el turno.`,
        });
        const cancelBtn = el('button', { class: 'btn btn-small', text: 'Cancelar selección', attrs: { type: 'button', 'data-action': 'battle-cancel' } });
        cancelBtn.addEventListener('click', () => {
          this.battlePlan = {};
          this.renderBattle();
        });
        actionsSection.append(el('div', { class: 'rpg-battle-row' }, hint, cancelBtn));
      }
      card.append(actionsSection);
    }

    if (this.battleNotice) {
      card.append(el('p', { class: 'rpg-notice is-error', text: this.battleNotice }));
    }

    const logTitle = battle.finished ? 'Resultado del combate' : 'Registro del combate';
    const logEl = el('div', { class: 'rpg-battle-log', attrs: { role: 'log', 'aria-label': logTitle } });
    for (const line of this.battleLog) {
      logEl.append(el('p', { class: 'rpg-battle-log-line', text: line }));
    }
    card.append(el('div', { class: 'rpg-battle-section' }, el('p', { class: 'rpg-battle-section-title', text: logTitle }), logEl));

    if (battle.finished) {
      const continueBtn = el('button', {
        class: 'btn btn-small btn-primary',
        text: 'Continuar',
        attrs: { type: 'button', 'data-action': 'battle-continue' },
      });
      continueBtn.addEventListener('click', () => {
        this.game?.closeBattle();
      });
      card.append(el('div', { class: 'rpg-modal-footer' }, continueBtn));
    }

    this.battleEl.replaceChildren(card);
    logEl.scrollTop = logEl.scrollHeight;
  }

  private openRpgPanel(tab: RpgPanelTab): void {
    if (!this.rpgState) {
      this.showToast('El juego todavía no está listo');
      return;
    }
    if (this.activeBattle && !this.activeBattle.finished) {
      this.showToast('Termina el combate antes de abrir el equipo');
      return;
    }
    this.activeShop = null;
    this.openRpgTab = tab;
    this.rpgPanelNotice = null;
    if (this.breedingChoice.a >= this.rpgState.party.length) this.breedingChoice.a = 0;
    if (this.breedingChoice.b >= this.rpgState.party.length) this.breedingChoice.b = Math.min(1, Math.max(0, this.rpgState.party.length - 1));
    this.renderRpgUi();
    this.game?.setModalOpen(true);
  }

  private openShop(shopId: string, npcName: string): void {
    if (!this.rpgState) return;
    if (this.activeBattle && !this.activeBattle.finished) return;
    this.openRpgTab = null;
    this.activeShop = { shopId, npcName, notice: null };
    this.renderRpgUi();
    this.game?.setModalOpen(true);
  }

  private setRpgNotice(target: 'panel' | 'shop', text: string, error: boolean): void {
    if (target === 'panel') this.rpgPanelNotice = { text, error };
    else if (this.activeShop) this.activeShop = { ...this.activeShop, notice: { text, error } };
    this.renderRpgUi();
  }

  private renderRpgPanel(): void {
    const tab = this.openRpgTab;
    this.rpgPanelEl.hidden = tab === null;
    if (tab === null) {
      this.rpgPanelEl.replaceChildren();
      return;
    }
    const state = this.rpgState;
    const card = el('div', { class: 'rpg-modal-card rpg-panel-card' });
    const closeBtn = el('button', { class: 'btn btn-small', text: 'Cerrar', attrs: { type: 'button', 'data-action': 'close-rpg-panel' } });
    closeBtn.addEventListener('click', () => this.closeRpgOverlays());
    const tabs: HTMLElement[] = [];
    const tabEntries: readonly { readonly tab: RpgPanelTab; readonly label: string }[] = [
      { tab: 'party', label: 'Equipo' },
      { tab: 'bag', label: 'Mochila' },
      { tab: 'quests', label: 'Misiones' },
      { tab: 'breeding', label: 'Crianza' },
    ];
    for (const entry of tabEntries) {
      const button = el('button', {
        class: `rpg-panel-tab${entry.tab === tab ? ' is-active' : ''}`,
        text: entry.label,
        attrs: { type: 'button', role: 'tab', 'aria-selected': String(entry.tab === tab) },
      });
      button.addEventListener('click', () => {
        this.openRpgTab = entry.tab;
        this.rpgPanelNotice = null;
        this.renderRpgUi();
      });
      tabs.push(button);
    }
    const body = el('div', { class: 'rpg-panel-body' });
    if (!state) {
      body.append(el('p', { class: 'rpg-note', text: 'La partida todavía no está lista.' }));
    } else if (tab === 'party') {
      this.renderPartyTab(body, state);
    } else if (tab === 'bag') {
      this.renderBagTab(body, state);
    } else if (tab === 'quests') {
      this.renderQuestsTab(body, state);
    } else {
      this.renderBreedingTab(body, state);
    }
    const header = el(
      'div',
      { class: 'rpg-modal-head' },
      el('h3', { class: 'rpg-modal-title', text: 'Equipo y mochila' }),
      closeBtn,
    );
    card.append(header, el('div', { class: 'rpg-panel-tabs', attrs: { role: 'tablist' } }, ...tabs));
    if (this.rpgPanelNotice) {
      card.append(
        el('p', {
          class: `rpg-notice${this.rpgPanelNotice.error ? ' is-error' : ' is-ok'}`,
          text: this.rpgPanelNotice.text,
          attrs: { role: 'status' },
        }),
      );
    }
    card.append(body);
    this.rpgPanelEl.replaceChildren(card);
  }

  private renderPartyTab(body: HTMLElement, state: RpgState): void {
    if (state.party.length === 0) {
      body.append(el('p', { class: 'rpg-note', text: 'No tienes criaturas en el equipo.' }));
      return;
    }
    const list = el('div', { class: 'rpg-list' });
    state.party.forEach((member, index) => {
      const species = this.project.creatures.find((creature) => creature.id === member.speciesId);
      const typeNames = species
        ? species.typeIds
            .map((typeId) => this.project.creatureTypes.find((type) => type.id === typeId)?.name ?? typeId)
            .join(' / ')
        : '';
      const isActive = index === (state.party[state.activeIndex] ? state.activeIndex : 0);
      const progress = experienceProgress(this.project, member);
      const activateBtn = el('button', {
        class: `btn btn-small${isActive ? '' : ' btn-primary'}`,
        text: isActive ? 'Activa' : 'Activar',
        attrs: { type: 'button', disabled: isActive ? '' : undefined as unknown as string },
      });
      if (isActive) activateBtn.disabled = true;
      activateBtn.addEventListener('click', () => {
        this.game?.setActivePartyMember(index);
      });
      list.append(
        el(
          'div',
          { class: `rpg-list-item${isActive ? ' is-active' : ''}` },
          el(
            'div',
            { class: 'rpg-item-info' },
            el(
              'div',
              { class: 'rpg-item-title' },
              el('strong', { text: this.speciesName(member.speciesId, member.nickname) }),
              el('span', { class: 'rpg-chip', text: `Nv. ${member.level}` }),
              isActive ? el('span', { class: 'rpg-chip is-accent', text: 'Activa' }) : false,
            ),
            el('p', {
              class: 'rpg-hint',
              text: `${species?.name ?? member.speciesId} · ${typeNames || 'sin tipo'} · PS ${member.currentHp}/${member.stats.hp} · Exp. ${progress.current}/${progress.needed}`,
            }),
            el('p', {
              class: 'rpg-hint',
              text: `Ataque ${member.stats.attack} · Defensa ${member.stats.defense} · Atq. esp. ${member.stats.specialAttack} · Def. esp. ${member.stats.specialDefense} · Velocidad ${member.stats.speed}`,
            }),
          ),
          activateBtn,
        ),
      );
    });
    body.append(list);
    if (state.box.length > 0) {
      body.append(el('p', { class: 'rpg-note', text: `Caja: ${state.box.length} criatura(s) guardada(s) (el equipo admite 6).` }));
    }
  }

  private renderBagTab(body: HTMLElement, state: RpgState): void {
    body.append(
      el('p', {
        class: 'rpg-note',
        text: `Dinero: ${state.bag.money} ${this.project.economy.currencyName}`,
      }),
    );
    if (state.bag.items.length === 0) {
      body.append(el('p', { class: 'rpg-hint', text: 'La mochila está vacía. Visita la tienda del pueblo.' }));
      return;
    }
    const list = el('div', { class: 'rpg-list' });
    for (const entry of state.bag.items) {
      const item = this.itemDef(entry.itemId);
      if (!item) continue;
      const actions = el('div', { class: 'rpg-item-actions' });
      if (item.category === 'healing' || item.category === 'evolution') {
        const useBtn = el('button', {
          class: 'btn btn-small btn-primary',
          text: 'Usar',
          attrs: { type: 'button', 'data-action': 'use-item', 'data-item-id': item.id },
        });
        useBtn.addEventListener('click', () => {
          const result = this.game?.useItem(item.id) ?? null;
          if (!result) {
            this.setRpgNotice('panel', 'El juego todavía no está listo.', true);
          } else if (!result.ok) {
            this.setRpgNotice('panel', result.error ?? 'No se pudo usar el objeto.', true);
          } else {
            this.setRpgNotice('panel', result.message, false);
            this.appendLog(result.message, 'ok');
          }
        });
        actions.append(useBtn);
      } else {
        actions.append(
          el('span', {
            class: 'rpg-hint',
            text: item.category === 'capture' ? 'Se lanza en encuentros.' : 'Sin efecto usable.',
          }),
        );
      }
      list.append(
        el(
          'div',
          { class: 'rpg-list-item' },
          el(
            'div',
            { class: 'rpg-item-info' },
            el(
              'div',
              { class: 'rpg-item-title' },
              el('strong', { text: item.name }),
              el('span', { class: 'rpg-chip', text: `× ${entry.quantity}` }),
            ),
            el('p', { class: 'rpg-hint', text: item.description }),
          ),
          actions,
        ),
      );
    }
    body.append(list);
  }

  private renderQuestsTab(body: HTMLElement, state: RpgState): void {
    const entries = questEntries(this.project, state.quests);
    if (entries.length === 0) {
      body.append(el('p', { class: 'rpg-hint', text: 'El proyecto no tiene misiones definidas.' }));
      return;
    }
    const list = el('div', { class: 'rpg-list' });
    for (const entry of entries) {
      const objectives = el('ul', { class: 'rpg-objectives' });
      for (const item of entry.objectives) {
        const done = item.progress >= item.required;
        objectives.append(
          el('li', {
            class: done ? 'is-done' : '',
            text: `${done ? '✓ ' : '• '}${objectiveLabel(this.project, item.objective, item.progress, item.required)}`,
          }),
        );
      }
      const rewardParts: string[] = [];
      if (entry.quest.rewards.money > 0) {
        rewardParts.push(`${entry.quest.rewards.money} ${this.project.economy.currencyName}`);
      }
      for (const reward of entry.quest.rewards.items) {
        const itemName = this.itemDef(reward.itemId)?.name ?? reward.itemId;
        rewardParts.push(`${reward.quantity} × ${itemName}`);
      }
      list.append(
        el(
          'div',
          { class: `rpg-list-item rpg-quest${entry.completed ? ' is-done' : ''}` },
          el(
            'div',
            { class: 'rpg-item-info' },
            el(
              'div',
              { class: 'rpg-item-title' },
              el('strong', { text: entry.quest.name }),
              el('span', { class: `rpg-chip${entry.completed ? ' is-accent' : ''}`, text: entry.completed ? 'Completada' : 'En curso' }),
            ),
            el('p', { class: 'rpg-hint', text: entry.quest.description }),
            objectives,
            el('p', {
              class: 'rpg-hint',
              text: rewardParts.length > 0 ? `Recompensa: ${rewardParts.join(', ')}` : 'Sin recompensa',
            }),
          ),
        ),
      );
    }
    body.append(list);
  }

  private renderBreedingTab(body: HTMLElement, state: RpgState): void {
    body.append(
      el('p', {
        class: 'rpg-hint',
        text: `Los huevos eclosionan al caminar. La cría es la especie base del primer progenitor y hereda hasta 4 movimientos de los padres que no aprenda por nivel. Máximo ${MAX_EGGS} huevos.`,
      }),
    );
    if (state.eggs.length > 0) {
      const eggList = el('div', { class: 'rpg-list' });
      for (const egg of state.eggs) {
        const species = this.project.creatures.find((creature) => creature.id === egg.speciesId);
        const inherited = egg.inheritedMoveIds
          .map((moveId) => this.project.moves.find((move) => move.id === moveId)?.name ?? moveId)
          .join(', ');
        eggList.append(
          el(
            'div',
            { class: 'rpg-list-item' },
            el(
              'div',
              { class: 'rpg-item-info' },
              el(
                'div',
                { class: 'rpg-item-title' },
                el('strong', { text: `Huevo de ${species?.name ?? egg.speciesId}` }),
                el('span', { class: 'rpg-chip', text: `${egg.stepsRemaining} pasos` }),
              ),
              el('p', {
                class: 'rpg-hint',
                text: inherited.length > 0 ? `Movimientos heredados: ${inherited}` : 'Sin movimientos heredados.',
              }),
            ),
          ),
        );
      }
      body.append(eggList);
    } else {
      body.append(el('p', { class: 'rpg-hint', text: 'No llevas ningún huevo encima.' }));
    }
    if (state.party.length < 2) {
      body.append(el('p', { class: 'rpg-hint', text: 'Necesitas al menos dos criaturas en el equipo para criar.' }));
      return;
    }
    const maxIndex = state.party.length - 1;
    this.breedingChoice.a = Math.min(maxIndex, Math.max(0, this.breedingChoice.a));
    this.breedingChoice.b = Math.min(maxIndex, Math.max(0, this.breedingChoice.b));
    const makeSelect = (label: string, value: number, onChange: (index: number) => void): HTMLLabelElement => {
      const select = el('select', { class: 'lib-input', attrs: { 'aria-label': label } });
      state.party.forEach((member, index) => {
        select.append(
          el('option', {
            text: `${this.speciesName(member.speciesId, member.nickname)} · Nv. ${member.level}`,
            attrs: { value: String(index) },
          }),
        );
      });
      select.value = String(value);
      select.addEventListener('change', () => onChange(Number(select.value)));
      return el('label', { class: 'lib-field' }, el('span', { class: 'lib-field-label', text: label }), select);
    };
    const parentA = makeSelect('Progenitor A', this.breedingChoice.a, (index) => {
      this.breedingChoice.a = index;
      this.renderRpgPanel();
    });
    const parentB = makeSelect('Progenitor B', this.breedingChoice.b, (index) => {
      this.breedingChoice.b = index;
      this.renderRpgPanel();
    });
    const breedBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Criar huevo',
      attrs: { type: 'button', 'data-action': 'breed' },
    });
    breedBtn.disabled = this.breedingChoice.a === this.breedingChoice.b;
    breedBtn.addEventListener('click', () => {
      const result = this.game?.createBreedingEgg(this.breedingChoice.a, this.breedingChoice.b);
      if (!result) {
        this.setRpgNotice('panel', 'El juego todavía no está listo.', true);
      } else if (!result.ok) {
        this.setRpgNotice('panel', result.error ?? 'No se pudo criar el huevo.', true);
      } else {
        this.setRpgNotice('panel', result.message ?? 'Huevo creado.', false);
        this.appendLog(result.message ?? 'Huevo creado.', 'ok');
      }
    });
    body.append(el('div', { class: 'rpg-breeding-row' }, parentA, parentB, breedBtn));
  }

  private renderShop(): void {
    const activeShop = this.activeShop;
    this.shopEl.hidden = activeShop === null;
    if (!activeShop) {
      this.shopEl.replaceChildren();
      return;
    }
    const state = this.rpgState;
    const shop = this.project.shops.find((entry) => entry.id === activeShop.shopId);
    const closeBtn = el('button', { class: 'btn btn-small', text: 'Cerrar', attrs: { type: 'button', 'data-action': 'close-shop' } });
    closeBtn.addEventListener('click', () => this.closeRpgOverlays());
    const card = el('div', { class: 'rpg-modal-card rpg-shop-card' });
    card.append(
      el(
        'div',
        { class: 'rpg-modal-head' },
        el('h3', { class: 'rpg-modal-title', text: shop?.name ?? 'Tienda' }),
        closeBtn,
      ),
      el('p', { class: 'rpg-hint', text: `Atiende: ${activeShop.npcName}` }),
    );
    if (!shop || !state) {
      card.append(el('p', { class: 'rpg-note is-error', text: 'La tienda no está disponible en este proyecto.' }));
      this.shopEl.replaceChildren(card);
      return;
    }
    card.append(
      el('p', { class: 'rpg-note', text: `Dinero: ${state.bag.money} ${this.project.economy.currencyName}` }),
    );
    if (activeShop.notice) {
      card.append(
        el('p', {
          class: `rpg-notice${activeShop.notice.error ? ' is-error' : ' is-ok'}`,
          text: activeShop.notice.text,
          attrs: { role: 'status' },
        }),
      );
    }
    const list = el('div', { class: 'rpg-list' });
    for (const itemId of shop.itemIds) {
      const item = this.itemDef(itemId);
      if (!item) continue;
      const owned = state.bag.items.find((entry) => entry.itemId === itemId)?.quantity ?? 0;
      const buyBtn = el('button', {
        class: 'btn btn-small btn-primary',
        text: `Comprar · ${item.price} ${this.project.economy.currencyName}`,
        attrs: { type: 'button', 'data-action': 'buy-item', 'data-item-id': item.id },
      });
      buyBtn.disabled = state.bag.money < item.price || owned >= 999;
      buyBtn.addEventListener('click', () => {
        const result = this.game?.buyShopItem(shop.id, item.id);
        if (!result) {
          this.setRpgNotice('shop', 'El juego todavía no está listo.', true);
        } else if (!result.ok) {
          this.setRpgNotice('shop', result.error ?? 'No se pudo comprar.', true);
        } else {
          const text = result.message ?? `Compraste ${item.name}.`;
          this.setRpgNotice('shop', text, false);
          this.appendLog(text, 'ok');
        }
      });
      list.append(
        el(
          'div',
          { class: 'rpg-list-item' },
          el(
            'div',
            { class: 'rpg-item-info' },
            el(
              'div',
              { class: 'rpg-item-title' },
              el('strong', { text: item.name }),
              el('span', { class: 'rpg-chip', text: `Tienes ${owned}` }),
            ),
            el('p', { class: 'rpg-hint', text: item.description }),
          ),
          buyBtn,
        ),
      );
    }
    card.append(list);
    this.shopEl.replaceChildren(card);
  }

  private showMessage(speaker: string | null, text: string, blocking: boolean): void {
    this.appendLog(speaker ? `${speaker}: ${text}` : text, speaker === null ? 'info' : 'ok');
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
    this.appendLog(text, 'info');
    this.renderWorkspacePanels();
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
      this.toastTimer = null;
    }, 2600);
  }

  // -------------------------------------------------------------------------
  // Espacio de trabajo (D-016): Jerarquía, Inspector y Recursos/Consola
  // -------------------------------------------------------------------------

  private setupWorkspacePanels(): void {
    for (const button of this.panelToggles) {
      button.addEventListener('click', () => {
        const panel = button.dataset.panelToggle;
        if (isDrawerPanel(panel)) this.toggleDrawer(panel);
      });
    }
    for (const button of this.panelCloseButtons) {
      button.addEventListener('click', () => this.closeDrawer());
    }
    for (const button of this.panelVisibilityButtons) {
      button.addEventListener('click', () => {
        const panel = button.dataset.panelVisibility;
        if (isDrawerPanel(panel)) this.togglePanelVisibility(panel);
      });
    }
    this.drawerBackdrop.addEventListener('click', () => this.closeDrawer());
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.openDrawer !== null) this.closeDrawer();
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth >= 600 && this.openDrawer !== null) this.closeDrawer();
    });
  }

  private toggleDrawer(panel: DrawerPanel): void {
    this.openDrawer = this.openDrawer === panel ? null : panel;
    this.renderDrawerState();
  }

  private closeDrawer(): void {
    if (this.openDrawer === null) return;
    this.openDrawer = null;
    this.renderDrawerState();
  }

  private togglePanelVisibility(panel: DrawerPanel): void {
    this.hiddenPanels[panel] = !this.hiddenPanels[panel];
    this.renderPanelVisibilityState();
  }

  private renderPanelVisibilityState(): void {
    for (const panel of ['hierarchy', 'inspector', 'console'] as const) {
      const hidden = this.hiddenPanels[panel];
      this.studioEl.classList.toggle(`is-hide-${panel}`, hidden);
    }
    for (const button of this.panelVisibilityButtons) {
      const panel = button.dataset.panelVisibility;
      if (!isDrawerPanel(panel)) continue;
      const visible = !this.hiddenPanels[panel];
      button.classList.toggle('is-active', visible);
      button.setAttribute('aria-pressed', String(visible));
    }
  }

  private renderDrawerState(): void {
    this.studioEl.dataset.drawer = this.openDrawer ?? '';
    this.drawerBackdrop.hidden = this.openDrawer === null;
    for (const button of this.panelToggles) {
      const active = button.dataset.panelToggle === this.openDrawer;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-expanded', String(active));
    }
  }

  private appendLog(text: string, tone: LogTone): void {
    const clean = text.trim();
    if (!clean) return;
    const trimmed = clean.length > 220 ? `${clean.slice(0, 219)}…` : clean;
    this.logEntries.push({ time: logTime(new Date()), text: trimmed, tone });
    if (this.logEntries.length > 60) this.logEntries.splice(0, this.logEntries.length - 60);
    if (this.consolePanelEl) this.renderConsole();
  }

  private renderWorkspacePanels(): void {
    if (!this.hierarchyPanelEl) return;
    this.renderHierarchy();
    this.renderInspector();
    this.renderConsole();
  }

  private infoRow(label: string, value: string): HTMLElement {
    return el(
      'div',
      { class: 'ws-row' },
      el('span', { class: 'ws-row-label', text: label }),
      el('span', { class: 'ws-row-value', text: value }),
    );
  }

  private renderHierarchy(): void {
    const project = this.baseProject;
    const context = this.mapEditorView?.getContext() ?? null;
    const rows: HTMLElement[] = [];

    const maps = el('div', { class: 'ws-tree' });
    for (const map of project.maps) {
      const active = context?.mapId === map.id;
      const button = el(
        'button',
        {
          class: `ws-tree-item${active ? ' is-active' : ''}`,
          attrs: {
            type: 'button',
            'aria-current': active ? 'true' : 'false',
          },
        },
        el('span', { class: 'ws-tree-name', text: `${map.name}${map.id === project.startMapId ? ' ★' : ''}` }),
        el('span', {
          class: 'ws-tree-meta',
          text: `${map.width}×${map.height} · ${map.layers.length} ${map.layers.length === 1 ? 'capa' : 'capas'} · ${map.npcs.length + map.signs.length} ent.`,
        }),
      );
      button.addEventListener('click', () => {
        this.mapEditorView?.selectMapById(map.id);
        if (this.activeView !== 'map') {
          this.switchView('map');
        } else {
          this.closeDrawer();
          this.renderWorkspacePanels();
        }
      });
      maps.append(button);
    }

    rows.push(
      el(
        'div',
        { class: 'ws-section' },
        el('p', { class: 'ws-kicker', text: 'Proyecto' }),
        el('p', { class: 'ws-project-name', text: project.name }),
        el('p', {
          class: 'ws-kicker',
          text: `Mapas (${project.maps.length}) · ★ = inicial`,
        }),
        maps,
        el('p', {
          class: 'ws-hint',
          text: 'Toca un mapa para abrirlo en el editor. La capa superior se dibuja encima.',
        }),
      ),
    );
    this.hierarchyPanelEl.replaceChildren(...rows);
  }

  private renderInspector(): void {
    const nodes: HTMLElement[] = [];
    if (this.activeView === 'map') {
      const context = this.mapEditorView?.getContext() ?? null;
      if (!context) {
        nodes.push(el('p', { class: 'ws-hint', text: 'No hay ningún mapa seleccionado.' }));
      } else {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Mapa activo' }),
          el('p', { class: 'ws-project-name', text: context.mapName }),
          this.infoRow('Tamaño', `${context.width} × ${context.height} casillas`),
          this.infoRow('Capas', String(context.layers)),
          this.infoRow('Capa activa', context.activeLayerName),
          this.infoRow('NPC', String(context.npcs)),
          this.infoRow('Carteles', String(context.signs)),
          this.infoRow('Conexiones', String(context.connections)),
          this.infoRow('Guardado', context.dirty ? 'Cambios sin guardar' : 'Al día'),
          el('p', {
            class: `ws-note${context.valid ? '' : ' is-error'}`,
            text: context.valid ? 'Validación correcta.' : `Problema: ${context.error ?? 'proyecto inválido'}`,
          }),
          el('p', {
            class: 'ws-hint',
            text: 'Las propiedades del mapa, capas, NPC, carteles y conexiones se editan en los paneles del editor.',
          }),
        );
      }
    } else if (this.activeView === 'animation') {
      const context = this.animationEditorView?.getContext() ?? null;
      if (!context) {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de animaciones' }),
          el('p', {
            class: 'ws-hint',
            text: 'No hay animaciones en el borrador del proyecto. Pulsa «Nueva» para crear una.',
          }),
        );
      } else {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de animaciones' }),
          el('p', { class: 'ws-project-name', text: context.animationKey }),
          this.infoRow('Fotogramas', String(context.frames)),
          this.infoRow('Velocidad', `${context.frameRate} fps`),
          this.infoRow('Repetición', context.repeatLabel),
          this.infoRow('Reproduciendo', context.playing ? 'Sí' : 'No'),
          this.infoRow('Onion skin', context.onion ? 'Activado' : 'Desactivado'),
          this.infoRow('Rejilla', context.gridLabel ?? '—'),
          el('p', {
            class: 'ws-hint',
            text: 'Las animaciones viven en el borrador del proyecto: pulsa Guardar o Probar mapa en la pestaña Mapa para conservarlas.',
          }),
        );
      }
    } else if (this.activeView === 'audio') {
      const context = this.audioEditorView?.getContext() ?? null;
      if (!context) {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de audio' }),
          el('p', {
            class: 'ws-hint',
            text: 'No hay audios en la biblioteca. Importa un archivo de audio local o añádelo desde la Biblioteca.',
          }),
        );
      } else {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de audio' }),
          el('p', { class: 'ws-project-name', text: context.trackName }),
          this.infoRow('Duración', `${context.durationSeconds.toFixed(2)} s`),
          this.infoRow('Selección', `${context.selectionStart.toFixed(2)}–${context.selectionEnd.toFixed(2)} s`),
          this.infoRow('Volumen', `${context.gainPercent} %`),
          this.infoRow('Reproduciendo', context.playing ? 'Sí' : 'No'),
          this.infoRow('Mapa abierto', context.mapName ?? '—'),
          this.infoRow('Música del mapa', context.mapMusicName),
          el('p', {
            class: 'ws-hint',
            text: 'El recorte se guarda como recurso WAV nuevo. La música del mapa y el proyecto se guardan desde la pestaña Mapa.',
          }),
        );
      }
    } else if (this.activeView === 'rpgdata') {
      const context = this.rpgDataEditorView?.getContext() ?? null;
      nodes.push(el('p', { class: 'ws-kicker', text: 'Datos RPG del proyecto' }));
      if (!context) {
        nodes.push(el('p', { class: 'ws-hint', text: 'El editor de datos RPG todavía no está listo.' }));
      } else {
        nodes.push(this.infoRow('Sección', context.section), this.infoRow('Resumen', context.summary));
        nodes.push(
          el('p', {
            class: 'ws-hint',
            text: 'Tipos, movimientos, objetos, tiendas, misiones, economía y encuentros se editan en el borrador y se guardan con el proyecto desde la pestaña Mapa.',
          }),
        );
      }
    } else if (this.activeView === 'events') {
      const context = this.eventEditorView?.getContext() ?? null;
      nodes.push(el('p', { class: 'ws-kicker', text: 'Eventos y combates' }));
      if (!context) {
        nodes.push(el('p', { class: 'ws-hint', text: 'El editor de eventos todavía no está listo.' }));
      } else {
        nodes.push(this.infoRow('Sección', context.section), this.infoRow('Resumen', context.summary));
        nodes.push(
          el('p', {
            class: 'ws-hint',
            text: 'Eventos por mapa, combates y scripts se editan en el borrador y se guardan con el proyecto desde la pestaña Mapa.',
          }),
        );
      }
    } else if (this.activeView === 'creatures') {
      const context = this.creatureEditorView?.getContext() ?? null;
      const project = this.mapEditorView?.getDraftProject() ?? this.baseProject;
      if (!context) {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de criaturas' }),
          el('p', {
            class: 'ws-hint',
            text: 'No hay criaturas en el borrador del proyecto. Pulsa «Nueva» para crear una.',
          }),
        );
      } else {
        nodes.push(
          el('p', { class: 'ws-kicker', text: 'Editor de criaturas' }),
          el('p', { class: 'ws-project-name', text: context.name }),
          this.infoRow('ID', context.id),
          this.infoRow('Tipos', context.types),
          this.infoRow('Estadísticas base', String(context.baseTotal)),
          this.infoRow('Aprendizaje', `${context.learnset} movimientos`),
          this.infoRow('Evoluciones', String(context.evolutions)),
          this.infoRow('Rareza', context.rarity),
          this.infoRow('Hábitat', context.habitat),
          el('p', {
            class: 'ws-hint',
            text: `Proyecto: ${project.creatures.length} criaturas, ${project.moves.length} movimientos, ${project.items.length} objetos. Las criaturas se guardan con el proyecto desde la pestaña Mapa.`,
          }),
        );
      }
    } else if (this.activeView === 'game') {
      const startMap = this.project.maps.find((map) => map.id === this.project.startMapId);
      const resourceRows = this.collectResourceRows();
      const missing = resourceRows.filter((row) => !row.ok).length;
      nodes.push(
        el('p', { class: 'ws-kicker', text: 'Juego en ejecución' }),
        el('p', { class: 'ws-project-name', text: this.project.game.title }),
        this.infoRow('Mapa inicial', startMap?.name ?? this.project.startMapId),
        this.infoRow('Mapas', String(this.project.maps.length)),
        this.infoRow(
          'Recursos',
          missing === 0
            ? `${resourceRows.length} disponibles`
            : `${resourceRows.length - missing} de ${resourceRows.length} (faltan ${missing})`,
        ),
        this.infoRow('Partida guardada', this.store?.load() ? 'Sí' : 'No'),
        el('p', {
          class: 'ws-hint',
          text: 'Muévete con la cruceta o WASD/flechas e interactúa con E/Espacio. Guarda partida con el botón Guardar de la barra superior.',
        }),
      );
    } else if (this.activeView === 'library') {
      const items = this.libraryService?.items ?? [];
      const imported = items.filter((item) => item.origin === 'imported').length;
      const overrides = this.libraryService?.getOverrides() ?? EMPTY_OVERRIDES;
      const slots = overriddenSlots(overrides);
      const overrideNodes: HTMLElement[] = [];
      if (slots.length === 0) {
        overrideNodes.push(el('p', { class: 'ws-hint', text: 'Sin ajustes de biblioteca aplicados.' }));
      } else {
        for (const slot of slots) {
          const resourceId = slotResourceId(this.project, slot);
          const item = this.libraryService?.findItem(resourceId);
          overrideNodes.push(this.infoRow(SLOT_LABELS[slot], item?.name ?? resourceId));
        }
      }
      nodes.push(
        el('p', { class: 'ws-kicker', text: 'Biblioteca' }),
        this.infoRow('Recursos', `${items.length} (${items.length - imported} incluidos, ${imported} importados)`),
        el('p', { class: 'ws-kicker', text: 'Ajustes aplicados al proyecto' }),
        ...overrideNodes,
        el('p', {
          class: 'ws-hint',
          text: 'Los ajustes se aplican sobre el proyecto editado guardado y se pueden restaurar desde el detalle de un recurso.',
        }),
      );
    } else {
      const isSprite = this.activeView === 'sprite';
      const isTileset = this.activeView === 'tileset';
      const context =
        (isSprite
          ? this.spriteEditorView?.getContext()
          : isTileset
            ? this.tilesetEditorView?.getContext()
            : this.pixelEditorView?.getContext()) ?? null;
      if (!context) {
        nodes.push(
          el('p', {
            class: 'ws-hint',
            text: isSprite
              ? 'No hay ningún spritesheet abierto en el editor de sprites.'
              : isTileset
                ? 'No hay ningún tileset abierto en el editor de tilesets.'
                : 'No hay ningún lienzo abierto en el editor de pixel art.',
          }),
        );
      } else {
        const symmetry =
          [context.mirrorX ? 'horizontal ↔' : '', context.mirrorY ? 'vertical ↕' : '']
            .filter((part) => part.length > 0)
            .join(' y ') || 'Desactivada';
        const frameRows: HTMLElement[] = [];
        if ((isSprite || isTileset) && context.activeFrame) {
          frameRows.push(
            this.infoRow(isTileset ? 'Tile activo' : 'Fotograma activo', context.activeFrame),
          );
          if (context.frameGrid) frameRows.push(this.infoRow('Rejilla', context.frameGrid));
          if (context.previewDirection) {
            frameRows.push(this.infoRow('Vista previa', context.previewDirection));
          }
        }
        nodes.push(
          el('p', {
            class: 'ws-kicker',
            text: isSprite ? 'Editor de sprites' : isTileset ? 'Editor de tilesets' : 'Editor de pixel art',
          }),
          el('p', { class: 'ws-project-name', text: context.sourceName }),
          this.infoRow('Lienzo', `${context.width} × ${context.height} px`),
          ...frameRows,
          this.infoRow(
            'Modo',
            context.editingImported
              ? 'Recurso importado (se actualiza)'
              : context.editingBuiltin
                ? 'Recurso incluido (se guarda tu versión)'
                : 'Borrador nuevo (se guarda como importado)',
          ),
          this.infoRow('Herramienta', context.toolLabel),
          this.infoRow('Color', context.colorHex),
          this.infoRow('Pincel', `${context.brushSize} px`),
          this.infoRow('Capas', `${context.activeLayer} · ${context.layerCount} en total`),
          this.infoRow('Selección', context.selection ?? 'Ninguna'),
          this.infoRow('Zoom', `${context.zoom}×`),
          this.infoRow('Cuadrícula', context.grid ? 'Sí' : 'No'),
          this.infoRow('Simetría', symmetry),
          this.infoRow('Paleta', `${context.paletteCount} colores`),
          this.infoRow('Píxeles pintados', String(context.opaquePixels)),
          this.infoRow('Guardado', context.dirty ? 'Cambios sin guardar' : 'Al día'),
          el('p', {
            class: 'ws-hint',
            text: isSprite
              ? 'Toca un fotograma en la hoja o en la lista, dibuja dentro del fotograma activo y ajusta la rejilla (ancho y alto del fotograma) si la hoja no es 48×64. La vista previa reproduce la animación de caminar o la fila activa; Guardar actualiza el mismo spritesheet de la biblioteca.'
              : isTileset
                ? 'Toca un tile en la hoja o en la lista, dibuja dentro del tile activo y ajusta la rejilla (ancho y alto del tile) si el tileset no usa tiles de 16×16. La vista previa repite el tile activo como mosaico; Guardar actualiza el mismo tileset de la biblioteca.'
                : 'Dibuja en el lienzo (con capas y selección) y pulsa Guardar para crear o actualizar el recurso PNG en la biblioteca; también puedes exportar el PNG o importar un archivo como lienzo nuevo.',
          }),
        );
      }
    }
    this.inspectorPanelEl.replaceChildren(...nodes);
  }

  /**
   * Impide editar un recurso en uso (por ajuste del proyecto o porque el
   * proyecto lo usa por defecto) hacia una categoría o tamaño incompatible.
   */
  private pixelSaveBlockReason(draft: PixelSaveDraft): string | null {
    if (!draft.editingId || !this.libraryService) return null;
    for (const slot of PROJECT_SLOTS) {
      if (slotResourceId(this.project, slot) !== draft.editingId) continue;
      const incompatibility = slotShapeIncompatibility(
        draft.category,
        { width: draft.width, height: draft.height },
        slot,
      );
      if (incompatibility) {
        return `No se puede guardar: el recurso está en uso como «${SLOT_LABELS[slot]}» y el nuevo lienzo no es compatible (${incompatibility})`;
      }
    }
    return null;
  }

  /** Reinicia Phaser conservando la posición si el recurso está en uso en el proyecto efectivo. */
  private restartGameIfResourceInUse(item: LibraryItem): boolean {
    if (!collectProjectResourceIds(this.project).includes(item.id)) return false;
    const snapshot = this.game?.getSnapshot() ?? null;
    const save = snapshot
      ? createSave(this.project.projectId, snapshot, new Date().toISOString())
      : null;
    this.hideDialogue();
    this.suppressReadyToast = true;
    this.mountGame(save);
    this.appendLog(`El juego se reinició con los cambios de «${item.name}».`, 'info');
    return true;
  }

  /** Un recurso PNG (pixel art o sprite) se guardo en la biblioteca: refresca y reinicia el juego si estaba en uso. */
  private handlePixelResourceSaved(item: LibraryItem, isNew: boolean): void {
    this.appendLog(
      isNew
        ? `Recurso «${item.name}» guardado en la biblioteca.`
        : `Recurso «${item.name}» actualizado en la biblioteca.`,
      'ok',
    );
    this.libraryView?.refresh();
    this.restartGameIfResourceInUse(item);
    this.renderWorkspacePanels();
  }

  private collectResourceRows(): { readonly id: string; readonly name: string; readonly category: string; readonly ok: boolean }[] {
    const ids = collectProjectResourceIds(this.project);
    return ids.map((id) => {
      const item = this.libraryService?.findItem(id);
      return {
        id,
        name: item?.name ?? 'Recurso no encontrado',
        category: item ? categoryLabel(item.category) : '—',
        ok: item !== undefined,
      };
    });
  }

  private renderConsole(): void {
    if (!this.consolePanelEl) return;
    const tabs = el('div', {
      class: 'ws-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Recursos y consola' },
    });
    const tabDefs: readonly { readonly id: ConsoleTab; readonly label: string }[] = [
      { id: 'resources', label: 'Recursos' },
      { id: 'log', label: 'Consola' },
    ];
    for (const tab of tabDefs) {
      const active = this.consoleTab === tab.id;
      const button = el('button', {
        class: `ws-tab${active ? ' is-active' : ''}`,
        text: tab.label,
        attrs: { type: 'button', role: 'tab', 'aria-selected': String(active) },
      });
      button.addEventListener('click', () => {
        this.consoleTab = tab.id;
        this.renderConsole();
      });
      tabs.append(button);
    }

    const body = el('div', { class: 'ws-console-body' });
    if (this.consoleTab === 'resources') {
      const rows = this.collectResourceRows();
      if (rows.length === 0) {
        body.append(el('p', { class: 'ws-hint', text: 'El proyecto no declara recursos.' }));
      } else {
        const list = el('div', { class: 'ws-resource-list' });
        for (const row of rows) {
          list.append(
            el(
              'div',
              { class: `ws-resource-row${row.ok ? '' : ' is-missing'}` },
              el('span', { class: 'ws-resource-status', text: row.ok ? 'OK' : 'Falta' }),
              el('span', { class: 'ws-resource-name', text: row.name }),
              el('span', { class: 'ws-resource-meta', text: `${row.category} · ${row.id}` }),
            ),
          );
        }
        body.append(list);
      }
    } else if (this.logEntries.length === 0) {
      body.append(el('p', { class: 'ws-hint', text: 'Sin mensajes todavía.' }));
    } else {
      const list = el('div', { class: 'ws-log-list' });
      for (const entry of [...this.logEntries].reverse()) {
        list.append(
          el(
            'div',
            { class: `ws-log-entry is-${entry.tone}` },
            el('span', { class: 'ws-log-time', text: entry.time }),
            el('span', { class: 'ws-log-text', text: entry.text }),
          ),
        );
      }
      body.append(list);
    }

    this.consolePanelEl.replaceChildren(tabs, body);
  }

  private mustQuery<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`No se encontró el elemento ${selector} en la interfaz.`);
    return element;
  }
}
