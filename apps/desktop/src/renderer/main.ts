// SPDX-License-Identifier: GPL-3.0-only
//
// 渲染进程入口：等 Tauri 后端就绪后加载完整功能页签。

import type { BookOut, SearchItem } from '../shared/types.js';
import {
  THEME_MODE_LABEL,
  THEME_STORAGE_KEY,
  type ThemeMode,
  nextThemeMode,
  normalizeThemeMode,
  resolveTheme,
} from '../shared/theme.js';
import { openLibrary, syncLibrary } from './library.js';
import { restoreBackgroundPreference } from './background.js';
import { startFollow } from './follow.js';
import { ApiError, configure, createTask, getAppInfo, libraryState } from './api.js';
import { el, replace, requireElement } from './dom.js';
import { createLogsView } from './views/logs.js';
import { createFindView } from './views/find.js';
import { createSearchView } from './views/search.js';
import { createSettingsView } from './views/settings.js';
import { type ShelfInitialTarget, createShelfView } from './views/shelf.js';
import { createSourcesView } from './views/sources.js';
import { createTasksView } from './views/tasks.js';
import type { View } from './views/view.js';

interface Page {
  id: string;
  label: string;
  create(arg?: unknown): View;
}

const PAGES: Page[] = [
  {
    id: 'search',
    label: '搜索',
    create: (arg) =>
      createSearchView({
        alternate: arg as BookOut | undefined,
        onSources: () => switchTo('sources'),
        onDownload: (item, params) => void handleDownload(item, params),
        onDirectDownload: (sourceId, url, params) => void handleDirectDownload(sourceId, url, params),
      }),
  },
  {
    id: 'shelf',
    label: '书架',
    create: (arg) =>
      createShelfView({
        initial: arg as ShelfInitialTarget | undefined,
        onNotify: notify,
        onAlternate: book => switchTo('search', book),
        onGoToTasks: () => switchTo('tasks'),
      }),
  },
  {
    id: 'find',
    label: '全文检索',
    create: () =>
      createFindView({
        onOpenChapter: (bookId, chapterId) =>
          switchTo('shelf', { bookId, chapterId } satisfies ShelfInitialTarget),
      }),
  },
  {
    id: 'tasks',
    label: '任务',
    create: () => createTasksView({ onNotify: notify }),
  },
  {
    id: 'sources',
    label: '书源',
    create: () => createSourcesView({ onNotify: notify }),
  },
  {
    id: 'logs', label: '日志', create: createLogsView,
  },
  {
    id: 'settings',
    label: '设置',
    create: () => createSettingsView({ onNotify: notify }),
  },
];

let current: View | null = null;
let noticeTimer: number | undefined;
let currentThemeMode: ThemeMode = 'dark';
const colorSchemeMedia =
  typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: light)')
    : null;

function readSavedThemeMode(): ThemeMode {
  try {
    return normalizeThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

function writeSavedThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 忽略无存储权限环境
  }
}

const themeIconPaths: Record<ThemeMode, string> = {
  dark: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  light:
    'M12 4v2m0 12v2M4 12h2m12 0h2m-3.34-5.66 1.41-1.41M6.34 17.66l1.41-1.41m0-9.9L6.34 4.93m11.32 11.32 1.41 1.41M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  system: 'M3 5h18v11H3zM8 20h8M12 16v4',
};

function themeIcon(mode: ThemeMode): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', themeIconPaths[mode]);
  svg.append(path);
  return svg;
}

function updateThemeButton(): void {
  const button = document.querySelector<HTMLButtonElement>('#theme-toggle');
  if (button) {
    replace(button, themeIcon(currentThemeMode), `主题：${THEME_MODE_LABEL[currentThemeMode]}`);
  }
}

function applyTheme(): void {
  const prefersLight = colorSchemeMedia?.matches ?? false;
  document.documentElement.dataset['theme'] = resolveTheme(currentThemeMode, prefersLight);
  updateThemeButton();
}

function initTheme(): void {
  currentThemeMode = readSavedThemeMode();
  applyTheme();
  colorSchemeMedia?.addEventListener('change', () => {
    if (currentThemeMode === 'system') {
      applyTheme();
    }
  });
}

function cycleThemeMode(): void {
  currentThemeMode = nextThemeMode(currentThemeMode);
  writeSavedThemeMode(currentThemeMode);
  applyTheme();
}

function switchTo(pageId: string, arg?: unknown): void {
  const page = PAGES.find((candidate) => candidate.id === pageId);
  if (page === undefined) {
    return;
  }

  current?.dispose();
  current = page.create(arg);

  const content = requireElement<HTMLElement>('#content');
  replace(content, current.element);
  content.scrollTop = 0;

  for (const button of document.querySelectorAll<HTMLButtonElement>('.nav-item')) {
    button.setAttribute('aria-current', button.dataset['page'] === pageId ? 'page' : 'false');
    button.classList.toggle('active', button.dataset['page'] === pageId);
  }
}

