// Parser del DSL controlado de scripts de evento (Fase 6, D-030).
// Sin eval ni acceso al navegador: solo comandos de la lista blanca.

import {
  EVENT_VARIABLE_MAX,
  EVENT_VARIABLE_PATTERN,
  RPG_ID_PATTERN,
  RPG_MAX_MONEY,
  BATTLE_STATUSES,
} from '../projects/model';
import type { Direction } from '../shared/grid';

export const SCRIPT_MAX_LINES = 80;
export const SCRIPT_MAX_LENGTH = 12_000;
export const SCRIPT_MAX_DEPTH = 8;
export const SCRIPT_MAX_TEXT = 200;
export const SCRIPT_MAX_ACTIONS = 100;

export type ScriptAction =
  | { readonly kind: 'dialogue'; readonly text: string }
  | { readonly kind: 'give-item'; readonly itemId: string; readonly quantity: number }
  | { readonly kind: 'give-money'; readonly amount: number }
  | { readonly kind: 'set-variable'; readonly name: string; readonly mode: 'set' | 'add'; readonly value: number }
  | { readonly kind: 'start-battle'; readonly battleId: string }
  | { readonly kind: 'play-sound'; readonly resourceId: string }
  | { readonly kind: 'play-animation'; readonly animationKey: string; readonly tileX: number; readonly tileY: number }
  | { readonly kind: 'teleport'; readonly mapId: string; readonly tileX: number; readonly tileY: number; readonly direction?: Direction };

export type ScriptCondition =
  | { readonly kind: 'quest-completed'; readonly questId: string; readonly negated: boolean }
  | { readonly kind: 'has-item'; readonly itemId: string; readonly quantity: number; readonly negated: boolean }
  | { readonly kind: 'variable-equals'; readonly name: string; readonly value: number; readonly negated: boolean };

export type ScriptStep =
  | { readonly kind: 'action'; readonly line: number; readonly action: ScriptAction }
  | {
      readonly kind: 'if';
      readonly line: number;
      readonly condition: ScriptCondition;
      readonly thenSteps: readonly ScriptStep[];
      readonly elseSteps: readonly ScriptStep[];
    };

export type ScriptParseResult =
  | { readonly ok: true; readonly steps: readonly ScriptStep[]; readonly lineCount: number; readonly actionCount: number }
  | { readonly ok: false; readonly errors: readonly string[] };

interface Token {
  readonly value: string;
  readonly quoted: boolean;
}

function tokenize(line: string, lineNumber: number): { readonly ok: true; readonly tokens: readonly Token[] } | { readonly ok: false; readonly error: string } {
  const tokens: Token[] = [];
  let index = 0;
  while (index < line.length) {
    const char = line[index]!;
    if (char === ' ' || char === '\t') {
      index += 1;
      continue;
    }
    if (char === '"') {
      index += 1;
      let value = '';
      let closed = false;
      while (index < line.length) {
        const current = line[index]!;
        if (current === '\\') {
          const next = line[index + 1];
          if (next === undefined) break;
          if (next === 'n') value += '\n';
          else if (next === '"' || next === '\\') value += next;
          else return { ok: false, error: `Línea ${lineNumber}: escape no válido "\\${next}".` };
          index += 2;
          continue;
        }
        if (current === '"') {
          closed = true;
          index += 1;
          break;
        }
        value += current;
        index += 1;
      }
      if (!closed) return { ok: false, error: `Línea ${lineNumber}: falta la comilla de cierre.` };
      if (index < line.length && line[index] !== ' ' && line[index] !== '\t') {
        return { ok: false, error: `Línea ${lineNumber}: falta un espacio después de la cadena.` };
      }
      tokens.push({ value, quoted: true });
      continue;
    }
    let start = index;
    while (index < line.length && line[index] !== ' ' && line[index] !== '\t') index += 1;
    tokens.push({ value: line.slice(start, index), quoted: false });
  }
  return { ok: true, tokens };
}

function parseIntegerToken(token: Token | undefined, label: string, lineNumber: number): number | string {
  if (!token || token.quoted) return `Línea ${lineNumber}: ${label} debe ser un número entero.`;
  if (!/^-?\d+$/.test(token.value)) return `Línea ${lineNumber}: ${label} debe ser un número entero.`;
  const value = Number(token.value);
  if (!Number.isSafeInteger(value)) return `Línea ${lineNumber}: ${label} está fuera de rango.`;
  return value;
}

