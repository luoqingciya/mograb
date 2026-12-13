// SPDX-License-Identifier: GPL-3.0-only
import { cleaningRules, createBackup, previewCleaning, resetLibrary, restoreBackup, type CleaningRules } from '../api.js';
import { confirmAction, el, replace } from '../dom.js';
import { flushLibrary } from '../library.js';

export function backupPanel(directory: string, embedded: boolean) {
  const filename = 'MoGrab-' + new Date().toISOString().replace(/[:.]/g, '-') + '.mgbak';
  const path = el('input', { class: 'input', 'aria-label': '备份文件的绝对路径',
    value: directory + (directory.includes('\\') ? '\\' : '/') + filename });
  const status = el('p', { role: 'status', class: 'card-meta' });
  const controls = el('fieldset', { class: 'stack', disabled: !embedded });
  async function run(action: 'create' | 'restore' | 'reset') {
    const file = path.value.trim();
    if (action !== 'reset' && !file) {
      status.textContent = '请填写完整文件路径。';
      return;
    }
    if (action === 'restore' && !await confirmAction(
      '只恢复可信的备份。将在新目录恢复书架和配置，重启后切换，原目录保留。', '恢复备份')) return;
    if (action === 'reset' && !await confirmAction('重启后使用原始数据目录，保留已恢复的文件。', '切回原目录')) return;
    controls.disabled = true;
    status.textContent = '处理中…';
    try {
      if (action === 'create') {
        await flushLibrary();
        const result = await createBackup(file);
        status.textContent = `已备份 ${result.books} 本书、${result.chapters} 章和 ${result.sources} 个书源至 ${file}`;
      } else if (action === 'restore') {
        status.textContent = await restoreBackup(file);
      } else {
        await resetLibrary();
        status.textContent = '重启后将使用原始数据目录。';
      }
      status.className = 'ok';
    } catch (error) {
      status.className = 'error';
      status.textContent = String(error);
    } finally { controls.disabled = false; }
  }
  controls.append(path, el('div', { class: 'detail-actions' },
    el('button', { class: 'btn primary', onclick: () => run('create') }, '创建备份'),
    el('button', { class: 'btn', onclick: () => run('restore') }, '从此文件恢复'),
    el('button', { class: 'btn', onclick: () => run('reset') }, '切回原目录')));
  return el('section', { class: 'panel-box maintenance' },
    el('h2', { class: 'card-title' }, '备份与恢复'),
    el('p', { class: 'card-meta' }, embedded
      ? '输入完整文件路径。备份包含书架、书源、封面、配置与阅读偏好，未加密，请妥善保管。不会覆盖已有文件。'
      : '请先关闭外部服务并重启桌面端，或使用 mog backup 操作对应数据目录。'),
    controls, status);
}

export function cleaningPanel() {
  const enabled = el('input', { type: 'checkbox' });
  const script = el('select', { class: 'input compact', 'aria-label': '繁简转换' },
    el('option', { value: 'original' }, '保留原字形'),
    el('option', { value: 'simplified' }, '转为简体'),
    el('option', { value: 'traditional' }, '转为繁体'));
  const remove = el('textarea', { class: 'input', rows: 3, placeholder: '例如 ^广告|^关注公众号' });
  const rows = el('div', { class: 'stack' });
  function addRow(from = '', to = '') {
    const row = el('div', { class: 'detail-actions' },
      el('input', { class: 'input', value: from, placeholder: '查找原文' }), '→',
      el('input', { class: 'input', value: to, placeholder: '替换为，留空即删除' }),
      el('button', { class: 'btn btn-sm', onclick: () => row.remove() }, '移除'));
    rows.append(row);
  }
  const text = el('textarea', { class: 'input', rows: 4, 'aria-label': '待预览文本' }, '广告：关注公众号\n書架上有一本新書。');
  const output = el('pre', { class: 'console', role: 'status' });
  const status = el('span', { role: 'status' });
  const controls = el('fieldset', { class: 'stack', disabled: true });
  function rules(): CleaningRules {
    return {
      enabled: enabled.checked, script: script.value as CleaningRules['script'],
      remove: remove.value.split('\n').filter(line => line.trim()),
      replace: [...rows.children].map(row => {
        const fields = row.querySelectorAll('input');
        return [fields[0]!.value, fields[1]!.value];
      }),
    };
  }
  async function run(save: boolean) {
    controls.disabled = true;
    status.textContent = '';
    try {
      const current = rules();
      if (save) {
        await cleaningRules(current);
        replace(status, el('span', { class: 'ok' }, current.enabled ? '规则已启用' : '规则已保存，清洗已关闭'));
      } else {
        output.textContent = await previewCleaning({ ...current, enabled: true }, text.value) || '清洗后为空，请调整规则。';
      }
    } catch (error) {
      output.textContent = '';
      replace(status, el('span', { class: 'error' }, String(error)));
    } finally { controls.disabled = false; }
  }
  controls.append(
    el('div', { class: 'detail-actions' }, el('label', { class: 'check-label' }, enabled, '启用正文清洗'), script),
    el('label', { class: 'stack' }, '广告过滤 · 每行一条正则表达式，匹配后移除整行', remove),
    el('div', { class: 'detail-actions' }, '按顺序替换文字',
      el('button', { class: 'btn btn-sm', onclick: () => addRow() }, '添加替换')),
    rows, el('label', { class: 'stack' }, '试用当前规则（无需启用）', text), output,
    el('div', { class: 'detail-actions' },
      el('button', { class: 'btn', onclick: () => run(false) }, '预览效果'),
      el('button', { class: 'btn primary', onclick: () => run(true) }, '保存清洗规则')));
  void cleaningRules().then(data => {
    enabled.checked = data.enabled;
    script.value = data.script;
    remove.value = data.remove.join('\n');
    data.replace.forEach(([from, to]) => addRow(from, to));
    controls.disabled = false;
  }).catch(error => { status.textContent = '读取规则失败：' + String(error); });
  return el('details', { class: 'drawer maintenance' },
    el('summary', { class: 'drawer-summary' }, '正文清洗 · 广告过滤、文字替换与繁简转换'),
    el('p', { class: 'card-meta' }, '作用于重新打开的章节和后续导出。数据库原文及全文检索保持不变。'),
    controls, status);
}
