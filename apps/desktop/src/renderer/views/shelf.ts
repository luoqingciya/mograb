// SPDX-License-Identifier: GPL-3.0-only
//
// 书架与内置阅读器视图：书籍列表、详情、增量更新检查、导出作业、章节阅读。

import type {
  BookOut,
  ChapterDetailOut,
  ChapterSummaryOut,
  ExportFormat,
} from '../../shared/types.js';
import {
  BOOK_STATUS_LABEL,
  formatWordCount,
} from '../../shared/types.js';
import {
  ApiError,
  createExport,
  createTask,
  getBackupSource,
  saveBackupSource,
  getBook,
  getChapter,
  listBooks,
  listChapters,
  updateBook,
} from '../api.js';
import { el, exportOptions, limitSelect, replace } from '../dom.js';
import { collection } from './collection.js';
import { checkFollowNow, setFollowExport, subscribeBook } from '../follow.js';
import { changeBooks, chapterMatch, entry, readerPrefs, saveReader, workKey, position, savePosition } from '../library.js';
import type { View } from './view.js';

export interface ShelfInitialTarget {
  bookId: string;
  chapterId?: string;
}

export interface ShelfViewDeps {
  initial?: ShelfInitialTarget;
  onNotify(message: string, kind?: 'info' | 'error'): void;
  onAlternate(book: BookOut): void;
  onGoToTasks(): void;
}

