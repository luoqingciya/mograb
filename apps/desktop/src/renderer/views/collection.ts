// SPDX-License-Identifier: GPL-3.0-only
import type { BookOut } from '../../shared/types.js';
import { BOOK_STATUS_LABEL, formatWordCount } from '../../shared/types.js';
import { el, replace } from '../dom.js';
import { changeBooks, entries, entry, organize, type Entry } from '../library.js';

function editMetadata(ids: string[]) {
  const single = ids.length === 1 ? entry(ids[0]!) : null;
  const category = el('input', { class: 'input', value: single?.category ?? '', placeholder: '分类，如科幻' });
  const tags = el('input', { class: 'input', value: single?.tags.join('，') ?? '', placeholder: '标签，用逗号分隔' });
  const dialog = el('dialog', { class: 'modal' });
  const form = el('form', { class: 'stack' },
    el('h2', {}, '整理 ' + ids.length + ' 本书'),
    single ? null : el('p', { class: 'hint' }, '填写的字段将覆盖所选书籍的对应内容，留空保留原值。'),
    el('label', { class: 'stack' }, '分类', category),
    el('label', { class: 'stack' }, '标签', tags),
    el('div', { class: 'detail-actions' },
      el('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, '取消'),
      el('button', { type: 'submit', class: 'btn primary' }, '保存')));
  form.onsubmit = event => {
    event.preventDefault();
    const patch: Partial<Entry> = {};
    if (single || category.value.trim()) patch.category = category.value.trim();
    if (single || tags.value.trim()) patch.tags = [...new Set(tags.value.split(/[,，]/).map(t => t.trim()).filter(Boolean))];
    if (changeBooks(ids, patch)) dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
}

export function collection(open: (id: string) => void, limit: HTMLSelectElement, reload: () => void) {
  const search = el('input', { class: 'input', type: 'search', placeholder: '书名、作者、分类或标签' });
  const filter = el('select', { class: 'input compact', 'aria-label': '筛选书架' });
  const order = el('select', { class: 'input compact', 'aria-label': '排序' },
    el('option', { value: 'updated' }, '最近更新'),
    el('option', { value: 'added' }, '最近入库'),
    el('option', { value: 'title' }, '书名顺序'),
    el('option', { value: 'words' }, '字数最多'));
  const list = el('div', { class: 'results' });
  const selected = new Set<string>();
  const bulk = el('div', { class: 'toolbar bulk' });
  const element = el('div', {},
    el('div', { class: 'detail-header' },
      el('h1', {}, '书架'),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: reload }, '刷新')),
    el('div', { class: 'toolbar library-tools' }, search, filter, order, limit),
    bulk, list);
  let books: BookOut[] = [];
  let visible: BookOut[] = [];

  function paintBulk() {
    const all = visible.length > 0 && selected.size === visible.length;
    bulk.classList.toggle('has-selection', selected.size > 0);
    replace(bulk, el('label', { class: 'check-label' }, el('input', { type: 'checkbox', checked: all, disabled: !visible.length,
      onchange: () => {
        selected.clear();
        if (!all) visible.forEach(b => selected.add(b.id));
        paint();
      } }), '全选'),
      el('span', { class: 'muted' }, selected.size ? '已选 ' + selected.size + ' 本' : '共 ' + visible.length + ' 本'),
      ...(!selected.size ? [] : [
        el('button', { class: 'btn btn-sm', onclick: () => editMetadata([...selected]) }, '分类与标签'),
        ...[true, false].map(favorite => el('button', { class: 'btn btn-sm',
          onclick: () => changeBooks([...selected], { favorite }) }, favorite ? '收藏' : '取消收藏')),
      ]));
  }

  function paint() {
    const data = entries();
    const previous = filter.value;
    const categories = new Set<string>();
    const tags = new Set<string>();
    for (const book of books) {
      const info = data.get(book.id);
      if (info?.category) categories.add(info.category);
      info?.tags.forEach(t => tags.add(t));
    }
    replace(filter, el('option', { value: '' }, '全部书籍'),
      el('option', { value: 'favorite' }, '我的收藏'),
      el('option', { value: 'follow' }, '自动追更'),
      ...[...categories].sort().map(c => el('option', { value: 'category:' + c }, '分类 · ' + c)),
      ...[...tags].sort().map(t => el('option', { value: 'tag:' + t }, '标签 · ' + t)));
    filter.value = previous;
    if (filter.selectedIndex < 0) filter.selectedIndex = 0;
    visible = organize(books, data, filter.value, order.value, search.value);
    const ids = new Set(visible.map(b => b.id));
    for (const id of selected) if (!ids.has(id)) selected.delete(id);
    paintBulk();
    if (!visible.length) {
      replace(list, el('div', { class: 'empty-state' }, books.length ? '没有匹配的书籍。' : '书架还是空的，先去搜索下载一本书吧。'));
      return;
    }
    replace(list, ...visible.map(book => {
      const info = data.get(book.id);
      const checkbox = el('input', { type: 'checkbox', checked: selected.has(book.id), 'aria-label': '选择' + book.title });
      checkbox.onchange = () => {
        if (checkbox.checked) selected.add(book.id);
        else selected.delete(book.id);
        paintBulk();
      };
      return el('article', { class: 'card book-card' }, checkbox,
        el('div', { class: 'card-main' },
          el('div', { class: 'card-title-row' }, el('span', { class: 'card-title' }, book.title),
            el('span', { class: 'badge' }, BOOK_STATUS_LABEL[book.status] ?? book.status),
            info?.minutes ? el('span', { class: 'badge ok' }, '追更中') : null),
          el('div', { class: 'card-meta' }, [book.author ?? '佚名', book.source_id,
            book.chapter_count + ' 章', formatWordCount(book.word_count)].join(' · ')),
          book.latest_chapter ? el('div', { class: 'card-sub' }, '最新：' + book.latest_chapter) : null,
          info ? el('div', { class: 'card-sub' }, [info.category, ...info.tags.map(t => '#' + t),
            info.minutes || info.task ? info.result : ''].filter(Boolean).join('  ')) : null),
        el('div', { class: 'card-actions' },
          el('button', { class: 'btn btn-sm', 'aria-pressed': String(!!info?.favorite),
            onclick: () => changeBooks([book.id], { favorite: !info?.favorite }) }, info?.favorite ? '★ 已收藏' : '☆ 收藏'),
          el('button', { class: 'btn btn-sm', onclick: () => editMetadata([book.id]) }, '整理'),
          el('button', { class: 'btn primary btn-sm', onclick: () => open(book.id) }, '阅读 / 管理')));
    }));
  }
  search.oninput = filter.onchange = order.onchange = () => { selected.clear(); paint(); };
  return { element, paint, setBooks(items: BookOut[]) { books = items; paint(); } };
}
