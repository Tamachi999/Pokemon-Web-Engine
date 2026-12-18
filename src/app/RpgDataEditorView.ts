import type {
  AbilityDef,
  AbilityEffect,
  BattleStatus,
  EconomyConfig,
  ItemCategory,
  ItemDef,
  ItemEffect,
  MapEncounter,
  MoveCategory,
  MoveDef,
  MoveStatusEffect,
  Project,
  QuestDef,
  QuestObjective,
  ShopDef,
  TypeDef,
} from '../projects/model';
import type { LibraryItem } from '../library/model';
import type { KnownProjectResource } from '../projects/validate';
import {
  deleteItem,
  deleteMove,
  deleteQuest,
  deleteShop,
  deleteType,
  emptyItem,
  emptyMove,
  emptyQuest,
  emptyShop,
  emptyType,
  saveEconomy,
  saveItem,
  saveMapEncounters,
  saveMove,
  saveQuest,
  saveShop,
  saveType,
} from '../editor/rpgOps';
import { deleteAbility, emptyAbility, saveAbility } from '../editor/eventOps';

export interface RpgDataApplyResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface RpgDataEditorOptions {
  readonly getProject: () => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  readonly getKnownResources?: () => readonly KnownProjectResource[];
  readonly applyProject: (project: Project, message: string) => RpgDataApplyResult;
  readonly onLog?: (message: string, tone: 'info' | 'ok' | 'error') => void;
  readonly onStateChange?: () => void;
}

export interface RpgDataEditorContext {
  readonly section: string;
  readonly summary: string;
}

type Section = 'types' | 'abilities' | 'moves' | 'items' | 'shops' | 'quests' | 'economy' | 'encounters';
type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

const SECTIONS: readonly { readonly id: Section; readonly label: string }[] = [
  { id: 'types', label: 'Tipos' },
  { id: 'abilities', label: 'Habilidades' },
  { id: 'moves', label: 'Movimientos' },
  { id: 'items', label: 'Objetos' },
  { id: 'shops', label: 'Tiendas' },
  { id: 'quests', label: 'Misiones' },
  { id: 'economy', label: 'Economía' },
  { id: 'encounters', label: 'Encuentros' },
];

const ITEM_CATEGORIES: readonly { readonly value: ItemCategory; readonly label: string }[] = [
  { value: 'capture', label: 'Captura (esfera)' },
  { value: 'healing', label: 'Curación' },
  { value: 'evolution', label: 'Evolución' },
  { value: 'none', label: 'Sin efecto' },
];

const MOVE_CATEGORY_LABELS: readonly { readonly value: MoveCategory; readonly label: string }[] = [
  { value: 'physical', label: 'Físico' },
  { value: 'special', label: 'Especial' },
  { value: 'status', label: 'Estado' },
];

const STATUS_LABELS: readonly { readonly value: BattleStatus; readonly label: string }[] = [
  { value: 'burn', label: 'Quemadura' },
  { value: 'poison', label: 'Veneno' },
  { value: 'paralysis', label: 'Parálisis' },
  { value: 'sleep', label: 'Sueño' },
];

const ABILITY_KINDS: readonly { readonly value: AbilityEffect['kind']; readonly label: string }[] = [
  { value: 'type-boost', label: 'Potenciar un tipo de movimiento' },
  { value: 'status-immunity', label: 'Inmunidad a un estado' },
  { value: 'pinch-boost', label: 'Potenciar ataque con PS bajos' },
];

const OBJECTIVE_KINDS: readonly { readonly value: QuestObjective['kind']; readonly label: string }[] = [
  { value: 'capture', label: 'Capturar criatura' },
  { value: 'visit-map', label: 'Visitar mapa' },
  { value: 'talk', label: 'Hablar con NPC' },
  { value: 'item', label: 'Conseguir objeto' },
];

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

export class RpgDataEditorView {
  private project: Project | null = null;
  private section: Section = 'types';

  private typeDraft: TypeDef | null = null;
  private typeEditing: string | null = null;
  private abilityDraft: AbilityDef | null = null;
  private abilityEditing: string | null = null;
  private moveDraft: MoveDef | null = null;
  private moveEditing: string | null = null;
  private itemDraft: ItemDef | null = null;
  private itemEditing: string | null = null;
  private shopDraft: ShopDef | null = null;
  private shopEditing: string | null = null;
  private questDraft: QuestDef | null = null;
  private questEditing: string | null = null;
  private economyDraft: EconomyConfig | null = null;
  private encounterMapId: string | null = null;
  private encounterDraft: MapEncounter[] = [];

