// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { configure } from '../dist/renderer/api.js';
import { addSample, changeBooks, entry, entries, groupResults, openLibrary, organize,
  quality, readerPrefs, saveReader, samples } from '../dist/renderer/library.js';
import { tick } from '../dist/renderer/follow.js';

beforeEach(() => {
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v),
    key: i => [...store.keys()][i], get length() { return store.size; },
  } });
  globalThis.window = new EventTarget();
  configure('http://localhost/api/v1', 'test');
  openLibrary('test', assert.fail);
});

test('同名同作者跨源聚合，避免误合并作者未知、不同作者的作品', () => {
  const result = (source_id, author, title = '书名') => ({ title, author, source_id, url: source_id });
  const groups = groupResults([result('a', '甲'), result('a', '甲'), result('b', '甲 ', ' 书名'),
    result('c', '乙'), result('d', null), result('e', null)]);
  assert.deepEqual(groups.map(g => g.map(i => i.source_id)), [['a', 'b'], ['c'], ['d'], ['e']]);
});

test('批量分类、标签和收藏不覆盖书签，阅读偏好按数据目录隔离', () => {
  changeBooks(['a'], { bookmarks: ['ch1'] });
  changeBooks(['a', 'b'], { category: '小说', tags: ['科幻'], favorite: true });
  changeBooks(['b'], { favorite: false });
  const books = ['a', 'b'].map((id, word_count) => ({ id, title: id, word_count }));
  assert.deepEqual(organize(books, entries(), 'category:小说', 'words', '科幻').map(b => b.id), ['b', 'a']);
  assert.deepEqual(organize(books, entries(), 'favorite', 'title', '').map(b => b.id), ['a']);
  saveReader({ size: 20, theme: 'paper', spacing: 2.1 });
  openLibrary('other', assert.fail);
  assert.equal(entries().size, 0);
  assert.equal(readerPrefs().theme, 'auto');
  openLibrary('test', assert.fail);
  assert.deepEqual(entry('a').bookmarks, ['ch1']);
  assert.equal(readerPrefs().theme, 'paper');
});

test('只保留最近 20 次联网体检，平均耗时排除失败样本', () => {
  addSample('x', true, 900);
  for (let i = 0; i < 19; i++) addSample('x', true, 100);
  addSample('x', false, 5000);
  assert.equal(samples('x').length, 20);
  assert.equal(quality('x'), '不可用 · 100 ms · 成功 19/20（95%）');
});

test('定时追更串行检查、创建任务、记录终态，间隔内不重复调度', async t => {
  changeBooks(['a'], { minutes: 15, followExport: 'epub' });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname.split('/').pop();
    calls.push(path);
    if (path === 'a') return Response.json({ status: 'ongoing' });
    if (path === 'update') return Response.json({ to_download: 2 });
    if (path === 't1') return Response.json({ status: 'success', completed: 2, failed: 0 });
    if (init.method === 'POST') {
      const payload = JSON.parse(init.body);
      assert.equal(payload.type, 'update_book');
      assert.deepEqual(payload.params, { auto_export: true, format: 'epub' });
      return Response.json({ id: 't1' });
    }
    return Response.json([]);
  });
  await Promise.all([tick(1000), tick(1000)]);
  assert.equal(entry('a').task, 't1');
  await tick(31000);
  assert.match(entry('a').result, /下载 2 章/);
  assert.equal(entry('a').task, undefined);
  await tick(61000);
  assert.deepEqual(calls, ['a', 'update', 'tasks', 'tasks', 't1']);
});

test('取消追更、已有下载、没有新章节时均不创建任务', async t => {
  changeBooks(['a', 'b', 'c'], { minutes: 15 });
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/a/update')) changeBooks(['a'], { minutes: 0 });
    if (url.includes('/update')) return Response.json({ to_download: url.includes('/c/') ? 0 : 1 });
    return Response.json([{ type: 'download_book', book_id: 'b', status: 'running' }]);
  });
  await tick();
  assert.equal(entry('a').minutes, 0);
  assert.match(entry('b').result, /跳过/);
  assert.equal(entry('c').result, '已是最新');
  assert.equal(globalThis.fetch.mock.callCount(), 7);
});

test('重启后从本地任务 ID 恢复跟踪，终态通知只发送一次', async t => {
  changeBooks(['a'], { title: '示例', minutes: 15, checked: Date.now(), task: 'saved' });
  openLibrary('test', assert.fail);
  const messages = [];
  const { startFollow } = await import('../dist/renderer/follow.js');
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.endsWith('/tasks/saved'));
    return Response.json({ status: 'success', completed: 1, failed: 0 });
  });
  startFollow(message => messages.push(message));
  await new Promise(resolve => setImmediate(resolve));
  await tick();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /示例.*下载 1 章/);
  assert.equal(entry('a').task, undefined);
});

test('迁移阅读位置、书签和排版，不跟踪备份前的排队任务', async () => {
  const { savePosition, position, syncLibrary } = await import('../dist/renderer/library.js');
  window.clearTimeout = clearTimeout;
  window.setTimeout = setTimeout;
  changeBooks(['b'], { minutes: 60, bookmarks: ['c'], task: 'stale' });
  savePosition('b', { chapter: 'c', offset: 501 });
  saveReader({ size: 18, theme: 'paper', spacing: 1.9 });
  let state = null;
  const store = async value => {
    if (value !== undefined) state = value;
    return state;
  };
  await syncLibrary(store);
  openLibrary('restored', assert.fail);
  await syncLibrary(store);
  assert.deepEqual(position('b'), { chapter: 'c', offset: 501 });
  assert.deepEqual(entry('b').bookmarks, ['c']);
  assert.equal(entry('b').minutes, 60);
  assert.equal(entry('b').task, undefined);
  assert.equal(readerPrefs().theme, 'paper');
});

test('手动检查可跳过间隔，已完结书籍停止追更', async t => {
  changeBooks(['a'], { minutes: 15, checked: 1000 });
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url, /books\/a$/);
    return Response.json({ status: 'completed' });
  });
  await tick(2000);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  await tick(2000, true);
  assert.equal(globalThis.fetch.mock.callCount(), 1);
  assert.equal(entry('a').minutes, 0);
  assert.match(entry('a').result, /已完结/);
});

test('书源评分综合成功率与耗时，未采样时不评分', async () => {
  const { sourceScore } = await import('../dist/renderer/library.js');
  assert.equal(sourceScore('unrated'), null);
  for (let i = 0; i < 4; i++) {
    addSample('fast', true, 100, 'search');
    addSample('slow', true, 4000);
    addSample('unreliable', i === 0, 10, 'search');
  }
  assert.ok(sourceScore('fast') > sourceScore('slow'));
  assert.ok(sourceScore('slow') > sourceScore('unreliable'));
});

test('本地换源仅跳转到序号和标题都唯一吻合的章节', async () => {
  const { chapterMatch } = await import('../dist/renderer/library.js');
  const source = { id: 'original', title: '第一章', index: 0 };
  const target = { id: 'target', title: ' 第一章 ', index: 0 };
  assert.equal(chapterMatch(source, [source], [target]), target);
  assert.equal(chapterMatch(source, [source], [{ ...target, index: 1 }]), undefined);
  assert.equal(chapterMatch(source, [source], [target, { ...target, id: 'duplicate', index: 1 }]), undefined);
});
