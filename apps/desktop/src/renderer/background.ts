// SPDX-License-Identifier: GPL-3.0-only
import { setCloseToTray, trayAvailable } from './api.js';
import { el } from './dom.js';
import { checkFollowNow } from './follow.js';

const KEY = 'mograb.close-to-tray';

function savedPreference() {
  return localStorage.getItem(KEY) === 'true';
}

export async function restoreBackgroundPreference() {
  if (savedPreference()) await setCloseToTray(true);
}

export function backgroundPanel() {
  const keepRunning = el('input', { type: 'checkbox', disabled: true });
  const status = el('p', { class: 'card-meta', role: 'status' });
  void trayAvailable().then(available => {
    keepRunning.disabled = !available;
    keepRunning.checked = available && savedPreference();
    if (!available) status.textContent = '当前无法使用系统托盘。';
  }).catch(error => { status.textContent = String(error); });
  keepRunning.onchange = async () => {
    const enabled = keepRunning.checked;
    keepRunning.disabled = true;
    try {
      keepRunning.checked = await setCloseToTray(enabled);
      localStorage.setItem(KEY, String(keepRunning.checked));
    } catch (error) {
      keepRunning.checked = !enabled;
      status.textContent = String(error);
    } finally { keepRunning.disabled = false; }
  };
  return el('section', { class: 'panel-box' },
    el('h2', { class: 'card-title' }, '后台追更'),
    el('div', { class: 'toolbar' },
      el('label', { class: 'check-label' }, keepRunning, '关闭窗口时保留后台运行'),
      el('button', { class: 'btn btn-sm', onclick: () => void checkFollowNow() }, '检查已订阅书籍')),
    el('p', { class: 'card-meta' }, '开启前请确认系统栏能看到 MoGrab 图标。可从托盘菜单重新打开或退出。'),
    status);
}
