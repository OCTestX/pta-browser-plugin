// PTA 页面上的两个可选增强（设置里各自有开关，默认都关）：
//   1. 屏蔽无用组件：隐藏题面上的 Author / Organization 信息和 PTA 样例框里的 Format 按钮；
//   2. 题目复制辅助：在 Switch Layout 右边加「Copy Topic / 复制原题」按钮，
//      点按钮或点题目标题都把当前题目复制成 Markdown。
//
// 为什么用属性标记 + 样式表隐藏，而不是删节点：PTA 是 React 页面，删掉它渲染的节点
// 容易在下一次 re-render 时崩；打标记后隐藏既能立刻「移除」，关掉开关又能原样恢复。
// 换题是前端路由，DOM 会整块重渲染，所以设置、地址和 DOM 变化时都要重新对齐一次。

import { ext } from '../shared/browser';
import type { SettingsView } from '../shared/settings';
import {
  buildProblemMarkdown,
  findStatementRoot,
  findTitleElements,
  normalizeProblemTitle,
} from './problem-markdown';

const SETTINGS_KEY = 'pta-assistant-settings';

const HIDE_ATTR = 'data-pta-tweak-hide';
const COPY_BTN_ATTR = 'data-pta-tweak-copy-topic';
const COPY_LABEL_ATTR = 'data-pta-tweak-label';
const TITLE_ATTR = 'data-pta-tweak-copy-title';
const PREV_TITLE_ATTR = 'data-pta-tweak-prev-title';
const STYLE_ID = 'pta-assistant-page-tweaks';

const SWITCH_LAYOUT_TEXTS = ['switch layout', '切换布局'];

function isExcludedLayer(node: Element): boolean {
  return Boolean(node.closest('#pta-assistant-host, #pta-assist-editor-layer'));
}
const METADATA_LABELS = ['Author', 'Organization', '作者', '单位'];
const FORMAT_LABELS = ['format', '格式'];

let started = false;
let hideUseless = false;
let copyTopic = false;
let observer: MutationObserver | null = null;
let reconcileTimer = 0;
let lastReconcileAt = 0;
let cachedUrl = '';
let cachedSwitchButton: HTMLButtonElement | null = null;
let cachedCopyButton: HTMLElement | null = null;
let cachedTitleElements: Element[] = [];
let hiddenElements: Element[] = [];
const flashTimers = new WeakMap<Element, number>();

