// 把 PTA 题面抽成 Markdown（「题目复制辅助」用）。
//
// 只读 DOM、不碰 chrome API，方便在 Node / jsdom 里单测。
// 题面结构按 docs/pta-page-notes.md 的实测结论取：
//   - 题面容器优先 .rendered-markdown；
//   - 样例是 div[data-code]，真实内容在 .cm-line 里（不是 .cm-content，免得带行号）；
//   - KaTeX 公式还原成 $...$ / $$...$$；
//   - 限制信息在相邻的 problemInfo 列表里（标签 + 值）。

const STATEMENT_SELECTORS = [
  '.rendered-markdown',
  '.problem-content',
  '.problem-statement',
  '.pt12-problem-content',
  '.problem-description',
  '[class*=problem-statement]',
  '[class*=statement]',
  '[class*=problem-content]',
];

const STATEMENT_MARKERS = [
  '题目描述', '题目背景', '题目要求', '问题描述', '输入格式', '输出格式',
  '样例输入', '样例输出', '输入样例', '输出样例',
  'Problem Description', 'Input Format', 'Output Format', 'Sample Input', 'Sample Output',
];

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT',
  'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5',
  'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE',
  'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA',
]);

const normalize = (value: string | null | undefined): string =>
  String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const normalizeInlineText = (value: string | null | undefined): string =>
  String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');

/** 页面模块也用它把多段文字压成单行后比较 */
export const normalizeProblemTitle = normalize;

const cleanupInline = (value: string): string =>
  value.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/ {2,}/g, ' ').trim();

const isExcludedLayer = (node: Element): boolean =>
  Boolean(node.closest('#pta-assistant-host, #pta-assist-editor-layer'));

/** 找题面容器：优先已知类名，对不上再按小标题找最小容器 */
export function findStatementRoot(doc: Document = document): Element | null {
  for (const selector of STATEMENT_SELECTORS) {
    let nodes: Element[] = [];
    try { nodes = Array.from(doc.querySelectorAll(selector)); } catch { continue; }
    let best: Element | null = null;
    let bestLength = 0;
    for (const node of nodes) {
      if (isExcludedLayer(node)) continue;
      const text = normalize(node.textContent);
      if (text.length <= 40) continue;
      const visible = typeof (node as HTMLElement).getClientRects === 'function'
        ? (node as HTMLElement).getClientRects().length > 0
        : true;
      const score = (visible ? 1_000_000_000 : 0) + text.length;
      if (score > bestLength) { best = node; bestLength = score; }
    }
    if (best) return best;
  }

  let best: Element | null = null;
  let bestLength = Infinity;
  let nodes: Element[] = [];
  try { nodes = Array.from(doc.querySelectorAll('div, section, article, main, form')); } catch { return null; }
  for (const node of nodes) {
    if (isExcludedLayer(node)) continue;
    const text = normalize(node.textContent);
    if (text.length < 80 || text.length > 30000) continue;
    const marks = STATEMENT_MARKERS.filter((marker) => text.includes(marker)).length;
    if (marks < 2) continue;
    if (text.length < bestLength) { best = node; bestLength = text.length; }
  }
  return best;
}

/** 页面标题（document.title 去掉「 - 题目集名」后缀） */
export function problemTitleFromDocument(doc: Document = document): string {
  const raw = normalize(doc.title);
  const cut = raw.indexOf(' - ');
  return (cut > 0 ? raw.slice(0, cut) : raw).trim();
}

/**
 * 题目标题元素：正文之外、文字与当前题标题完全一致的最内层元素。
 * 实测页面上有两处：题面上方的大标题、顶部粘性条里的标题；两处都标上就能点。
 */
export function findTitleElements(doc: Document = document, statementRoot: Element | null = findStatementRoot(doc)): Element[] {
  const title = problemTitleFromDocument(doc);
  if (!title) return [];
  const out: Element[] = [];
  let nodes: Element[] = [];
  try { nodes = Array.from(doc.querySelectorAll('span, div, h1, h2, h3, h4, h5, h6, p')); } catch { return out; }
  for (const node of nodes) {
    if (isExcludedLayer(node)) continue;
    if (statementRoot && statementRoot.contains(node)) continue;
    if (node.closest('a[href], nav')) continue;
    if (normalize(node.textContent) !== title) continue;
    // 只取最内层：外层容器与它的标题子节点文字相同
    let hasSameChild = false;
    for (const child of Array.from(node.children)) {
      if (normalize(child.textContent) === title) { hasSameChild = true; break; }
    }
    if (hasSameChild) continue;
    out.push(node);
  }
  return out;
}

