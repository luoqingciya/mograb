// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { configure, listBooks, listTasks, createTask, listTaskItems } from '../dist/renderer/api.js';

configure('http://localhost/api/v1', 'test');

test('书架按服务端上限分页并在末页停止', async t => {
  const pages = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const query = new URL(url).searchParams;
    pages.push([Number(query.get('limit')), Number(query.get('offset'))]);
    return Response.json(Array(pages.length === 1 ? 200 : 3).fill({}));
  });
  assert.equal((await listBooks(500)).length, 203);
  assert.deepEqual(pages, [[200, 0], [200, 200]]);
});

test('任务状态和子任务 ID 编码后发给本地服务', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return Response.json([]);
  });
  await listTasks(20, 'paused');
  await listTaskItems('a/b');
  assert.deepEqual(urls, [
    'http://localhost/api/v1/tasks?limit=20&status=paused',
    'http://localhost/api/v1/tasks/a%2Fb/items',
  ]);
});

test('下载任务保留导出选项与自定义文件名', async t => {
  const params = { auto_export: true, format: 'epub', target: '/tmp/书.epub' };
  t.mock.method(globalThis, 'fetch', async (_url, init) => Response.json(JSON.parse(init.body)));
  const task = await createTask({ type: 'download_book', bookId: 'book1', params });
  assert.equal(task.book_id, 'book1');
  assert.deepEqual(task.params, params);
});
