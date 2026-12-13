// SPDX-License-Identifier: GPL-3.0-only
//
// 搜索视图：支持跨源筛选、按书源直链下载。

import type { SearchItem, SourceOut } from '../../shared/types.js';
import { ApiError, listSources, search } from '../api.js';
import { el, exportOptions, limitSelect, replace } from '../dom.js';
import { addSample, groupResults, quality, sourceScore, workKey } from '../library.js';
import { showEditions } from './editions.js';
import type { View } from './view.js';

export interface SearchViewDeps {
  alternate?: { id: string; title: string; author: string | null; source_id: string; url: string };
  onSources(): void;
  onDownload(item: SearchItem, params: Record<string, unknown>): void;
  onDirectDownload(sourceId: string, url: string, params: Record<string, unknown>): void;
}

export function createSearchView(deps: SearchViewDeps): View {
  const limit = limitSelect(20, 100);
  const options = exportOptions(true);
  const input = el('input', {
    class: 'input',
    type: 'search',
    placeholder: '书名或作者',
    autofocus: true,
    value: deps.alternate?.title ?? '',
  });
  const submit = el('button', { class: 'btn primary', type: 'submit' }, '搜索');
  submit.disabled = true;
  const filterRow = el('div', { class: 'chip-row' });
  const status = el('div', { class: 'status' });
  const results = el('div', { class: 'results' });

  const urlSourceSelect = el('select', { class: 'input select-sm' });
  const urlInput = el('input', {
    class: 'input',
    type: 'url',
    placeholder: '粘贴书籍详情页 URL，如 https://example.com/book/1001',
  });
  const urlSubmit = el('button', { class: 'btn', type: 'submit' }, '直链下载');
  urlSubmit.disabled = true;
  const previewURL = el('button', { class: 'btn', type: 'button', onclick: () => {
    const source_id = urlSourceSelect.value;
    const url = urlInput.value.trim();
    if (!source_id || !url || !urlInput.reportValidity()) return;
    const name = searchableSources.find(source => source.id === source_id)?.name ?? source_id;
    showEditions([{ name, reference: { source_id, url } }], 0, deps.alternate?.id);
  } }, '预览目录');
  const urlForm = el('form', { class: 'inline-form' }, urlSourceSelect, urlInput, urlSubmit, previewURL);
  const urlPanel = el(
    'details',
    { class: 'drawer' },
    el('summary', { class: 'drawer-summary' }, '按 URL 直接下载'),
    urlForm,
  );

  let searchableSources: SourceOut[] = [];
  const selectedSources = new Set<string>();

  const form = el('form', { class: 'search-bar' }, input, limit, submit);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runSearch();
  });

  urlForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const sid = urlSourceSelect.value.trim();
    const rawUrl = urlInput.value.trim();
    if (!sid || !rawUrl) {
      return;
    }
    deps.onDirectDownload(sid, rawUrl, options.params());
  });

  async function loadAvailableSources(): Promise<void> {
    try {
      const all = await listSources();
      const enabled = all.filter((s) => s.enabled);
      searchableSources = enabled.filter((s) => s.capabilities.includes('search'));
      submit.disabled = !searchableSources.length;
      renderSourceChips();

      replace(
        urlSourceSelect,
        ...(enabled.length > 0
          ? enabled.map((s) => el('option', { value: s.id }, `${s.name} (${s.id})`))
          : [el('option', { value: '' }, '暂无可用书源')]),
      );
      urlSubmit.disabled = enabled.length === 0;
      if (deps.alternate && element.isConnected) {
        for (const src of searchableSources) {
          if (src.id !== deps.alternate.source_id) selectedSources.add(src.id);
        }
        renderSourceChips();
        if (selectedSources.size) void runSearch();
        else replace(status, '暂无其他可搜索的书源');
      }
    } catch (error) {
      renderError(error);
    }
  }

  function renderSourceChips(): void {
    if (searchableSources.length === 0) {
      replace(filterRow, el('div', { class: 'setup-row' },
        '暂无支持搜索的已启用书源',
        el('button', { class: 'btn btn-sm', onclick: deps.onSources }, '管理书源')));
      return;
    }

    const allChip = el(
      'button',
      {
        class: `chip${selectedSources.size === 0 ? ' active' : ''}`,
        type: 'button',
        onclick: () => {
          selectedSources.clear();
          renderSourceChips();
        },
      },
      `全部启用源 (${searchableSources.length})`,
    );

    const chips = searchableSources.map((src) => {
      const active = selectedSources.has(src.id);
      return el(
        'button',
        {
          class: `chip${active ? ' active' : ''}`,
          type: 'button',
          onclick: () => {
            if (selectedSources.has(src.id)) {
              selectedSources.delete(src.id);
            } else {
              selectedSources.add(src.id);
            }
            renderSourceChips();
          },
        },
        src.name,
      );
    });

    replace(filterRow, allChip, ...chips);
  }

  async function runSearch(): Promise<void> {
    const keyword = input.value.trim();
    if (!keyword || submit.disabled) {
      return;
    }

    submit.disabled = limit.disabled = true;
    replace(status, el('span', { class: 'muted' }, '搜索中…'));
    replace(results);

    try {
      const filterIds = [...selectedSources];
      const response = await search(keyword, filterIds, Number(limit.value));
      for (const sample of response.samples ?? []) addSample(sample.source_id, sample.ok, sample.elapsed_ms, 'search');
      renderResults(response.items, response.errors);
    } catch (error) {
      renderError(error);
    } finally {
      submit.disabled = limit.disabled = false;
    }
  }

  function renderResults(
    items: SearchItem[],
    errors: { source_id: string; message: string }[],
  ): void {
    if (items.length === 0 && errors.length === 0) {
      replace(status);
      replace(results, el('div', { class: 'empty-state' }, '没搜到匹配书籍，换个关键词或书源试试。'));
      return;
    }

    const groups = groupResults(items).slice(0, Number(limit.value));
    replace(
      status,
      el('span', { class: 'muted' }, `显示 ${groups.length} 本 · 同名同作者合并，可切换下载书源`),
      ...errors.map((err) =>
        el('span', { class: 'warn' }, `${err.source_id} 失败：${err.message}`),
      ),
    );

    replace(results, ...groups.map(renderItem));
  }

  function renderItem(group: SearchItem[]): HTMLElement {
    group = [...group].sort((a, b) => (sourceScore(b.source_id) ?? -1) - (sourceScore(a.source_id) ?? -1));
    const sourceName = (id: string) => searchableSources.find(s => s.id === id)?.name ?? id;
    const score = (id: string) => {
      const rating = sourceScore(id);
      return rating === null ? '暂无评分' : rating + ' 分';
    };
    let item = group[0]!;
    const source = el('select', { class: 'input compact edition', 'aria-label': '选择下载书源' },
      ...group.map((hit, i) => {
        return el('option', { value: i }, [sourceName(hit.source_id), score(hit.source_id)].join(' · '));

      }));
    const intro = el('div', { class: 'card-desc clamp' });
    const meta = el('div', { class: 'card-meta' });
    function showEdition() {
      item = group[Number(source.value)]!;
      meta.textContent = [item.author ?? '佚名', sourceName(item.source_id), score(item.source_id), quality(item.source_id)].filter(Boolean).join(' · ');
      const text = item.intro?.trim() ?? '';
      intro.textContent = text;
      intro.title = text;
      source.title = item.url;
    }
    source.onchange = showEdition;
    showEdition();
    const download = el(
      'button',
      {
        class: 'btn primary btn-sm',
        type: 'button',
        onclick: () => deps.onDownload(item, options.params()),
      },
      '下载',
    );

    const compare = el('button', { class: 'btn btn-sm', onclick: () => {
      const other = deps.alternate;
      const eligible = other && workKey(other) === workKey(item) && group.every(hit => hit.source_id !== other.source_id);
      showEditions(group.map(hit => ({ name: sourceName(hit.source_id), reference: hit })),
        Number(source.value), eligible ? other.id : undefined);
    } }, group.length > 1 ? '对比目录' : '预览目录');

    return el(
      'article',
      { class: 'card' },
      el(
        'div',
        { class: 'card-main' },
        el('div', { class: 'card-title' }, item.title),
        meta, intro,
        group.length > 1 ? el('div', { class: 'edition-row' }, `${group.length} 个版本`, source) : null,
      ),
      el('div', { class: 'card-actions' }, compare, download),
    );
  }

  function renderError(error: unknown): void {
    const message =
      error instanceof ApiError ? `${error.message}（${error.code}）` : String(error);
    replace(status, el('span', { class: 'error' }, message));
  }

  const element = el(
    'section',
    { class: 'view' },
    el('h1', {}, deps.alternate ? '查找其他书源' : '搜索'),
    deps.alternate ? el('p', { class: 'hint' }, '可下载独立版本，或在目录预览中确认备用书源。') : null,
    el('p', { class: 'hint' }, '输入书名或作者，选择一个或多个书源。下载选项同时适用于搜索结果和直链。'),
    el('div', { class: 'search-panel' }, form, filterRow,
      el('div', { class: 'toolbar download-options' }, options.format, options.output)),
    urlPanel,
    status,
    results,
  );

  void loadAvailableSources();

  return { element, dispose: () => {} };
}