function parseVariableName(token: Token | undefined, lineNumber: number): string | string {
  if (!token || token.quoted) return `Línea ${lineNumber}: falta el nombre de la variable.`;
  if (!EVENT_VARIABLE_PATTERN.test(token.value)) {
    return `Línea ${lineNumber}: variable no válida "${token.value}" (minúsculas, números, guiones y guion bajo).`;
  }
  return token.value;
}

function parseRpgIdToken(token: Token | undefined, label: string, lineNumber: number): string | string {
  if (!token || token.quoted) return `Línea ${lineNumber}: falta ${label}.`;
  if (!RPG_ID_PATTERN.test(token.value)) return `Línea ${lineNumber}: ${label} no válido "${token.value}".`;
  return token.value;
}

function parseCoordinate(token: Token | undefined, label: string, lineNumber: number): number | string {
  const value = parseIntegerToken(token, label, lineNumber);
  if (typeof value === 'string') return value;
  if (value < 0 || value > 999) return `Línea ${lineNumber}: ${label} debe estar entre 0 y 999.`;
  return value;
}

function parseCondition(tokens: readonly Token[], lineNumber: number): ScriptCondition | string {
  let index = 0;
  let negated = false;
  if (tokens[index]?.value === 'not' && !tokens[index]?.quoted) {
    negated = true;
    index += 1;
  }
  const kind = tokens[index]?.value;
  index += 1;
  if (kind === 'quest-completed') {
    const questId = parseRpgIdToken(tokens[index], 'el ID de misión', lineNumber);
    if (typeof questId === 'string' && questId.startsWith('Línea')) return questId;
    if (index + 1 !== tokens.length) return `Línea ${lineNumber}: sobran argumentos en la condición.`;
    return { kind: 'quest-completed', questId, negated };
  }
  if (kind === 'has-item') {
    const itemId = parseRpgIdToken(tokens[index], 'el ID de objeto', lineNumber);
    if (typeof itemId === 'string' && itemId.startsWith('Línea')) return itemId;
    index += 1;
    let quantity = 1;
    if (tokens[index] !== undefined) {
      const parsed = parseIntegerToken(tokens[index], 'la cantidad', lineNumber);
      if (typeof parsed === 'string') return parsed;
      if (parsed < 1 || parsed > 99) return `Línea ${lineNumber}: la cantidad debe estar entre 1 y 99.`;
      quantity = parsed;
      index += 1;
    }
    if (index !== tokens.length) return `Línea ${lineNumber}: sobran argumentos en la condición.`;
    return { kind: 'has-item', itemId, quantity, negated };
  }
  if (kind === 'var-equals') {
    const name = parseVariableName(tokens[index], lineNumber);
    if (typeof name === 'string' && name.startsWith('Línea')) return name;
    index += 1;
    const value = parseIntegerToken(tokens[index], 'el valor de la variable', lineNumber);
    if (typeof value === 'string') return value;
    if (Math.abs(value) > EVENT_VARIABLE_MAX) return `Línea ${lineNumber}: el valor de la variable está fuera de rango.`;
    index += 1;
    if (index !== tokens.length) return `Línea ${lineNumber}: sobran argumentos en la condición.`;
    return { kind: 'variable-equals', name: name as string, value, negated };
  }
  return `Línea ${lineNumber}: condición desconocida. Usa quest-completed, has-item o var-equals.`;
}