export function problemTitle(doc: Document = document, statementRoot: Element | null = findStatementRoot(doc)): string {
  const first = findTitleElements(doc, statementRoot)[0];
  return first ? normalize(first.textContent) : problemTitleFromDocument(doc);
}

/** 分数（「Score 15」/「分数 15」那一小块） */
function findScore(doc: Document, statementRoot: Element | null): { label: string; value: string } | null {
  const scanner = Array.from(doc.querySelectorAll('span, div'));
  for (const node of scanner) {
    if (isExcludedLayer(node)) continue;
    if (statementRoot && statementRoot.contains(node)) continue;
    if (node.children.length > 0) continue;
    const text = normalize(node.textContent);
    if (!text || text.length > 40) continue;
    const match = /^(Score|分数|得分|分值)\s*[:：]?\s*(\d+(?:\.\d+)?)$/i.exec(text);
    if (match) return { label: match[1], value: match[2] };
  }
  return null;
}

interface LimitRow {
  label: string;
  value: string;
}

const LIMIT_LABEL_RE = new RegExp(
  '^(Code Size Limit|Time Limit|Memory Limit|Stack [Ss]ize [Ll]imit|Compiler(?: \\(s\\))?'
  + '|代码长度限制|时间限制|内存限制|栈限制|编译器)$',
);

/** 题面下方的限制列表（Code Size Limit / Time Limit / Memory Limit …） */
function findLimits(doc: Document, statementRoot: Element | null): LimitRow[] {
  const rows: LimitRow[] = [];
  const seen = new Set<string>();
  const push = (label: string, value: string) => {
    const cleanLabel = normalize(label);
    const cleanValue = normalize(value);
    if (!cleanLabel || !cleanValue) return;
    if (cleanLabel.length > 60 || cleanValue.length > 100) return;
    const key = cleanLabel.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ label: cleanLabel, value: cleanValue });
  };

  const containers = Array.from(doc.querySelectorAll('[class*="problemInfo"]'));
  for (const container of containers) {
    if (isExcludedLayer(container)) continue;
    for (const row of Array.from(container.children)) {
      if (row.children.length < 2) continue;
      const parts = Array.from(row.children);
      push(parts[0].textContent ?? '', parts.slice(1).map((part) => part.textContent ?? '').join(' '));
    }
    if (rows.length > 0) return rows;
  }

  // 类名改版时的退路：找已知标签的叶子文字，取它旁边一块的值
  const labels = Array.from(doc.querySelectorAll('span, div'));
  for (const node of labels) {
    if (isExcludedLayer(node)) continue;
    if (statementRoot && statementRoot.contains(node)) continue;
    if (node.children.length > 0) continue;
    const label = normalize(node.textContent);
    if (!LIMIT_LABEL_RE.test(label)) continue;
    let box: Element | null = node;
    let valueEl: Element | null = null;
    for (let depth = 0; box && depth < 4; depth += 1, box = box.parentElement) {
      const sibling = box.nextElementSibling;
      if (sibling && normalize(sibling.textContent) && normalize(sibling.textContent) !== label) {
        valueEl = sibling;
        break;
      }
    }
    if (valueEl) push(label, valueEl.textContent ?? '');
  }
  return rows;
}

function findTex(el: Element): string | null {
  const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
  const tex = annotation?.textContent?.trim();
  return tex ? tex : null;
}

function isBlockElement(el: Element): boolean {
  if (el.hasAttribute('data-code')) return true;
  if (el.classList.contains('katex-display')) return true;
  return BLOCK_TAGS.has(el.tagName);
}

function imageUrl(src: string, doc: Document): string {
  try {
    return new URL(src, doc.baseURI || location.href).href;
  } catch {
    return src;
  }
}

