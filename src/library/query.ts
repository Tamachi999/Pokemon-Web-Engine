// Busqueda, filtros y utilidades de texto de la biblioteca (logica pura).

import type { ResourceCategory } from '../assets/library';
import { categoryLabel } from './catalog';
import type { LibraryItem } from './model';

export interface LibraryFilter {
  readonly query: string;
  readonly category: ResourceCategory | 'all';
  readonly tag: string | null;
  readonly favoritesOnly: boolean;
}

export const DEFAULT_LIBRARY_FILTER: LibraryFilter = {
  query: '',
  category: 'all',
  tag: null,
  favoritesOnly: false,
};

/** Minusculas, sin tildes y con espacios normalizados para buscar de forma tolerante. */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Convierte "héroe, NPC, 16x16" en etiquetas limpias sin duplicados. */
export function parseTagInput(input: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input.split(',')) {
    const tag = raw.trim().replace(/^#+/, '').trim();
    if (!tag) continue;
    const key = normalizeSearchText(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function filterLibraryItems(
  items: readonly LibraryItem[],
  filter: LibraryFilter,
  favorites: ReadonlySet<string>,
): LibraryItem[] {
  const tokens = normalizeSearchText(filter.query).split(' ').filter(Boolean);
  const tagKey = filter.tag ? normalizeSearchText(filter.tag) : null;

  return items.filter((item) => {
    if (filter.category !== 'all' && item.category !== filter.category) return false;
    if (filter.favoritesOnly && !favorites.has(item.id)) return false;
    if (tagKey && !item.tags.some((tag) => normalizeSearchText(tag) === tagKey)) return false;
    if (tokens.length === 0) return true;
    const haystack = normalizeSearchText(
      [item.name, item.description, item.id, item.category, categoryLabel(item.category), item.license, ...item.tags].join(
        ' ',
      ),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

/** Etiquetas unicas de un conjunto de recursos (sin distinguir mayusculas ni tildes). */
export function collectTags(items: readonly LibraryItem[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of items) {
    for (const tag of item.tags) {
      const key = normalizeSearchText(tag);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags.sort((a, b) => a.localeCompare(b, 'es'));
}