export function createShelfView(deps: ShelfViewDeps): View {
  const root = el('section', { class: 'view' });
  let disposed = false;
  const limit = limitSelect(200, 500);
  limit.onchange = () => void loadShelf();
  const shelf = collection(id => void openBook(id), limit, () => void loadShelf());
  const prefs = readerPrefs();
  let updateFollow: (() => void) | undefined;
  function onChange() {
    if (root.contains(shelf.element)) shelf.paint();
    else updateFollow?.();
  }
  window.addEventListener('library-change', onChange);
  let editionBooks: Promise<BookOut[]> | undefined;
  let selectedBook: BookOut | null = null;
  let chapters: ChapterSummaryOut[] = [];
  let activeChapter: ChapterDetailOut | null = null;
  let detachReader = () => {};
  let request = 0;
  let chapterFilter = '';

  function formatError(err: unknown): string {
    return err instanceof ApiError ? `${err.message}（${err.code}）` : String(err);
  }

  async function loadShelf(): Promise<void> {
    replace(
      root,
      el('h1', {}, '书架'),
      el('p', { class: 'hint' }, '正在加载本地藏书…'),
    );
    try {
      const allBooks = await listBooks(Number(limit.value));
      if (disposed) return;
      editionBooks = Number(limit.value) === 500 ? Promise.resolve(allBooks) : undefined;
      shelf.setBooks(allBooks);
      replace(root, shelf.element);
    } catch (error) {
      if (disposed) return;
      replace(
        root,
        el('h1', {}, '书架'),
        el('p', { class: 'error' }, `加载书架失败：${formatError(error)}`),
      );
    }
  }

  async function openBook(bookId: string, chapterId?: string, transfer?: {
    from: ChapterSummaryOut[];
    chapter: Pick<ChapterSummaryOut, 'title' | 'index'>;
  }): Promise<void> {
    const seq = ++request;
    detachReader();
    replace(
      root,
      el('h1', {}, '书籍详情'),
      el('p', { class: 'hint' }, '正在加载目录…'),
    );
    try {
      const [book, toc] = await Promise.all([getBook(bookId), listChapters(bookId)]);
      if (disposed || seq !== request) return;
      selectedBook = book;
      chapters = toc;
      activeChapter = null;
      chapterFilter = '';

      if (transfer) {
        const matched = chapterMatch(transfer.chapter, transfer.from, toc);
        if (matched?.has_content) {
          await loadChapter(bookId, matched.id);
          return;
        }
        deps.onNotify('无法确认对应的已下载章节，请在目录中选择章节。');
      } else if (chapterId) {
        await loadChapter(bookId, chapterId);
        return;
      }
      renderBookDetail();
    } catch (error) {
      if (disposed || seq !== request) return;
      deps.onNotify(`打开书籍失败：${formatError(error)}`, 'error');
      await loadShelf();
    }
  }

  async function loadChapter(bookId: string, chapterId: string): Promise<void> {
    const seq = ++request;
    try {
      const detail = await getChapter(bookId, chapterId);
      if (disposed || seq !== request) return;
      detachReader();
      activeChapter = detail;
      renderReader();
    } catch (error) {
      if (disposed || seq !== request) return;
      if (!activeChapter) renderBookDetail();
      deps.onNotify(`读取章节失败：${formatError(error)}`, 'error');
    }
  }

  function editionPicker(book: BookOut, reference?: Pick<ChapterSummaryOut, 'title' | 'index'>) {
    const switchEdition = el('select', { class: 'input compact', 'aria-label': '切换本地书源' });
    const label = el('label', { hidden: true }, '本地版本 ', switchEdition);
    const seq = request;
    editionBooks ??= listBooks(500);
    void editionBooks.then(books => {
      if (disposed || seq !== request) return;
      const key = workKey(book);
      const editions = books.filter(candidate => candidate.id !== book.id && workKey(candidate) === key);
      if (!editions.length) return;
      replace(switchEdition, el('option', { value: book.id }, book.source_id + '（当前）'),
        ...editions.map(candidate => el('option', { value: candidate.id },
          candidate.source_id + ' · ' + candidate.chapter_count + ' 章')));
      label.hidden = false;
    }).catch(error => {
      editionBooks = undefined;
      console.warn('读取本地版本失败', error);
    });
    switchEdition.onchange = () => {
      const transfer = reference ? { from: chapters, chapter: reference } : undefined;
      void openBook(switchEdition.value, undefined, transfer);
    };
    return label;
  }

  function backupControls(book: BookOut) {
    const status = el('span', { class: 'card-meta', role: 'status' });
    const remove = el('button', { class: 'btn btn-sm', hidden: true, onclick: async () => {
      remove.disabled = true;
      try {
        await saveBackupSource(book.id, null);
        status.textContent = '未设置备用书源';
        remove.hidden = true;
      } catch (error) { status.textContent = formatError(error); }
      finally { remove.disabled = false; }
    } }, '移除备用书源');
    void getBackupSource(book.id).then(({ edition }) => {
      status.textContent = edition ? '备用书源 · ' + edition.source_id : '未设置备用书源';
      remove.hidden = !edition;
      if (edition) status.title = edition.url;
    }).catch(error => { status.textContent = formatError(error); });
    return el('div', { class: 'toolbar' }, status, remove,
      el('button', { class: 'btn btn-sm', onclick: () => deps.onAlternate(book) }, '查找其他书源'));
  }

  function renderBookDetail(): void {
    detachReader();
    const book = selectedBook;
    if (!book) return;

    const backBtn = el(
      'button',
      {
        class: 'btn',
        type: 'button',
        onclick: () => {
          request++;
          selectedBook = null;
          void loadShelf();
        },
      },
      '← 返回书架',
    );

    const last = position(book.id);
    const resume = chapters.find(c => c.id === last?.chapter && c.has_content);
    const follow = el('select', { class: 'input compact', 'aria-label': '自动追更间隔' },
      ...[0, 15, 30, 60, 180, 360, 720, 1440].map(value => el('option', { value },
        value ? (value < 60 ? value + ' 分钟' : value / 60 + ' 小时') : '关闭')));
    const followExport = el('select', { class: 'input compact', 'aria-label': '追更后自动导出' },
      el('option', { value: '' }, '仅下载'),
      ...(['epub', 'txt', 'markdown'] as const).map(format =>
        el('option', { value: format }, '导出 ' + format.toUpperCase())));
    const checkNow = el('button', { class: 'btn btn-sm', onclick: () => void checkFollowNow(book.id) }, '立即追更');
    const result = el('span', { class: 'card-meta' });
    updateFollow = () => {
      const info = entry(book.id);
      follow.value = String(info.minutes);
      followExport.value = info.followExport ?? '';
      followExport.disabled = !info.minutes;
      checkNow.disabled = !info.minutes || Boolean(info.task);
      result.textContent = [info.checked ? new Date(info.checked).toLocaleString() : '', info.result].filter(Boolean).join(' · ');
    };
    follow.onchange = () => subscribeBook(book.id, book.title, Number(follow.value));
    followExport.onchange = () => setFollowExport(book.id, (followExport.value || undefined) as ExportFormat | undefined);
    updateFollow();
    const diffLine = el('div', { class: 'status' });

    const checkUpdateBtn = el(
      'button',
      {
        class: 'btn',
        type: 'button',
        onclick: () => void handleCheckUpdate(),
      },
      '检查更新',
    );

    const { format: formatSelect, output, params } = exportOptions(false);
    const download = el('button', { class: 'btn', onclick: () => queueDownload(false) }, '下载缺失章节');
    const combined = el('button', { class: 'btn', onclick: () => queueDownload(true) }, '下载并导出');
    async function queueDownload(withExport: boolean) {
      if (!book) return;
      download.disabled = combined.disabled = true;
      try {
        await createTask({ type: 'download_book', bookId: book.id, params: withExport ? params() : {} });
        if (!disposed) deps.onGoToTasks();
      } catch (error) {
        deps.onNotify(formatError(error), 'error');
      } finally { download.disabled = combined.disabled = false; }
    }
    const exportBtn = el(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        onclick: () => void handleExport(),
      },
      '导出',
    );

    async function handleCheckUpdate(): Promise<void> {
      if (!book) return;
      checkUpdateBtn.disabled = true;
      replace(diffLine, el('span', { class: 'muted' }, '正在抓取远端目录比对…'));
      try {
        const res = await updateBook(book.id, true);
        if (disposed) return;
        if (res.to_download === 0) {
          replace(
            diffLine,
            el('span', { class: 'ok' }, `已是最新（共 ${res.total} 章，未新增或变更章节）`),
          );
        } else {
          const runBtn = el(
            'button',
            {
              class: 'btn primary btn-sm',
              type: 'button',
              onclick: () => void handleStartUpdate(),
            },
            `立即下载 ${res.to_download} 章`,
          );
          replace(
            diffLine,
            el(
              'span',
              { class: 'warn' },
              `发现 ${res.to_download} 章需更新（远端 ${res.total} 章，跳过 ${res.skipped} 章）`,
            ),
            runBtn,
          );
        }
      } catch (error) {
        if (disposed) return;
        replace(diffLine, el('span', { class: 'error' }, `检查更新失败：${formatError(error)}`));
      } finally {
        checkUpdateBtn.disabled = false;
      }
    }

    async function handleStartUpdate(): Promise<void> {
      if (!book) return;
      try {
        await createTask({ type: 'update_book', bookId: book.id });
        deps.onNotify(`已加入更新队列：《${book.title}》`);
        deps.onGoToTasks();
      } catch (error) {
        deps.onNotify(`创建更新任务失败：${formatError(error)}`, 'error');
      }
    }

    async function handleExport(): Promise<void> {
      if (!book) return;
      exportBtn.disabled = true;
      try {
        const fmt = (formatSelect.value || 'epub') as ExportFormat;
        await createExport({ book_id: book.id, format: fmt, output: output.value.trim() || null });
        deps.onNotify(`已提交导出作业：《${book.title}》(${fmt.toUpperCase()})`);
        deps.onGoToTasks();
      } catch (error) {
        deps.onNotify(`创建导出失败：${formatError(error)}`, 'error');
      } finally {
        exportBtn.disabled = false;
      }
    }

    const filterInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: '过滤章节标题或序号…',
      value: chapterFilter,
    });
    const marked = new Set(entry(book.id).bookmarks);
    const onlyMarked = el('input', { type: 'checkbox', onchange: () => paintToc() });
    const tocList = el('div', { class: 'toc-list' });

    function paintToc(): void {
      if (!book) return;
      const bookId = book.id;
      const kw = chapterFilter.trim().toLowerCase();
      const subset = onlyMarked.checked ? chapters.filter(ch => marked.has(ch.id)) : chapters;
      const filtered = kw
        ? subset.filter(
            (ch) =>
              ch.title.toLowerCase().includes(kw) || String(ch.index).includes(kw),
          )
        : subset;

      if (filtered.length === 0) {
        replace(tocList, el('div', { class: 'empty-state' }, '暂无匹配章节。'));
        return;
      }

      replace(
        tocList,
        ...filtered.map((ch) =>
          el(
            'button',
            {
              class: `toc-item${ch.has_content ? '' : ' empty'}`,
              type: 'button',
              disabled: !ch.has_content,
              onclick: () => void loadChapter(bookId, ch.id),
            },
            el('span', { class: 'toc-title' }, `${marked.has(ch.id) ? "★ " : ""}#${ch.index} ${ch.title}`),
            el(
              'span',
              { class: 'toc-meta' },
              ch.has_content ? formatWordCount(ch.word_count) : '未下载',
            ),
          ),
        ),
      );
    }

    filterInput.addEventListener('input', () => {
      chapterFilter = filterInput.value;
      paintToc();
    });
    paintToc();

    const meta = [
      `作者：${book.author ?? '佚名'}`,
      `书源：${book.source_id}`,
      `状态：${BOOK_STATUS_LABEL[book.status] ?? book.status}`,
      `${book.chapter_count} 章`,
      formatWordCount(book.word_count),
    ].join(' · ');

    replace(
      root,
      el(
        'div',
        { class: 'detail-header' },
        backBtn,
        el('div', { class: 'detail-actions' }, checkUpdateBtn, download),
      ),
      el(
        'section',
        { class: 'panel-box book-hero' },
        el('h1', {}, book.title),
        el('p', { class: 'hint' }, meta),
        book.intro ? el('p', { class: 'book-intro' }, book.intro) : null,
        resume
          ? el(
              'button',
              {
                class: 'btn primary resume',
                type: 'button',
                onclick: () => loadChapter(book.id, resume.id),
              },
              '继续阅读 · ' + resume.title,
            )
          : null,
        diffLine,
      ),
      el(
        'section',
        { class: 'panel-box detail-controls' },
        el(
          'div',
          { class: 'detail-row' },
          el('div', { class: 'toolbar' }, formatSelect, output, exportBtn, combined),
        ),
        el(
          'div',
          { class: 'detail-row' },
          el(
            'div',
            { class: 'toolbar' },
            editionPicker(book, resume),
            el('span', { class: 'field-label' }, '自动追更'),
            follow,
            followExport,
            checkNow,
            result,
          ),
          el('p', { class: 'hint' }, '运行期间按间隔追更，更新成功后可自动导出。已完结书籍会停止追更。'),
        ),
        el('div', { class: 'detail-row' }, backupControls(book)),
      ),
      el('h2', { class: 'section-title' }, '章节目录'),
      el(
        'div',
        { class: 'toolbar' },
        filterInput,
        el('label', { class: 'check-label' }, onlyMarked, '只看书签（' + marked.size + '）'),
      ),
      tocList,
    );
  }

  function renderReader(): void {
    const book = selectedBook;
    const ch = activeChapter;
    if (!book || !ch) return;

    const bookId = book.id;
    const chapterId = ch.id;
    const currentIdx = chapters.findIndex((c) => c.id === ch.id);
    const prev = currentIdx > 0 ? chapters[currentIdx - 1] : undefined;
    const next =
      currentIdx >= 0 && currentIdx + 1 < chapters.length
        ? chapters[currentIdx + 1]
        : undefined;

    const bodyEl = el('article', { class: 'reader-body' });

    const raw = ch.content?.trim() ?? '';
    if (!raw) {
      replace(bodyEl, el('p', { class: 'hint' }, '本章暂无本地正文。'));
    } else {
      const paragraphs = raw.split(/\n+/).filter((p) => p.trim() !== '');
      replace(
        bodyEl,
        ...paragraphs.map((p) => el('p', { class: 'reader-para' }, p)),
      );
    }

    const navBar = (extraClass = '') =>
      el(
        'div',
        { class: extraClass ? `reader-nav ${extraClass}` : 'reader-nav' },
        el(
          'button',
          {
            class: 'btn',
            type: 'button',
            disabled: prev === undefined || !prev.has_content,
            onclick: () => {
              if (prev) void loadChapter(book.id, prev.id);
            },
          },
          '← 上一章',
        ),
        el(
          'button',
          {
            class: 'btn',
            type: 'button',
            onclick: () => {
              request++;
              activeChapter = null;
              renderBookDetail();
              if (root.parentElement) root.parentElement.scrollTop = 0;
            },
          },
          '目录',
        ),
        el(
          'button',
          {
            class: 'btn primary',
            type: 'button',
            disabled: next === undefined || !next.has_content,
            onclick: () => {
              if (next) void loadChapter(book.id, next.id);
            },
          },
          '下一章 →',
        ),
      );

    const theme = el('select', { class: 'input compact', 'aria-label': '阅读主题' },
      ...Object.entries({ auto: '跟随应用', light: '明亮', night: '夜间', paper: '羊皮纸', green: '护眼绿' })
        .map(([value, label]) => el('option', { value, selected: prefs.theme === value }, label)));
    const spacing = el('select', { class: 'input compact', 'aria-label': '正文行距' },
      ...[1.5, 1.7, 1.9, 2.1, 2.4].map(value =>
        el('option', { value, selected: prefs.spacing === value }, '行距 ' + value)));
    const size = el('span', { class: 'muted' });
    function apply() {
      size.textContent = prefs.size + ' px';
      bodyEl.dataset.theme = prefs.theme;
      bodyEl.style.fontSize = prefs.size + 'px';
      bodyEl.style.lineHeight = String(prefs.spacing);
    }
    apply();
    theme.onchange = spacing.onchange = () => {
      prefs.theme = theme.value;
      prefs.spacing = Number(spacing.value);
      apply();
      saveReader(prefs);
    };
    function resize(delta: number) {
      prefs.size = Math.max(13, Math.min(32, prefs.size + delta));
      apply();
      saveReader(prefs);
    }
    const bookmark = el('button', { class: 'btn btn-sm', title: 'B 键切换书签' });
    function paintBookmark() {
      const marked = entry(bookId).bookmarks.includes(chapterId);
      bookmark.textContent = marked ? '★ 删除书签' : '☆ 添加书签';
      bookmark.setAttribute('aria-pressed', String(marked));
    }
    bookmark.onclick = () => {
      const ids = new Set(entry(book.id).bookmarks);
      if (ids.has(ch.id)) ids.delete(ch.id);
      else ids.add(ch.id);
      changeBooks([book.id], { bookmarks: [...ids] });
      paintBookmark();
    };
    paintBookmark();
    const fontControls = el('div', { class: 'detail-actions reader-controls' },
      editionPicker(book, ch), bookmark, theme, spacing,
      el('button', { class: 'btn btn-sm', onclick: () => resize(-1), 'aria-label': '减小字号' }, 'A−'),
      size, el('button', { class: 'btn btn-sm', onclick: () => resize(1), 'aria-label': '增大字号' }, 'A+'));

    replace(
      root,
      el('div', { class: 'detail-header reader-header' }, navBar(), fontControls),
      el(
        'p',
        { class: 'reader-shortcuts' },
        el('span', {}, el('kbd', {}, '←'), el('kbd', {}, '→'), ' 翻章'),
        el('span', {}, el('kbd', {}, 'B'), ' 切换书签'),
        el('span', {}, el('kbd', {}, 'Esc'), ' 返回目录'),
      ),
      el('h1', { class: 'reader-title' }, `#${ch.index} ${ch.title}`),
      el('p', { class: 'hint reader-subtitle' }, `${book.title} · ${formatWordCount(ch.word_count)}`),
      bodyEl,
      navBar('reader-nav-bottom'),
    );
    const viewport = root.parentElement;
    if (viewport && ch.content) {
      const previous = position(bookId);
      viewport.scrollTop = previous?.chapter === chapterId ? previous.offset : 0;
      const record = () => savePosition(bookId, { chapter: chapterId, offset: viewport.scrollTop });
      let timer: number | undefined;
      const onScroll = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(record, 180);
      };
      record();
      viewport.addEventListener('scroll', onScroll);
      detachReader = () => {
        viewport.removeEventListener('scroll', onScroll);
        window.clearTimeout(timer);
        record();
        detachReader = () => {};
      };
    }
  }

  function shortcuts(event: KeyboardEvent) {
    if (!activeChapter || !selectedBook || event.altKey || event.ctrlKey || event.metaKey ||
      event.isComposing || event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
    if (event.key === 'Escape') {
      request++;
      activeChapter = null;
      renderBookDetail();
      if (root.parentElement) root.parentElement.scrollTop = 0;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const index = chapters.findIndex(c => c.id === activeChapter?.id);
      const chapter = chapters[index + (event.key === 'ArrowLeft' ? -1 : 1)];
      if (chapter?.has_content) void loadChapter(selectedBook.id, chapter.id);
    } else if (event.key.toLowerCase() === 'b' && !event.repeat) {
      root.querySelector<HTMLButtonElement>('.reader-controls button[aria-pressed]')?.click();
    } else return;
    event.preventDefault();
  }
  window.addEventListener('keydown', shortcuts);

  if (deps.initial) {
    void openBook(deps.initial.bookId, deps.initial.chapterId);
  } else {
    void loadShelf();
  }

  return {
    element: root,
    dispose: () => {
      detachReader();
      disposed = true;
      window.removeEventListener('library-change', onChange);
      window.removeEventListener('keydown', shortcuts);
    },
  };
}