  private tabsEl!: HTMLDivElement;
  private statusEl!: HTMLParagraphElement;
  private contentEl!: HTMLDivElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: RpgDataEditorOptions,
  ) {}

  init(): void {
    this.root.replaceChildren();
    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'rpg-data-status', hidden: '' },
    });
    this.tabsEl = el('div', { class: 'rd-tabs', attrs: { role: 'tablist', 'aria-label': 'Datos RPG' } });
    this.contentEl = el('div', { class: 'rd-content' });
    this.root.append(
      el(
        'div',
        { class: 'ed-head' },
        el('span', { class: 'ed-label', text: 'Datos RPG del proyecto' }),
        el('p', {
          class: 'ed-hint',
          text: 'Tipos, movimientos, objetos, tiendas, misiones, economía y encuentros se guardan en el borrador del proyecto (pestaña Mapa → Guardar o Probar mapa) y entran en el historial de Deshacer.',
        }),
      ),
      this.tabsEl,
      this.statusEl,
      this.contentEl,
    );
    this.syncFromProject(true);
    this.render();
  }

  onShow(): void {
    this.syncFromProject();
    this.render();
  }

  onHide(): void {}

  getContext(): RpgDataEditorContext | null {
    const project = this.project;
    if (!project) return null;
    const label = SECTIONS.find((entry) => entry.id === this.section)?.label ?? this.section;
    const summary =
      this.section === 'types'
        ? `${project.creatureTypes.length} tipos`
        : this.section === 'abilities'
          ? `${project.abilities.length} habilidades`
          : this.section === 'moves'
          ? `${project.moves.length} movimientos`
          : this.section === 'items'
            ? `${project.items.length} objetos`
            : this.section === 'shops'
              ? `${project.shops.length} tiendas`
              : this.section === 'quests'
                ? `${project.quests.length} misiones`
                : this.section === 'economy'
                  ? `${project.economy.startingMoney} ${project.economy.currencyName}`
                  : `${this.encounterDraft.length} encuentros en ${this.encounterMapId ?? '—'}`;
    return { section: label, summary };
  }

  /** Recarga los borradores cuando el proyecto cambia fuera de esta vista. */
  syncFromProject(force = false): void {
    const project = this.options.getProject();
    if (!force && project === this.project) return;
    this.project = project;
    this.resetDrafts(project);
    if (this.contentEl) this.render();
  }

  private resetDrafts(project: Project): void {
    this.typeEditing = project.creatureTypes[0]?.id ?? null;
    this.typeDraft = this.typeEditing
      ? structuredClone(project.creatureTypes[0]!)
      : emptyType(project);

    this.abilityEditing = project.abilities[0]?.id ?? null;
    this.abilityDraft = this.abilityEditing
      ? structuredClone(project.abilities[0]!)
      : emptyAbility(project);

    this.moveEditing = project.moves[0]?.id ?? null;
    this.moveDraft = this.moveEditing ? structuredClone(project.moves[0]!) : emptyMove(project);

    this.itemEditing = project.items[0]?.id ?? null;
    this.itemDraft = this.itemEditing ? structuredClone(project.items[0]!) : emptyItem(project);

    this.shopEditing = project.shops[0]?.id ?? null;
    this.shopDraft = this.shopEditing ? structuredClone(project.shops[0]!) : emptyShop(project);

    this.questEditing = project.quests[0]?.id ?? null;
    this.questDraft = this.questEditing ? structuredClone(project.quests[0]!) : emptyQuest(project);

    this.economyDraft = structuredClone(project.economy);

    if (!this.encounterMapId || !project.maps.some((map) => map.id === this.encounterMapId)) {
      this.encounterMapId = project.maps[0]?.id ?? null;
    }
    const map = project.maps.find((entry) => entry.id === this.encounterMapId);
    this.encounterDraft = map?.encounters ? structuredClone(map.encounters).map((entry) => ({ ...entry })) : [];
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
          attrs: { type: 'button', role: 'tab', 'aria-selected': String(active), 'data-rd-section': entry.id },
        });
        button.addEventListener('click', () => this.selectSection(entry.id));
        return button;
      }),
    );
    if (this.section === 'types') this.renderTypes(project);
    else if (this.section === 'abilities') this.renderAbilities(project);
    else if (this.section === 'moves') this.renderMoves(project);
    else if (this.section === 'items') this.renderItems(project);
    else if (this.section === 'shops') this.renderShops(project);
    else if (this.section === 'quests') this.renderQuests(project);
    else if (this.section === 'economy') this.renderEconomy(project);
    else this.renderEncounters(project);
    this.emitState();
  }

  private selectSection(section: Section): void {
    if (section === this.section) return;
    this.section = section;
    this.setStatus('', null);
    this.render();
  }

  /** Aplica un proyecto candidato de una operacion pura; devuelve true si se aplico. */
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

  private actionsRow(
    saveLabel: string,
    onSave: () => void,
    onDelete: (() => void) | null,
  ): HTMLElement {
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
  // Tipos
  // -------------------------------------------------------------------------

  private renderTypes(project: Project): void {
    const draft = this.typeDraft ?? (this.typeDraft = project.creatureTypes[0] ? structuredClone(project.creatureTypes[0]) : emptyType(project));
    const editing = this.typeEditing;
    const list = this.listPanel(
      project.creatureTypes.map((type) => ({ id: type.id, name: type.name, meta: `${type.strongAgainst.length} fuertes · ${type.weakAgainst.length} débiles` })),
      editing,
      (id) => {
        const found = project.creatureTypes.find((type) => type.id === id);
        if (!found) return;
        this.typeEditing = id;
        this.typeDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.typeEditing = null;
        this.typeDraft = emptyType(project);
        this.setStatus('Nuevo tipo sin añadir: completa los datos y pulsa «Añadir tipo».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-tipo' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.typeDraft) this.typeDraft = { ...this.typeDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60', placeholder: 'Nombre del tipo' });
    nameInput.addEventListener('input', () => {
      if (this.typeDraft) this.typeDraft = { ...this.typeDraft, name: nameInput.value };
    });

    const makeChecks = (key: 'strongAgainst' | 'weakAgainst', label: string): HTMLElement => {
      const wrap = el('div', { class: 'rd-checks', attrs: { role: 'group', 'aria-label': label } });
      const others = project.creatureTypes.filter((type) => type.id !== draft.id);
      if (others.length === 0) wrap.append(el('span', { class: 'ed-hint', text: 'No hay otros tipos.' }));
      for (const type of others) {
        const checkbox = el('input', { attrs: { type: 'checkbox' } });
        checkbox.checked = draft[key].includes(type.id);
        checkbox.addEventListener('change', () => {
          if (!this.typeDraft) return;
          const current = this.typeDraft[key];
          const next = checkbox.checked ? [...current, type.id] : current.filter((id) => id !== type.id);
          this.typeDraft = { ...this.typeDraft, [key]: next };
        });
        wrap.append(el('label', { class: 'an-check' }, checkbox, el('span', { text: type.name })));
      }
      return field(label, wrap);
    };

    const form = this.formPanel(
      editing ? `Editar tipo «${editing}»` : 'Nuevo tipo',
      el('div', { class: 'cr-id-row' }, field('ID', idInput, 'Inmutable al editar.'), field('Nombre', nameInput)),
      makeChecks('strongAgainst', 'Fuerte contra (×2)'),
      makeChecks('weakAgainst', 'Débil contra (×0.5)'),
      this.actionsRow(
        editing ? 'Guardar tipo' : 'Añadir tipo',
        () => {
          if (!this.typeDraft) return;
          const result = saveType(project, editing, this.typeDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.typeEditing = result.value.id;
          this.typeDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Tipo «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.typeDraft) return;
              if (!window.confirm(`¿Eliminar el tipo «${this.typeDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteType(project, editing);
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Tipo «${this.typeDraft?.name ?? editing}» eliminado.`)) {
                const first = result.project.creatureTypes[0];
                this.typeEditing = first?.id ?? null;
                this.typeDraft = first ? structuredClone(first) : emptyType(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Movimientos
  // -------------------------------------------------------------------------

  private renderAbilities(project: Project): void {
    const draft = this.abilityDraft ?? (this.abilityDraft = project.abilities[0] ? structuredClone(project.abilities[0]) : emptyAbility(project));
    const editing = this.abilityEditing;
    const list = this.listPanel(
      project.abilities.map((ability) => ({ id: ability.id, name: ability.name, meta: ability.effect.kind })),
      editing,
      (id) => {
        const found = project.abilities.find((ability) => ability.id === id);
        if (!found) return;
        this.abilityEditing = id;
        this.abilityDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.abilityEditing = null;
        this.abilityDraft = emptyAbility(project);
        this.setStatus('Nueva habilidad sin añadir: completa los datos y pulsa «Añadir habilidad».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-habilidad' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.abilityDraft) this.abilityDraft = { ...this.abilityDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60' });
    nameInput.addEventListener('input', () => {
      if (this.abilityDraft) this.abilityDraft = { ...this.abilityDraft, name: nameInput.value };
    });
    const descInput = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
    descInput.value = draft.description;
    descInput.addEventListener('input', () => {
      if (this.abilityDraft) this.abilityDraft = { ...this.abilityDraft, description: descInput.value };
    });
    const kindSelect = selectInput(ABILITY_KINDS, draft.effect.kind);
    kindSelect.addEventListener('change', () => {
      if (!this.abilityDraft) return;
      const kind = kindSelect.value as AbilityEffect['kind'];
      let effect: AbilityEffect;
      if (kind === 'type-boost') {
        const typeId = project.creatureTypes[0]?.id ?? 'normal';
        effect = { kind: 'type-boost', typeId, percent: 150 };
      } else if (kind === 'status-immunity') {
        effect = { kind: 'status-immunity', status: 'poison' };
      } else {
        effect = { kind: 'pinch-boost', stat: 'attack', percent: 150 };
      }
      this.abilityDraft = { ...this.abilityDraft, effect };
      this.render();
    });
    const effectFields: Child[] = [];
    if (draft.effect.kind === 'type-boost') {
      const typeSelect = selectInput(
        project.creatureTypes.map((type) => ({ value: type.id, label: type.name })),
        draft.effect.typeId,
      );
      if (project.creatureTypes.length === 0) {
        typeSelect.prepend(el('option', { text: 'Sin tipos', attrs: { value: draft.effect.typeId } }));
      }
      typeSelect.addEventListener('change', () => {
        if (this.abilityDraft && this.abilityDraft.effect.kind === 'type-boost') {
          this.abilityDraft = { ...this.abilityDraft, effect: { ...this.abilityDraft.effect, typeId: typeSelect.value } };
        }
      });
      const percentInput = numberInput(draft.effect.percent, { min: '110', max: '200', 'aria-label': 'Porcentaje' });
      percentInput.addEventListener('input', () => {
        const value = readInteger(percentInput);
        if (value !== null && this.abilityDraft && this.abilityDraft.effect.kind === 'type-boost') {
          this.abilityDraft = { ...this.abilityDraft, effect: { ...this.abilityDraft.effect, percent: value } };
        }
      });
      effectFields.push(
        el('div', { class: 'rd-three' }, field('Tipo potenciado', typeSelect), field('Potencia (%)', percentInput)),
      );
    } else if (draft.effect.kind === 'status-immunity') {
      const statusSelect = selectInput(STATUS_LABELS, draft.effect.status);
      statusSelect.addEventListener('change', () => {
        if (this.abilityDraft && this.abilityDraft.effect.kind === 'status-immunity') {
          this.abilityDraft = {
            ...this.abilityDraft,
            effect: { kind: 'status-immunity', status: statusSelect.value as BattleStatus },
          };
        }
      });
      effectFields.push(field('Estado que impide', statusSelect));
    } else {
      const statSelect = selectInput(
        [
          { value: 'attack', label: 'Ataque físico' },
          { value: 'specialAttack', label: 'Ataque especial' },
        ],
        draft.effect.stat,
      );
      statSelect.addEventListener('change', () => {
        if (this.abilityDraft && this.abilityDraft.effect.kind === 'pinch-boost') {
          this.abilityDraft = {
            ...this.abilityDraft,
            effect: { ...this.abilityDraft.effect, stat: statSelect.value === 'specialAttack' ? 'specialAttack' : 'attack' },
          };
        }
      });
      const percentInput = numberInput(draft.effect.percent, { min: '110', max: '200', 'aria-label': 'Porcentaje' });
      percentInput.addEventListener('input', () => {
        const value = readInteger(percentInput);
        if (value !== null && this.abilityDraft && this.abilityDraft.effect.kind === 'pinch-boost') {
          this.abilityDraft = { ...this.abilityDraft, effect: { ...this.abilityDraft.effect, percent: value } };
        }
      });
      effectFields.push(
        el('div', { class: 'rd-three' }, field('Estadística', statSelect), field('Potencia (%)', percentInput)),
      );
    }

    const form = this.formPanel(
      editing ? `Editar habilidad «${editing}»` : 'Nueva habilidad',
      el('div', { class: 'cr-id-row' }, field('ID', idInput), field('Nombre', nameInput)),
      field('Descripción', descInput),
      field('Efecto', kindSelect),
      ...effectFields,
      this.actionsRow(
        editing ? 'Guardar habilidad' : 'Añadir habilidad',
        () => {
          if (!this.abilityDraft) return;
          const result = saveAbility(project, editing, this.abilityDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.abilityEditing = result.value.id;
          this.abilityDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Habilidad «${result.value.name}» guardada en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.abilityDraft) return;
              if (!window.confirm(`¿Eliminar la habilidad «${this.abilityDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteAbility(project, editing, this.options.getKnownResources?.());
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Habilidad «${this.abilityDraft?.name ?? editing}» eliminada.`)) {
                const first = result.project.abilities[0];
                this.abilityEditing = first?.id ?? null;
                this.abilityDraft = first ? structuredClone(first) : emptyAbility(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  private renderMoves(project: Project): void {
    const draft = this.moveDraft ?? (this.moveDraft = project.moves[0] ? structuredClone(project.moves[0]) : emptyMove(project));
    const editing = this.moveEditing;
    const list = this.listPanel(
      project.moves.map((move) => ({ id: move.id, name: move.name, meta: `${move.power} pot. · ${move.pp} PP` })),
      editing,
      (id) => {
        const found = project.moves.find((move) => move.id === id);
        if (!found) return;
        this.moveEditing = id;
        this.moveDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.moveEditing = null;
        this.moveDraft = emptyMove(project);
        this.setStatus('Nuevo movimiento sin añadir: completa los datos y pulsa «Añadir movimiento».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-movimiento' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.moveDraft) this.moveDraft = { ...this.moveDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60' });
    nameInput.addEventListener('input', () => {
      if (this.moveDraft) this.moveDraft = { ...this.moveDraft, name: nameInput.value };
    });
    const typeSelect = selectInput(
      project.creatureTypes.map((type) => ({ value: type.id, label: type.name })),
      draft.typeId,
    );
    if (project.creatureTypes.length === 0) typeSelect.prepend(el('option', { text: 'Sin tipos', attrs: { value: draft.typeId } }));
    typeSelect.addEventListener('change', () => {
      if (this.moveDraft) this.moveDraft = { ...this.moveDraft, typeId: typeSelect.value };
    });
    const powerInput = numberInput(draft.power, { min: '0', max: '250', 'aria-label': 'Potencia' });
    powerInput.addEventListener('input', () => {
      const value = readInteger(powerInput);
      if (value !== null && this.moveDraft) this.moveDraft = { ...this.moveDraft, power: value };
    });
    const accuracyInput = numberInput(draft.accuracy, { min: '1', max: '100', 'aria-label': 'Precisión' });
    accuracyInput.addEventListener('input', () => {
      const value = readInteger(accuracyInput);
      if (value !== null && this.moveDraft) this.moveDraft = { ...this.moveDraft, accuracy: value };
    });
    const ppInput = numberInput(draft.pp, { min: '1', max: '64', 'aria-label': 'PP' });
    ppInput.addEventListener('input', () => {
      const value = readInteger(ppInput);
      if (value !== null && this.moveDraft) this.moveDraft = { ...this.moveDraft, pp: value };
    });
    const descInput = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
    descInput.value = draft.description;
    descInput.addEventListener('input', () => {
      if (this.moveDraft) this.moveDraft = { ...this.moveDraft, description: descInput.value };
    });
    const effectiveCategory: MoveCategory = draft.category ?? (draft.power === 0 ? 'status' : 'physical');
    const categorySelect = selectInput(MOVE_CATEGORY_LABELS, effectiveCategory);
    categorySelect.addEventListener('change', () => {
      if (!this.moveDraft) return;
      const category = categorySelect.value as MoveCategory;
      const nextStatus =
        category === 'status' && !this.moveDraft.status
          ? { status: 'paralysis' as BattleStatus, chance: 100, target: 'target' as const }
          : this.moveDraft.status;
      this.moveDraft = {
        ...this.moveDraft,
        category,
        ...(nextStatus ? { status: nextStatus } : {}),
      };
      this.render();
    });
    const statusValue = draft.status?.status ?? '';
    const statusSelect = selectInput(
      [{ value: '', label: 'Sin efecto de estado' }, ...STATUS_LABELS],
      statusValue,
    );
    statusSelect.addEventListener('change', () => {
      if (!this.moveDraft) return;
      if (statusSelect.value === '') {
        const { status: _removed, ...rest } = this.moveDraft;
        this.moveDraft = rest;
        this.render();
        return;
      }
      const statusEffect: MoveStatusEffect = {
        status: statusSelect.value as BattleStatus,
        chance: this.moveDraft.status?.chance ?? 100,
        target: this.moveDraft.status?.target ?? 'target',
      };
      this.moveDraft = { ...this.moveDraft, status: statusEffect };
      this.render();
    });
    const statusChanceInput = numberInput(draft.status?.chance ?? 100, { min: '1', max: '100', 'aria-label': 'Probabilidad del estado' });
    statusChanceInput.disabled = !draft.status;
    statusChanceInput.addEventListener('input', () => {
      const value = readInteger(statusChanceInput);
      if (value !== null && this.moveDraft?.status) {
        this.moveDraft = { ...this.moveDraft, status: { ...this.moveDraft.status, chance: value } };
      }
    });
    const statusTargetSelect = selectInput(
      [
        { value: 'target', label: 'Al objetivo' },
        { value: 'self', label: 'A sí mismo' },
      ],
      draft.status?.target ?? 'target',
    );
    statusTargetSelect.disabled = !draft.status;
    statusTargetSelect.addEventListener('change', () => {
      if (this.moveDraft?.status) {
        this.moveDraft = {
          ...this.moveDraft,
          status: { ...this.moveDraft.status, target: statusTargetSelect.value === 'self' ? 'self' : 'target' },
        };
      }
    });

    const form = this.formPanel(
      editing ? `Editar movimiento «${editing}»` : 'Nuevo movimiento',
      el('div', { class: 'cr-id-row' }, field('ID', idInput), field('Nombre', nameInput)),
      el('div', { class: 'rd-three' }, field('Tipo', typeSelect), field('Categoría', categorySelect)),
      el('div', { class: 'rd-three' }, field('Potencia (0–250)', powerInput), field('Precisión (1–100)', accuracyInput), field('PP (1–64)', ppInput)),
      el('div', { class: 'rd-three' }, field('Efecto de estado', statusSelect), field('Probabilidad (1–100)', statusChanceInput), field('Objetivo', statusTargetSelect)),
      field('Descripción', descInput),
      this.actionsRow(
        editing ? 'Guardar movimiento' : 'Añadir movimiento',
        () => {
          if (!this.moveDraft) return;
          const result = saveMove(project, editing, this.moveDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.moveEditing = result.value.id;
          this.moveDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Movimiento «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.moveDraft) return;
              if (!window.confirm(`¿Eliminar el movimiento «${this.moveDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteMove(project, editing);
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Movimiento «${this.moveDraft?.name ?? editing}» eliminado.`)) {
                const first = result.project.moves[0];
                this.moveEditing = first?.id ?? null;
                this.moveDraft = first ? structuredClone(first) : emptyMove(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Objetos
  // -------------------------------------------------------------------------

  private renderItems(project: Project): void {
    const draft = this.itemDraft ?? (this.itemDraft = project.items[0] ? structuredClone(project.items[0]) : emptyItem(project));
    const editing = this.itemEditing;
    const list = this.listPanel(
      project.items.map((item) => ({ id: item.id, name: item.name, meta: `${item.category} · ${item.price}` })),
      editing,
      (id) => {
        const found = project.items.find((item) => item.id === id);
        if (!found) return;
        this.itemEditing = id;
        this.itemDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.itemEditing = null;
        this.itemDraft = emptyItem(project);
        this.setStatus('Nuevo objeto sin añadir: completa los datos y pulsa «Añadir objeto».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-objeto' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.itemDraft) this.itemDraft = { ...this.itemDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60' });
    nameInput.addEventListener('input', () => {
      if (this.itemDraft) this.itemDraft = { ...this.itemDraft, name: nameInput.value };
    });
    const descInput = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
    descInput.value = draft.description;
    descInput.addEventListener('input', () => {
      if (this.itemDraft) this.itemDraft = { ...this.itemDraft, description: descInput.value };
    });
    const categorySelect = selectInput(ITEM_CATEGORIES, draft.category);
    const effectValue = draft.effect.kind === 'capture' ? draft.effect.bonus : draft.effect.kind === 'heal' ? draft.effect.amount : draft.category === 'capture' ? 1 : 20;
    const effectInput = numberInput(effectValue, { min: '1', 'aria-label': 'Valor del efecto' });
    const effectHint = el('span', { class: 'lib-field-hint' });
    const syncEffectHint = (): void => {
      const category = this.itemDraft?.category ?? 'none';
      effectInput.disabled = category !== 'capture' && category !== 'healing';
      effectInput.max = category === 'capture' ? '8' : '9999';
      effectHint.textContent =
        category === 'capture'
          ? 'Bonus de captura (1–8): multiplica la probabilidad.'
          : category === 'healing'
            ? 'PS que restaura (1–9999).'
            : 'Sin valor numérico para esta categoría.';
    };
    categorySelect.addEventListener('change', () => {
      if (!this.itemDraft) return;
      const category = categorySelect.value as ItemCategory;
      const effect: ItemEffect =
        category === 'capture'
          ? { kind: 'capture', bonus: 1 }
          : category === 'healing'
            ? { kind: 'heal', amount: 20 }
            : category === 'evolution'
              ? { kind: 'evolve' }
              : { kind: 'none' };
      this.itemDraft = { ...this.itemDraft, category, effect };
      effectInput.disabled = category !== 'capture' && category !== 'healing';
      effectInput.value = category === 'capture' ? '1' : category === 'healing' ? '20' : effectInput.value;
      syncEffectHint();
    });
    syncEffectHint();
    const priceInput = numberInput(draft.price, { min: '0', max: '9999999', 'aria-label': 'Precio' });
    priceInput.addEventListener('input', () => {
      const value = readInteger(priceInput);
      if (value !== null && this.itemDraft) this.itemDraft = { ...this.itemDraft, price: value };
    });
    const sprites = this.options.getLibraryItems().filter((item) => item.category === 'spritesheet' && item.format === 'png');
    const spriteSelect = selectInput(
      [{ value: '', label: '— Sin sprite —' }, ...sprites.map((item) => ({ value: item.id, label: `${item.name} (${item.id})` }))],
      draft.spriteResourceId ?? '',
    );
    spriteSelect.addEventListener('change', () => {
      if (!this.itemDraft) return;
      const value = spriteSelect.value;
      if (value.length === 0) {
        const { spriteResourceId: _removed, ...rest } = this.itemDraft;
        this.itemDraft = rest;
      } else {
        this.itemDraft = { ...this.itemDraft, spriteResourceId: value };
      }
    });

    const form = this.formPanel(
      editing ? `Editar objeto «${editing}»` : 'Nuevo objeto',
      el('div', { class: 'cr-id-row' }, field('ID', idInput), field('Nombre', nameInput)),
      field('Descripción', descInput),
      el('div', { class: 'rd-three' }, field('Categoría', categorySelect), field('Efecto', effectInput, effectHint.textContent), field('Precio', priceInput)),
      field('Sprite (opcional)', spriteSelect),
      this.actionsRow(
        editing ? 'Guardar objeto' : 'Añadir objeto',
        () => {
          if (!this.itemDraft) return;
          const effectNumber = readInteger(effectInput);
          const category = this.itemDraft.category;
          let effect: ItemEffect;
          if (category === 'capture') {
            if (effectNumber === null) {
              this.setStatus('El bonus de captura debe ser un número entero.', 'error');
              return;
            }
            effect = { kind: 'capture', bonus: effectNumber };
          } else if (category === 'healing') {
            if (effectNumber === null) {
              this.setStatus('La curación debe ser un número entero.', 'error');
              return;
            }
            effect = { kind: 'heal', amount: effectNumber };
          } else if (category === 'evolution') {
            effect = { kind: 'evolve' };
          } else {
            effect = { kind: 'none' };
          }
          const result = saveItem(project, editing, { ...this.itemDraft, effect }, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.itemEditing = result.value.id;
          this.itemDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Objeto «${result.value.name}» guardado en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.itemDraft) return;
              if (!window.confirm(`¿Eliminar el objeto «${this.itemDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteItem(project, editing);
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Objeto «${this.itemDraft?.name ?? editing}» eliminado.`)) {
                const first = result.project.items[0];
                this.itemEditing = first?.id ?? null;
                this.itemDraft = first ? structuredClone(first) : emptyItem(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Tiendas
  // -------------------------------------------------------------------------

  private renderShops(project: Project): void {
    const draft = this.shopDraft ?? (this.shopDraft = project.shops[0] ? structuredClone(project.shops[0]) : emptyShop(project));
    const editing = this.shopEditing;
    const list = this.listPanel(
      project.shops.map((shop) => ({ id: shop.id, name: shop.name, meta: `${shop.itemIds.length} objetos` })),
      editing,
      (id) => {
        const found = project.shops.find((shop) => shop.id === id);
        if (!found) return;
        this.shopEditing = id;
        this.shopDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.shopEditing = null;
        this.shopDraft = emptyShop(project);
        this.setStatus('Nueva tienda sin añadir: completa los datos y pulsa «Añadir tienda».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-tienda' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.shopDraft) this.shopDraft = { ...this.shopDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60' });
    nameInput.addEventListener('input', () => {
      if (this.shopDraft) this.shopDraft = { ...this.shopDraft, name: nameInput.value };
    });
    const checks = el('div', { class: 'rd-checks', attrs: { role: 'group', 'aria-label': 'Objetos de la tienda' } });
    if (project.items.length === 0) checks.append(el('span', { class: 'ed-hint', text: 'No hay objetos en el proyecto.' }));
    for (const item of project.items) {
      const checkbox = el('input', { attrs: { type: 'checkbox' } });
      checkbox.checked = draft.itemIds.includes(item.id);
      checkbox.addEventListener('change', () => {
        if (!this.shopDraft) return;
        const current = this.shopDraft.itemIds;
        const next = checkbox.checked ? [...current, item.id] : current.filter((id) => id !== item.id);
        this.shopDraft = { ...this.shopDraft, itemIds: next };
      });
      checks.append(el('label', { class: 'an-check' }, checkbox, el('span', { text: `${item.name} (${item.price})` })));
    }

    const form = this.formPanel(
      editing ? `Editar tienda «${editing}»` : 'Nueva tienda',
      el('div', { class: 'cr-id-row' }, field('ID', idInput), field('Nombre', nameInput)),
      field('Objetos en venta', checks, 'Marca al menos un objeto. Los NPCs pueden abrir esta tienda con su campo «Tienda».'),
      this.actionsRow(
        editing ? 'Guardar tienda' : 'Añadir tienda',
        () => {
          if (!this.shopDraft) return;
          const result = saveShop(project, editing, this.shopDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.shopEditing = result.value.id;
          this.shopDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Tienda «${result.value.name}» guardada en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.shopDraft) return;
              if (!window.confirm(`¿Eliminar la tienda «${this.shopDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteShop(project, editing);
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Tienda «${this.shopDraft?.name ?? editing}» eliminada.`)) {
                const first = result.project.shops[0];
                this.shopEditing = first?.id ?? null;
                this.shopDraft = first ? structuredClone(first) : emptyShop(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Misiones
  // -------------------------------------------------------------------------

  private renderQuests(project: Project): void {
    const draft = this.questDraft ?? (this.questDraft = project.quests[0] ? structuredClone(project.quests[0]) : emptyQuest(project));
    const editing = this.questEditing;
    const list = this.listPanel(
      project.quests.map((quest) => ({ id: quest.id, name: quest.name, meta: `${quest.objectives.length} objetivos` })),
      editing,
      (id) => {
        const found = project.quests.find((quest) => quest.id === id);
        if (!found) return;
        this.questEditing = id;
        this.questDraft = structuredClone(found);
        this.setStatus('', null);
        this.render();
      },
      () => {
        this.questEditing = null;
        this.questDraft = emptyQuest(project);
        this.setStatus('Nueva misión sin añadir: completa los datos y pulsa «Añadir misión».', null);
        this.render();
      },
    );

    const idInput = textInput(draft.id, { maxlength: '40', placeholder: 'id-mision' });
    idInput.disabled = editing !== null;
    idInput.addEventListener('input', () => {
      if (this.questDraft) this.questDraft = { ...this.questDraft, id: idInput.value };
    });
    const nameInput = textInput(draft.name, { maxlength: '60' });
    nameInput.addEventListener('input', () => {
      if (this.questDraft) this.questDraft = { ...this.questDraft, name: nameInput.value };
    });
    const descInput = el('textarea', { class: 'lib-textarea', attrs: { rows: '2', maxlength: '300' } });
    descInput.value = draft.description;
    descInput.addEventListener('input', () => {
      if (this.questDraft) this.questDraft = { ...this.questDraft, description: descInput.value };
    });

    const mapOptions = project.maps.map((map) => ({ value: map.id, label: map.name }));
    const speciesOptions = project.creatures.map((creature) => ({ value: creature.id, label: creature.name }));
    const itemOptions = project.items.map((item) => ({ value: item.id, label: item.name }));

    const objectivesEl = el('div', { class: 'cr-rows' });
    draft.objectives.forEach((objective, index) => {
      const objIdInput = textInput(objective.id, { maxlength: '40', 'aria-label': `ID del objetivo ${index + 1}` });
      objIdInput.addEventListener('input', () => {
        if (this.questDraft?.objectives[index]) {
          const next = [...this.questDraft.objectives];
          next[index] = { ...next[index]!, id: objIdInput.value };
          this.questDraft = { ...this.questDraft, objectives: next };
        }
      });
      const kindSelect = selectInput(OBJECTIVE_KINDS, objective.kind, { 'aria-label': `Tipo del objetivo ${index + 1}` });
      kindSelect.addEventListener('change', () => {
        if (!this.questDraft) return;
        const kind = kindSelect.value as QuestObjective['kind'];
        const next = [...this.questDraft.objectives];
        const id = next[index]?.id ?? `objetivo-${index + 1}`;
        if (kind === 'capture') next[index] = { id, kind, speciesId: speciesOptions[0]?.value ?? '', count: 1 };
        else if (kind === 'visit-map') next[index] = { id, kind, mapId: mapOptions[0]?.value ?? '' };
        else if (kind === 'talk') next[index] = { id, kind, mapId: mapOptions[0]?.value ?? '', npcId: '', count: 1 };
        else next[index] = { id, kind, itemId: itemOptions[0]?.value ?? '', count: 1 };
        this.questDraft = { ...this.questDraft, objectives: next };
        this.render();
      });
      const parts: Child[] = [field('ID objetivo', objIdInput), field('Tipo', kindSelect)];
      if (objective.kind === 'capture' || objective.kind === 'item' || objective.kind === 'talk') {
        const countInput = numberInput(objective.count, { min: '1', max: '99', 'aria-label': `Cantidad del objetivo ${index + 1}` });
        countInput.addEventListener('input', () => {
          const value = readInteger(countInput);
          if (value === null || !this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          next[index] = { ...next[index]!, count: value } as QuestObjective;
          this.questDraft = { ...this.questDraft, objectives: next };
        });
        parts.push(field('Cantidad', countInput));
      }
      if (objective.kind === 'capture') {
        const select = selectInput(speciesOptions, objective.speciesId, { 'aria-label': 'Criatura a capturar' });
        select.addEventListener('change', () => {
          if (!this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          next[index] = { id: objective.id, kind: 'capture', speciesId: select.value, count: objective.count };
          this.questDraft = { ...this.questDraft, objectives: next };
        });
        parts.push(field('Criatura', select));
      } else if (objective.kind === 'visit-map') {
        const select = selectInput(mapOptions, objective.mapId, { 'aria-label': 'Mapa a visitar' });
        select.addEventListener('change', () => {
          if (!this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          next[index] = { id: objective.id, kind: 'visit-map', mapId: select.value };
          this.questDraft = { ...this.questDraft, objectives: next };
        });
        parts.push(field('Mapa', select));
      } else if (objective.kind === 'talk') {
        const mapSelect = selectInput(mapOptions, objective.mapId, { 'aria-label': 'Mapa del NPC' });
        mapSelect.addEventListener('change', () => {
          if (!this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          const npcs = project.maps.find((map) => map.id === mapSelect.value)?.npcs ?? [];
          next[index] = { id: objective.id, kind: 'talk', mapId: mapSelect.value, npcId: npcs[0]?.id ?? '', count: objective.count };
          this.questDraft = { ...this.questDraft, objectives: next };
          this.render();
        });
        const npcs = project.maps.find((map) => map.id === objective.mapId)?.npcs ?? [];
        const npcSelect = selectInput(
          npcs.map((npc) => ({ value: npc.id, label: npc.name })),
          objective.npcId,
          { 'aria-label': 'NPC a visitar' },
        );
        npcSelect.addEventListener('change', () => {
          if (!this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          next[index] = { id: objective.id, kind: 'talk', mapId: objective.mapId, npcId: npcSelect.value, count: objective.count };
          this.questDraft = { ...this.questDraft, objectives: next };
        });
        parts.push(field('Mapa', mapSelect), field('NPC', npcSelect));
      } else {
        const select = selectInput(itemOptions, objective.itemId, { 'aria-label': 'Objeto a conseguir' });
        select.addEventListener('change', () => {
          if (!this.questDraft?.objectives[index]) return;
          const next = [...this.questDraft.objectives];
          next[index] = { id: objective.id, kind: 'item', itemId: select.value, count: objective.count };
          this.questDraft = { ...this.questDraft, objectives: next };
        });
        parts.push(field('Objeto', select));
      }
      const removeBtn = el('button', { class: 'btn btn-small', text: 'Quitar', attrs: { type: 'button' } });
      removeBtn.addEventListener('click', () => {
        if (!this.questDraft) return;
        this.questDraft = { ...this.questDraft, objectives: this.questDraft.objectives.filter((_entry, i) => i !== index) };
        this.render();
      });
      objectivesEl.append(el('div', { class: 'rd-objective' }, ...parts, removeBtn));
    });
    const addObjectiveBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir objetivo', attrs: { type: 'button' } });
    addObjectiveBtn.addEventListener('click', () => {
      if (!this.questDraft) return;
      const used = new Set(this.questDraft.objectives.map((objective) => objective.id));
      let suffix = this.questDraft.objectives.length + 1;
      while (used.has(`objetivo-${suffix}`)) suffix += 1;
      const id = `objetivo-${suffix}`;
      const objective: QuestObjective = speciesOptions[0]
        ? { id, kind: 'capture', speciesId: speciesOptions[0].value, count: 1 }
        : mapOptions[0]
          ? { id, kind: 'visit-map', mapId: mapOptions[0].value }
          : { id, kind: 'item', itemId: '', count: 1 };
      this.questDraft = { ...this.questDraft, objectives: [...this.questDraft.objectives, objective] };
      this.render();
    });

    const moneyInput = numberInput(draft.rewards.money, { min: '0', max: '9999999', 'aria-label': 'Recompensa de dinero' });
    moneyInput.addEventListener('input', () => {
      const value = readInteger(moneyInput);
      if (value !== null && this.questDraft) this.questDraft = { ...this.questDraft, rewards: { ...this.questDraft.rewards, money: value } };
    });
    const rewardsEl = el('div', { class: 'cr-rows' });
    draft.rewards.items.forEach((reward, index) => {
      const select = selectInput(itemOptions, reward.itemId, { 'aria-label': `Objeto de recompensa ${index + 1}` });
      select.addEventListener('change', () => {
        if (!this.questDraft?.rewards.items[index]) return;
        const next = this.questDraft.rewards.items.map((entry, i) => (i === index ? { ...entry, itemId: select.value } : entry));
        this.questDraft = { ...this.questDraft, rewards: { ...this.questDraft.rewards, items: next } };
      });
      const qtyInput = numberInput(reward.quantity, { min: '1', max: '99', 'aria-label': `Cantidad de recompensa ${index + 1}` });
      qtyInput.addEventListener('input', () => {
        const value = readInteger(qtyInput);
        if (value === null || !this.questDraft?.rewards.items[index]) return;
        const next = this.questDraft.rewards.items.map((entry, i) => (i === index ? { ...entry, quantity: value } : entry));
        this.questDraft = { ...this.questDraft, rewards: { ...this.questDraft.rewards, items: next } };
      });
      const removeBtn = el('button', { class: 'btn btn-small', text: 'Quitar', attrs: { type: 'button' } });
      removeBtn.addEventListener('click', () => {
        if (!this.questDraft) return;
        this.questDraft = {
          ...this.questDraft,
          rewards: { ...this.questDraft.rewards, items: this.questDraft.rewards.items.filter((_entry, i) => i !== index) },
        };
        this.render();
      });
      rewardsEl.append(el('div', { class: 'rd-objective' }, field('Objeto', select), field('Cantidad', qtyInput), removeBtn));
    });
    const addRewardBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir recompensa', attrs: { type: 'button' } });
    addRewardBtn.addEventListener('click', () => {
      if (!this.questDraft || itemOptions.length === 0) return;
      const used = new Set(this.questDraft.rewards.items.map((reward) => reward.itemId));
      const item = itemOptions.find((option) => !used.has(option.value)) ?? itemOptions[0]!;
      this.questDraft = {
        ...this.questDraft,
        rewards: { ...this.questDraft.rewards, items: [...this.questDraft.rewards.items, { itemId: item.value, quantity: 1 }] },
      };
      this.render();
    });

    const form = this.formPanel(
      editing ? `Editar misión «${editing}»` : 'Nueva misión',
      el('div', { class: 'cr-id-row' }, field('ID', idInput), field('Nombre', nameInput)),
      field('Descripción', descInput),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Objetivos' }), objectivesEl, addObjectiveBtn),
      field('Recompensa en dinero', moneyInput),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Objetos de recompensa' }), rewardsEl, addRewardBtn),
      this.actionsRow(
        editing ? 'Guardar misión' : 'Añadir misión',
        () => {
          if (!this.questDraft) return;
          const result = saveQuest(project, editing, this.questDraft, this.options.getKnownResources?.());
          if (!result.ok) {
            this.setStatus(result.error, 'error');
            return;
          }
          this.questEditing = result.value.id;
          this.questDraft = structuredClone(result.value);
          if (this.applyResult(result.project, `Misión «${result.value.name}» guardada en el borrador.`)) this.render();
        },
        editing
          ? () => {
              if (!this.questDraft) return;
              if (!window.confirm(`¿Eliminar la misión «${this.questDraft?.name ?? editing}» del borrador?`)) return;
              const result = deleteQuest(project, editing);
              if (!result.ok) {
                this.setStatus(result.error, 'error');
                return;
              }
              if (this.applyResult(result.project, `Misión «${this.questDraft?.name ?? editing}» eliminada.`)) {
                const first = result.project.quests[0];
                this.questEditing = first?.id ?? null;
                this.questDraft = first ? structuredClone(first) : emptyQuest(result.project);
                this.render();
              }
            }
          : null,
      ),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout' }, list, form));
  }

  // -------------------------------------------------------------------------
  // Economia y encuentros
  // -------------------------------------------------------------------------

  private renderEconomy(project: Project): void {
    const draft = this.economyDraft ?? (this.economyDraft = structuredClone(project.economy));
    const moneyInput = numberInput(draft.startingMoney, { min: '0', max: '9999999', 'aria-label': 'Dinero inicial' });
    moneyInput.addEventListener('input', () => {
      const value = readInteger(moneyInput);
      if (value !== null && this.economyDraft) this.economyDraft = { ...this.economyDraft, startingMoney: value };
    });
    const currencyInput = textInput(draft.currencyName, { maxlength: '30', placeholder: 'monedas' });
    currencyInput.addEventListener('input', () => {
      if (this.economyDraft) this.economyDraft = { ...this.economyDraft, currencyName: currencyInput.value };
    });
    const form = this.formPanel(
      'Economía del proyecto',
      field('Dinero inicial', moneyInput, 'Lo recibe una partida nueva (0–9 999 999).'),
      field('Nombre de la moneda', currencyInput, 'Se muestra en la tienda, la mochila y las recompensas.'),
      this.actionsRow('Guardar economía', () => {
        if (!this.economyDraft) return;
        const result = saveEconomy(project, this.economyDraft, this.options.getKnownResources?.());
        if (!result.ok) {
          this.setStatus(result.error, 'error');
          return;
        }
        this.economyDraft = structuredClone(result.value);
        if (this.applyResult(result.project, `Economía guardada (${result.value.startingMoney} ${result.value.currencyName}).`)) this.render();
      }, null),
      el('p', {
        class: 'ed-hint',
        text: 'Los cambios de economía se aplican a las partidas nuevas; las partidas guardadas conservan su dinero y objetos.',
      }),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout rd-layout-single' }, form));
  }

  private renderEncounters(project: Project): void {
    if (!this.encounterMapId || !project.maps.some((map) => map.id === this.encounterMapId)) {
      this.encounterMapId = project.maps[0]?.id ?? null;
      const map = project.maps.find((entry) => entry.id === this.encounterMapId);
      this.encounterDraft = map?.encounters ? map.encounters.map((entry) => ({ ...entry })) : [];
    }
    const mapSelect = selectInput(
      project.maps.map((map) => ({ value: map.id, label: map.name })),
      this.encounterMapId ?? '',
      { 'aria-label': 'Mapa de encuentros' },
    );
    mapSelect.addEventListener('change', () => {
      this.encounterMapId = mapSelect.value;
      const map = project.maps.find((entry) => entry.id === this.encounterMapId);
      this.encounterDraft = map?.encounters ? map.encounters.map((entry) => ({ ...entry })) : [];
      this.setStatus('', null);
      this.render();
    });

    const speciesOptions = project.creatures.map((creature) => ({ value: creature.id, label: `${creature.name} (${creature.rarity})` }));
    const rowsEl = el('div', { class: 'cr-rows' });
    this.encounterDraft.forEach((encounter, index) => {
      const speciesSelect = selectInput(speciesOptions, encounter.speciesId, { 'aria-label': `Criatura del encuentro ${index + 1}` });
      speciesSelect.addEventListener('change', () => {
        const current = this.encounterDraft[index];
        if (current) this.encounterDraft[index] = { ...current, speciesId: speciesSelect.value };
      });
      const makeNumber = (key: 'minLevel' | 'maxLevel' | 'weight', min: number, max: number): HTMLInputElement => {
        const input = numberInput(encounter[key], { min: String(min), max: String(max), 'aria-label': key });
        input.addEventListener('input', () => {
          const value = readInteger(input);
          const current = this.encounterDraft[index];
          if (value !== null && current) this.encounterDraft[index] = { ...current, [key]: value };
        });
        return input;
      };
      const minInput = makeNumber('minLevel', 1, 100);
      const maxInput = makeNumber('maxLevel', 1, 100);
      const weightInput = makeNumber('weight', 1, 10000);
      const removeBtn = el('button', { class: 'btn btn-small', text: 'Quitar', attrs: { type: 'button' } });
      removeBtn.addEventListener('click', () => {
        this.encounterDraft = this.encounterDraft.filter((_entry, i) => i !== index);
        this.render();
      });
      rowsEl.append(
        el('div', { class: 'rd-encounter-row' }, field('Criatura', speciesSelect), field('Nv. mín.', minInput), field('Nv. máx.', maxInput), field('Peso', weightInput), removeBtn),
      );
    });
    const addBtn = el('button', { class: 'btn btn-small', text: '＋ Añadir encuentro', attrs: { type: 'button' } });
    addBtn.disabled = speciesOptions.length === 0;
    addBtn.addEventListener('click', () => {
      const species = speciesOptions[0];
      if (!species) return;
      this.encounterDraft = [...this.encounterDraft, { speciesId: species.value, minLevel: 2, maxLevel: 5, weight: 25 }];
      this.render();
    });

    const form = this.formPanel(
      'Encuentros por mapa',
      field('Mapa', mapSelect, 'Los encuentros aparecen al pisar una casilla de zona de encuentro (tile local 0, la hierba del tileset de ejemplo).'),
      el('div', { class: 'cr-section' }, el('span', { class: 'ed-label', text: 'Criaturas salvajes' }), rowsEl, addBtn),
      this.actionsRow('Guardar encuentros', () => {
        if (!this.encounterMapId) {
          this.setStatus('El proyecto no tiene mapas.', 'error');
          return;
        }
        const dirty = this.encounterDraft.map((entry) => ({ ...entry }));
        const result = saveMapEncounters(project, this.encounterMapId, dirty, this.options.getKnownResources?.());
        if (!result.ok) {
          this.setStatus(result.error, 'error');
          return;
        }
        this.encounterDraft = result.value.map((entry) => ({ ...entry }));
        if (this.applyResult(result.project, `Encuentros guardados (${result.value.length}) en el borrador.`)) this.render();
      }, null),
      el('p', {
        class: 'ed-hint',
        text: 'Al pisar hierba hay un 20 % de probabilidad de encuentro; la criatura se elige por peso y su nivel al azar entre el mínimo y el máximo. Deja la lista vacía y guarda para desactivar los encuentros del mapa.',
      }),
    );
    this.contentEl.replaceChildren(el('div', { class: 'rd-layout rd-layout-single' }, form));
  }
}
