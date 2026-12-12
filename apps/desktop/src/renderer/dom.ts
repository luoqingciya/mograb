// SPDX-License-Identifier: GPL-3.0-only
//
// 极简 DOM 辅助。
//
// 桌面端没引框架 —— 页面不多，手写 DOM 够用，也省掉一层打包。
// 但 `document.createElement` 写起来太啰嗦，包一层。

type Child = Node | string | null | undefined;

export type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) {
      continue;
    }
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      node.className = String(value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

export function append(parent: HTMLElement, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined) {
      continue;
    }
    parent.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

export function replace(container: HTMLElement, ...children: Child[]): void {
  container.replaceChildren();
  append(container, children);
}

/** 取元素，取不到就抛 —— 模板写错时早点炸，别留个 null 到处传。 */
export function requireElement<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (found === null) {
    throw new Error(`页面里找不到元素: ${selector}`);
  }
  return found;
}

export function limitSelect(initial: number, max: number): HTMLSelectElement {
  return el('select', { class: 'input compact', 'aria-label': '返回数量上限' },
    ...[10, 20, 50, 100, 200, 500, 1000].filter(n => n <= max).map(n =>
      el('option', { value: n, selected: n === initial }, `${n} 条`)));
}

export function exportOptions(optional: boolean) {
  const format = el('select', { class: 'input compact', 'aria-label': '导出格式' },
    optional ? el('option', { value: '' }, '仅下载') : null,
    ...['epub', 'txt', 'markdown'].map(value =>
      el('option', { value }, (optional ? '下载并导出 ' : '') + value.toUpperCase())));
  const output = el('input', { class: 'input', placeholder: '输出文件路径（留空使用默认路径）',
    'aria-label': '输出文件路径', disabled: optional });
  format.onchange = () => { output.disabled = !format.value; };
  const params = () => format.value
    ? { auto_export: true, format: format.value, target: output.value.trim() || null }
    : {};
  return { format, output, params };
}

export function confirmAction(message: string, action: string): Promise<boolean> {
  return new Promise(resolve => {
    const dialog = el('dialog', { class: 'modal' },
      el('p', {}, message),
      el('form', { method: 'dialog', class: 'detail-actions' },
        el('button', { class: 'btn', value: 'cancel' }, '取消'),
        el('button', { class: 'btn danger', value: 'confirm' }, action)));
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'confirm');
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
