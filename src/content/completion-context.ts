// Code Completion（type/6）题面的代码上下文收集。
//
// 这类题的作答区只填「函数定义」等片段，类型、宏、头文件、main 都在题面的
// 「裁判测试程序样例」里。实时语法检查只看作答区会把 `struct complex` 这类
// 题面提供的类型当成前向声明，报出一串「不完整类型」的假错误。
// 这里从题面读出裁判程序，按占位注释拆成「前文 + 作答区 + 后文」，
// 交给 background 组装后再编译检查。

export interface CompletionContext {
  /** 作答区代码前面要拼上的部分（一般是裁判程序里占位注释之前的内容） */
  prefix: string;
  /** 作答区代码后面要拼上的部分（占位注释之后的内容，多数为空） */
  suffix: string;
}

const SAMPLE_LANGS = new Set(['in', 'out', 'input', 'output']);
const JUDGE_HEADING = /裁判测试程序|裁判程序|测试程序|Judge\w*|Test Program|Sample Program|Reference Program|Program Sample/i;

const PLACEHOLDER_COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const PLACEHOLDER_TEXT_RE = new RegExp(
  '你的代码|请在此处|在此处填写|请在这里|在此处补全|填写.*(?:代码|答案)|(?:代码|答案).*填写|补全(?:下列)?代码'
  + '|write your code|insert your code|fill in (?:the )?code'
  + '|your code (?:will|should) (?:be )?(?:inserted|placed|put|embedded|added) here',
  'i',
);

function headingOf(block: Element): string {
  let node: Element | null = block;
  for (let depth = 0; node && depth < 4; depth += 1) {
    let prev = node.previousElementSibling;
    while (prev) {
      if (/^H[1-6]$/.test(prev.tagName)) return (prev.textContent ?? '').trim();
      const inner = prev.querySelector?.('h1, h2, h3, h4, h5, h6');
      if (inner) return (inner.textContent ?? '').trim();
      prev = prev.previousElementSibling;
    }
    node = node.parentElement;
  }
  return '';
}

function readBlockText(block: Element): string {
  const lines = Array.from(block.querySelectorAll('.cm-line')).map((line) => line.textContent ?? '');
  if (lines.length > 0) return lines.join('\n');
  const content = block.querySelector('.cm-content');
  return content?.textContent ?? block.textContent ?? '';
}

function findPlaceholder(text: string): { index: number; length: number } | null {
  for (const match of text.matchAll(PLACEHOLDER_COMMENT_RE)) {
    if (!PLACEHOLDER_TEXT_RE.test(match[0])) continue;
    return { index: match.index ?? 0, length: match[0].length };
  }
  return null;
}

/** 从当前页面题面里收集 Code Completion 的裁判程序上下文；找不到返回 null */
export function collectCompletionContext(doc: Document = document): CompletionContext | null {
  const blocks = Array.from(doc.querySelectorAll('[data-code]'))
    .filter((block) => !block.closest('#pta-assistant-host, #pta-assist-editor-layer'));
  const codeBlocks = blocks.filter((block) => {
    const lang = (block.getAttribute('data-lang') || '').trim().toLowerCase();
    return !SAMPLE_LANGS.has(lang);
  });
  if (codeBlocks.length === 0) return null;

  let judge: Element | null = null;
  for (const block of codeBlocks) {
    if (JUDGE_HEADING.test(headingOf(block))) { judge = block; break; }
  }
  if (!judge) {
    for (const block of codeBlocks) {
      if (findPlaceholder(readBlockText(block))) { judge = block; break; }
    }
  }
  if (!judge) {
    for (const block of codeBlocks) {
      if (/\bmain\s*\(/.test(readBlockText(block))) { judge = block; break; }
    }
  }
  if (!judge) return null;

  const text = readBlockText(judge);
  if (!text.trim()) return null;

  const placeholder = findPlaceholder(text);
  if (placeholder) {
    let prefix = text.slice(0, placeholder.index);
    let suffix = text.slice(placeholder.index + placeholder.length);
    if (prefix && !prefix.endsWith('\n')) prefix += '\n';
    if (suffix && !suffix.startsWith('\n')) suffix = `\n${suffix}`;
    return { prefix, suffix };
  }

  // 没有占位注释：裁判程序末尾追加（题面通常在 main 前已有函数声明）
  let prefix = text;
  if (!prefix.endsWith('\n')) prefix += '\n';
  return { prefix, suffix: '\n' };
}
