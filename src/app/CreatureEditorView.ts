// Vista del editor de criaturas (Fase 5, D-027). Edita las criaturas del
// borrador del proyecto (CreatureDef): tipos, estadísticas, aprendizaje,
// evoluciones, crianza, rareza, hábitat y recursos opcionales.
// Solo DOM: las operaciones puras viven en src/editor/creatureOps.ts.

import type {
  CreatureDef,
  CreatureRarity,
  GrowthCurve,
  Project,
} from '../projects/model';
import {
  deleteCreature,
  duplicateCreature,
  emptyCreature,
  creatureUsage,
  saveCreature,
} from '../editor/creatureOps';
import type { LibraryItem } from '../library/model';
import type { KnownProjectResource } from '../projects/validate';

export interface CreatureApplyResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface CreatureEditorOptions {
  /** Borrador actual del proyecto (compartido con el editor de mapas). */
  readonly getProject: () => Project;
  readonly getLibraryItems: () => readonly LibraryItem[];
  readonly getKnownResources?: () => readonly KnownProjectResource[];
  /** Aplica un proyecto candidato al borrador (validación e historial). */
  readonly applyProject: (project: Project, message: string) => CreatureApplyResult;
  readonly onLog?: (message: string, tone: 'info' | 'ok' | 'error') => void;
  readonly onStateChange?: () => void;
}

export interface CreatureEditorContext {
  readonly id: string;
  readonly name: string;
  readonly types: string;
  readonly baseTotal: number;
  readonly learnset: number;
  readonly evolutions: number;
  readonly rarity: string;
  readonly habitat: string;
}

type StatusTone = 'ok' | 'error' | null;
type Child = Node | string | null | undefined | false;

const STAT_FIELDS: readonly { readonly key: keyof CreatureDef['baseStats']; readonly label: string }[] = [
  { key: 'hp', label: 'PS' },
  { key: 'attack', label: 'Ataque' },
  { key: 'defense', label: 'Defensa' },
  { key: 'specialAttack', label: 'Atq. esp.' },
  { key: 'specialDefense', label: 'Def. esp.' },
  { key: 'speed', label: 'Velocidad' },
];

const GROWTH_LABELS: Readonly<Record<GrowthCurve, string>> = {
  fast: 'Rápida',
  medium: 'Media',
  slow: 'Lenta',
};

const RARITY_LABELS: Readonly<Record<CreatureRarity, string>> = {
  common: 'Común',
  uncommon: 'Poco común',
  rare: 'Rara',
  legendary: 'Legendaria',
};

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

function numberInput(attrs: Record<string, string> = {}): HTMLInputElement {
  return el('input', {
    class: 'lib-input',
    attrs: { type: 'number', step: '1', inputmode: 'numeric', ...attrs },
  });
}

