// SPDX-License-Identifier: GPL-3.0-only
import { BOOK_STATUS_LABEL } from '../../shared/types.js';
import { previewEdition, saveBackupSource, type EditionRef, type EditionPreview } from '../api.js';
import { el, replace } from '../dom.js';

export function showEditions(choices: { name: string; reference: EditionRef }[],
                             current: number, backupBook?: string) {
  const table = el('div', { class: 'edition-table' });
  const message = el('p', { class: 'status', role: 'status' });
  const dialog = el('dialog', { class: 'modal edition-dialog', 'aria-label': '书源目录对比' },
    el('div', { class: 'detail-header' }, el('h2', {}, '书源目录对比'),
      el('button', { class: 'btn btn-sm', onclick: () => dialog.close() }, '关闭')),
    table, message);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  function column(choice: typeof choices[number], i: number) {
    const body = el('div', { class: 'stack' });
    const section = el('section', { class: 'panel-box' }, el('h3', { class: 'card-title' }, choice.name), body);
    const load = el('button', { class: 'btn btn-sm', onclick: () => void refresh() }, '读取目录');
    body.append(load);

    function render(edition: EditionPreview) {
      const summary = [edition.author ?? '佚名', BOOK_STATUS_LABEL[edition.status] ?? edition.status,
        edition.count + ' 章'].join(' · ');
      const issues = [
        [edition.duplicate_titles, '重复标题'],
        [edition.duplicate_indices, '疑似重复章号'],
        [edition.duplicate_urls, '重复链接'],
        [edition.out_of_order, '疑似顺序异常'],
        [edition.gaps, '疑似缺章'],
      ].filter(([count]) => Number(count) > 0).map(([count, label]) => String(label) + ' ' + count);
      const rows = el('div', { class: 'edition-chapters', tabindex: 0 });
      const all = el('button', { class: 'btn btn-sm' }, '显示完整目录');
      const appendRows = (entries: EditionPreview['chapters']) => {
        const fragment = document.createDocumentFragment();
        for (const chapter of entries) fragment.append(el('p', {}, '#' + chapter.index + ' ' + chapter.title));
        rows.replaceChildren(fragment);
      };
      const slice = edition.chapters.slice(-10);
      appendRows(slice);
      all.onclick = () => {
        const showingAll = all.textContent === '收起目录';
        appendRows(showingAll ? slice : edition.chapters);
        all.textContent = showingAll ? '显示完整目录' : '收起目录';
      };
      const save = el('button', { class: 'btn btn-sm primary', onclick: async () => {
        if (!backupBook) return;
        save.disabled = true;
        try {
          await saveBackupSource(backupBook, choice.reference);
          message.textContent = '已将「' + choice.name + '」设为备用书源';
          save.textContent = '已设为备用';
        } catch (error) {
          message.textContent = String(error);
        } finally { save.disabled = false; }
      } }, '确认为备用书源');
      replace(body,
        el('strong', {}, edition.title), el('p', { class: 'card-meta' }, summary),
        issues.length ? el('p', { class: 'warn' }, issues.join(' · ')) : null,
        rows, ...(edition.count > 10 ? [all] : []),
        backupBook && edition.count > 0 ? save : null);
    }

    async function refresh() {
      replace(body, el('p', { class: 'muted' }, '读取中…'));
      try { render(await previewEdition(choice.reference)); }
      catch (error) { replace(body, el('p', { class: 'error' }, String(error)), load); }
    }
    if (i === current) void refresh();
    return section;
  }
  if (backupBook) message.textContent = '确认后，下载失败且能明确匹配的章节可由此版本补齐。每本书保存一个备用书源。';
  table.append(...choices.map(column));
}
