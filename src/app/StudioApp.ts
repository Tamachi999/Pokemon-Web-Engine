// Capa de aplicacion (UI): construye el shell DOM, conecta botones con el motor y el guardado.
// No conoce Phaser: solo usa el bus de eventos y el handle del juego.

import type { StudioEvents } from '../engine/events';
import { createRpgGame, type RpgGameHandle } from '../engine/rpgGame';
import type { Project } from '../projects/model';
import { createSampleProject } from '../projects/sampleProject';
import { Emitter } from '../shared/emitter';
import { createSave } from '../storage/saveCodec';
import { SaveStore, getBrowserStorage, type KeyValueStorage } from '../storage/saveStore';

const APP_TEMPLATE = `
  <div class="studio">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot" aria-hidden="true"></span>
        <span class="brand-name">Pokémon RPG Studio</span>
        <span class="badge">Fase 1 · Prototipo</span>
      </div>
      <div class="toolbar">
        <button type="button" class="btn btn-primary" data-action="save">Guardar</button>
        <button type="button" class="btn" data-action="reset">Reiniciar</button>
      </div>
    </header>
    <main class="stage">
      <div class="game-frame">
        <div class="game-container" data-role="game"></div>
        <div class="dialogue" data-role="dialogue" hidden>
          <span class="dialogue-speaker" data-role="speaker"></span>
          <p class="dialogue-text" data-role="dialogue-text"></p>
        </div>
        <div class="toast" data-role="toast" role="status" aria-live="polite" hidden></div>
      </div>
      <p class="help">
        <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> o flechas para mover ·
        <kbd>E</kbd>/<kbd>Espacio</kbd> para interactuar · El guardado se conserva en este navegador
      </p>
    </main>
  </div>
`;

export class StudioApp {
  private readonly bus = new Emitter<StudioEvents>();
  private readonly project: Project = createSampleProject();
  private game: RpgGameHandle | null = null;
  private store: SaveStore | null = null;

  private gameContainer!: HTMLDivElement;
  private dialogue!: HTMLDivElement;
  private speakerEl!: HTMLSpanElement;
  private dialogueTextEl!: HTMLParagraphElement;
  private toastEl!: HTMLDivElement;

  private dialogueTimer: number | null = null;
  private toastTimer: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly storage: KeyValueStorage | null = getBrowserStorage(),
  ) {}

  start(): void {
    this.root.innerHTML = APP_TEMPLATE;

    this.gameContainer = this.mustQuery<HTMLDivElement>('[data-role="game"]');
    this.dialogue = this.mustQuery<HTMLDivElement>('[data-role="dialogue"]');
    this.speakerEl = this.mustQuery<HTMLSpanElement>('[data-role="speaker"]');
    this.dialogueTextEl = this.mustQuery<HTMLParagraphElement>('[data-role="dialogue-text"]');
    this.toastEl = this.mustQuery<HTMLDivElement>('[data-role="toast"]');

    this.store = this.storage ? new SaveStore(this.storage, this.project.projectId) : null;
    const initialSave = this.store?.load() ?? null;

    this.bus.on('hud:message', ({ speaker, text }) => this.showMessage(speaker, text));
    this.bus.on('game:ready', () => {
      this.showToast(initialSave ? 'Partida cargada' : 'Nueva partida: explora y habla con Bruno');
      if (!this.store) {
        this.showMessage(null, 'Tu navegador no permite almacenamiento local: no se podrán guardar partidas.');
      }
    });

    const saveButton = this.mustQuery<HTMLButtonElement>('[data-action="save"]');
    const resetButton = this.mustQuery<HTMLButtonElement>('[data-action="reset"]');
    saveButton.addEventListener('click', () => this.saveGame());
    resetButton.addEventListener('click', () => this.resetGame());

    this.game = createRpgGame({
      container: this.gameContainer,
      project: this.project,
      save: initialSave,
      bus: this.bus,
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

  private showMessage(speaker: string | null, text: string): void {
    this.speakerEl.textContent = speaker ?? 'Aviso';
    this.speakerEl.classList.toggle('is-system', speaker === null);
    this.dialogueTextEl.textContent = text;
    this.dialogue.hidden = false;

    if (this.dialogueTimer !== null) window.clearTimeout(this.dialogueTimer);
    this.dialogueTimer = window.setTimeout(() => this.hideDialogue(), 9000);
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
