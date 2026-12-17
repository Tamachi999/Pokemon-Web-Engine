// Vista del editor de audio (Fase 4, D-025). Elige un audio de la biblioteca,
// muestra su forma de onda, reproduce la selección con volumen, recorta y
// guarda el resultado como WAV nuevo en la biblioteca, e importa audio local y
// asigna música propia a un mapa del borrador. Solo DOM, Canvas 2D y Web Audio;
// las operaciones puras viven en src/editor/audioOps.ts.

import { isAudioFormat } from '../assets/library';
import {
  MAX_WAV_BYTES,
  audioDurationSeconds,
  encodeWavPcm16,
  isFullSelection,
  peakEnvelope,
  scaleAudioSamples,
  trimAudioSamples,
  type AudioSamples,
} from '../editor/audioOps';
import { inspectResourceFile, slugifyResourceName, MAX_AUDIO_BYTES } from '../library/importResource';
import type { LibraryItem } from '../library/model';
import type { Project } from '../projects/model';

export interface AudioImportResult {
  readonly ok: boolean;
  readonly item?: LibraryItem;
  readonly error?: string;
}

export interface AudioMapInfo {
  readonly id: string;
  readonly name: string;
  readonly musicResourceId: string | null;
}

export interface AudioEditorOptions {
  readonly getProject: () => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  /** Importa un WAV generado por el editor como recurso nuevo de la biblioteca. */
  readonly importAudio: (bytes: Uint8Array, fileName: string) => Promise<AudioImportResult>;
  readonly getCurrentMap: () => AudioMapInfo | null;
  readonly applyMapMusic: (
    mapId: string,
    resourceId: string | null,
    message: string,
  ) => { readonly ok: boolean; readonly error?: string };
  readonly onLog?: (message: string, tone: 'info' | 'ok' | 'error') => void;
  readonly onStateChange?: () => void;
}

export interface AudioEditorContext {
  readonly trackName: string;
  readonly durationSeconds: number;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly gainPercent: number;
  readonly playing: boolean;
  readonly mapName: string | null;
  readonly mapMusicName: string;
}

type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

const MIN_SELECTION_FRACTION = 0.005;
const MAX_AUDIO_SECONDS = 120;
const WAVEFORM_WIDTH = 720;
const WAVEFORM_HEIGHT = 180;
const WAVEFORM_BUCKETS = 256;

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

function formatSeconds(value: number): string {
  return `${value.toFixed(2)} s`;
}

export class AudioEditorView {
  private project: Project | null = null;
  private selectedId: string | null = null;
  private loadedUrl: string | null = null;
  private loadToken = 0;
  private loading = false;
  private loadError: string | null = null;
  private samples: AudioSamples | null = null;
  private peaks: Float32Array | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private audioContext: AudioContext | null = null;

  private startFraction = 0;
  private endFraction = 1;
  private gain = 1;
  private playing = false;
  private source: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private playStartedAt = 0;
  private playDuration = 0;
  private rafId: number | null = null;
  private saving = false;

