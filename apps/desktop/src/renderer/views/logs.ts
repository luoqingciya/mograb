// SPDX-License-Identifier: GPL-3.0-only
import { readLogs } from '../api.js';
import { el, limitSelect } from '../dom.js';
import type { View } from './view.js';

export function createLogsView(): View {
  const target = el('select', { class: 'input compact', 'aria-label': '日志类型' },
    el('option', { value: 'app' }, '应用日志'),
    el('option', { value: 'task' }, '任务日志'),
    el('option', { value: 'source' }, '书源日志'));
  const lines = limitSelect(50, 1000);
  const follow = el('input', { type: 'checkbox' });
  const filter = el('input', { class: 'input', type: 'search', placeholder: '筛选日志内容' });
  const output = el('pre', { class: 'console log-output', tabindex: 0 });
  let raw = '';
  let revision = 0;
  let timer: number | undefined;

  function paint() {
    const term = filter.value.trim().toLowerCase();
    output.textContent = raw ? raw.split('\n').filter(line =>
      line.toLowerCase().includes(term)).join('\n') || '没有匹配的日志' : '暂无日志';
    if (follow.checked) output.scrollTop = output.scrollHeight;
  }

  async function refresh() {
    window.clearTimeout(timer);
    const id = ++revision;
    try {
      const result = await readLogs(target.value, Number(lines.value));
      if (id !== revision) return;
      raw = result;
      paint();
    } catch (error) {
      if (id !== revision) return;
      raw = '';
      output.textContent = String(error);
      follow.checked = false;
    }
    if (follow.checked) timer = window.setTimeout(refresh, 1500);
  }
  filter.oninput = paint;
  target.onchange = lines.onchange = follow.onchange = refresh;
  const element = el('section', { class: 'view' },
    el('div', { class: 'detail-header' },
      el('div', {},
        el('h1', {}, '运行日志'),
        el('p', { class: 'hint' }, '读取本地日志末尾最多 1 MiB，跟随时每 1.5 秒刷新。')),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: refresh }, '刷新')),
    el('div', { class: 'toolbar' }, target, lines, filter, el('label', { class: 'check-label' }, follow, '跟随')),
    output);
  void refresh();
  return { element, dispose() { revision++; window.clearTimeout(timer); } };
}
