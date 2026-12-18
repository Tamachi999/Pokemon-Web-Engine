// Vista del editor de eventos y combates (Fase 6, D-030): eventos por mapa,
// combates de entrenador y scripts controlados. Solo DOM; las operaciones
// puras viven en src/editor/eventOps.ts y cada cambio valida el proyecto.

import type {
  BattleDef,
  BattleEnemyDef,
  EventAction,
  EventCondition,
  MapEventDef,
  Project,
  ScriptDef,
} from '../projects/model';
import type { LibraryItem } from '../library/model';
import type { Direction } from '../shared/grid';
import type { KnownProjectResource } from '../projects/validate';
import {
  deleteBattle,
  deleteMapEvent,
  deleteScript,
  emptyBattle,
  emptyMapEvent,
  emptyScript,
  saveBattle,
  saveMapEvent,
  saveScript,
} from '../editor/eventOps';

export interface EventEditorApplyResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface EventEditorOptions {
  readonly getProject: () => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  readonly getKnownResources?: () => readonly KnownProjectResource[];
  readonly applyProject: (project: Project, message: string) => EventEditorApplyResult;
  readonly onLog?: (message: string, tone: 'info' | 'ok' | 'error') => void;
  readonly onStateChange?: () => void;
}

export interface EventEditorContext {
  readonly section: string;
  readonly summary: string;
}

type Section = 'events' | 'battles' | 'scripts';
type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

const SECTIONS: readonly { readonly id: Section; readonly label: string }[] = [
  { id: 'events', label: 'Eventos' },
  { id: 'battles', label: 'Combates' },
  { id: 'scripts', label: 'Scripts' },
];

const TRIGGERS: readonly { readonly value: EventActionKindForTrigger; readonly label: string }[] = [
  { value: 'interact', label: 'Al interactuar (mirando a la casilla)' },
  { value: 'enter-tile', label: 'Al pisar una casilla' },
  { value: 'map-start', label: 'Al entrar en el mapa' },
];
type EventActionKindForTrigger = 'interact' | 'enter-tile' | 'map-start';

const CONDITION_KINDS: readonly { readonly value: EventCondition['kind']; readonly label: string }[] = [
  { value: 'quest-completed', label: 'Misión completada' },
  { value: 'has-item', label: 'Tener objeto' },
  { value: 'variable-equals', label: 'Variable igual a' },
];

const ACTION_KINDS: readonly { readonly value: EventAction['kind']; readonly label: string }[] = [
  { value: 'dialogue', label: 'Diálogo' },
  { value: 'give-item', label: 'Dar objeto' },
  { value: 'give-money', label: 'Dar dinero' },
  { value: 'set-variable', label: 'Cambiar variable' },
  { value: 'start-battle', label: 'Iniciar combate' },
  { value: 'play-sound', label: 'Reproducir sonido' },
  { value: 'play-animation', label: 'Reproducir animación' },
  { value: 'teleport', label: 'Teletransportar' },
  { value: 'run-script', label: 'Ejecutar script' },
];

const DIRECTIONS: readonly { readonly value: '' | Direction; readonly label: string }[] = [
  { value: '', label: 'Mantener dirección' },
  { value: 'up', label: 'Arriba' },
  { value: 'down', label: 'Abajo' },
  { value: 'left', label: 'Izquierda' },
  { value: 'right', label: 'Derecha' },
];

const SCRIPT_HELP = [
  'say "Texto"  ·  speaker "Nombre"  ·  give-item id cantidad  ·  money cantidad',
  'set variable valor  ·  add variable valor  ·  battle id  ·  sound id  ·  animation key x y',
  'teleport mapa x y [dir]  ·  if has-item id [cantidad] / if quest-completed id / if var-equals nombre valor  ·  not  ·  else  ·  endif',
].join('\n');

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

function textInput(value: string, attrs: Record<string, string> = {}): HTMLInputElement {
  const input = el('input', { class: 'lib-input', attrs: { type: 'text', autocomplete: 'off', ...attrs } });
  input.value = value;
  return input;
}

function numberInput(value: number, attrs: Record<string, string> = {}): HTMLInputElement {
  const input = el('input', {
    class: 'lib-input',
    attrs: { type: 'number', step: '1', inputmode: 'numeric', ...attrs },
  });
  input.value = String(value);
  return input;
}

function selectInput(
  options: readonly { readonly value: string; readonly label: string }[],
  value: string,
  attrs: Record<string, string> = {},
): HTMLSelectElement {
  const select = el('select', { class: 'lib-input', attrs });
  for (const option of options) {
    select.append(el('option', { text: option.label, attrs: { value: option.value } }));
  }
  if (!options.some((option) => option.value === value)) {
    select.prepend(el('option', { text: `— ${value || 'ninguno'} —`, attrs: { value } }));
  }
  select.value = value;
  return select;
}