function renderInline(node: Node, doc: Document): string {
  if (node.nodeType === 3) return normalizeInlineText(node.nodeValue);
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName;

  if (SKIP_TAGS.has(tag)) return '';
  if (el.classList.contains('katex-mathml') || el.classList.contains('katex-html')) return '';

  if (el.classList.contains('katex-display')) {
    const tex = findTex(el);
    return tex ? `\n\n$$\n${tex}\n$$\n\n` : '';
  }
  if (el.classList.contains('katex')) {
    const tex = findTex(el);
    if (!tex) return '';
    return el.closest('.katex-display') ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
  }
  if (tag === 'BR') return '\n';
  if (tag === 'IMG') {
    const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
    if (!src) return '';
    const alt = normalize(el.getAttribute('alt') || '');
    return `![${alt}](${imageUrl(src, doc)})`;
  }
  if (tag === 'CODE') {
    const text = el.textContent ?? '';
    if (!text) return '';
    const ticks = /`+/.exec(text)?.[0] ?? '';
    const fence = ticks.length > 0 ? '`'.repeat(ticks.length + 1) : '`';
    const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${text}${pad}${fence}`;
  }
  if (tag === 'A') {
    const href = el.getAttribute('href') || '';
    const inner = renderInlineChildren(el, doc).trim();
    if (!href || /^#/.test(href) || !inner) return inner;
    return `[${inner}](${imageUrl(href, doc)})`;
  }
  if (tag === 'STRONG' || tag === 'B') {
    const inner = renderInlineChildren(el, doc).trim();
    return inner ? `**${inner}**` : '';
  }
  if (tag === 'EM' || tag === 'I') {
    const inner = renderInlineChildren(el, doc).trim();
    return inner ? `*${inner}*` : '';
  }
  if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
    const inner = renderInlineChildren(el, doc).trim();
    return inner ? `~~${inner}~~` : '';
  }
  if (tag === 'SUP' || tag === 'SUB') {
    const inner = renderInlineChildren(el, doc).trim();
    return inner ? `<${tag.toLowerCase()}>${inner}</${tag.toLowerCase()}>` : '';
  }
  return renderInlineChildren(el, doc);
}

function renderInlineChildren(el: Element, doc: Document): string {
  let out = '';
  for (const child of Array.from(el.childNodes)) out += renderInline(child, doc);
  return out;
}

function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  return longest;
}

function codeFence(text: string, lang: string): string {
  const clean = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(clean) + 1));
  return `${fence}${lang}\n${clean}\n${fence}`;
}

