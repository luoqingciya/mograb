// SPDX-License-Identifier: GPL-3.0-only
import {
  ApiError, debugSourceDraft, readSourceDocument, saveSourceDocument, validateSourceDraft,
  type SourceDebugResult, type SourceDebugStage, type SourceDiagnostic, type SourceDocument,
} from '../api.js';
import { confirmAction, el, replace } from '../dom.js';

const tokenPattern = /"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|(?:^|\s)#.*$|[\w.-]+(?=\s*:)|\b(?:true|false|null)\b/gm;

function yamlEditor() {
  const lines = el('pre', { class: 'yaml-lines', 'aria-hidden': 'true' });
  const highlight = el('pre', { class: 'yaml-highlight', 'aria-hidden': 'true' });
  const input = el('textarea', {
    class: 'yaml-input', 'aria-label': '书源 YAML', wrap: 'off',
    spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off',
    placeholder: '粘贴 source.yaml 内容',
  });
  function syncScroll() {
    lines.scrollTop = input.scrollTop;
    highlight.scrollTop = input.scrollTop;
    highlight.scrollLeft = input.scrollLeft;
  }
  function paint() {
    const text = input.value;
    const tokens = document.createDocumentFragment();
    let cursor = 0;
    for (const match of text.matchAll(tokenPattern)) {
      const token = match[0];
      tokens.append(text.slice(cursor, match.index));
      const kind = token.trimStart().startsWith('#') ? 'comment'
        : /^["']/.test(token) ? 'string' : 'key';
      tokens.append(el('span', { class: 'yaml-' + kind }, token));
      cursor = match.index + token.length;
    }
    tokens.append(text.slice(cursor), '\n');
    highlight.replaceChildren(tokens);
    lines.textContent = text.split('\n').map((_, i) => i + 1).join('\n') + '\n';
    syncScroll();
  }
  input.addEventListener('input', paint);
  input.addEventListener('scroll', syncScroll);
  paint();

  function jump(line: number, column = 1) {
    const pieces = input.value.split('\n');
    const index = Math.min(Math.max(0, line - 1), pieces.length - 1);
    const start = pieces.slice(0, index).reduce((total, part) => total + part.length + 1, 0);
    const length = pieces[index]?.length ?? 0;
    input.focus({ preventScroll: true });
    input.setSelectionRange(start + Math.min(Math.max(0, column - 1), length), start + length);
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
    input.scrollTop = Math.max(0, index * lineHeight - input.clientHeight / 3);
    syncScroll();
  }

  return {
    input,
    element: el('div', { class: 'yaml-editor' }, lines, highlight, input),
    setText(value: string) { input.value = value; paint(); },
    jump,
  };
}

export function showSourceEditor(sourceId: string | undefined, saved: (id: string) => void) {
  const editor = yamlEditor();
  let baseline: SourceDocument | undefined;
  let initial = '';
  let busy = false;
  const fieldset = el('fieldset', { class: 'source-editor-fields', disabled: Boolean(sourceId) });
  const status = el('p', { role: 'status', class: 'status' });
  const diagnostics = el('ul', { class: 'draft-diagnostics' });
  const debugOutput = el('div', { class: 'debug-output' });
  const title = el('h2', {}, sourceId ? '编辑书源 · ' + sourceId : '新建书源草稿');

  const close = el('button', { class: 'btn btn-sm', onclick: () => void closeEditor() }, '关闭');
  const reload = el('button', { class: 'btn btn-sm', hidden: !sourceId, onclick: () => void load() }, '重新加载文件');
  const dialog = el('dialog', { class: 'modal source-editor-modal', 'aria-label': '书源编辑器' },
    el('div', { class: 'detail-header' }, title, el('div', { class: 'card-actions' }, reload, close)),
    status, fieldset);
  dialog.onclose = () => dialog.remove();
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    void closeEditor();
  });
  document.body.append(dialog);
  dialog.showModal();

  async function closeEditor() {
    if (busy) return;
    if (editor.input.value !== initial && !await confirmAction('当前草稿有未保存的修改。', '放弃修改')) return;
    dialog.close();
  }

  function setBusy(running: boolean) {
    busy = close.disabled = reload.disabled = running;
    fieldset.disabled = running || Boolean(sourceId && !baseline);
  }

  async function load() {
    if (!sourceId || busy) return;
    if (editor.input.value !== initial && !await confirmAction('重新加载会丢弃当前未保存的修改。', '重新加载')) return;
    setBusy(true);
    status.textContent = '正在读取书源文件…';
    try {
      baseline = await readSourceDocument(sourceId);
      initial = baseline.content;
      editor.setText(initial);
      replace(status, '已读取书源原文');
      replace(diagnostics);
      replace(debugOutput);
    } catch (error) { showError(error); }
    finally { setBusy(false); }
  }

  function renderDiagnostic(info: SourceDiagnostic) {
    const tone = info.severity === 'warning' ? 'warn' : info.severity === 'info' ? 'muted' : 'error';
    const location = info.line ? '第 ' + info.line + ' 行' + (info.column ? ' · 列 ' + info.column : '') : info.path;
    const line = info.line ?? findKeyLine(info.path);
    return el('li', { class: tone },
      line ? el('button', { class: 'btn btn-sm', onclick: () => editor.jump(line, info.column) }, location || '定位')
        : location ? el('code', {}, location) : null,
      el('span', {}, info.message),
      info.hint ? el('small', {}, info.hint) : null);
  }

  function findKeyLine(path?: string) {
    const name = path?.match(/(?:^|\.)([\w-]+)(?:\[\d+\])?$/)?.[1];
    if (!name) return undefined;
    const matches = editor.input.value.split('\n')
      .map((line, i) => ({ line, number: i + 1 }))
      .filter(entry => entry.line.trimStart().startsWith(name + ':'));
    return matches.length === 1 ? matches[0]?.number : undefined;
  }

  function showError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    replace(status, el('span', { class: 'error' }, message));
    const items = error instanceof ApiError ? error.details['errors'] : null;
    if (Array.isArray(items)) {
      replace(diagnostics, ...items.map(item => renderDiagnostic(typeof item === 'string' ? { message: item } : item)));
    }
  }

  async function check(save: boolean) {
    if (busy) return;
    setBusy(true);
    replace(diagnostics);
    status.textContent = '校验中…';
    try {
      const report = await validateSourceDraft(editor.input.value);
      replace(diagnostics, ...report.diagnostics.map(renderDiagnostic));
      const scope = report.domains.length ? ' · 允许联网 ' + report.domains.join('、') : '';
      if (!report.valid) {
        replace(status, el('span', { class: 'error' }, '草稿存在校验错误'));
        return;
      }
      if (!save) {
        replace(status, el('span', { class: 'ok' }, '校验通过 · ' + report.id + scope));
        return;
      }
      const previous = baseline?.domains ?? [];
      const added = report.domains.filter(domain => !previous.includes(domain));
      const removed = previous.filter(domain => !report.domains.includes(domain));
      if (added.length || removed.length) {
        const changes = [
          added.length ? '新增域名 ' + added.join('、') : '',
          removed.length ? '移除域名 ' + removed.join('、') : '',
        ].filter(Boolean).join('。');
        if (!await confirmAction('网络权限变更。' + changes + '。', '保存书源')) {
          replace(status, '已取消保存');
          return;
        }
      }
      baseline = await saveSourceDocument(editor.input.value, baseline);
      sourceId = baseline.id;
      reload.hidden = false;
      initial = baseline.content;
      title.textContent = '编辑书源 · ' + sourceId;
      replace(status, el('span', { class: 'ok' }, '已保存 · ' + sourceId + scope));
      saved(sourceId);
    } catch (error) { showError(error); }
    finally { setBusy(false); }
  }

  const stages: Record<SourceDebugStage, string> = { search: '搜索', book: '书籍详情', chapters: '章节目录', content: '正文' };
  const stage = el('select', { class: 'input compact', 'aria-label': '调试阶段' },
    ...Object.entries(stages).map(([value, label]) => el('option', { value }, label)));
  const value = el('input', { class: 'input', 'aria-label': '调试输入', placeholder: '搜索关键词' });
  const chapterIndex = el('input', { class: 'input', type: 'number', min: 0, step: 1, placeholder: '章节索引，可选',
    'aria-label': '章节索引', hidden: true });
  function updateStage() {
    chapterIndex.hidden = stage.value !== 'content';
    value.placeholder = stage.value === 'search' ? '搜索关键词' : stage.value === 'content' ? '章节链接' : '书籍详情页链接';
  }
  stage.onchange = updateStage;

  function nextStep(next: SourceDebugStage, url: string, index?: number) {
    stage.value = next;
    value.value = url;
    chapterIndex.value = index === undefined ? '' : String(index);
    updateStage();
    value.focus();
  }

  function renderDebug(result: SourceDebugResult, selected: SourceDebugStage) {
    const summary = el('p', { class: 'card-meta' },
      result.elapsed_ms + ' ms · ' + (result.content === null ? result.total + ' 条' : result.total + ' 字')
      + (result.shown < result.total ? ' · 预览前 ' + result.shown : ''));
    replace(debugOutput, summary);
    if (result.content !== null) {
      debugOutput.append(el('pre', { class: 'console' }, result.content || '未提取到正文'));
      return;
    }
    const next = selected === 'search' ? 'book' : selected === 'book' ? 'chapters' : 'content';
    for (const row of result.rows) {
      const url = row['url'];
      const index = row['index'];
      const name = typeof row['title'] === 'string' ? row['title'] : '查看提取字段';
      const detail = el('details', { class: 'result-row' },
        el('summary', {}, name), el('pre', { class: 'console' }, JSON.stringify(row, null, 2)));
      detail.open = result.rows.length === 1;
      debugOutput.append(el('div', { class: 'debug-result' }, detail,
        typeof url === 'string' ? el('button', { class: 'btn btn-sm',
          onclick: () => nextStep(next, url, typeof index === 'number' ? index : undefined) },
        '填入' + stages[next]) : null));
    }
  }

  async function run() {
    if (busy) return;
    const selected = stage.value as SourceDebugStage;
    const index = chapterIndex.valueAsNumber;
    if (!value.value.trim()) {
      replace(debugOutput, el('p', { class: 'error' }, '请输入关键词或链接'));
      return;
    }
    if (selected === 'content' && !chapterIndex.checkValidity()) {
      chapterIndex.reportValidity();
      return;
    }
    setBusy(true);
    replace(diagnostics);
    status.textContent = '正在联网调试…';
    replace(debugOutput);
    try {
      const result = await debugSourceDraft(editor.input.value, selected, value.value.trim(),
        selected === 'content' && Number.isFinite(index) ? index : undefined);
      renderDebug(result, selected);
      replace(status, el('span', { class: 'ok' }, '调试完成 · ' + stages[selected]));
    } catch (error) { showError(error); }
    finally { setBusy(false); }
  }

  editor.input.addEventListener('input', () => {
    replace(status, '草稿已修改');
    replace(diagnostics);
    replace(debugOutput);
  });
  fieldset.append(
    el('section', { class: 'draft-pane' },
      editor.element,
      el('div', { class: 'toolbar' },
        el('button', { class: 'btn', onclick: () => void check(false) }, '校验规则'),
        el('button', { class: 'btn primary', onclick: () => void check(true) }, '保存书源')),
      diagnostics),
    el('section', { class: 'debug-pane' },
      el('h3', { class: 'card-title' }, '在线调试'),
      el('p', { class: 'card-meta' }, '使用当前草稿和声明的网络权限，调试结果仅作预览。'),
      el('div', { class: 'stack' }, stage, value, chapterIndex,
        el('button', { class: 'btn', onclick: () => void run() }, '运行在线调试')),
      debugOutput));
  if (sourceId) void load();
}