function readInteger(input: HTMLInputElement): number | null {
  const text = input.value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function optionList(values: readonly { readonly id: string; readonly name: string }[]): { value: string; label: string }[] {
  return values.map((entry) => ({ value: entry.id, label: `${entry.name} (${entry.id})` }));
}

function defaultCondition(project: Project): EventCondition {
  const quest = project.quests[0];
  if (quest) return { kind: 'quest-completed', questId: quest.id };
  const item = project.items[0];
  if (item) return { kind: 'has-item', itemId: item.id, quantity: 1 };
  return { kind: 'variable-equals', name: 'pasos', value: 0 };
}

function defaultActionForKind(kind: EventAction['kind'], project: Project, mapId: string | null): EventAction {
  const map = project.maps.find((entry) => entry.id === mapId) ?? project.maps[0];
  const spawnX = map?.playerSpawn.tileX ?? 0;
  const spawnY = map?.playerSpawn.tileY ?? 0;
  switch (kind) {
    case 'dialogue':
      return { kind: 'dialogue', text: 'Nuevo diálogo.' };
    case 'give-item':
      return { kind: 'give-item', itemId: project.items[0]?.id ?? 'pocion', quantity: 1 };
    case 'give-money':
      return { kind: 'give-money', amount: 100 };
    case 'set-variable':
      return { kind: 'set-variable', name: 'pasos', mode: 'set', value: 0 };
    case 'start-battle':
      return { kind: 'start-battle', battleId: project.battles[0]?.id ?? 'combate' };
    case 'play-sound':
      return { kind: 'play-sound', resourceId: project.audio.musicResourceId };
    case 'play-animation':
      return {
        kind: 'play-animation',
        animationKey: project.animations[0]?.key ?? 'animacion',
        tileX: spawnX,
        tileY: spawnY,
      };
    case 'teleport':
      return {
        kind: 'teleport',
        mapId: map?.id ?? '',
        tileX: spawnX,
        tileY: spawnY,
      };
    case 'run-script':
      return { kind: 'run-script', scriptId: project.scripts[0]?.id ?? 'script' };
  }
}

export class EventEditorView {
  private project: Project | null = null;
  private section: Section = 'events';

  private eventMapId: string | null = null;
  private eventDraft: MapEventDef | null = null;
  private eventEditing: string | null = null;
  private battleDraft: BattleDef | null = null;
  private battleEditing: string | null = null;
  private scriptDraft: ScriptDef | null = null;
  private scriptEditing: string | null = null;

  private tabsEl!: HTMLDivElement;
  private statusEl!: HTMLParagraphElement;
  private contentEl!: HTMLDivElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: EventEditorOptions,
  ) {}

  init(): void {
    this.root.replaceChildren();
    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'event-editor-status', hidden: '' },
    });
    this.tabsEl = el('div', { class: 'rd-tabs', attrs: { role: 'tablist', 'aria-label': 'Eventos y combates' } });
    this.contentEl = el('div', { class: 'rd-content' });
    this.root.append(
      el(
        'div',
        { class: 'ed-head' },
        el('span', { class: 'ed-label', text: 'Eventos y combates del proyecto' }),
        el('p', {
          class: 'ed-hint',
          text: 'Eventos por mapa, combates de entrenador y scripts controlados. Se guardan en el borrador del proyecto (pestaña Mapa → Guardar o Probar mapa) y entran en el historial de Deshacer.',
        }),
      ),
      this.tabsEl,
      this.statusEl,
      this.contentEl,
    );
    this.syncFromProject(true);
  }

  onShow(): void {
    this.syncFromProject();
    this.render();
  }

  onHide(): void {}

  getContext(): EventEditorContext | null {
    const project = this.project;
    if (!project) return null;
    const label = SECTIONS.find((entry) => entry.id === this.section)?.label ?? this.section;
    const map = project.maps.find((entry) => entry.id === this.eventMapId);
    const summary =
      this.section === 'events'
        ? `${map?.events?.length ?? 0} eventos en ${map?.name ?? '—'}`
        : this.section === 'battles'
          ? `${project.battles.length} combates`
          : `${project.scripts.length} scripts`;
    return { section: label, summary };
  }

  syncFromProject(force = false): void {
    const project = this.options.getProject();
    if (!force && project === this.project) return;
    this.project = project;
    this.resetDrafts(project);
    if (this.contentEl) this.render();
  }

  private resetDrafts(project: Project): void {
    if (!this.eventMapId || !project.maps.some((map) => map.id === this.eventMapId)) {
      this.eventMapId = project.maps[0]?.id ?? null;
    }
    const map = project.maps.find((entry) => entry.id === this.eventMapId);
    const firstEvent = map?.events?.[0];
    this.eventEditing = firstEvent?.id ?? null;
    this.eventDraft = firstEvent ? structuredClone(firstEvent) : map ? emptyMapEvent(project, map.id) : null;

    this.battleEditing = project.battles[0]?.id ?? null;
    this.battleDraft = this.battleEditing
      ? structuredClone(project.battles[0]!)
      : emptyBattle(project);

    this.scriptEditing = project.scripts[0]?.id ?? null;
    this.scriptDraft = this.scriptEditing
      ? structuredClone(project.scripts[0]!)
      : emptyScript(project);
  }

  private setStatus(text: string, tone: StatusTone): void {
    this.statusEl.hidden = text.length === 0;
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-ok', tone === 'ok');
    this.statusEl.classList.toggle('is-error', tone === 'error');
  }

  private emitState(): void {
    this.options.onStateChange?.();
  }

  private render(): void {
    const project = this.project;
    if (!project) return;
    this.tabsEl.replaceChildren(
      ...SECTIONS.map((entry) => {
        const active = entry.id === this.section;
        const button = el('button', {
          class: `rd-tab${active ? ' is-active' : ''}`,
          text: entry.label,
          attrs: { type: 'button', role: 'tab', 'aria-selected': String(active), 'data-ev-section': entry.id },
        });
        button.addEventListener('click', () => this.selectSection(entry.id));
        return button;
      }),
    );
    if (this.section === 'events') this.renderEvents(project);
    else if (this.section === 'battles') this.renderBattles(project);
    else this.renderScripts(project);
    this.emitState();
  }

  private selectSection(section: Section): void {
    if (section === this.section) return;
    this.section = section;
    this.setStatus('', null);
    this.render();
  }

  private applyResult(project: Project, message: string): boolean {
    const applied = this.options.applyProject(project, message);
    if (!applied.ok) {
      this.setStatus(`No se aplicó: ${applied.error ?? 'proyecto inválido'}`, 'error');
      return false;
    }
    this.project = project;
    this.setStatus(message, 'ok');
    this.options.onLog?.(message, 'ok');
    return true;
  }

  private listPanel(
    items: readonly { readonly id: string; readonly name: string; readonly meta: string }[],
    selectedId: string | null,
    onSelect: (id: string) => void,
    onNew: () => void,
  ): HTMLElement {
    const list = el('div', { class: 'an-list', attrs: { role: 'group' } });
    if (items.length === 0) {
      list.append(el('p', { class: 'ed-hint', text: 'No hay registros todavía.' }));
    }
    for (const item of items) {
      const active = item.id === selectedId;
      const button = el('button', {
        class: `an-list-btn${active ? ' is-active' : ''}`,
        attrs: { type: 'button', 'aria-pressed': String(active) },
      });
      button.append(
        el('span', { class: 'an-list-key', text: item.name }),
        el('span', { class: 'an-list-meta', text: `${item.id} · ${item.meta}` }),
      );
      button.addEventListener('click', () => onSelect(item.id));
      list.append(button);
    }
    const newBtn = el('button', { class: 'btn btn-small btn-primary', text: 'Nuevo', attrs: { type: 'button' } });
    newBtn.addEventListener('click', onNew);
    return el('div', { class: 'rd-list-panel' }, list, el('div', { class: 'an-actions' }, newBtn));
  }

  private formPanel(title: string, ...children: Child[]): HTMLElement {
    return el(
      'section',
      { class: 'ed-panel rd-form-panel' },
      el('p', { class: 'ed-subtitle', text: title }),
      el('div', { class: 'lib-form' }, ...children),
    );
  }

  private actionsRow(saveLabel: string, onSave: () => void, onDelete: (() => void) | null): HTMLElement {
    const saveBtn = el('button', { class: 'btn btn-small btn-primary', text: saveLabel, attrs: { type: 'button' } });
    saveBtn.addEventListener('click', onSave);
    const children: Child[] = [saveBtn];
    if (onDelete) {
      const deleteBtn = el('button', { class: 'btn btn-small btn-danger', text: 'Eliminar', attrs: { type: 'button' } });
      deleteBtn.addEventListener('click', onDelete);
      children.push(deleteBtn);
    }
    return el('div', { class: 'ed-button-row' }, ...children);
  }

  // -------------------------------------------------------------------------
  // Eventos por mapa
  // -------------------------------------------------------------------------

  private selectEventMap(project: Project, mapId: string): void {
    this.eventMapId = mapId;
    const map = project.maps.find((entry) => entry.id === mapId);
    const first = map?.events?.[0];
    this.eventEditing = first?.id ?? null;
    this.eventDraft = first ? structuredClone(first) : map ? emptyMapEvent(project, mapId) : null;
    this.setStatus('', null);
    this.render();
  }

  private renderEvents(project: Project): void {
    const map = project.maps.find((entry) => entry.id === this.eventMapId) ?? project.maps[0];
    if (!map) {
      this.contentEl.replaceChildren(el('p', { class: 'ed-hint', text: 'El proyecto no tiene mapas.' }));
      return;
    }
    this.eventMapId = map.id;
    const events = map.events ?? [];
    const draft = this.eventDraft ?? (this.eventEditing
      ? structuredClone(events.find((entry) => entry.id === this.eventEditing) ?? events[0]!)
      : emptyMapEvent(project, map.id));
    this.eventDraft = draft;
    const editing = this.eventEditing;

    const mapSelect = selectInput(
      project.maps.map((entry) => ({ value: entry.id, label: `${entry.name} (${entry.id})` })),
      map.id,
      { 'aria-label': 'Mapa del evento' },
    );
    mapSelect.addEventListener('change', () => this.selectEventMap(project, mapSelect.value));

    const list = this.listPanel(
      events.map((event) => ({
        id: event.id,
        name: event.name,
        meta: `${event.trigger.kind}${event.once ? ' · una vez' : ''} · ${event.actions.length} acc.`,
      })),
      editing,
      (id) => {
        const found = events.find((entry) => entry.id === id);
        if (!found) return;
        this.eventEditing = id;
        this.eventDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.eventEditing = null;
        this.eventDraft = emptyMapEvent(project, map.id);
        this.setStatus('Nuevo evento sin añadir: completa los datos y pulsa «Añadir evento».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-evento' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.eventDraft) this.eventDraft = { ...this.eventDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60', placeholder: 'Nombre del evento' });
    nameInput.addEventListener('input', () => {
      if (this.eventDraft) this.eventDraft = { ...this.eventDraft, name: nameInput.value };
    });

    const triggerSelect = selectInput(TRIGGERS, draft.trigger.kind);
    triggerSelect.addEventListener('change', () => {
      if (!this.eventDraft) return;
      const kind = triggerSelect.value as 'interact' | 'enter-tile' | 'map-start';
      const trigger =
        kind === 'map-start'
          ? ({ kind: 'map-start' } as const)
          : {
              kind,
              tileX: 'tileX' in this.eventDraft.trigger ? this.eventDraft.trigger.tileX : map.playerSpawn.tileX,
              tileY: 'tileY' in this.eventDraft.trigger ? this.eventDraft.trigger.tileY : map.playerSpawn.tileY,
            };
      this.eventDraft = { ...this.eventDraft, trigger };
      this.render();
    });

    const triggerFields: Child[] = [];
    if (draft.trigger.kind !== 'map-start') {
      const tileXInput = numberInput(draft.trigger.tileX, { min: '0', max: String(map.width - 1), 'aria-label': 'Tile X' });
      tileXInput.addEventListener('input', () => {
        if (!this.eventDraft) return;
        const value = readInteger(tileXInput);
        if (value === null) return;
        if (this.eventDraft.trigger.kind === 'map-start') return;
        this.eventDraft = { ...this.eventDraft, trigger: { ...this.eventDraft.trigger, tileX: value } };
      });
      const tileYInput = numberInput(draft.trigger.tileY, { min: '0', max: String(map.height - 1), 'aria-label': 'Tile Y' });
      tileYInput.addEventListener('input', () => {
        if (!this.eventDraft) return;
        const value = readInteger(tileYInput);
        if (value === null) return;
        if (this.eventDraft.trigger.kind === 'map-start') return;
        this.eventDraft = { ...this.eventDraft, trigger: { ...this.eventDraft.trigger, tileY: value } };
      });
      triggerFields.push(el('div', { class: 'cr-two' }, field('Tile X', tileXInput), field('Tile Y', tileYInput)));
    }

    const onceCheckbox = el('input', { attrs: { type: 'checkbox' } });
    onceCheckbox.checked = draft.once;
    onceCheckbox.addEventListener('change', () => {
      if (this.eventDraft) this.eventDraft = { ...this.eventDraft, once: onceCheckbox.checked };
    });

    // Condiciones
    const conditionsEl = el('div', { class: 'ev-rows' });
    draft.conditions.forEach((condition, index) => {
      const kindSelect = selectInput(CONDITION_KINDS, condition.kind, {
        'aria-label': `Tipo de condición ${index + 1}`,
      });
      kindSelect.addEventListener('change', () => {
        if (!this.eventDraft) return;
        const kind = kindSelect.value as EventCondition['kind'];
        let next: EventCondition;
        if (kind === 'quest-completed') {
          next = { kind: 'quest-completed', questId: project.quests[0]?.id ?? 'mision' };
        } else if (kind === 'has-item') {
          next = { kind: 'has-item', itemId: project.items[0]?.id ?? 'pocion', quantity: 1 };
        } else {
          next = { kind: 'variable-equals', name: 'pasos', value: 0 };
        }
        this.eventDraft = {
          ...this.eventDraft,
          conditions: this.eventDraft.conditions.map((entry, entryIndex) => (entryIndex === index ? next : entry)),
        };
        this.render();
      });

      let valueControl: HTMLElement;
      if (condition.kind === 'quest-completed') {
        const select = selectInput(optionList(project.quests), condition.questId, { 'aria-label': 'Misión' });
        select.addEventListener('change', () => {
          if (!this.eventDraft) return;
          this.eventDraft = {
            ...this.eventDraft,
            conditions: this.eventDraft.conditions.map((entry, entryIndex) =>
              entryIndex === index && entry.kind === 'quest-completed'
                ? { kind: 'quest-completed', questId: select.value }
                : entry,
            ),
          };
        });
        valueControl = field('Misión', select);
      } else if (condition.kind === 'has-item') {
        const select = selectInput(optionList(project.items), condition.itemId, { 'aria-label': 'Objeto' });
        select.addEventListener('change', () => {
          if (!this.eventDraft) return;
          this.eventDraft = {
            ...this.eventDraft,
            conditions: this.eventDraft.conditions.map((entry, entryIndex) =>
              entryIndex === index && entry.kind === 'has-item'
                ? { kind: 'has-item', itemId: select.value, quantity: entry.quantity }
                : entry,
            ),
          };
        });
        const qty = numberInput(condition.quantity, { min: '1', max: '99', 'aria-label': 'Cantidad mínima' });
        qty.addEventListener('input', () => {
          const value = readInteger(qty);
          if (value === null || !this.eventDraft) return;
          this.eventDraft = {
            ...this.eventDraft,
            conditions: this.eventDraft.conditions.map((entry, entryIndex) =>
              entryIndex === index && entry.kind === 'has-item'
                ? { kind: 'has-item', itemId: entry.itemId, quantity: value }
                : entry,
            ),
          };
        });
        valueControl = el('div', { class: 'cr-two' }, field('Objeto', select), field('Cantidad', qty));
      } else {
        const nameInput2 = textInput(condition.name, { maxlength: '32', placeholder: 'variable', 'aria-label': 'Variable' });
        nameInput2.addEventListener('input', () => {
          if (!this.eventDraft) return;
          this.eventDraft = {
            ...this.eventDraft,
            conditions: this.eventDraft.conditions.map((entry, entryIndex) =>
              entryIndex === index && entry.kind === 'variable-equals'
                ? { kind: 'variable-equals', name: nameInput2.value, value: entry.value }
                : entry,
            ),
          };
        });
        const val = numberInput(condition.value, { 'aria-label': 'Valor de la variable' });
        val.addEventListener('input', () => {
          const value = readInteger(val);
          if (value === null || !this.eventDraft) return;
          this.eventDraft = {
            ...this.eventDraft,
            conditions: this.eventDraft.conditions.map((entry, entryIndex) =>
              entryIndex === index && entry.kind === 'variable-equals'
                ? { kind: 'variable-equals', name: entry.name, value }
                : entry,
            ),
          };
        });
        valueControl = el('div', { class: 'cr-two' }, field('Variable', nameInput2), field('Valor', val));
      }

      const removeBtn = el('button', {
        class: 'btn btn-small btn-danger',
        text: 'Quitar',
        attrs: { type: 'button', 'aria-label': `Quitar condición ${index + 1}` },
      });
      removeBtn.addEventListener('click', () => {
        if (!this.eventDraft) return;
        this.eventDraft = {
          ...this.eventDraft,
          conditions: this.eventDraft.conditions.filter((_entry, entryIndex) => entryIndex !== index),
        };
        this.render();
      });
      conditionsEl.append(el('div', { class: 'ev-row' }, field('Condición', kindSelect), valueControl, removeBtn));
    });
    const addConditionBtn = el('button', {
      class: 'btn btn-small',
      text: '＋ Añadir condición',
      attrs: { type: 'button' },
    });
    addConditionBtn.disabled = draft.conditions.length >= 8;
    addConditionBtn.addEventListener('click', () => {
      if (!this.eventDraft) return;
      this.eventDraft = {
        ...this.eventDraft,
        conditions: [...this.eventDraft.conditions, defaultCondition(project)],
      };
      this.render();
    });

    // Acciones
    const audioOptions = this.options
      .getLibraryItems()
      .filter((item) => item.category === 'audio')
      .map((item) => ({ value: item.id, label: `${item.name} (${item.id})` }));
    const animationOptions = project.animations.map((animation) => ({
      value: animation.key,
      label: `${animation.key} (${animation.resourceId})`,
    }));
    const actionsEl = el('div', { class: 'ev-rows' });
    draft.actions.forEach((action, index) => {
      const kindSelect = selectInput(ACTION_KINDS, action.kind, {
        'aria-label': `Tipo de acción ${index + 1}`,
      });
      kindSelect.addEventListener('change', () => {
        if (!this.eventDraft) return;
        const kind = kindSelect.value as EventAction['kind'];
        const next = defaultActionForKind(kind, project, map.id);
        this.eventDraft = {
          ...this.eventDraft,
          actions: this.eventDraft.actions.map((entry, entryIndex) => (entryIndex === index ? next : entry)),
        };
        this.render();
      });
      const label = ACTION_KINDS.find((entry) => entry.value === action.kind)?.label ?? action.kind;
      const fields = this.actionFields(project, map.id, action, index, audioOptions, animationOptions);
      const removeBtn = el('button', {
        class: 'btn btn-small btn-danger',
        text: 'Quitar',
        attrs: { type: 'button', 'aria-label': `Quitar acción ${index + 1}` },
      });
      removeBtn.disabled = draft.actions.length <= 1;
      removeBtn.addEventListener('click', () => {
        if (!this.eventDraft || this.eventDraft.actions.length <= 1) return;
        this.eventDraft = {
          ...this.eventDraft,
          actions: this.eventDraft.actions.filter((_entry, entryIndex) => entryIndex !== index),
        };
        this.render();
      });
      actionsEl.append(
        el(
          'div',
          { class: 'ev-row ev-action-row' },
          el('div', { class: 'ev-row-head' }, el('strong', { text: `Acción ${index + 1} · ${label}` }), removeBtn),
          field('Tipo', kindSelect),
          ...fields,
        ),
      );
    });
    const addActionBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir acción', attrs: { type: 'button' } });
    addActionBtn.disabled = draft.actions.length >= 32;
    addActionBtn.addEventListener('click', () => {
      if (!this.eventDraft) return;
      this.eventDraft = { ...this.eventDraft, actions: [...this.eventDraft.actions, defaultActionForKind('dialogue', project, map.id)] };
      this.render();
    });

    const form = this.formPanel(
      editing ? `Editar evento «${editing}»` : 'Nuevo evento',
      el('div', { class: 'cr-id-row' }, field('ID', idInput, 'Inmutable al editar.'), field('Nombre', nameInput)),
      field('Disparador', triggerSelect),
      ...triggerFields,
      el('label', { class: 'an-check' }, onceCheckbox, el('span', { text: 'Ejecutar una sola vez (se guarda en la partida)' })),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Condiciones (todas deben cumplirse)' }), conditionsEl, addConditionBtn),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Acciones (en orden)' }), actionsEl, addActionBtn),
      this.actionsRow(
        editing ? 'Guardar evento' : 'Añadir evento',
        () => {
          if (!this.eventDraft) return;
          const result = saveMapEvent(project, map.id, editing, this.eventDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.eventEditing = result.value.id;
          this.eventDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Evento «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.eventDraft) return;
              if (!window.confirm(`¿Eliminar el evento «${this.eventDraft?.name ?? editing}» del mapa?`)) return;
              const result = deleteMapEvent(project, map.id, editing, this.options.getKnownResources?.());
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Evento «${this.eventDraft?.name ?? editing}» eliminado.`)) {
                const nextMap = result.project.maps.find((entry) => entry.id === map.id);
                const first = nextMap?.events?.[0];
                this.eventEditing = first?.id ?? null;
                this.eventDraft = first ? structuredClone(first) : emptyMapEvent(result.project, map.id);
                this.render();
              }
            }
          : null,
      ),
    );

    this.contentEl.replaceChildren(
      el('div', { class: 'rd-layout' }, list, el('div', { class: 'ev-main' }, field('Mapa', mapSelect), form)),
    );
  }

  private actionFields(
    project: Project,
    mapId: string,
    action: EventAction,
    index: number,
    audioOptions: readonly { readonly value: string; readonly label: string }[],
    animationOptions: readonly { readonly value: string; readonly label: string }[],
  ): HTMLElement[] {
    const update = (next: EventAction): void => {
      if (!this.eventDraft) return;
      this.eventDraft = {
        ...this.eventDraft,
        actions: this.eventDraft.actions.map((entry, entryIndex) => (entryIndex === index ? next : entry)),
      };
    };
    const map = project.maps.find((entry) => entry.id === mapId) ?? project.maps[0];
    const maxX = (map?.width ?? 1) - 1;
    const maxY = (map?.height ?? 1) - 1;

    switch (action.kind) {
      case 'dialogue': {
        const speakerInput = textInput(action.speaker ?? '', { maxlength: '40', placeholder: 'Opcional' });
        speakerInput.addEventListener('input', () => {
          const value = speakerInput.value;
          // Conserva el objeto actual y actualiza solo el hablante.
          const current = this.currentAction(index);
          if (!current || current.kind !== 'dialogue') return;
          if (value.trim().length === 0) {
            const { speaker: _removed, ...rest } = current;
            update(rest);
          } else {
            update({ ...current, speaker: value });
          }
        });
        const textArea = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
        textArea.value = action.text;
        textArea.addEventListener('input', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'dialogue') return;
          update({ ...current, text: textArea.value });
        });
        return [el('div', { class: 'cr-two' }, field('Hablante', speakerInput), field('Texto', textArea))];
      }
      case 'give-item': {
        const itemSelect = selectInput(optionList(project.items), action.itemId, { 'aria-label': 'Objeto' });
        itemSelect.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'give-item') return;
          update({ ...current, itemId: itemSelect.value });
        });
        const qty = numberInput(action.quantity, { min: '1', max: '99', 'aria-label': 'Cantidad' });
        qty.addEventListener('input', () => {
          const value = readInteger(qty);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'give-item') return;
          update({ ...current, quantity: value });
        });
        return [el('div', { class: 'cr-two' }, field('Objeto', itemSelect), field('Cantidad', qty))];
      }
      case 'give-money': {
        const amount = numberInput(action.amount, { min: '1', 'aria-label': 'Dinero' });
        amount.addEventListener('input', () => {
          const value = readInteger(amount);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'give-money') return;
          update({ ...current, amount: value });
        });
        return [field('Cantidad de dinero', amount)];
      }
      case 'set-variable': {
        const nameInput = textInput(action.name, { maxlength: '32', placeholder: 'variable' });
        nameInput.addEventListener('input', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'set-variable') return;
          update({ ...current, name: nameInput.value });
        });
        const modeSelect = selectInput(
          [
            { value: 'set', label: 'Establecer (=)' },
            { value: 'add', label: 'Sumar (+)' },
          ],
          action.mode,
        );
        modeSelect.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'set-variable') return;
          update({ ...current, mode: modeSelect.value === 'add' ? 'add' : 'set' });
        });
        const valueInput = numberInput(action.value, { 'aria-label': 'Valor' });
        valueInput.addEventListener('input', () => {
          const value = readInteger(valueInput);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'set-variable') return;
          update({ ...current, value });
        });
        return [
          el('div', { class: 'rd-three' }, field('Variable', nameInput), field('Modo', modeSelect), field('Valor', valueInput)),
        ];
      }
      case 'start-battle': {
        const select = selectInput(optionList(project.battles), action.battleId, { 'aria-label': 'Combate' });
        select.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'start-battle') return;
          update({ ...current, battleId: select.value });
        });
        return [field('Combate', select)];
      }
      case 'play-sound': {
        const select = selectInput(audioOptions, action.resourceId, { 'aria-label': 'Sonido' });
        select.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'play-sound') return;
          update({ ...current, resourceId: select.value });
        });
        return [field('Recurso de audio', select)];
      }
      case 'play-animation': {
        const select = selectInput(animationOptions, action.animationKey, { 'aria-label': 'Animación' });
        select.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'play-animation') return;
          update({ ...current, animationKey: select.value });
        });
        const tileX = numberInput(action.tileX, { min: '0', max: String(maxX), 'aria-label': 'Tile X' });
        tileX.addEventListener('input', () => {
          const value = readInteger(tileX);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'play-animation') return;
          update({ ...current, tileX: value });
        });
        const tileY = numberInput(action.tileY, { min: '0', max: String(maxY), 'aria-label': 'Tile Y' });
        tileY.addEventListener('input', () => {
          const value = readInteger(tileY);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'play-animation') return;
          update({ ...current, tileY: value });
        });
        return [
          field('Animación', select),
          el('div', { class: 'cr-two' }, field('Tile X', tileX), field('Tile Y', tileY)),
        ];
      }
      case 'teleport': {
        const mapSelect = selectInput(
          project.maps.map((entry) => ({ value: entry.id, label: `${entry.name} (${entry.id})` })),
          action.mapId,
          { 'aria-label': 'Mapa de destino' },
        );
        mapSelect.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'teleport') return;
          update({ ...current, mapId: mapSelect.value });
        });
        const tileX = numberInput(action.tileX, { min: '0', 'aria-label': 'Tile X de destino' });
        tileX.addEventListener('input', () => {
          const value = readInteger(tileX);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'teleport') return;
          update({ ...current, tileX: value });
        });
        const tileY = numberInput(action.tileY, { min: '0', 'aria-label': 'Tile Y de destino' });
        tileY.addEventListener('input', () => {
          const value = readInteger(tileY);
          const current = this.currentAction(index);
          if (value === null || current?.kind !== 'teleport') return;
          update({ ...current, tileY: value });
        });
        const directionSelect = selectInput(
          DIRECTIONS.map((entry) => ({ value: entry.value, label: entry.label })),
          action.direction ?? '',
        );
        directionSelect.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'teleport') return;
          const value = directionSelect.value;
          if (value === '') {
            const { direction: _removed, ...rest } = current;
            update(rest);
          } else {
            update({ ...current, direction: value as Direction });
          }
        });
        return [
          field('Mapa de destino', mapSelect),
          el('div', { class: 'rd-three' }, field('Tile X', tileX), field('Tile Y', tileY), field('Dirección', directionSelect)),
        ];
      }
      case 'run-script': {
        const select = selectInput(optionList(project.scripts), action.scriptId, { 'aria-label': 'Script' });
        select.addEventListener('change', () => {
          const current = this.currentAction(index);
          if (current?.kind !== 'run-script') return;
          update({ ...current, scriptId: select.value });
        });
        return [field('Script', select)];
      }
    }
  }

  private currentAction(index: number): EventAction | null {
    return this.eventDraft?.actions[index] ?? null;
  }

  // -------------------------------------------------------------------------
  // Combates
  // -------------------------------------------------------------------------

  private renderBattles(project: Project): void {
    const draft = this.battleDraft ?? (project.battles[0] ? structuredClone(project.battles[0]) : emptyBattle(project));
    this.battleDraft = draft;
    const editing = this.battleEditing;
    const list = this.listPanel(
      project.battles.map((battle) => ({
        id: battle.id,
        name: battle.name,
        meta: `${battle.kind === 'double' ? 'doble' : 'individual'} · ${battle.enemies.length} rival(es)`,
      })),
      editing,
      (id) => {
        const found = project.battles.find((battle) => battle.id === id);
        if (!found) return;
        this.battleEditing = id;
        this.battleDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.battleEditing = null;
        this.battleDraft = emptyBattle(project);
        this.setStatus('Nuevo combate sin añadir: completa los datos y pulsa «Añadir combate».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-combate' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.battleDraft) this.battleDraft = { ...this.battleDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60', placeholder: 'Nombre del combate' });
    nameInput.addEventListener('input', () => {
      if (this.battleDraft) this.battleDraft = { ...this.battleDraft, name: nameInput.value };
    });
    const kindSelect = selectInput(
      [
        { value: 'single', label: 'Individual (1 activo por bando)' },
        { value: 'double', label: 'Doble (2 activos por bando)' },
      ],
      draft.kind,
    );
    kindSelect.addEventListener('change', () => {
      if (!this.battleDraft) return;
      const kind = kindSelect.value === 'double' ? 'double' : 'single';
      let enemies = [...this.battleDraft.enemies];
      if (kind === 'double' && enemies.length < 2) {
        const speciesId = project.creatures[0]?.id ?? 'brote';
        enemies.push({ speciesId, level: enemies[0]?.level ?? 5 });
      }
      this.battleDraft = { ...this.battleDraft, kind, enemies };
      this.render();
    });
    const rewardInput = numberInput(draft.rewardMoney, { min: '0', 'aria-label': 'Recompensa de dinero' });
    rewardInput.addEventListener('input', () => {
      const value = readInteger(rewardInput);
      if (value !== null && this.battleDraft) this.battleDraft = { ...this.battleDraft, rewardMoney: value };
    });

    const textArea = (
      key: 'intro' | 'victoryText' | 'defeatText',
      labelText: string,
    ): HTMLElement => {
      const area = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
      area.value = this.battleDraft?.[key] ?? draft[key];
      area.addEventListener('input', () => {
        if (this.battleDraft) this.battleDraft = { ...this.battleDraft, [key]: area.value };
      });
      return field(labelText, area);
    };

    const enemiesEl = el('div', { class: 'ev-rows' });
    draft.enemies.forEach((enemy: BattleEnemyDef, index: number) => {
      const speciesSelect = selectInput(optionList(project.creatures), enemy.speciesId, {
        'aria-label': `Criatura rival ${index + 1}`,
      });
      speciesSelect.addEventListener('change', () => {
        if (!this.battleDraft) return;
        this.battleDraft = {
          ...this.battleDraft,
          enemies: this.battleDraft.enemies.map((entry, entryIndex) =>
            entryIndex === index ? { ...entry, speciesId: speciesSelect.value } : entry,
          ),
        };
      });
      const levelInput = numberInput(enemy.level, { min: '1', max: '100', 'aria-label': `Nivel rival ${index + 1}` });
      levelInput.addEventListener('input', () => {
        const value = readInteger(levelInput);
        if (value === null || !this.battleDraft) return;
        this.battleDraft = {
          ...this.battleDraft,
          enemies: this.battleDraft.enemies.map((entry, entryIndex) =>
            entryIndex === index ? { ...entry, level: value } : entry,
          ),
        };
      });
      const removeBtn = el('button', {
        class: 'btn btn-small btn-danger',
        text: 'Quitar',
        attrs: { type: 'button', 'aria-label': `Quitar rival ${index + 1}` },
      });
      removeBtn.disabled = draft.enemies.length <= 1;
      removeBtn.addEventListener('click', () => {
        if (!this.battleDraft || this.battleDraft.enemies.length <= 1) return;
        this.battleDraft = {
          ...this.battleDraft,
          enemies: this.battleDraft.enemies.filter((_entry, entryIndex) => entryIndex !== index),
        };
        this.render();
      });
      enemiesEl.append(el('div', { class: 'ev-row' }, field('Criatura', speciesSelect), field('Nivel', levelInput), removeBtn));
    });
    const addEnemyBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir rival', attrs: { type: 'button' } });
    addEnemyBtn.disabled = draft.enemies.length >= 6;
    addEnemyBtn.addEventListener('click', () => {
      if (!this.battleDraft) return;
      const speciesId = project.creatures[0]?.id ?? 'brote';
      this.battleDraft = {
        ...this.battleDraft,
        enemies: [...this.battleDraft.enemies, { speciesId, level: this.battleDraft.enemies[0]?.level ?? 5 }],
      };
      this.render();
    });

    const form = this.formPanel(
      editing ? `Editar combate «${editing}»` : 'Nuevo combate',
      el('div', { class: 'cr-id-row' }, field('ID', idInput, 'Inmutable al editar.'), field('Nombre', nameInput)),
      el('div', { class: 'cr-two' }, field('Tipo', kindSelect), field('Recompensa (dinero)', rewardInput)),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Equipo rival (1–6; doble requiere 2 como mínimo)' }), enemiesEl, addEnemyBtn),
      textArea('intro', 'Mensaje de inicio'),
      textArea('victoryText', 'Mensaje de victoria'),
      textArea('defeatText', 'Mensaje de derrota'),
      this.actionsRow(
        editing ? 'Guardar combate' : 'Añadir combate',
        () => {
          if (!this.battleDraft) return;
          const result = saveBattle(project, editing, this.battleDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.battleEditing = result.value.id;
          this.battleDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Combate «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.battleDraft) return;
              if (!window.confirm(`¿Eliminar el combate «${this.battleDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteBattle(project, editing, this.options.getKnownResources?.());
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Combate «${this.battleDraft?.name ?? editing}» eliminado.`)) {
                const first = result.project.battles[0];
                this.battleEditing = first?.id ?? null;
                this.battleDraft = first ? structuredClone(first) : emptyBattle(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Scripts
  // -------------------------------------------------------------------------

  private renderScripts(project: Project): void {
    const draft = this.scriptDraft ?? (project.scripts[0] ? structuredClone(project.scripts[0]) : emptyScript(project));
    this.scriptDraft = draft;
    const editing = this.scriptEditing;
    const list = this.listPanel(
      project.scripts.map((script) => ({
        id: script.id,
        name: script.name,
        meta: `${script.code.split('\n').length} línea(s)`,
      })),
      editing,
      (id) => {
        const found = project.scripts.find((script) => script.id === id);
        if (!found) return;
        this.scriptEditing = id;
        this.scriptDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.scriptEditing = null;
        this.scriptDraft = emptyScript(project);
        this.setStatus('Nuevo script sin añadir: escribe el código y pulsa «Añadir script».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-script' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.scriptDraft) this.scriptDraft = { ...this.scriptDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60', placeholder: 'Nombre del script' });
    nameInput.addEventListener('input', () => {
      if (this.scriptDraft) this.scriptDraft = { ...this.scriptDraft, name: nameInput.value };
    });
    const codeArea = el('textarea', {
      class: 'lib-textarea ev-script-code',
      attrs: { rows: '10', spellcheck: 'false', placeholder: 'say "Hola."' },
    });
    codeArea.value = draft.code;
    codeArea.addEventListener('input', () => {
      if (this.scriptDraft) this.scriptDraft = { ...this.scriptDraft, code: codeArea.value };
    });

    const form = this.formPanel(
      editing ? `Editar script «${editing}»` : 'Nuevo script',
      el('div', { class: 'cr-id-row' }, field('ID', idInput, 'Inmutable al editar.'), field('Nombre', nameInput)),
      el('p', { class: 'ed-hint', text: SCRIPT_HELP }),
      field('Código del script', codeArea),
      this.actionsRow(
        editing ? 'Guardar script' : 'Añadir script',
        () => {
          if (!this.scriptDraft) return;
          const result = saveScript(project, editing, this.scriptDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.scriptEditing = result.value.id;
          this.scriptDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Script «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.scriptDraft) return;
              if (!window.confirm(`¿Eliminar el script «${this.scriptDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteScript(project, editing, this.options.getKnownResources?.());
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Script «${this.scriptDraft?.name ?? editing}» eliminado.`)) {
                const first = result.project.scripts[0];
                this.scriptEditing = first?.id ?? null;
                this.scriptDraft = first ? structuredClone(first) : emptyScript(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }
}