function parseAction(tokens: readonly Token[], lineNumber: number): ScriptAction | string {
  const command = tokens[0];
  if (!command || command.quoted) return `Línea ${lineNumber}: comando vacío.`;
  const args = tokens.slice(1);
  const expectNoMore = (count: number): string | null => (args.length > count ? `Línea ${lineNumber}: sobran argumentos.` : null);
  switch (command.value) {
    case 'say': {
      if (args.length !== 1 || !args[0]!.quoted) return `Línea ${lineNumber}: say necesita un texto entre comillas.`;
      const text = args[0]!.value;
      if (text.trim().length === 0) return `Línea ${lineNumber}: el texto de say está vacío.`;
      if (text.length > SCRIPT_MAX_TEXT) return `Línea ${lineNumber}: el texto supera ${SCRIPT_MAX_TEXT} caracteres.`;
      return { kind: 'dialogue', text };
    }
    case 'give-item': {
      const itemId = parseRpgIdToken(args[0], 'el ID de objeto', lineNumber);
      if (typeof itemId === 'string' && itemId.startsWith('Línea')) return itemId;
      let quantity = 1;
      if (args[1] !== undefined) {
        const value = parseIntegerToken(args[1], 'la cantidad', lineNumber);
        if (typeof value === 'string') return value;
        if (value < 1 || value > 99) return `Línea ${lineNumber}: la cantidad debe estar entre 1 y 99.`;
        quantity = value;
      }
      if (args.length > 2) return `Línea ${lineNumber}: sobran argumentos.`;
      return { kind: 'give-item', itemId: itemId as string, quantity };
    }
    case 'money': {
      const amount = parseIntegerToken(args[0], 'la cantidad de dinero', lineNumber);
      if (typeof amount === 'string') return amount;
      if (amount < 1 || amount > RPG_MAX_MONEY) return `Línea ${lineNumber}: la cantidad de dinero no es válida.`;
      const extra = expectNoMore(1);
      return extra ?? { kind: 'give-money', amount };
    }
    case 'set':
    case 'add': {
      const name = parseVariableName(args[0], lineNumber);
      if (typeof name === 'string' && name.startsWith('Línea')) return name;
      const value = parseIntegerToken(args[1], 'el valor', lineNumber);
      if (typeof value === 'string') return value;
      if (Math.abs(value) > EVENT_VARIABLE_MAX) return `Línea ${lineNumber}: el valor está fuera de rango.`;
      const extra = expectNoMore(2);
      return extra ?? { kind: 'set-variable', name: name as string, mode: command.value === 'set' ? 'set' : 'add', value };
    }
    case 'battle': {
      const battleId = parseRpgIdToken(args[0], 'el ID de combate', lineNumber);
      if (typeof battleId === 'string' && battleId.startsWith('Línea')) return battleId;
      const extra = expectNoMore(1);
      return extra ?? { kind: 'start-battle', battleId: battleId as string };
    }
    case 'sound': {
      const resourceId = args[0];
      if (!resourceId || resourceId.quoted || resourceId.value.length === 0 || resourceId.value.length > 80) {
        return `Línea ${lineNumber}: sound necesita un ID de recurso.`;
      }
      const extra = expectNoMore(1);
      return extra ?? { kind: 'play-sound', resourceId: resourceId.value };
    }
    case 'animation': {
      const key = args[0];
      if (!key || key.quoted || key.value.length === 0 || key.value.length > 80) {
        return `Línea ${lineNumber}: animation necesita una clave de animación.`;
      }
      const tileX = parseCoordinate(args[1], 'la casilla X', lineNumber);
      if (typeof tileX === 'string') return tileX;
      const tileY = parseCoordinate(args[2], 'la casilla Y', lineNumber);
      if (typeof tileY === 'string') return tileY;
      const extra = expectNoMore(3);
      return extra ?? { kind: 'play-animation', animationKey: key.value, tileX, tileY };
    }
    case 'teleport': {
      const mapId = parseRpgIdToken(args[0], 'el ID de mapa', lineNumber);
      if (typeof mapId === 'string' && mapId.startsWith('Línea')) return mapId;
      const tileX = parseCoordinate(args[1], 'la casilla X', lineNumber);
      if (typeof tileX === 'string') return tileX;
      const tileY = parseCoordinate(args[2], 'la casilla Y', lineNumber);
      if (typeof tileY === 'string') return tileY;
      const directions: readonly string[] = ['up', 'down', 'left', 'right'];
      let direction: Direction | undefined;
      if (args[3] !== undefined) {
        if (args[3].quoted || !directions.includes(args[3].value)) {
          return `Línea ${lineNumber}: dirección no válida (up, down, left o right).`;
        }
        direction = args[3].value as Direction;
      }
      const extra = expectNoMore(4);
      return extra ?? { kind: 'teleport', mapId: mapId as string, tileX, tileY, ...(direction ? { direction } : {}) };
    }
    default:
      return `Línea ${lineNumber}: comando desconocido "${command.value}".`;
  }
}

/**
 * Parsea un script de eventos. Las referencias (objetos, mapas, combates,
 * scripts) se validan al validar el proyecto; aqui solo sintaxis y limites.
 */