function normalizeLang(raw: string): string {
  const lang = raw.trim().toLowerCase().replace(/[^a-z0-9#+_-]/g, '');
  if (!lang || lang === 'in' || lang === 'out' || lang === 'input' || lang === 'output') return 'text';
  if (lang === 'c++') return 'cpp';
  if (lang === 'python3' || lang === 'py') return 'python';
  return lang;
}

function renderDataCode(el: Element): string {
  const lines = Array.from(el.querySelectorAll('.cm-line')).map((line) => line.textContent ?? '');
  let code = '';
  if (lines.length > 0) {
    code = lines.join('\n');
  } else {
    const content = el.querySelector('.cm-content');
    code = content?.textContent ?? el.textContent ?? '';
  }
  if (!code.trim()) return '';
  const lang = normalizeLang(el.getAttribute('data-lang') || '');
  return codeFence(code, lang);
}

function renderPre(el: Element): string {
  const codeEl = el.querySelector('code');
  const text = (codeEl ?? el).textContent ?? '';
  if (!text.trim()) return '';
  const cls = `${el.className || ''} ${codeEl?.className || ''}`;
  const langMatch = /language-([a-z0-9#+_-]+)/i.exec(cls);
  const rawLang = langMatch?.[1] || el.getAttribute('data-lang') || '';
  return codeFence(text, normalizeLang(rawLang));
}

function renderList(el: Element, ordered: boolean): string {
  const start = ordered ? Number(el.getAttribute('start')) || 1 : 1;
  const items: string[] = [];
  let index = 0;
  for (const child of Array.from(el.children)) {
    if (child.tagName !== 'LI') continue;
    const body = renderBlocks(child).trim();
    if (!body) continue;
    const prefix = ordered ? `${start + index}. ` : '- ';
    const pad = ' '.repeat(prefix.length);
    const lines = body.split('\n').map((line, lineIndex) => {
      if (lineIndex === 0) return prefix + line;
      return line ? pad + line : '';
    });
    items.push(lines.join('\n'));
    index += 1;
  }
  return items.join('\n');
}

function renderTable(el: Element): string {
  const rows = Array.from(el.querySelectorAll('tr'));
  const matrix = rows
    .map((row) => Array.from(row.children)
      .filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH')
      .map((cell) => cleanupInline(renderInlineChildren(cell, cell.ownerDocument))
        .replace(/\n+/g, ' ')
        .replace(/\|/g, '\\|')))
    .filter((cells) => cells.length > 0);
  if (matrix.length === 0) return renderBlocks(el);
  const cols = Math.max(...matrix.map((cells) => cells.length));
  const pad = (cells: string[]): string[] => {
    const copy = cells.slice();
    while (copy.length < cols) copy.push('');
    return copy;
  };
  const lines = [
    `| ${pad(matrix[0]).join(' | ')} |`,
    `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`,
  ];
  for (let index = 1; index < matrix.length; index += 1) {
    lines.push(`| ${pad(matrix[index]).join(' | ')} |`);
  }
  return lines.join('\n');
}

function renderBlockElement(el: Element, doc: Document): string {
  const tag = el.tagName;
  if (el.hasAttribute('data-code')) return renderDataCode(el);
  if (el.classList.contains('katex-display')) {
    const tex = findTex(el);
    return tex ? `$$\n${tex}\n$$` : '';
  }
  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = cleanupInline(renderInlineChildren(el, doc));
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }
  if (tag === 'P') return cleanupInline(renderInlineChildren(el, doc));
  if (tag === 'HR') return '---';
  if (tag === 'PRE') return renderPre(el);
  if (tag === 'BLOCKQUOTE') {
    const body = renderBlocks(el).trim();
    if (!body) return '';
    return body.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');
  }
  if (tag === 'UL') return renderList(el, false);
  if (tag === 'OL') return renderList(el, true);
  if (tag === 'TABLE') return renderTable(el);
  return renderBlocks(el);
}

function renderBlocks(node: Node): string {
  const doc = node.ownerDocument ?? document;
  const blocks: string[] = [];
  let inline = '';
  const flush = () => {
    const text = cleanupInline(inline);
    inline = '';
    if (text) blocks.push(text);
  };
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      inline += normalizeInlineText(child.nodeValue);
      continue;
    }
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (isBlockElement(el)) {
      flush();
      const rendered = renderBlockElement(el, doc).trim();
      if (rendered) blocks.push(rendered);
    } else {
      inline += renderInline(el, doc);
    }
  }
  flush();
  return blocks.join('\n\n');
}

/** 题面容器 → Markdown */
export function statementToMarkdown(root: Element): string {
  return renderBlocks(root)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 生成整道题的 Markdown（标题 + 分数/限制 + 题面） */
export function buildProblemMarkdown(doc: Document = document): string {
  const root = findStatementRoot(doc);
  const title = problemTitle(doc, root);
  const parts: string[] = [];
  if (title) parts.push(`# ${title}`);

  const meta: LimitRow[] = [];
  const score = findScore(doc, root);
  if (score) meta.push({ label: score.label, value: score.value });
  for (const row of findLimits(doc, root)) {
    if (!meta.some((item) => item.label.toLowerCase() === row.label.toLowerCase())) meta.push(row);
  }
  if (meta.length > 0) {
    parts.push(meta.map((row) => `- **${row.label}**: ${row.value}`).join('\n'));
  }

  if (root) {
    const body = statementToMarkdown(root);
    if (body) parts.push(body);
  }
  if (parts.length === 0) {
    const fallback = normalize(doc.body?.textContent);
    if (fallback) parts.push(fallback);
  }
  return `${parts.join('\n\n')}\n`;
}