function readInteger(input: HTMLInputElement): number | null {
  const text = input.value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

export class CreatureEditorView {
  private project: Project | null = null;
  private selectedId: string | null = null;
  private editingId: string | null = null;
  private form: CreatureDef | null = null;
  private dirty = false;

  private statusEl!: HTMLParagraphElement;
  private listEl!: HTMLDivElement;
  private newBtn!: HTMLButtonElement;
  private duplicateBtn!: HTMLButtonElement;
  private deleteBtn!: HTMLButtonElement;
  private hintEl!: HTMLParagraphElement;
  private idInput!: HTMLInputElement;
  private nameInput!: HTMLInputElement;
  private descriptionInput!: HTMLTextAreaElement;
  private typesEl!: HTMLDivElement;
  private statInputs = new Map<keyof CreatureDef['baseStats'], HTMLInputElement>();
  private catchRateInput!: HTMLInputElement;
  private baseExpInput!: HTMLInputElement;
  private growthSelect!: HTMLSelectElement;
  private raritySelect!: HTMLSelectElement;
  private habitatInput!: HTMLInputElement;
  private abilitySelect!: HTMLSelectElement;
  private spriteSelect!: HTMLSelectElement;
  private crySelect!: HTMLSelectElement;
  private learnsetEl!: HTMLDivElement;
  private addLearnsetBtn!: HTMLButtonElement;
  private evolutionsEl!: HTMLDivElement;
  private addEvolutionBtn!: HTMLButtonElement;
  private eggGroupsInput!: HTMLInputElement;
  private cyclesInput!: HTMLInputElement;
  private saveBtn!: HTMLButtonElement;
  private previewEl!: HTMLDivElement;
  private formPanel!: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: CreatureEditorOptions,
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
  }

  onHide(): void {
    // Sin reproduccion ni temporizadores: no hay nada que detener.
  }

  getContext(): CreatureEditorContext | null {
    const project = this.project;
    const form = this.form;
    if (!project || !form) return null;
    const typeNames = form.typeIds
      .map((id) => project.creatureTypes.find((type) => type.id === id)?.name ?? id)
      .join(', ');
    const stats = form.baseStats;
    return {
      id: form.id,
      name: form.name,
      types: typeNames || '—',
      baseTotal: stats.hp + stats.attack + stats.defense + stats.specialAttack + stats.specialDefense + stats.speed,
      learnset: form.learnset.length,
      evolutions: form.evolutions.length,
      rarity: RARITY_LABELS[form.rarity] ?? form.rarity,
      habitat: form.habitat,
    };
  }

  /** Refresca desde el borrador si cambió (guardar, descartar, deshacer…). */
  syncFromProject(force = false): void {
    const project = this.options.getProject();
    if (!force && project === this.project) return;
    const changed = this.project !== project;
    this.project = project;
    if (!this.selectedId || !project.creatures.some((item) => item.id === this.selectedId)) {
      this.selectedId = project.creatures[0]?.id ?? null;
    }
    if (changed) {
      this.dirty = false;
      this.loadFormForSelection();
    }
  }

  // -------------------------------------------------------------------------
  // Estado
  // -------------------------------------------------------------------------

  private creatures(): readonly CreatureDef[] {
    return this.project?.creatures ?? [];
  }

  private selectedCreature(): CreatureDef | null {
    if (!this.selectedId) return null;
    return this.creatures().find((item) => item.id === this.selectedId) ?? null;
  }

  private loadFormForSelection(): void {
    const creature = this.selectedCreature();
    this.editingId = creature?.id ?? null;
    this.form = creature ? structuredClone(creature) : null;
    this.dirty = false;
  }

  private updateForm(patch: Partial<CreatureDef>): void {
    if (!this.form) return;
    this.form = { ...this.form, ...patch };
    this.dirty = true;
    this.renderPreview();
    this.emitState();
  }

  private loadSelected(): void {
    this.loadFormForSelection();
    this.renderAll();
  }

  private confirmDiscard(): boolean {
    if (!this.dirty) return true;
    return window.confirm('Hay cambios sin aplicar en la criatura. ¿Descartarlos?');
  }

  private emitState(): void {
    this.options.onStateChange?.();
  }

  private setStatus(text: string, tone: StatusTone): void {
    this.statusEl.hidden = text.length === 0;
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-ok', tone === 'ok');
    this.statusEl.classList.toggle('is-error', tone === 'error');
  }

  // -------------------------------------------------------------------------
  // Interfaz
  // -------------------------------------------------------------------------

  private buildUi(): void {
    this.statusEl = el('p', {
      class: 'lib-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'data-role': 'creature-status', hidden: '' },
    });
    this.listEl = el('div', {
      class: 'an-list',
      attrs: { role: 'group', 'aria-label': 'Criaturas del proyecto' },
    });
    this.newBtn = el('button', { class: 'btn btn-small btn-primary', text: 'Nueva', attrs: { type: 'button' } });
    this.duplicateBtn = el('button', { class: 'btn btn-small', text: 'Duplicar', attrs: { type: 'button' } });
    this.deleteBtn = el('button', { class: 'btn btn-small btn-danger', text: 'Eliminar', attrs: { type: 'button' } });
    this.newBtn.addEventListener('click', () => this.createNew());
    this.duplicateBtn.addEventListener('click', () => this.duplicateSelected());
    this.deleteBtn.addEventListener('click', () => this.deleteSelected());

    const header = el(
      'div',
      { class: 'ed-head' },
      el('div', { class: 'ed-head-row' }, el('span', { class: 'ed-label', text: 'Criatura' }), this.listEl),
      el('div', { class: 'an-actions' }, this.newBtn, this.duplicateBtn, this.deleteBtn),
    );

    this.hintEl = el('p', {
      class: 'ed-hint',
      text: 'Las criaturas se guardan en el borrador del proyecto (pestaña Mapa → Guardar o Probar mapa). Elige una criatura, edita sus datos y pulsa «Guardar criatura»; los cambios entran en el historial de Deshacer. El ID no se puede cambiar una vez creada (usa Duplicar para crear otra).',
    });

    this.formPanel = el('section', { class: 'ed-panel' });
    this.buildForm();
    this.previewEl = el('div', { class: 'cr-preview-body' });
    const previewPanel = el(
      'section',
      { class: 'ed-panel' },
      el('p', { class: 'ed-subtitle', text: 'Vista rápida y uso en el proyecto' }),
      this.previewEl,
    );
    const layout = el(
      'div',
      { class: 'an-layout' },
      el('div', { class: 'an-column' }, this.formPanel),
      el('div', { class: 'an-column' }, previewPanel),
    );
    this.root.append(header, this.statusEl, this.hintEl, layout);
  }

  private buildForm(): void {
    this.idInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'text', autocomplete: 'off', maxlength: '40', placeholder: 'id-de-criatura' },
    });
    this.idInput.addEventListener('input', () => this.updateForm({ id: this.idInput.value }));
    this.nameInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'text', autocomplete: 'off', maxlength: '60', placeholder: 'Nombre' },
    });
    this.nameInput.addEventListener('input', () => this.updateForm({ name: this.nameInput.value }));
    this.descriptionInput = el('textarea', {
      class: 'lib-textarea',
      attrs: { rows: '2', maxlength: '300', placeholder: 'Descripción de la criatura' },
    });
    this.descriptionInput.addEventListener('input', () =>
      this.updateForm({ description: this.descriptionInput.value }),
    );

    this.typesEl = el('div', { class: 'cr-checks', attrs: { role: 'group', 'aria-label': 'Tipos de la criatura' } });

    const statsGrid = el('div', { class: 'cr-stats-grid' });
    for (const stat of STAT_FIELDS) {
      const input = numberInput({ min: '1', max: '255', 'aria-label': stat.label });
      input.addEventListener('input', () => this.updateStat(stat.key, input));
      this.statInputs.set(stat.key, input);
      statsGrid.append(field(stat.label, input));
    }

    this.catchRateInput = numberInput({ min: '1', max: '255', 'aria-label': 'Tasa de captura' });
    this.catchRateInput.addEventListener('input', () => this.updateNumberField('catchRate', this.catchRateInput));
    this.baseExpInput = numberInput({ min: '1', max: '10000', 'aria-label': 'Experiencia base' });
    this.baseExpInput.addEventListener('input', () => this.updateNumberField('baseExperience', this.baseExpInput));

    this.growthSelect = el('select', { class: 'lib-input' });
    for (const curve of ['fast', 'medium', 'slow'] as const) {
      this.growthSelect.append(el('option', { text: GROWTH_LABELS[curve], attrs: { value: curve } }));
    }
    this.growthSelect.addEventListener('change', () => {
      this.updateForm({ growthCurve: this.growthSelect.value as GrowthCurve });
    });

    this.raritySelect = el('select', { class: 'lib-input' });
    for (const rarity of ['common', 'uncommon', 'rare', 'legendary'] as const) {
      this.raritySelect.append(el('option', { text: RARITY_LABELS[rarity], attrs: { value: rarity } }));
    }
    this.raritySelect.addEventListener('change', () => {
      this.updateForm({ rarity: this.raritySelect.value as CreatureRarity });
    });

    this.habitatInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'text', autocomplete: 'off', maxlength: '60', placeholder: 'Hábitat' },
    });
    this.habitatInput.addEventListener('input', () => this.updateForm({ habitat: this.habitatInput.value }));

    this.abilitySelect = el('select', { class: 'lib-input' });
    this.abilitySelect.addEventListener('change', () => {
      if (!this.form) return;
      const value = this.abilitySelect.value;
      if (value.length === 0) {
        const { abilityId: _removed, ...rest } = this.form;
        this.form = rest;
        this.dirty = true;
        this.renderPreview();
        this.emitState();
      } else {
        this.updateForm({ abilityId: value });
      }
    });

    this.spriteSelect = el('select', { class: 'lib-input' });
    this.spriteSelect.addEventListener('change', () => {
      const value = this.spriteSelect.value;
      if (!this.form) return;
      if (value.length === 0) {
        const { spriteResourceId: _removed, ...rest } = this.form;
        this.form = rest;
        this.dirty = true;
      } else {
        this.updateForm({ spriteResourceId: value });
      }
      this.renderPreview();
      this.emitState();
    });
    this.crySelect = el('select', { class: 'lib-input' });
    this.crySelect.addEventListener('change', () => {
      const value = this.crySelect.value;
      if (!this.form) return;
      if (value.length === 0) {
        const { cryResourceId: _removed, ...rest } = this.form;
        this.form = rest;
        this.dirty = true;
      } else {
        this.updateForm({ cryResourceId: value });
      }
      this.renderPreview();
      this.emitState();
    });

    this.learnsetEl = el('div', { class: 'cr-rows' });
    this.addLearnsetBtn = el('button', {
      class: 'btn btn-small',
      text: '＋ Añadir movimiento',
      attrs: { type: 'button' },
    });
    this.addLearnsetBtn.addEventListener('click', () => this.addLearnsetRow());

    this.evolutionsEl = el('div', { class: 'cr-rows' });
    this.addEvolutionBtn = el('button', {
      class: 'btn btn-small',
      text: '＋ Añadir evolución',
      attrs: { type: 'button' },
    });
    this.addEvolutionBtn.addEventListener('click', () => this.addEvolutionRow());

    this.eggGroupsInput = el('input', {
      class: 'lib-input',
      attrs: { type: 'text', autocomplete: 'off', placeholder: 'planta, hada' },
    });
    this.eggGroupsInput.addEventListener('input', () => {
      const groups = this.eggGroupsInput.value
        .split(',')
        .map((group) => group.trim())
        .filter((group) => group.length > 0);
      if (!this.form) return;
      this.updateForm({ breeding: { ...this.form.breeding, eggGroups: groups } });
    });
    this.cyclesInput = numberInput({ min: '0', max: '255', 'aria-label': 'Ciclos de eclosión' });
    this.cyclesInput.addEventListener('input', () => {
      const value = readInteger(this.cyclesInput);
      if (value === null || !this.form) return;
      this.updateForm({ breeding: { ...this.form.breeding, cycles: value } });
    });

    this.saveBtn = el('button', {
      class: 'btn btn-small btn-primary',
      text: 'Guardar criatura',
      attrs: { type: 'button' },
    });
    this.saveBtn.addEventListener('click', () => this.saveForm());

    this.formPanel.append(
      el('p', { class: 'ed-subtitle', text: 'Datos de la criatura' }),
      el(
        'div',
        { class: 'lib-form' },
        el('div', { class: 'cr-id-row' }, field('ID', this.idInput), field('Nombre', this.nameInput)),
        field('Descripción', this.descriptionInput),
        field('Tipos (1 o 2)', this.typesEl),
        el('p', { class: 'ed-hint', text: 'Estadísticas base (1–255)' }),
        statsGrid,
        el('div', { class: 'cr-two' }, field('Tasa de captura', this.catchRateInput), field('Exp. base', this.baseExpInput)),
        el(
          'div',
          { class: 'cr-two' },
          field('Crecimiento', this.growthSelect),
          field('Rareza', this.raritySelect),
        ),
        field('Hábitat', this.habitatInput),
        field('Habilidad (opcional)', this.abilitySelect),
        el(
          'div',
          { class: 'cr-section' },
          el('span', { class: 'ed-label', text: 'Movimientos que aprende' }),
          this.learnsetEl,
          this.addLearnsetBtn,
        ),
        el(
          'div',
          { class: 'cr-section' },
          el('span', { class: 'ed-label', text: 'Evoluciones por nivel' }),
          this.evolutionsEl,
          this.addEvolutionBtn,
        ),
        el('span', { class: 'ed-label', text: 'Crianza' }),
        el(
          'div',
          { class: 'cr-two' },
          field('Grupos huevo (separados por comas)', this.eggGroupsInput),
          field('Ciclos', this.cyclesInput),
        ),
        el(
          'div',
          { class: 'cr-two' },
          field('Sprite (spritesheet de la biblioteca)', this.spriteSelect),
          field('Sonido (audio de la biblioteca)', this.crySelect),
        ),
        this.saveBtn,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  private renderAll(): void {
    this.renderList();
    this.renderForm();
    this.renderPreview();
    this.emitState();
  }

  private renderList(): void {
    const creatures = this.creatures();
    this.listEl.replaceChildren(
      ...creatures.map((creature) => {
        const active = creature.id === this.selectedId;
        const button = el('button', {
          class: `an-list-btn${active ? ' is-active' : ''}`,
          attrs: { type: 'button', 'aria-pressed': String(active) },
        });
        const typeNames = creature.typeIds
          .map((id) => this.project?.creatureTypes.find((type) => type.id === id)?.name ?? id)
          .join('/');
        button.append(
          el('span', { class: 'an-list-key', text: creature.name }),
          el('span', { class: 'an-list-meta', text: `${creature.id} · ${typeNames || 'sin tipo'}` }),
        );
        button.addEventListener('click', () => this.selectCreature(creature.id));
        return button;
      }),
    );
    const hasSelection = this.selectedCreature() !== null;
    this.duplicateBtn.disabled = !hasSelection;
    this.deleteBtn.disabled = !hasSelection;
  }

  private selectCreature(id: string): void {
    if (id === this.selectedId) return;
    if (!this.confirmDiscard()) return;
    this.selectedId = id;
    this.setStatus('', null);
    this.loadSelected();
  }

  private renderForm(): void {
    const form = this.form;
    const disabled = form === null;
    this.formPanel.hidden = disabled;
    if (!form) {
      this.previewEl.replaceChildren(
        el('p', { class: 'ed-hint', text: 'No hay criaturas en el proyecto. Pulsa «Nueva» para crear una.' }),
      );
      return;
    }
    this.idInput.disabled = this.editingId !== null;
    if (document.activeElement !== this.idInput) this.idInput.value = form.id;
    if (document.activeElement !== this.nameInput) this.nameInput.value = form.name;
    if (document.activeElement !== this.descriptionInput) this.descriptionInput.value = form.description;
    for (const stat of STAT_FIELDS) {
      const input = this.statInputs.get(stat.key);
      if (input && document.activeElement !== input) input.value = String(form.baseStats[stat.key]);
    }
    if (document.activeElement !== this.catchRateInput) this.catchRateInput.value = String(form.catchRate);
    if (document.activeElement !== this.baseExpInput) this.baseExpInput.value = String(form.baseExperience);
    this.growthSelect.value = form.growthCurve;
    this.raritySelect.value = form.rarity;
    if (document.activeElement !== this.habitatInput) this.habitatInput.value = form.habitat;
    this.abilitySelect.value = form.abilityId ?? '';
    if (document.activeElement !== this.eggGroupsInput) this.eggGroupsInput.value = form.breeding.eggGroups.join(', ');
    if (document.activeElement !== this.cyclesInput) this.cyclesInput.value = String(form.breeding.cycles);
    this.saveBtn.textContent = this.editingId === null ? 'Añadir al borrador' : 'Guardar criatura';

    this.renderTypes(form);
    this.renderLearnset(form);
    this.renderEvolutions(form);
    this.renderResourceSelects(form);
  }

  private renderTypes(form: CreatureDef): void {
    const project = this.project;
    const types = project?.creatureTypes ?? [];
    if (types.length === 0) {
      this.typesEl.replaceChildren(
        el('span', {
          class: 'ed-hint',
          text: 'El proyecto no tiene tipos definidos todavía.',
        }),
      );
      return;
    }
    this.typesEl.replaceChildren(
      ...types.map((type) => {
        const checkbox = el('input', { attrs: { type: 'checkbox' } });
        checkbox.checked = form.typeIds.includes(type.id);
        checkbox.addEventListener('change', () => {
          if (!this.form) return;
          const current = this.form.typeIds;
          if (checkbox.checked) {
            if (current.length >= 2) {
              checkbox.checked = false;
              this.setStatus('Una criatura puede tener como máximo dos tipos.', 'error');
              return;
            }
            this.updateForm({ typeIds: [...current, type.id] });
          } else {
            if (current.length <= 1) {
              checkbox.checked = true;
              this.setStatus('Una criatura debe tener al menos un tipo.', 'error');
              return;
            }
            this.updateForm({ typeIds: current.filter((id) => id !== type.id) });
          }
          this.setStatus('', null);
        });
        return el('label', { class: 'an-check cr-type-check' }, checkbox, el('span', { text: type.name }));
      }),
    );
  }

  private renderLearnset(form: CreatureDef): void {
    const project = this.project;
    const moves = project?.moves ?? [];
    if (form.learnset.length === 0) {
      this.learnsetEl.replaceChildren(el('p', { class: 'ed-hint', text: 'Sin movimientos todavía.' }));
    } else {
      this.learnsetEl.replaceChildren(
        ...form.learnset.map((entry, index) => {
          const levelInput = numberInput({ min: '1', max: '100', 'aria-label': `Nivel del movimiento ${index + 1}` });
          levelInput.value = String(entry.level);
          levelInput.addEventListener('input', () => this.updateLearnsetEntry(index, { level: readInteger(levelInput) }));
          const moveSelect = el('select', { class: 'lib-input', attrs: { 'aria-label': `Movimiento ${index + 1}` } });
          for (const move of moves) {
            moveSelect.append(el('option', { text: `${move.name} (${move.id})`, attrs: { value: move.id } }));
          }
          if (!moves.some((move) => move.id === entry.moveId)) {
            moveSelect.append(el('option', { text: `— ${entry.moveId} (no existe) —`, attrs: { value: entry.moveId } }));
          }
          moveSelect.value = entry.moveId;
          moveSelect.addEventListener('change', () => this.updateLearnsetEntry(index, { moveId: moveSelect.value }));
          const removeBtn = el('button', {
            class: 'btn btn-small',
            text: 'Quitar',
            attrs: { type: 'button', 'aria-label': `Quitar movimiento ${index + 1}` },
          });
          removeBtn.addEventListener('click', () => this.removeLearnsetEntry(index));
          return el(
            'div',
            { class: 'cr-row' },
            field('Nivel', levelInput),
            field('Movimiento', moveSelect),
            removeBtn,
          );
        }),
      );
    }
    this.addLearnsetBtn.disabled = moves.length === 0;
  }

  private renderEvolutions(form: CreatureDef): void {
    const others = this.creatures().filter((item) => item.id !== form.id);
    if (form.evolutions.length === 0) {
      this.evolutionsEl.replaceChildren(el('p', { class: 'ed-hint', text: 'Sin evoluciones.' }));
    } else {
      this.evolutionsEl.replaceChildren(
        ...form.evolutions.map((evolution, index) => {
          const targetSelect = el('select', {
            class: 'lib-input',
            attrs: { 'aria-label': `Criatura destino de la evolución ${index + 1}` },
          });
          for (const other of others) {
            targetSelect.append(el('option', { text: `${other.name} (${other.id})`, attrs: { value: other.id } }));
          }
          if (!others.some((other) => other.id === evolution.toId)) {
            targetSelect.append(
              el('option', { text: `— ${evolution.toId} (no existe) —`, attrs: { value: evolution.toId } }),
            );
          }
          targetSelect.value = evolution.toId;
          targetSelect.addEventListener('change', () =>
            this.updateEvolutionEntry(index, { toId: targetSelect.value }),
          );
          const levelInput = numberInput({ min: '2', max: '100', 'aria-label': `Nivel de evolución ${index + 1}` });
          levelInput.value = String(evolution.level);
          levelInput.addEventListener('input', () =>
            this.updateEvolutionEntry(index, { level: readInteger(levelInput) }),
          );
          const removeBtn = el('button', {
            class: 'btn btn-small',
            text: 'Quitar',
            attrs: { type: 'button', 'aria-label': `Quitar evolución ${index + 1}` },
          });
          removeBtn.addEventListener('click', () => this.removeEvolutionEntry(index));
          return el(
            'div',
            { class: 'cr-row' },
            field('Nivel', levelInput),
            field('Evoluciona a', targetSelect),
            removeBtn,
          );
        }),
      );
    }
    this.addEvolutionBtn.disabled = others.length === 0;
  }

  private renderResourceSelects(form: CreatureDef): void {
    const items = this.options.getLibraryItems();
    const sprites = items.filter((item) => item.category === 'spritesheet' && item.format === 'png');
    const audios = items.filter((item) => item.category === 'audio');
    this.spriteSelect.replaceChildren(
      el('option', { text: '— Sin sprite —', attrs: { value: '' } }),
      ...sprites.map((item) => el('option', { text: `${item.name} (${item.id})`, attrs: { value: item.id } })),
    );
    if (form.spriteResourceId && !sprites.some((item) => item.id === form.spriteResourceId)) {
      this.spriteSelect.append(
        el('option', { text: `— ${form.spriteResourceId} (no disponible) —`, attrs: { value: form.spriteResourceId } }),
      );
    }
    this.spriteSelect.value = form.spriteResourceId ?? '';
    this.crySelect.replaceChildren(
      el('option', { text: '— Sin sonido —', attrs: { value: '' } }),
      ...audios.map((item) => el('option', { text: `${item.name} (${item.id})`, attrs: { value: item.id } })),
    );
    if (form.cryResourceId && !audios.some((item) => item.id === form.cryResourceId)) {
      this.crySelect.append(
        el('option', { text: `— ${form.cryResourceId} (no disponible) —`, attrs: { value: form.cryResourceId } }),
      );
    }
    this.crySelect.value = form.cryResourceId ?? '';
    const abilities = this.project?.abilities ?? [];
    this.abilitySelect.replaceChildren(
      el('option', { text: '— Sin habilidad —', attrs: { value: '' } }),
      ...abilities.map((ability) => el('option', { text: `${ability.name} (${ability.id})`, attrs: { value: ability.id } })),
    );
    if (form.abilityId && !abilities.some((ability) => ability.id === form.abilityId)) {
      this.abilitySelect.append(
        el('option', { text: `— ${form.abilityId} (no disponible) —`, attrs: { value: form.abilityId } }),
      );
    }
    this.abilitySelect.value = form.abilityId ?? '';
  }

  private renderPreview(): void {
    const project = this.project;
    const form = this.form;
    if (!project || !form) return;
    const typeNames = form.typeIds.map((id) => project.creatureTypes.find((type) => type.id === id)?.name ?? id);
    const stats = form.baseStats;
    const total = stats.hp + stats.attack + stats.defense + stats.specialAttack + stats.specialDefense + stats.speed;
    const spriteItem = form.spriteResourceId
      ? this.options.getLibraryItems().find((item) => item.id === form.spriteResourceId)
      : undefined;
    const usage = this.editingId ? creatureUsage(project, this.editingId) : [];
    const evolutionText =
      form.evolutions.length === 0
        ? 'Sin evoluciones'
        : form.evolutions
            .map((evolution) => {
              const target = project.creatures.find((item) => item.id === evolution.toId);
              return `${target?.name ?? evolution.toId} al nivel ${evolution.level}`;
            })
            .join(', ');
    const moveText =
      form.learnset.length === 0
        ? 'Sin movimientos'
        : form.learnset
            .slice()
            .sort((a, b) => a.level - b.level)
            .map((entry) => {
              const move = project.moves.find((item) => item.id === entry.moveId);
              return `Nv. ${entry.level}: ${move?.name ?? entry.moveId}`;
            })
            .join(' · ');

    const spriteBox = el('div', { class: 'cr-sprite' });
    if (spriteItem?.previewUrl) {
      const image = el('img', { attrs: { src: spriteItem.previewUrl, alt: `Sprite de ${form.name}` } });
      image.addEventListener('error', () => {
        spriteBox.replaceChildren(el('span', { class: 'ed-hint', text: 'No se pudo cargar el sprite.' }));
      });
      spriteBox.append(image);
    } else {
      spriteBox.append(el('span', { class: 'ed-hint', text: form.spriteResourceId ? 'Sprite no disponible' : 'Sin sprite' }));
    }

    this.previewEl.replaceChildren(
      spriteBox,
      el(
        'div',
        { class: 'cr-summary' },
        el('p', { class: 'ws-project-name', text: form.name || '(sin nombre)' }),
        el('p', { class: 'ed-hint', text: `${form.id} · ${typeNames.join(' / ') || 'sin tipo'}` }),
        el('p', { class: 'ed-hint', text: `Total de estadísticas base: ${total}` }),
        el('p', { class: 'ed-hint', text: `Captura: ${form.catchRate} · Exp. base: ${form.baseExperience}` }),
        el('p', { class: 'ed-hint', text: `${RARITY_LABELS[form.rarity]} · ${form.habitat || 'sin hábitat'}` }),
        el('p', { class: 'ed-hint', text: `Evoluciones: ${evolutionText}` }),
        el('p', { class: 'ed-hint', text: `Aprendizaje: ${moveText}` }),
        el('p', { class: 'ed-hint', text: `Crianza: ${form.breeding.eggGroups.join(', ') || 'sin grupos'} · ${form.breeding.cycles} ciclos` }),
        el('p', {
          class: 'ed-hint',
          text: usage.length > 0 ? `En uso por: ${usage.join(', ')}.` : 'No está referenciada por mapas, misiones ni evoluciones.',
        }),
        this.dirty ? el('p', { class: 'cr-dirty', text: 'Cambios locales sin aplicar al borrador.' }) : el('span'),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Edición del formulario
  // -------------------------------------------------------------------------

  private updateStat(key: keyof CreatureDef['baseStats'], input: HTMLInputElement): void {
    const value = readInteger(input);
    if (value === null || !this.form) return;
    this.updateForm({ baseStats: { ...this.form.baseStats, [key]: value } });
  }

  private updateNumberField(
    key: 'catchRate' | 'baseExperience',
    input: HTMLInputElement,
  ): void {
    const value = readInteger(input);
    if (value === null || !this.form) return;
    this.updateForm({ [key]: value });
  }

  private updateLearnsetEntry(
    index: number,
    patch: { readonly level?: number | null; readonly moveId?: string },
  ): void {
    if (!this.form) return;
    const current = this.form.learnset[index];
    if (!current) return;
    const next = [...this.form.learnset];
    if (patch.level !== null && patch.level !== undefined) next[index] = { ...current, level: patch.level };
    if (patch.moveId !== undefined) next[index] = { ...(next[index] ?? current), moveId: patch.moveId };
    this.updateForm({ learnset: next });
  }

  private addLearnsetRow(): void {
    if (!this.form) return;
    const project = this.project;
    const used = new Set(this.form.learnset.map((entry) => entry.moveId));
    const move = project?.moves.find((item) => !used.has(item.id)) ?? project?.moves[0];
    if (!move) {
      this.setStatus('El proyecto no tiene movimientos definidos.', 'error');
      return;
    }
    const lastLevel = this.form.learnset.reduce((max, entry) => Math.max(max, entry.level), 0);
    const level = Math.min(100, Math.max(1, lastLevel === 0 ? 1 : lastLevel + 5));
    this.updateForm({ learnset: [...this.form.learnset, { level, moveId: move.id }] });
    this.renderLearnset(this.form);
  }

  private removeLearnsetEntry(index: number): void {
    if (!this.form) return;
    this.updateForm({ learnset: this.form.learnset.filter((_entry, i) => i !== index) });
    this.renderLearnset(this.form);
  }

  private updateEvolutionEntry(
    index: number,
    patch: { readonly level?: number | null; readonly toId?: string },
  ): void {
    if (!this.form) return;
    const current = this.form.evolutions[index];
    if (!current) return;
    const next = [...this.form.evolutions];
    if (patch.level !== null && patch.level !== undefined) next[index] = { ...current, level: patch.level };
    if (patch.toId !== undefined) next[index] = { ...(next[index] ?? current), toId: patch.toId };
    this.updateForm({ evolutions: next });
  }

  private addEvolutionRow(): void {
    if (!this.form) return;
    const others = this.creatures().filter((item) => item.id !== this.form?.id);
    const used = new Set(this.form.evolutions.map((entry) => entry.toId));
    const target = others.find((item) => !used.has(item.id)) ?? others[0];
    if (!target) {
      this.setStatus('No hay otra criatura a la que evolucionar.', 'error');
      return;
    }
    this.updateForm({
      evolutions: [...this.form.evolutions, { toId: target.id, level: 16 }],
    });
    this.renderEvolutions(this.form);
  }

  private removeEvolutionEntry(index: number): void {
    if (!this.form) return;
    this.updateForm({ evolutions: this.form.evolutions.filter((_entry, i) => i !== index) });
    this.renderEvolutions(this.form);
  }

  // -------------------------------------------------------------------------
  // Acciones
  // -------------------------------------------------------------------------

  private createNew(): void {
    const project = this.project;
    if (!project) return;
    if (!this.confirmDiscard()) return;
    const draft = emptyCreature(project);
    this.selectedId = draft.id;
    this.editingId = null;
    this.form = draft;
    this.dirty = true;
    this.setStatus('Nueva criatura sin añadir: completa sus datos y pulsa «Añadir al borrador».', null);
    this.renderAll();
  }

  private duplicateSelected(): void {
    const project = this.project;
    if (!project || !this.selectedId) return;
    if (!this.confirmDiscard()) return;
    const result = duplicateCreature(project, this.selectedId, this.options.getKnownResources?.());
    if (!result.ok) {
      this.setStatus(result.error, 'error');
      return;
    }
    const applied = this.options.applyProject(
      result.project,
      `Criatura «${result.creature.name}» duplicada en el borrador.`,
    );
    if (!applied.ok) {
      this.setStatus(`No se aplicó: ${applied.error ?? 'proyecto inválido'}`, 'error');
      return;
    }
    this.selectedId = result.creature.id;
    this.loadSelected();
    this.setStatus(`Criatura duplicada como «${result.creature.id}».`, 'ok');
    this.options.onLog?.(`Criatura «${result.creature.name}» duplicada.`, 'ok');
  }

  private deleteSelected(): void {
    const project = this.project;
    if (!project || !this.selectedId) return;
    const creature = this.selectedCreature();
    if (!creature) return;
    if (!window.confirm(`¿Eliminar la criatura «${creature.name}» del borrador?`)) return;
    const result = deleteCreature(project, creature.id);
    if (!result.ok) {
      this.setStatus(result.error, 'error');
      return;
    }
    const applied = this.options.applyProject(result.project, `Criatura «${creature.name}» eliminada.`);
    if (!applied.ok) {
      this.setStatus(`No se aplicó: ${applied.error ?? 'proyecto inválido'}`, 'error');
      return;
    }
    this.project = result.project;
    this.selectedId = result.project.creatures[0]?.id ?? null;
    this.loadSelected();
    this.setStatus(`Criatura «${creature.name}» eliminada del borrador.`, 'ok');
    this.options.onLog?.(`Criatura «${creature.name}» eliminada del borrador.`, 'ok');
  }

  private saveForm(): void {
    const project = this.project;
    const form = this.form;
    if (!project || !form) return;
    const stats = { ...form.baseStats };
    for (const stat of STAT_FIELDS) {
      const input = this.statInputs.get(stat.key);
      const value = input ? readInteger(input) : null;
      if (value === null) {
        this.setStatus(`La estadística «${stat.label}» debe ser un número entero.`, 'error');
        return;
      }
      stats[stat.key] = value;
    }
    const catchRate = readInteger(this.catchRateInput);
    const baseExperience = readInteger(this.baseExpInput);
    const cycles = readInteger(this.cyclesInput);
    if (catchRate === null || baseExperience === null || cycles === null) {
      this.setStatus('Tasa de captura, experiencia base y ciclos deben ser números enteros.', 'error');
      return;
    }
    if (form.learnset.length === 0) {
      this.setStatus('Añade al menos un movimiento de aprendizaje.', 'error');
      return;
    }
    if (form.learnset.some((entry) => entry.level === null || !Number.isInteger(entry.level))) {
      this.setStatus('Los niveles de aprendizaje deben ser números enteros.', 'error');
      return;
    }
    if (form.evolutions.some((entry) => entry.level === null || !Number.isInteger(entry.level))) {
      this.setStatus('Los niveles de evolución deben ser números enteros.', 'error');
      return;
    }
    const creature: CreatureDef = {
      ...form,
      baseStats: stats,
      catchRate,
      baseExperience,
      breeding: { ...form.breeding, cycles },
      learnset: form.learnset.map((entry) => ({ ...entry, level: entry.level })),
      evolutions: form.evolutions.map((entry) => ({ ...entry, level: entry.level })),
    };
    const result = saveCreature(
      project,
      this.editingId,
      creature,
      this.options.getKnownResources?.(),
    );
    if (!result.ok) {
      this.setStatus(`No se aplicó: ${result.error}`, 'error');
      return;
    }
    const wasNew = this.editingId === null;
    const applied = this.options.applyProject(
      result.project,
      `Criatura «${result.creature.name}» guardada en el borrador.`,
    );
    if (!applied.ok) {
      this.setStatus(`No se aplicó: ${applied.error ?? 'proyecto inválido'}`, 'error');
      return;
    }
    this.project = result.project;
    this.selectedId = result.creature.id;
    this.editingId = result.creature.id;
    this.form = structuredClone(result.creature);
    this.dirty = false;
    this.setStatus(
      wasNew
        ? `Criatura «${result.creature.name}» añadida al borrador.`
        : `Criatura «${result.creature.name}» actualizada en el borrador.`,
      'ok',
    );
    this.options.onLog?.(
      wasNew
        ? `Criatura «${result.creature.name}» añadida al borrador.`
        : `Criatura «${result.creature.name}» actualizada en el borrador.`,
      'ok',
    );
    this.renderAll();
  }
}
