// SPDX-License-Identifier: GPL-3.0-only
import type { SearchItem, BookOut } from '../shared/types.js';

export interface Entry {
  favorite: boolean;
  category: string;
  tags: string[];
  bookmarks: string[];
  minutes: number;
  checked?: number;
  result?: string;
  task?: string;
  title?: string;
}
export interface Sample { ok: boolean; ms: number; time: number }
export interface Reader { size: number; spacing: number; theme: string }

let prefix = '';
let report: (error: string) => void = console.warn;
export function openLibrary(directory: string, onError: typeof report) {
  prefix = 'mograb.library.v1:' + encodeURIComponent(directory) + ':';
  report = onError;
}

function read<T>(key: string, fallback: T): T {
  if (!prefix) return fallback;
  try {
    const value = localStorage.getItem(prefix + key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    report('无法读取本地偏好，请检查 WebView 存储。');
    return fallback;
  }
}

function write(key: string, data: unknown) {
  try {
    if (!prefix) throw new Error();
    localStorage.setItem(prefix + key, JSON.stringify(data));
    return true;
  } catch {
    report('本地偏好保存失败，请检查存储空间。');
    return false;
  }
}

export const entries = () => new Map(read<[string, Entry][]>('books', []));
export const emptyEntry = (): Entry => ({
  favorite: false, category: '', tags: [], bookmarks: [], minutes: 0,
});
export const entry = (id: string) => entries().get(id) ?? emptyEntry();
export function changeBooks(ids: string[], patch: Partial<Entry>) {
  const data = entries();
  for (const id of ids) data.set(id, { ...emptyEntry(), ...data.get(id), ...patch });
  if (!write('books', [...data])) return false;
  window.dispatchEvent(new Event('library-change'));
  return true;
}

export const readerPrefs = () => read<Reader>('reader', { size: 17, spacing: 1.9, theme: 'auto' });
export const saveReader = (prefs: Reader) => write('reader', prefs);
export const samples = (id: string) => read<Sample[]>('quality:' + id, []);
export function addSample(id: string, ok: boolean, ms: number) {
  write('quality:' + id, [{ ok, ms: Math.round(ms), time: Date.now() }, ...samples(id)].slice(0, 20));
}
export function quality(id: string) {
  const data = samples(id);
  if (!data.length) return '';
  const passed = data.filter(s => s.ok);
  const avg = passed.length ? Math.round(passed.reduce((n, s) => n + s.ms, 0) / passed.length) : null;
  return [data[0]?.ok ? '可用' : '不可用', avg === null ? '' : avg + ' ms',
    '成功 ' + passed.length + '/' + data.length + '（' + Math.round(passed.length * 100 / data.length) + '%）']
    .filter(Boolean).join(' · ');
}

const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export function workKey(item: Pick<SearchItem, 'author' | 'title' | 'source_id' | 'url'>) {
  const author = normalize(item.author ?? '');
  return !author || ['未知', '佚名', '未知作者', '匿名'].includes(author)
    ? JSON.stringify([item.source_id, item.url, null])
    : JSON.stringify([normalize(item.title), author]);
}

export function groupResults(items: SearchItem[]) {
  const groups = new Map<string, SearchItem[]>();
  for (const item of items) {
    const key = workKey(item);
    const group = groups.get(key) ?? [];
    if (!group.some(i => i.source_id === item.source_id && i.url === item.url)) group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function organize(books: BookOut[], data: Map<string, Entry>, filter: string, order: string, keyword: string) {
  const query = normalize(keyword);
  return books.filter(book => {
    const info = data.get(book.id) ?? emptyEntry();
    if (filter === 'favorite' && !info.favorite) return false;
    if (filter === 'follow' && !info.minutes && !info.task) return false;
    if (filter.startsWith('category:') && info.category !== filter.slice(9)) return false;
    if (filter.startsWith('tag:') && !info.tags.includes(filter.slice(4))) return false;
    return [book.title, book.author ?? '', info.category, ...info.tags].some(s => normalize(s).includes(query));
  }).sort((a, b) => {
    if (order === 'title') return a.title.localeCompare(b.title, 'zh-CN');
    if (order === 'words') return b.word_count - a.word_count;
    if (order === 'added') return b.created_at.localeCompare(a.created_at);
    return b.updated_at.localeCompare(a.updated_at);
  });
}