function showStartingPlaceholder(): void {
  const content = requireElement<HTMLElement>('#content');
  replace(
    content,
    el(
      'section',
      { class: 'view' },
      el('h1', {}, '正在启动'),
      el('p', { class: 'hint' }, '正在等本地服务就绪……'),
    ),
  );
}

function notify(message: string, kind: 'info' | 'error' = 'info'): void {
  const bar = requireElement<HTMLElement>('#notice');
  if (noticeTimer !== undefined) {
    window.clearTimeout(noticeTimer);
    noticeTimer = undefined;
  }
  replace(bar, el('span', {}, message));
  const visible = message !== '';
  bar.classList.toggle('visible', visible);
  bar.classList.toggle('notice-error', visible && kind === 'error');
  bar.classList.toggle('notice-info', visible && kind !== 'error');
  if (visible) {
    noticeTimer = window.setTimeout(() => {
      replace(bar);
      bar.classList.remove('visible', 'notice-info', 'notice-error');
      noticeTimer = undefined;
    }, 6000);
  }
}

async function handleDownload(item: SearchItem, params: Record<string, unknown>): Promise<void> {
  notify(`正在创建下载任务：${item.title}`);
  try {
    await createTask({
      type: 'download_book',
      params,
      sourceId: item.source_id,
      url: item.url,
    });
    notify(`已加入下载队列：${item.title}`);
    switchTo('tasks');
  } catch (error) {
    const message =
      error instanceof ApiError ? `${error.message}（${error.code}）` : String(error);
    notify(`创建任务失败：${message}`, 'error');
  }
}

async function handleDirectDownload(sourceId: string, url: string, params: Record<string, unknown>): Promise<void> {
  notify(`正在创建直链下载任务：${url}`);
  try {
    await createTask({
      type: 'download_book',
      params,
      sourceId,
      url,
    });
    notify('已加入下载队列');
    switchTo('tasks');
  } catch (error) {
    const message =
      error instanceof ApiError ? `${error.message}（${error.code}）` : String(error);
    notify(`创建任务失败：${message}`, 'error');
  }
}

const iconPaths: Record<string, string> = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  shelf: 'M3 4h4v16H3zM10 4h3v16h-3zM16 5l4-1 3 15-4 1z',
  find: 'M14 20H4V3h15v7M8 7h7M8 11h4M20 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 19l3 3',
  tasks: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  sources: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  logs: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};

function navIcon(id: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[id] ?? '');
  svg.append(path);
  return svg;
}

function buildSidebar(): void {
  const sidebar = requireElement<HTMLElement>('#sidebar');
  const themeBtn = el(
    'button',
    {
      id: 'theme-toggle',
      class: 'btn btn-sm theme-toggle',
      type: 'button',
      title: '切换深色 / 浅色 / 跟随系统主题',
      onclick: cycleThemeMode,
    },
    themeIcon(currentThemeMode),
    `主题：${THEME_MODE_LABEL[currentThemeMode]}`,
  );
  const navItems: HTMLElement[] = [];
  for (const page of PAGES) {
    if (page.id === 'sources') {
      navItems.push(el('div', { class: 'nav-divider', role: 'separator' }));
    }
    navItems.push(
      el(
        'button',
        {
          class: 'nav-item',
          type: 'button',
          'data-page': page.id,
          onclick: () => switchTo(page.id),
        },
        navIcon(page.id),
        page.label,
      ),
    );
  }
  replace(
    sidebar,
    el('div', { class: 'brand' }, el('span', { 'aria-hidden': 'true' }, '墨'), 'MoGrab'),
    ...navItems,
    el('div', { class: 'sidebar-footer' }, themeBtn),
  );
}

async function waitForBackend(): Promise<BackendInfo> {
  const invoke = window.__TAURI__?.core?.invoke;
  if (invoke === undefined) {
    throw new Error('未检测到 Tauri 运行时，请通过桌面客户端启动');
  }
  return await invoke<BackendInfo>('backend_wait');
}

async function bootstrap(): Promise<void> {
  initTheme();
  buildSidebar();
  showStartingPlaceholder();

  try {
    const { baseUrl, token } = await waitForBackend();
    configure(baseUrl, token);
    console.info('[main] 后端就绪:', baseUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    replace(requireElement<HTMLElement>('#content'), el('section', { class: 'view' }));
    notify(`本地服务没起来：${message}`, 'error');
    console.error('[main] 后端不可用', error);
    return;
  }

  try {
    const info = await getAppInfo();
    openLibrary(info.dataDir, message => notify(message, 'error'));
    try { await syncLibrary(libraryState); }
    catch (error) { notify('阅读偏好同步失败：' + String(error), 'error'); }
    startFollow(notify);
    void restoreBackgroundPreference().catch(error => console.warn('托盘偏好恢复失败', error));
  } catch (error) {
    notify('无法加载本地书架偏好：' + String(error), 'error');
  }
  switchTo('search');
}

void bootstrap();
