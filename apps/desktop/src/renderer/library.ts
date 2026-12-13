// SPDX-License-Identifier: GPL-3.0-only
import type { SearchItem, BookOut, ExportFormat } from '../shared/types.js';

export interface Entry {
  favorite: boolean;
  category: string;
  tags: string[];
  bookmarks: string[];
  minutes: number;
  followExport?: ExportFormat;
  checked?: number;
  result?: string;
  task?: string;
  title?: string;
}
export interface Sample { kind?: 'search' | 'probe'; ok: boolean; ms: number; time: number }
export interface Reader { size: number; spacing: number; theme: string }

let prefix = '';
let report: (error: string) => void = console.warn;
export function openLibrary(directory: string, onError: typeof report) {
  mirror = undefined;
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
    if (mirror) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void flushLibrary().catch(error => report('阅读偏好同步失败：' + String(error)));
      }, 250);
    }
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
export function addSample(id: string, ok: boolean, ms: number, kind: Sample['kind'] = 'probe') {
  write('quality:' + id, [{ kind, ok, ms: Math.round(ms), time: Date.now() }, ...samples(id)].slice(0, 20));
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

export function sourceScore(id: string): number | null {
  const history = samples(id);
  if (!history.length) return null;
  const passes = history.filter(sample => sample.ok);
  const reliability = (passes.length + 1.5) / (history.length + 2);
  const speed = passes.length
    ? passes.reduce((total, sample) => total + 2000 / (2000 + sample.ms), 0) / passes.length
    : 0;
  return Math.round(80 * reliability + 20 * speed);
}

export function chapterMatch<T extends { id: string; title: string; index: number }>(
  reference: { title: string; index: number }, original: T[], candidate: T[],
): T | undefined {
  const title = normalize(reference.title);
  const matches = (items: T[]) => items.filter(chapter => normalize(chapter.title) === title);
  const other = matches(candidate);
  const chapter = other[0];
  if (!title || matches(original).length !== 1 || other.length !== 1
    || chapter?.index !== reference.index
    || original.filter(item => item.index === reference.index).length !== 1
    || candidate.filter(item => item.index === reference.index).length !== 1) return undefined;
  return chapter;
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

export interface Position { chapter: string; offset: number }
export const position = (id: string) => read<Position | null>('position:' + id, null);
export const savePosition = (id: string, value: Position) => write('position:' + id, value);

let mirror: ((value: string) => Promise<unknown>) | undefined;
let pending: Promise<unknown> = Promise.resolve();
let timer: number | undefined;
const portable = (key: string) =>
  key === 'books' || key === 'reader' || key.startsWith('quality:') || key.startsWith('position:');

export async function syncLibrary(store: (value?: string) => Promise<string | null>) {
  const raw = await store();
  if (raw && localStorage.getItem(prefix + 'initialized') === null) {
    const snapshot = JSON.parse(raw) as Record<string, string>;
    for (const [key, value] of Object.entries(snapshot)) {
      if (!portable(key) || typeof value !== 'string' || localStorage.getItem(prefix + key) !== null) continue;
      const decoded = JSON.parse(value);
      if (key === 'books') {
        // The backup does not include tasks. Never poll a task from another library.
        for (const [, info] of decoded as [string, Entry][]) {
          if (info.task) { delete info.task; info.checked = 0; info.result = '等待检查'; }
        }
      }
      localStorage.setItem(prefix + key, JSON.stringify(decoded));
    }
  }
  localStorage.setItem(prefix + 'initialized', '1');
  mirror = store;
  await flushLibrary();
}

export async function flushLibrary() {
  window.clearTimeout(timer);
  const save = mirror;
  if (!save) throw new Error('阅读偏好尚未同步，无法创建完整备份。');
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix) && portable(key.slice(prefix.length))) {
      snapshot[key.slice(prefix.length)] = localStorage.getItem(key)!;
    }
  }
  const serialized = JSON.stringify(snapshot);
  pending = pending.catch(() => {}).then(() => save(serialized));
  await pending;
}