export function parseScript(code: string): ScriptParseResult {
  const errors: string[] = [];
  if (typeof code !== 'string') return { ok: false, errors: ['El script debe ser texto.'] };
  if (code.length > SCRIPT_MAX_LENGTH) {
    return { ok: false, errors: [`El script supera ${SCRIPT_MAX_LENGTH} caracteres.`] };
  }
  const rawLines = code.split(/\r?\n/);
  const significant: { readonly text: string; readonly number: number }[] = [];
  rawLines.forEach((raw, index) => {
    const withoutComment = stripComment(raw);
    const text = withoutComment.trim();
    if (text.length > 0) significant.push({ text, number: index + 1 });
  });
  if (significant.length > SCRIPT_MAX_LINES) {
    return { ok: false, errors: [`El script tiene ${significant.length} líneas y el máximo es ${SCRIPT_MAX_LINES}.`] };
  }

  // Pila de bloques if/else/endif.
  type Frame = {
    readonly line: number;
    readonly condition: ScriptCondition | null;
    readonly thenSteps: ScriptStep[];
    elseSteps: ScriptStep[] | null;
  };
  const stack: Frame[] = [];
  const root: ScriptStep[] = [];
  const currentSteps = (): ScriptStep[] => {
    const top = stack[stack.length - 1];
    if (!top) return root;
    return top.elseSteps ?? top.thenSteps;
  };
  let actionCount = 0;

  for (const entry of significant) {
    const tokenized = tokenize(entry.text, entry.number);
    if (!tokenized.ok) {
      errors.push(tokenized.error);
      continue;
    }
    const tokens = tokenized.tokens;
    const head = tokens[0]!.value;
    if (head === 'if' && !tokens[0]!.quoted) {
      if (stack.length >= SCRIPT_MAX_DEPTH) {
        errors.push(`Línea ${entry.number}: anidamiento máximo de ${SCRIPT_MAX_DEPTH} bloques if.`);
        continue;
      }
      const condition = parseCondition(tokens.slice(1), entry.number);
      if (typeof condition === 'string') {
        errors.push(condition);
        continue;
      }
      stack.push({ line: entry.number, condition, thenSteps: [], elseSteps: null });
      continue;
    }
    if (head === 'else' && !tokens[0]!.quoted) {
      const top = stack[stack.length - 1];
      if (!top || top.elseSteps !== null) {
        errors.push(`Línea ${entry.number}: else sin if pendiente.`);
        continue;
      }
      if (tokens.length !== 1) {
        errors.push(`Línea ${entry.number}: else no admite argumentos.`);
        continue;
      }
      top.elseSteps = [];
      continue;
    }
    if (head === 'endif' && !tokens[0]!.quoted) {
      const top = stack.pop();
      if (!top) {
        errors.push(`Línea ${entry.number}: endif sin if pendiente.`);
        continue;
      }
      if (tokens.length !== 1) {
        errors.push(`Línea ${entry.number}: endif no admite argumentos.`);
      }
      if (top.condition === null) continue;
      const node: ScriptStep = {
        kind: 'if',
        line: top.line,
        condition: top.condition,
        thenSteps: top.thenSteps,
        elseSteps: top.elseSteps ?? [],
      };
      const parent = stack[stack.length - 1];
      const target = parent ? parent.elseSteps ?? parent.thenSteps : root;
      target.push(node);
      continue;
    }
    const action = parseAction(tokens, entry.number);
    if (typeof action === 'string') {
      errors.push(action);
      continue;
    }
    actionCount += 1;
    if (actionCount > SCRIPT_MAX_ACTIONS) {
      errors.push(`El script supera ${SCRIPT_MAX_ACTIONS} acciones.`);
      break;
    }
    currentSteps().push({ kind: 'action', line: entry.number, action });
  }
  for (const frame of stack) errors.push(`Línea ${frame.line}: if sin endif.`);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, steps: root, lineCount: significant.length, actionCount };
}

function stripComment(line: string): string {
  let inString = false;
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '#') return line.slice(0, index);
  }
  return line;
}

/** Comprueba que un estado sea un BattleStatus valido (para validadores/UI). */
export function isBattleStatus(value: unknown): boolean {
  return typeof value === 'string' && (BATTLE_STATUSES as readonly string[]).includes(value);
}
