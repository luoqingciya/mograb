// SPDX-License-Identifier: GPL-3.0-only
import type { ExportFormat } from '../shared/types.js';
import { isTerminal, TASK_STATUS_LABEL } from '../shared/types.js';
import { ApiError, createTask, followNotification, getBook, getTask, listTasks, updateBook } from './api.js';
import { changeBooks, entries, entry } from './library.js';

type Notify = (message: string, kind?: 'info' | 'error') => void;
let notify: Notify = () => {};
let busy = false;

function announce(message: string, failed = false) {
  notify(message, failed ? 'error' : 'info');
  if (!window.__TAURI__) return;
  void followNotification(message).catch(error => console.warn('系统通知发送失败', error));
}

export function subscribeBook(id: string, title: string, minutes: number) {
  if (!changeBooks([id], { minutes, title, checked: 0, result: minutes ? '等待检查' : '已停止追更' })) return;
  if (minutes) void tick();
}

export function setFollowExport(id: string, format: ExportFormat | undefined) {
  changeBooks([id], { followExport: format });
}

export async function checkFollowNow(bookId?: string) {
  return tick(Date.now(), bookId ?? true);
}

export async function tick(now = Date.now(), force: string | boolean = false) {
  if (busy) {
    if (force) notify('正在检查追更，请稍后再试');
    return;
  }
  busy = true;
  try {
    for (const [id, snapshot] of entries()) {
      if (typeof force === 'string' && force !== id) continue;
      if (!snapshot.minutes && !snapshot.task) continue;
      const info = entry(id);
      const title = '《' + (info.title ?? id) + '》';
      try {
        if (info.task) {
          const task = await getTask(info.task);
          if (!isTerminal(task.status)) {
            const result = '追更' + TASK_STATUS_LABEL[task.status];
            if (info.result !== result) changeBooks([id], { result });
            continue;
          }
          const exported = typeof task.params?.path === 'string' ? '，已导出至 ' + task.params.path : '';
          const error = task.error_message ? '，' + task.error_message : '';
          const result = '追更' + TASK_STATUS_LABEL[task.status] + '，下载 ' + task.completed + ' 章，失败 ' + task.failed + ' 章' + exported + error;
          changeBooks([id], { task: undefined, result });
          announce(title + result, task.status !== 'success' || task.failed > 0);
          continue;
        }
        if (!info.minutes || (!force && info.checked && now - info.checked < info.minutes * 60000)) continue;
        if (!changeBooks([id], { checked: now, result: '检查中…' })) continue;
        const book = await getBook(id);
        if (!entry(id).minutes) continue;
        if (book.status === 'completed') {
          changeBooks([id], { minutes: 0, result: '书籍已完结，已停止追更' });
          notify(title + '已完结，已停止追更');
          continue;
        }
        const plan = await updateBook(id, true);
        if (!entry(id).minutes) continue;
        if (!plan.to_download) {
          changeBooks([id], { result: '已是最新' });
          continue;
        }
        const tasks = await listTasks(200);
        if (!entry(id).minutes) continue;
        if (tasks.some(t => t.book_id === id && !isTerminal(t.status) &&
          (t.type === 'download_book' || t.type === 'update_book'))) {
          changeBooks([id], { result: '已有下载任务，本轮跳过' });
          continue;
        }
        const format = entry(id).followExport;
        const params = format ? { auto_export: true, format } : undefined;
        const task = await createTask({ type: 'update_book', bookId: id, params });
        changeBooks([id], { task: task.id, result: '已排队更新 ' + plan.to_download + ' 章' });
      } catch (error) {
        const result = '追更失败：' + String(error);
        if (info.task && !(error instanceof ApiError && error.code === 'TASK_NOT_FOUND')) {
          if (entry(id).result !== result) changeBooks([id], { result });
          continue;
        }
        changeBooks([id], { task: undefined, result });
        announce(title + result, true);
      }
    }
  } finally { busy = false; }
}

export function startFollow(onNotify: Notify) {
  notify = onNotify;
  window.addEventListener('mograb-follow-now', () => void checkFollowNow());
  window.addEventListener('mograb-follow-tick', () => void tick());
  void tick();
}