function onPtaSite(): boolean {
  const host = location.hostname;
  return host === 'pintia.cn' || host.endsWith('.pintia.cn');
}

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
[${HIDE_ATTR}] { display: none !important; }
[${TITLE_ATTR}] { cursor: pointer !important; }
`;
  (document.head || document.documentElement).appendChild(style);
}

function findSwitchButton(): HTMLButtonElement | null {
  const buttons = Array.from(document.querySelectorAll('button'));
  for (const button of buttons) {
    if (button.closest('#pta-assistant-host, #pta-assist-editor-layer')) continue;
    const text = normalizeProblemTitle(button.textContent);
    if (SWITCH_LAYOUT_TEXTS.includes(text.toLowerCase())) return button;
  }
  return null;
}

function isEnglishUi(switchButton: Element | null): boolean {
  const text = normalizeProblemTitle(switchButton?.textContent ?? '');
  if (/switch layout/i.test(text)) return true;
  if (/切换布局/.test(text)) return false;
  return (document.documentElement.lang || '').toLowerCase().startsWith('en');
}

function replaceButtonLabel(button: Element, from: string, to: string): boolean {
  const nodes = Array.from(button.querySelectorAll('*'));
  for (const node of nodes) {
    if (node.children.length > 0) continue;
    if (normalizeProblemTitle(node.textContent) === from) {
      node.textContent = to;
      return true;
    }
  }
  return false;
}

function makeCopyButton(switchButton: Element, english: boolean): HTMLElement {
  const label = english ? 'Copy Topic' : '复制原题';
  const tooltip = english ? 'Copy this problem as Markdown' : '把本题复制成 Markdown';
  const clone = switchButton.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  clone.setAttribute(COPY_BTN_ATTR, '1');
  clone.setAttribute(COPY_LABEL_ATTR, label);
  clone.setAttribute('title', tooltip);
  clone.setAttribute('aria-label', label);
  clone.setAttribute('type', 'button');
  const original = normalizeProblemTitle(switchButton.textContent);
  if (!replaceButtonLabel(clone, original, label)) clone.textContent = label;
  return clone;
}

function flashCopied(button: HTMLElement | null): void {
  if (!button) return;
  const label = button.getAttribute(COPY_LABEL_ATTR) || '';
  if (!label) return;
  const english = /^Copy Topic$/i.test(label);
  const shown = english ? 'Copied' : '已复制';
  const previous = flashTimers.get(button);
  if (previous !== undefined) window.clearTimeout(previous);
  replaceButtonLabel(button, label, shown);
  const timer = window.setTimeout(() => {
    flashTimers.delete(button);
    if (button.isConnected) replaceButtonLabel(button, shown, label);
  }, 1200);
  flashTimers.set(button, timer);
}

function fallbackCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.documentElement.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

function copyText(text: string): void {
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
      return;
    }
  } catch {
    // 落到兜底
  }
  fallbackCopy(text);
}

function copyProblem(): void {
  const markdown = buildProblemMarkdown(document);
  if (!markdown.trim()) return;
  copyText(markdown);
  const button = document.querySelector<HTMLElement>(`[${COPY_BTN_ATTR}]`);
  flashCopied(button);
}

function copyTitle(titleElement: Element): void {
  const title = normalizeProblemTitle(titleElement.textContent);
  if (title) copyText(title);
}

function markTitle(el: Element, tooltip: string): void {
  if (el.hasAttribute(TITLE_ATTR)) {
    if (el.getAttribute('title') !== tooltip) el.setAttribute('title', tooltip);
    return;
  }
  const previous = el.getAttribute('title');
  if (previous !== null) el.setAttribute(PREV_TITLE_ATTR, previous);
  el.setAttribute(TITLE_ATTR, '1');
  el.setAttribute('title', tooltip);
}

function unmarkTitle(el: Element): void {
  const previous = el.getAttribute(PREV_TITLE_ATTR);
  if (previous !== null) {
    el.setAttribute('title', previous);
    el.removeAttribute(PREV_TITLE_ATTR);
  } else if (el.hasAttribute(TITLE_ATTR)) {
    el.removeAttribute('title');
  }
  el.removeAttribute(TITLE_ATTR);
}

function findMetadataCards(statementRoot: Element | null): Element[] {
  const out = new Set<Element>();
  if (!statementRoot) return [];
  // 限定在题面外的题头区域，避免误伤题目正文或提交记录表里的同名词
  let area: Element | null = statementRoot;
  for (let depth = 0; area && area.parentElement && area.parentElement !== document.body && depth < 8; depth += 1) {
    area = area.parentElement;
    const text = normalizeProblemTitle(area.textContent);
    if (/Switch Layout|切换布局|View In Fullscreen|全屏浏览/.test(text)) break;
  }
  const scope: ParentNode = area && area !== statementRoot ? area : document;
  const labelMatcher = /^(Author|Organization|作者|单位)\s*[:：]?$/;
  const inlineMatcher = /^(Author|Organization|作者|单位)\s*[:：]?\s+\S/;
  for (const node of Array.from(scope.querySelectorAll('span, div'))) {
    if (isExcludedLayer(node)) continue;
    if (statementRoot && statementRoot.contains(node)) continue;
    if (node.children.length > 0) continue;
    const text = normalizeProblemTitle(node.textContent);
    const inlineMatch = inlineMatcher.exec(text);
    if (!labelMatcher.test(text) && !inlineMatch) continue;
    const label = labelMatcher.test(text)
      ? text.replace(/[:：\s]+$/, '')
      : inlineMatch![1];
    let card: Element | null = null;
    let cursor: Element | null = node;
    for (let depth = 0; cursor && cursor !== document.body && depth < 5; depth += 1, cursor = cursor.parentElement) {
      if (cursor.closest('#pta-assistant-host')) break;
      if (cursor.querySelector('button')) break;
      const current = normalizeProblemTitle(cursor.textContent);
      if (!current.startsWith(label)) break;
      if (current.length > 160) break;
      // 不把别的元数据一起卷进来：只隐藏当前这一条
      if (METADATA_LABELS.some((item) => item !== label && current.includes(item))) break;
      card = cursor;
    }
    if (card) out.add(card);
  }
  return Array.from(out);
}

/**
 * 考试公告卡片（PTA 用 .Card + .Card-title 包着「Announcement / 公告」）。
 * 题面页和考试总览页都会出现，整个卡片隐藏掉。
 */
function findAnnouncementCards(): Element[] {
  const out = new Set<Element>();
  const labelRe = /^(Announcements?|公告|考试公告|通知公告|考试须知)$/i;
  // 优先认 PTA 的 Card 组件
  for (const title of Array.from(document.querySelectorAll('.Card-title'))) {
    if (title.closest('#pta-assistant-host, #pta-assist-editor-layer')) continue;
    if (!labelRe.test(normalizeProblemTitle(title.textContent))) continue;
    const card = title.closest('.Card') ?? title.parentElement?.parentElement ?? null;
    if (card) out.add(card);
  }
  if (out.size > 0) return Array.from(out);
  // 类名改版时的退路：找写着 Announcement / 公告 的小标题，往上找到同时包着正文的那一层
  for (const node of Array.from(document.querySelectorAll('div, span, h1, h2, h3, h4'))) {
    if (isExcludedLayer(node)) continue;
    if (node.children.length > 0) continue;
    if (!labelRe.test(normalizeProblemTitle(node.textContent))) continue;
    let cursor: Element | null = node;
    for (let depth = 0; cursor && depth < 5; depth += 1, cursor = cursor.parentElement) {
      if (cursor === document.body) break;
      const text = normalizeProblemTitle(cursor.textContent);
      if (text.length > 30 && !cursor.querySelector('input, textarea, .cm-editor')) {
        out.add(cursor);
        break;
      }
    }
  }
  return Array.from(out);
}

function findFormatButtons(): Element[] {
  const out: Element[] = [];
  for (const button of Array.from(document.querySelectorAll('button'))) {
    if (button.closest('#pta-assistant-host, #pta-assist-editor-layer')) continue;
    // 只认 PTA 题面代码块工具栏里的 Format，别碰别处同名按钮
    if (!button.closest('[data-code], .cm-panel, .rendered-markdown')) continue;
    const text = normalizeProblemTitle(button.textContent).toLowerCase();
    if (FORMAT_LABELS.includes(text)) out.push(button);
  }
  return out;
}

function applyHide(statementRoot: Element | null): void {
  const desired = new Set<Element>([
    ...findMetadataCards(statementRoot),
    ...findFormatButtons(),
    ...findAnnouncementCards(),
  ]);
  for (const el of Array.from(document.querySelectorAll(`[${HIDE_ATTR}]`))) {
    if (!desired.has(el)) el.removeAttribute(HIDE_ATTR);
  }
  for (const el of desired) {
    if (!el.hasAttribute(HIDE_ATTR)) el.setAttribute(HIDE_ATTR, '1');
  }
  hiddenElements = Array.from(desired);
}

function clearHide(): void {
  document.querySelectorAll(`[${HIDE_ATTR}]`).forEach((el) => el.removeAttribute(HIDE_ATTR));
  hiddenElements = [];
}

function applyCopy(statementRoot: Element | null): void {
  const switchButton = findSwitchButton();
  cachedSwitchButton = switchButton;
  const english = isEnglishUi(switchButton);
  const label = english ? 'Copy Topic' : '复制原题';
  const tooltip = english ? 'Copy this problem as Markdown' : '把本题复制成 Markdown';

  let copyButton = document.querySelector<HTMLElement>(`[${COPY_BTN_ATTR}]`);
  if (!switchButton) {
    copyButton?.remove();
    copyButton = null;
  } else if (!copyButton || !copyButton.isConnected || copyButton.previousElementSibling !== switchButton) {
    copyButton?.remove();
    const fresh = makeCopyButton(switchButton, english);
    const parent = switchButton.parentElement;
    if (parent) {
      parent.insertBefore(fresh, switchButton.nextSibling);
      copyButton = fresh;
    }
  } else if (copyButton.getAttribute(COPY_LABEL_ATTR) !== label) {
    const current = copyButton.getAttribute(COPY_LABEL_ATTR) || '';
    if (!replaceButtonLabel(copyButton, current, label)) copyButton.textContent = label;
    copyButton.setAttribute(COPY_LABEL_ATTR, label);
    copyButton.setAttribute('title', tooltip);
    copyButton.setAttribute('aria-label', label);
  }
  cachedCopyButton = copyButton;

  // 标题可能晚于题面渲染（顶部粘性条），每次巡检都重新找一遍；
  // 观察器有节流，打字时不会跟着每个字符扫全页
  const titleTooltip = english ? 'Click to copy title' : '点击复制标题';
  const desiredTitles = new Set<Element>(findTitleElements(document, statementRoot));
  for (const el of Array.from(document.querySelectorAll(`[${TITLE_ATTR}]`))) {
    if (!desiredTitles.has(el)) unmarkTitle(el);
  }
  for (const el of desiredTitles) markTitle(el, titleTooltip);
  cachedTitleElements = Array.from(desiredTitles);
}

function clearCopy(): void {
  document.querySelectorAll(`[${COPY_BTN_ATTR}]`).forEach((el) => el.remove());
  document.querySelectorAll(`[${TITLE_ATTR}]`).forEach((el) => unmarkTitle(el));
  cachedCopyButton = null;
  cachedSwitchButton = null;
  cachedTitleElements = [];
}

function reconcile(): void {
  if (!onPtaSite()) return;
  lastReconcileAt = Date.now();
  cachedUrl = location.href;
  // 两个开关都关了：把之前打上的标记和插入的按钮全部清掉，页面恢复原样
  if (!hideUseless && !copyTopic) {
    clearHide();
    clearCopy();
    return;
  }
  const statementRoot = findStatementRoot(document);
  if (hideUseless) applyHide(statementRoot);
  else clearHide();
  if (copyTopic) applyCopy(statementRoot);
  else clearCopy();
}

/** observer 的快速判定：我们标过的东西还在、地址也没换，就不用重新扫页面 */
function uiIntact(): boolean {
  if (location.href !== cachedUrl) return false;
  if (copyTopic) {
    if (!cachedCopyButton || !cachedCopyButton.isConnected) return false;
    if (!cachedSwitchButton || !cachedSwitchButton.isConnected) return false;
    if (cachedTitleElements.length === 0 || cachedTitleElements.some((el) => !el.isConnected)) return false;
  } else if (cachedCopyButton || cachedTitleElements.length > 0) {
    return false;
  }
  if (hideUseless) {
    if (hiddenElements.some((el) => !el.isConnected)) return false;
  } else if (hiddenElements.length > 0) {
    return false;
  }
  return true;
}

function scheduleReconcile(): void {
  if (reconcileTimer) return;
  reconcileTimer = window.setTimeout(() => {
    reconcileTimer = 0;
    reconcile();
  }, 180);
}

function onClick(event: MouseEvent): void {
  if (!copyTopic) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const copyButton = target.closest(`[${COPY_BTN_ATTR}]`);
  if (copyButton) {
    event.preventDefault();
    event.stopPropagation();
    copyProblem();
    return;
  }
  const title = target.closest(`[${TITLE_ATTR}]`);
  if (title) copyTitle(title);
}

function applySettings(view: Partial<SettingsView> | null | undefined): void {
  hideUseless = view?.hideUseless === true;
  copyTopic = view?.copyTopic === true;
  reconcile();
}

async function reloadSettings(): Promise<void> {
  try {
    const view = (await ext.runtime.sendMessage({ type: 'settings/get' })) as SettingsView | undefined;
    applySettings(view);
  } catch {
    /* 后台还没醒：等设置变化或下一轮巡检再试 */
  }
}

export function startPageTweaks(): void {
  if (started || !onPtaSite()) return;
  started = true;
  injectStyle();
  void reloadSettings();

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (!(SETTINGS_KEY in changes)) return;
    void reloadSettings();
  });

  document.addEventListener('click', onClick, true);

  if (typeof MutationObserver === 'function') {
    observer = new MutationObserver(() => {
      if (!hideUseless && !copyTopic) return;
      if (Date.now() - lastReconcileAt < 700) return;
      if (uiIntact()) return;
      scheduleReconcile();
    });
    try {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch {
      observer = null;
    }
  }

  // 兜底：换题是前端路由、属性被 React 重写等情况下，observer 不一定叫得醒我们
  window.setInterval(() => {
    if (hideUseless || copyTopic) reconcile();
  }, 1500);
}