  // Elementos
  private statusEl!: HTMLParagraphElement;
  private trackSelect!: HTMLSelectElement;
  private importBtn!: HTMLButtonElement;
  private importInput!: HTMLInputElement;
  private hintEl!: HTMLParagraphElement;
  private trackInfoEl!: HTMLParagraphElement;
  private waveformCanvas!: HTMLCanvasElement;
  private selectionInfoEl!: HTMLParagraphElement;
  private startSlider!: HTMLInputElement;
  private endSlider!: HTMLInputElement;
  private gainSlider!: HTMLInputElement;
  private gainLabel!: HTMLSpanElement;
  private playBtn!: HTMLButtonElement;
  private resetBtn!: HTMLButtonElement;
  private saveCutBtn!: HTMLButtonElement;
  private globalMusicEl!: HTMLParagraphElement;
  private mapInfoEl!: HTMLParagraphElement;
  private mapMusicSelect!: HTMLSelectElement;
  private mapMusicApplyBtn!: HTMLButtonElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: AudioEditorOptions,
  ) {}

  init(): void {
    this.root.replaceChildren();
    this.buildUi();
    this.syncFromProject(true);
    this.syncSelection(true);
    this.renderAll();
  }

  onShow(): void {
    this.syncFromProject();
    this.syncSelection(false);
    this.renderAll();
    const item = this.selectedItem();
    if (item && item.previewUrl !== this.loadedUrl && !this.loading) void this.loadSelected();
  }

  onHide(): void {
    this.stopPlayback();
    if (this.audioContext && this.audioContext.state === 'running') {
      void this.audioContext.suspend().catch(() => undefined);
    }
  }

  getContext(): AudioEditorContext | null {
    const item = this.selectedItem();
    if (!item) return null;
    const samples = this.samples;
    const total = samples?.channels[0]?.length ?? 0;
    const rate = samples?.sampleRate ?? 1;
    const map = this.options.getCurrentMap();
    const mapMusic = map?.musicResourceId ?? null;
    return {
      trackName: item.name,
      durationSeconds: samples ? audioDurationSeconds(samples) : (item.durationSeconds ?? 0),
      selectionStart: total > 0 ? this.startSample() / rate : 0,
      selectionEnd: total > 0 ? this.endSample() / rate : 0,
      gainPercent: Math.round(this.gain * 100),
      playing: this.playing,
      mapName: map?.name ?? null,
      mapMusicName: mapMusic ? (this.itemFor(mapMusic)?.name ?? mapMusic) : 'Música global del proyecto',
    };
  }

  /** Refresca desde el borrador si cambió (mapa, guardar, descartar, deshacer). */
  syncFromProject(force = false): void {
    const project = this.options.getProject();
    if (!force && project === this.project) return;
    this.project = project;
    const map = this.options.getCurrentMap();
    const mapMusic = map?.musicResourceId ?? null;
    const items = this.audioItems();
    const desired = mapMusic && items.some((item) => item.id === mapMusic) ? mapMusic : '';
    if (map) {
      this.mapMusicSelect.replaceChildren(
        el('option', { text: '— Sin música propia (usar global) —', attrs: { value: '' } }),
        ...items.map((item) => el('option', { text: item.name, attrs: { value: item.id } })),
      );
      this.mapMusicSelect.value = desired;
      this.mapMusicSelect.disabled = false;
      this.mapMusicApplyBtn.disabled = false;
      this.mapInfoEl.textContent = mapMusic
        ? `Música propia de «${map.name}»: ${this.itemFor(mapMusic)?.name ?? mapMusic} (${mapMusic}).`
        : `«${map.name}» no tiene música propia: suena la música global del proyecto.`;
    } else {
      this.mapMusicSelect.replaceChildren();
      this.mapMusicSelect.disabled = true;
      this.mapMusicApplyBtn.disabled = true;
      this.mapInfoEl.textContent = 'No hay ningún mapa abierto en el editor de mapas.';
    }
    const globalId = project.audio.musicResourceId;
    this.globalMusicEl.textContent = `Música global del proyecto: ${this.itemFor(globalId)?.name ?? globalId} (${globalId}).`;
  }

  // -------------------------------------------------------------------------
  // Estado derivado
  // -------------------------------------------------------------------------

  private audioItems(): readonly LibraryItem[] {
    return this.options.getLibraryItems().filter((item) => isAudioFormat(item.format));
  }

  private selectedItem(): LibraryItem | null {
    if (!this.selectedId) return null;
    return this.audioItems().find((item) => item.id === this.selectedId) ?? null;
  }

  private itemFor(resourceId: string): LibraryItem | undefined {
    return this.options.getLibraryItems().find((item) => item.id === resourceId);
  }

  private totalSamples(): number {
    return this.samples?.channels[0]?.length ?? 0;
  }

  private startSample(): number {
    const total = this.totalSamples();
    if (total <= 0) return 0;
    return clamp(Math.round(this.startFraction * total), 0, Math.max(0, total - 1));
  }

  private endSample(): number {
    const total = this.totalSamples();
    if (total <= 0) return 0;
    const start = this.startSample();
    return clamp(Math.max(start + 1, Math.round(this.endFraction * total)), 1, total);
  }

  /** Elige una pista válida (la música propia del mapa, la global o la primera). */
  private syncSelection(force: boolean): void {
    const items = this.audioItems();
    const exists = this.selectedId !== null && items.some((item) => item.id === this.selectedId);
    if (!force && exists) return;
    if (exists && !force) return;
    const project = this.options.getProject();
    const mapMusic = this.options.getCurrentMap()?.musicResourceId ?? null;
    const candidates = [mapMusic, project.audio.musicResourceId, items[0]?.id ?? null];
    const next = candidates.find((id): id is string => id !== null && items.some((item) => item.id === id)) ?? null;
    if (next === this.selectedId && !force) return;
    this.selectedId = next;
    this.releaseLoaded();
    if (next) void this.loadSelected();
  }

  private releaseLoaded(): void {
    this.stopPlayback();
    this.loadToken += 1;
    this.loading = false;
    this.loadError = null;
    this.samples = null;
    this.peaks = null;
    this.audioBuffer = null;
    this.loadedUrl = null;
    this.startFraction = 0;
    this.endFraction = 1;
    this.gain = 1;
  }

  private ensureContext(): AudioContext | null {
    if (this.audioContext) return this.audioContext;
    try {
      this.audioContext = new AudioContext();
    } catch {
      this.audioContext = null;
    }
    return this.audioContext;
  }

  private async loadSelected(): Promise<void> {
    const item = this.selectedItem();
    this.releaseLoaded();
    if (!item) {
      this.renderAll();
      return;
    }
    const token = this.loadToken;
    this.loading = true;
    this.loadError = null;
    this.renderAll();
    try {
      const response = await fetch(item.previewUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.arrayBuffer();
      if (token !== this.loadToken) return;
      const context = this.ensureContext();
      if (!context) throw new Error('sin Web Audio');
      const decoded = await context.decodeAudioData(data.slice(0));
      if (token !== this.loadToken) return;
      const channels: Float32Array[] = [];
      for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
        channels.push(decoded.getChannelData(channel).slice());
      }
      const samples: AudioSamples = { sampleRate: decoded.sampleRate, channels };
      this.audioBuffer = decoded;
      this.samples = samples;
      this.peaks = peakEnvelope(samples, WAVEFORM_BUCKETS);
      this.loadedUrl = item.previewUrl;
      this.loading = false;
      this.startFraction = 0;
      this.endFraction = 1;
      this.gain = 1;
      this.renderAll();
      this.emitState();
    } catch {
      if (token !== this.loadToken) return;
      this.loading = false;
      this.loadError = 'No se pudo cargar o decodificar el audio en este navegador.';
      this.renderAll();
      this.emitState();
    }
  }

  // -------------------------------------------------------------------------
  // Cambios de selección y volumen
  // -------------------------------------------------------------------------

  private onSliderInput(changed: 'start' | 'end'): void {
    this.stopPlayback();
    let start = clamp(Number(this.startSlider.value) / 1000, 0, 1);
    let end = clamp(Number(this.endSlider.value) / 1000, 0, 1);
    if (changed === 'start') {
      start = clamp(start, 0, end - MIN_SELECTION_FRACTION);
    } else {
      end = clamp(end, start + MIN_SELECTION_FRACTION, 1);
    }
    if (start > end - MIN_SELECTION_FRACTION) start = Math.max(0, end - MIN_SELECTION_FRACTION);
    if (end < start + MIN_SELECTION_FRACTION) end = Math.min(1, start + MIN_SELECTION_FRACTION);
    this.startFraction = start;
    this.endFraction = end;
    this.syncSelectionControls();
    this.drawWaveform();
    this.emitState();
  }

  private onGainInput(): void {
    this.gain = clamp(Number(this.gainSlider.value) / 100, 0, 2);
    if (this.gainNode) this.gainNode.gain.value = this.gain;
    this.syncSelectionControls();
    this.emitState();
  }

  private resetSelection(): void {
    this.stopPlayback();
    this.startFraction = 0;
    this.endFraction = 1;
    this.gain = 1;
    this.syncSelectionControls();
    this.drawWaveform();
    this.emitState();
  }

  // -------------------------------------------------------------------------
  // Reproducción
  // -------------------------------------------------------------------------

  private startPlayback(): void {
    const buffer = this.audioBuffer;
    const samples = this.samples;
    if (!buffer || !samples) {
      this.fail('La pista aún no está cargada.');
      return;
    }
    const total = this.totalSamples();
    if (total <= 0) return;
    const context = this.ensureContext();
    if (!context) {
      this.fail('Este navegador no permite reproducir audio.');
      return;
    }
    void context.resume().catch(() => undefined);
    this.stopPlayback();
    const startSec = this.startSample() / samples.sampleRate;
    const endSec = this.endSample() / samples.sampleRate;
    const duration = Math.max(0.001, endSec - startSec);
    try {
      const source = context.createBufferSource();
      source.buffer = buffer;
      const gainNode = context.createGain();
      gainNode.gain.value = this.gain;
      source.connect(gainNode);
      gainNode.connect(context.destination);
      source.onended = () => {
        if (this.source === source) this.stopPlayback();
      };
      source.start(0, startSec, duration);
      this.source = source;
      this.gainNode = gainNode;
      this.playing = true;
      this.playStartedAt = context.currentTime;
      this.playDuration = duration;
      this.syncSelectionControls();
      this.loopPlayhead();
      this.emitState();
    } catch {
      this.fail('No se pudo iniciar la reproducción.');
    }
  }

  private stopPlayback(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const source = this.source;
    const gainNode = this.gainNode;
    this.source = null;
    this.gainNode = null;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // La fuente ya había terminado.
      }
      try {
        source.disconnect();
      } catch {
        // Sin conexiones pendientes.
      }
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {
        // Sin conexiones pendientes.
      }
    }
    if (!this.playing) return;
    this.playing = false;
    this.syncSelectionControls();
    this.drawWaveform();
    this.emitState();
  }

  private loopPlayhead(): void {
    if (!this.playing) return;
    this.drawWaveform();
    this.rafId = window.requestAnimationFrame(() => this.loopPlayhead());
  }

  private playheadFraction(): number | null {
    const context = this.audioContext;
    if (!this.playing || !context) return null;
    const elapsed = Math.max(0, context.currentTime - this.playStartedAt);
    const progress = this.playDuration > 0 ? clamp(elapsed / this.playDuration, 0, 1) : 1;
    return this.startFraction + progress * (this.endFraction - this.startFraction);
  }

  // -------------------------------------------------------------------------
  // Guardar recorte e importar audio local
  // -------------------------------------------------------------------------

  private async saveCut(): Promise<void> {
    const item = this.selectedItem();
    const samples = this.samples;
    if (!item || !samples || this.saving) {
      this.fail('La pista aún no está cargada.');
      return;
    }
    this.stopPlayback();
    const start = this.startSample();
    const end = this.endSample();
    if (start >= end) {
      this.fail('La selección está vacía.');
      return;
    }
    const trimmed = trimAudioSamples(samples, start, end);
    if (!trimmed) {
      this.fail('No se pudo recortar el audio.');
      return;
    }
    const scaled = scaleAudioSamples(trimmed, this.gain);
    const duration = audioDurationSeconds(scaled);
    if (duration > MAX_AUDIO_SECONDS) {
      this.fail(`El recorte dura ${duration.toFixed(1)} s y supera el máximo de ${MAX_AUDIO_SECONDS} s.`);
      return;
    }
    const wav = encodeWavPcm16(scaled.channels, scaled.sampleRate);
    if (!wav) {
      this.fail(
        `No se pudo codificar el WAV: el archivo superaría el máximo de ${Math.round(MAX_WAV_BYTES / (1024 * 1024))} MB.`,
      );
      return;
    }
    this.saving = true;
    this.syncSelectionControls();
    this.setStatus('Guardando recorte en la biblioteca…', null);
    const fileName = `${slugifyResourceName(item.name)}-recorte.wav`;
    const outcome = await this.options.importAudio(wav, fileName);
    this.saving = false;
    if (!outcome.ok || !outcome.item) {
      this.fail(outcome.error ?? 'No se pudo guardar el recorte en la biblioteca.');
      this.syncSelectionControls();
      return;
    }
    const message = `Recorte de «${item.name}» guardado como «${outcome.item.name}» (${formatSeconds(duration)}, ${scaled.channels.length === 1 ? 'mono' : 'estéreo'}).`;
    this.selectedId = outcome.item.id;
    this.setStatus(message, 'ok');
    this.log(message, 'ok');
    this.renderAll();
    void this.loadSelected();
  }

  private async importLocalFile(file: File): Promise<void> {
    if (file.size > MAX_AUDIO_BYTES) {
      this.fail(
        `El archivo pesa ${(file.size / (1024 * 1024)).toFixed(1)} MB y supera el máximo de ${Math.round(MAX_AUDIO_BYTES / (1024 * 1024))} MB.`,
      );
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      this.fail('No se pudo leer el archivo.');
      return;
    }
    const inspection = inspectResourceFile(bytes, file.name);
    if (!inspection.ok) {
      this.fail(inspection.error);
      return;
    }
    if (!isAudioFormat(inspection.info.format)) {
      this.fail('El archivo no es un audio compatible (WAV, MP3, OGG, M4A o FLAC).');
      return;
    }
    this.setStatus('Importando audio…', null);
    const outcome = await this.options.importAudio(bytes, file.name);
    if (!outcome.ok || !outcome.item) {
      this.fail(outcome.error ?? 'No se pudo importar el audio.');
      return;
    }
    const message = `Audio «${outcome.item.name}» importado a la biblioteca.`;
    this.selectedId = outcome.item.id;
    this.setStatus(message, 'ok');
    this.log(message, 'ok');
    this.syncFromProject(true);
    this.renderAll();
    void this.loadSelected();
  }

  private applyMapMusic(): void {
    const map = this.options.getCurrentMap();
    if (!map) {
      this.fail('No hay ningún mapa abierto en el editor de mapas.');
      return;
    }
    const value = this.mapMusicSelect.value;
    const resourceId = value.trim().length > 0 ? value : null;
    const trackName = resourceId ? (this.itemFor(resourceId)?.name ?? resourceId) : null;
    const message = trackName
      ? `Música propia de «${map.name}»: ${trackName}.`
      : `«${map.name}» vuelve a usar la música global del proyecto.`;
    const outcome = this.options.applyMapMusic(map.id, resourceId, message);
    if (!outcome.ok) {
      this.fail(outcome.error ?? 'No se pudo asignar la música al mapa.');
      return;
    }
    this.syncFromProject();
    this.setStatus(`${message} Guarda el proyecto en la pestaña Mapa para conservarlo.`, 'ok');
    this.log(message, 'ok');
    this.renderAll();
  }

  // -------------------------------------------------------------------------
  // Construcción de la interfaz
  // -------------------------------------------------------------------------

  private buildUi(): void {
    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'audio-status', hidden: '' },
    });

    this.trackSelect = el('select', {
      class: 'lib-input au-track-select',
      attrs: { 'aria-label': 'Audio de la biblioteca' },
    });
    this.trackSelect.addEventListener('change', () => {
      this.selectedId = this.trackSelect.value || null;
      this.setStatus(null, null);
      this.releaseLoaded();
      this.renderAll();
      if (this.selectedId) void this.loadSelected();
      this.emitState();
    });
    this.importBtn = el('button', {
      class: 'btn btn-small',
      text: 'Importar audio local…',
      attrs: { type: 'button' },
    });
    this.importInput = el('input', {
      attrs: {
        type: 'file',
        accept: 'audio/*,.wav,.mp3,.ogg,.m4a,.flac',
        hidden: '',
        'aria-label': 'Importar archivo de audio local',
      },
    });
    this.importInput.addEventListener('change', () => {
      const file = this.importInput.files?.[0];
      this.importInput.value = '';
      if (file) void this.importLocalFile(file);
    });
    this.importBtn.addEventListener('click', () => this.importInput.click());

    const header = el(
      'div',
      { class: 'ed-head' },
      el(
        'div',
        { class: 'ed-head-row' },
        el('span', { class: 'ed-label', text: 'Audio' }),
        this.trackSelect,
        el('div', { class: 'au-actions' }, this.importBtn, this.importInput),
      ),
    );
    this.hintEl = el('p', {
      class: 'ed-hint',
      text: 'Elige un audio de la biblioteca o importa uno local. Ajusta el inicio y el final con los deslizadores, cambia el volumen, escucha la selección y guárdala como un WAV nuevo en la biblioteca. También puedes asignar música propia al mapa abierto; los cambios del proyecto se guardan desde la pestaña Mapa.',
    });

    // Pista y forma de onda
    this.trackInfoEl = el('p', { class: 'ed-hint', attrs: { 'data-role': 'audio-track-info' } });
    this.waveformCanvas = el('canvas', {
      class: 'au-waveform',
      attrs: {
        width: String(WAVEFORM_WIDTH),
        height: String(WAVEFORM_HEIGHT),
        role: 'img',
        'aria-label': 'Forma de onda del audio seleccionado',
      },
    });
    this.selectionInfoEl = el('p', { class: 'ed-hint', attrs: { 'data-role': 'audio-selection-info' } });
    this.startSlider = el('input', {
      class: 'au-slider',
      attrs: {
        type: 'range',
        min: '0',
        max: '1000',
        step: '1',
        value: '0',
        'aria-label': 'Inicio del recorte',
      },
    });
    this.endSlider = el('input', {
      class: 'au-slider',
      attrs: {
        type: 'range',
        min: '0',
        max: '1000',
        step: '1',
        value: '1000',
        'aria-label': 'Final del recorte',
      },
    });
    this.gainSlider = el('input', {
      class: 'au-slider',
      attrs: {
        type: 'range',
        min: '0',
        max: '200',
        step: '5',
        value: '100',
        'aria-label': 'Volumen de reproducción y del recorte',
      },
    });
    this.gainLabel = el('span', { class: 'au-gain-value', text: '100 %' });
    this.startSlider.addEventListener('input', () => this.onSliderInput('start'));
    this.endSlider.addEventListener('input', () => this.onSliderInput('end'));
    this.gainSlider.addEventListener('input', () => this.onGainInput());
    this.playBtn = el('button', { class: 'btn btn-small btn-primary', text: '▶ Reproducir selección', attrs: { type: 'button' } });
    this.playBtn.addEventListener('click', () => {
      if (this.playing) this.stopPlayback();
      else this.startPlayback();
    });
    this.resetBtn = el('button', { class: 'btn btn-small', text: 'Restablecer', attrs: { type: 'button' } });
    this.resetBtn.addEventListener('click', () => this.resetSelection());
    this.saveCutBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Guardar recorte como WAV nuevo',
      attrs: { type: 'button' },
    });
    this.saveCutBtn.addEventListener('click', () => void this.saveCut());

    const trackPanel = el(
      'section',
      { class: 'ed-panel au-track-panel' },
      el('p', { class: 'ed-subtitle', text: 'Pista y recorte' }),
      this.trackInfoEl,
      this.waveformCanvas,
      this.selectionInfoEl,
      field('Inicio del recorte', this.startSlider),
      field('Final del recorte', this.endSlider),
      el(
        'div',
        { class: 'au-gain-row' },
        el('span', { class: 'lib-field-label', text: 'Volumen' }),
        this.gainSlider,
        this.gainLabel,
      ),
      el('div', { class: 'au-actions' }, this.playBtn, this.resetBtn, this.saveCutBtn),
    );

    // Música por mapa
    this.globalMusicEl = el('p', { class: 'ed-hint', attrs: { 'data-role': 'audio-global-music' } });
    this.mapInfoEl = el('p', { class: 'ed-hint', attrs: { 'data-role': 'audio-map-music-info' } });
    this.mapMusicSelect = el('select', {
      class: 'lib-input',
      attrs: { 'aria-label': 'Música propia del mapa actual' },
    });
    this.mapMusicApplyBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Aplicar al mapa actual',
      attrs: { type: 'button' },
    });
    this.mapMusicApplyBtn.addEventListener('click', () => this.applyMapMusic());
    const mapPanel = el(
      'section',
      { class: 'ed-panel' },
      el('p', { class: 'ed-subtitle', text: 'Música del mapa' }),
      this.globalMusicEl,
      this.mapInfoEl,
      field('Música del mapa abierto', this.mapMusicSelect, 'Si el mapa no tiene música propia, suena la música global del proyecto.'),
      el('div', { class: 'au-actions' }, this.mapMusicApplyBtn),
      el('p', {
        class: 'ed-hint',
        text: 'El volumen de la música del juego se ajusta en el proyecto (audio.musicVolume). El recorte guardado se añade a la biblioteca como recurso de audio nuevo.',
      }),
    );

    const layout = el(
      'div',
      { class: 'au-layout' },
      el('div', { class: 'au-column' }, trackPanel),
      el('div', { class: 'au-column' }, mapPanel),
    );
    this.root.append(header, this.statusEl, this.hintEl, layout);
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  private renderAll(): void {
    this.renderTrackSelect();
    this.syncFromProject(true);
    this.syncSelectionControls();
    this.drawWaveform();
    this.emitState();
  }

  private renderTrackSelect(): void {
    const items = this.audioItems();
    this.trackSelect.replaceChildren(
      ...items.map((item) =>
        el('option', {
          text: `${item.name}${item.durationSeconds !== undefined ? ` (${item.durationSeconds.toFixed(1)} s)` : ''}`,
          attrs: { value: item.id },
        }),
      ),
    );
    if (items.length === 0) {
      this.trackSelect.append(el('option', { text: 'Sin audios en la biblioteca', attrs: { value: '' } }));
      this.trackSelect.value = '';
      this.trackSelect.disabled = true;
    } else {
      this.trackSelect.disabled = false;
      if (this.selectedId && items.some((item) => item.id === this.selectedId)) {
        this.trackSelect.value = this.selectedId;
      } else {
        this.trackSelect.value = items[0]?.id ?? '';
      }
    }
  }

  private syncSelectionControls(): void {
    const item = this.selectedItem();
    const ready = item !== null && this.samples !== null;
    this.startSlider.disabled = !ready;
    this.endSlider.disabled = !ready;
    this.gainSlider.disabled = !ready;
    this.playBtn.disabled = !ready;
    this.resetBtn.disabled = !ready;
    this.saveCutBtn.disabled = !ready || this.saving;
    this.playBtn.textContent = this.playing ? '⏹ Detener' : '▶ Reproducir selección';
    this.playBtn.setAttribute('aria-pressed', String(this.playing));
    this.gainSlider.value = String(Math.round(this.gain * 100));
    this.gainLabel.textContent = `${Math.round(this.gain * 100)} %`;
    if (!item) {
      this.trackInfoEl.textContent = 'No hay audios en la biblioteca. Importa un WAV, MP3, OGG, M4A o FLAC con «Importar audio local…».';
      this.selectionInfoEl.textContent = '';
      return;
    }
    const samples = this.samples;
    const duration = samples ? audioDurationSeconds(samples) : (item.durationSeconds ?? 0);
    const channels = samples ? `${samples.channels.length === 1 ? 'mono' : 'estéreo'} · ${samples.sampleRate} Hz` : '';
    if (this.loading) {
      this.trackInfoEl.textContent = `Cargando «${item.name}»…`;
    } else if (this.loadError) {
      this.trackInfoEl.textContent = this.loadError;
    } else if (!samples) {
      this.trackInfoEl.textContent = `${item.name} · ${item.format.toUpperCase()}`;
    } else {
      this.trackInfoEl.textContent = `${item.name} · ${formatSeconds(duration)} · ${channels} · ${item.format.toUpperCase()}`;
    }
    if (!samples) {
      this.selectionInfoEl.textContent = '';
      return;
    }
    const rate = samples.sampleRate;
    const start = this.startSample() / rate;
    const end = this.endSample() / rate;
    const selectionDuration = Math.max(0, end - start);
    const full = isFullSelection(samples, this.startSample(), this.endSample()) && Math.abs(this.gain - 1) < 0.0001;
    this.startSlider.value = String(Math.round(this.startFraction * 1000));
    this.endSlider.value = String(Math.round(this.endFraction * 1000));
    this.selectionInfoEl.textContent = `Selección: ${formatSeconds(start)} → ${formatSeconds(end)} (${formatSeconds(selectionDuration)} de ${formatSeconds(duration)}).${
      full ? ' Sin cambios: se guardará la pista completa.' : ''
    }`;
  }

  private drawWaveform(): void {
    const canvas = this.waveformCanvas;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const width = canvas.width;
    const height = canvas.height;
    const middle = height / 2;
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#0b121b';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = 'rgba(120, 150, 190, 0.22)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, middle + 0.5);
    context.lineTo(width, middle + 0.5);
    context.stroke();

    const peaks = this.peaks;
    if (!peaks || peaks.length === 0) {
      context.fillStyle = '#7f93ad';
      context.font = '600 14px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      const text = this.loading
        ? 'Cargando forma de onda…'
        : this.loadError
          ? 'No se pudo mostrar la forma de onda.'
          : 'Elige un audio para ver su forma de onda.';
      context.fillText(text, width / 2, middle);
      return;
    }
    const count = peaks.length;
    const bucketWidth = width / count;
    const startX = this.startFraction * width;
    const endX = this.endFraction * width;
    const amplitude = middle - 8;
    for (let bucket = 0; bucket < count; bucket += 1) {
      const x = bucket * bucketWidth;
      const center = x + bucketWidth / 2;
      const inside = center >= startX && center <= endX;
      const value = peaks[bucket] ?? 0;
      const barHeight = Math.max(1, value * amplitude);
      context.fillStyle = inside ? '#4c8dff' : '#293a50';
      context.fillRect(x, middle - barHeight, Math.max(1, bucketWidth - 1), barHeight * 2);
    }
    context.fillStyle = 'rgba(101, 211, 138, 0.9)';
    context.fillRect(Math.round(startX), 0, 2, height);
    context.fillRect(Math.round(endX) - 2, 0, 2, height);
    const playhead = this.playheadFraction();
    if (playhead !== null) {
      context.fillStyle = '#ffd166';
      context.fillRect(Math.round(playhead * width) - 1, 0, 3, height);
    }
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

  private fail(message: string): void {
    this.setStatus(message, 'error');
    this.log(message, 'error');
  }
}
