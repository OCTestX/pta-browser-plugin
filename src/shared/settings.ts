// 带上 .ts 后缀：scripts/test-model-capabilities.mjs 直接用 Node 导入本模块
// （Node 不做省略后缀解析；Vite 与 tsc 都认这个写法）
import { modelSupportsVision } from './model-capabilities.ts';
import type { VlmMode } from './model-capabilities.ts';

/** 接口协议：OpenAI 的两种（Claude 以后再说） */
export type ApiProtocol = 'chat' | 'responses';

export interface Settings {
  apiKey: string;
  baseURL: string;
  model: string;
  /** 视觉模式：auto 按题面是否有图片自动切换；on 强制开启；off 强制关闭 */
  vlmMode: VlmMode;
  /**
   * 强制用 PTA 自己的运行环境跑代码（默认关）。
   * 打开后 compile_and_run_c / _python / _js 一律改走 PTA 的测试面板，
   * 用 PTA 的编译器编译、PTA 的机器跑，编译错误也从 PTA 的「编译器输出」里读。
   */
  forcePtaRun: boolean;
  /**
   * 当前模型的上下文窗口（真实值，由后台查接口 / models.dev 拿到）。
   * 查不到就不写这一项，content script 会退回按模型名估算。
   */
  contextWindow?: number;
  /** 用户自己加的接口地址（除内置 preset 之外的），设置页「＋」加进来的都在这 */
  providers: ProviderPreset[];
  /** 当前生效的接口协议：Chat Completions 还是 Responses */
  protocol: ApiProtocol;
  /** 连字符：输入 >= 自动变成 ⩾（默认关） */
  hyphenate: boolean;
  /** 缩进线：按缩进层级画竖线（默认关） */
  indentGuides: boolean;
  /** 代码提示：C/C++ 自动补全 + 自动 import（默认关） */
  codeHints: boolean;
  /** 屏蔽 PTA 题面上的无用组件（Author / Organization / Format 按钮，默认关） */
  hideUseless: boolean;
  /** 题目复制辅助：加 Copy Topic 按钮并支持点标题复制 Markdown（默认关） */
  copyTopic: boolean;
  /** 页面与面板配色（off 表示保持原样） */
  theme: PtaTheme;
}

/** 面板与 PTA 站点的配色方案；off 表示不重染 */
export type PtaTheme = 'off' | 'green' | 'red' | 'pink' | 'yellow';

/**
 * 主题配色表：accent 是主强调色，accentSoft 是它的浅底（选中态、标签底色）。
 * 面板直接改 CSS 变量，站点主题按同一组颜色生成一张样式表。
 */
export const PTA_THEMES: Record<Exclude<PtaTheme, 'off'>, { name: string; accent: string; accentSoft: string }> = {
  green: { name: '绿色', accent: '#2f9e44', accentSoft: '#e6f7ef' },
  red: { name: '红色', accent: '#d64545', accentSoft: '#fdeeee' },
  pink: { name: '粉色', accent: '#d6336c', accentSoft: '#fce7f3' },
  yellow: { name: '黄色', accent: '#f08c00', accentSoft: '#fff3cd' },
};

/** 内置的模型提供商：设置页点一下就把接口地址填上，省得手打 */
export interface ProviderPreset {
  id: string;
  label: string;
  baseURL: string;
  /** 这家默认用哪种协议；不写按 chat 算 */
  protocol?: ApiProtocol;
}

/**
 * 这两家的接口地址是 manifest 里放行了 host 权限的，所以「加载模型列表」能直接请求。
 * 想接别家就自己填接口地址（模型列表可能要那个站点也放行跨域）。
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'siliconflow', label: '硅基流动', baseURL: 'https://api.siliconflow.cn/v1' },
  { id: 'deepseek', label: '深度求索', baseURL: 'https://api.deepseek.com/v1' },
];

/** 可以发给 content script 的部分，apiKey 永远不出 background */
export interface SettingsView {
  baseURL: string;
  model: string;
  hasApiKey: boolean;
  /** 视觉模式（自/开/关） */
  vlmMode?: VlmMode;
  /** 是否强制用 PTA 的运行环境跑代码（默认关） */
  forcePtaRun?: boolean;
  /**
   * 模型真实的上下文窗口（后台查到的精确值）。
   * 没有这一项说明没查到，content script 会按模型名估算并在 tooltip 里说明。
   */
  contextWindow?: number;
  /** 用户自己加的接口地址（没有敏感信息，可以透出） */
  providers?: ProviderPreset[];
  /** 当前生效的接口协议 */
  protocol?: ApiProtocol;
  /** 连字符开关 */
  hyphenate?: boolean;
  /** 缩进线开关 */
  indentGuides?: boolean;
  /** 代码提示开关 */
  codeHints?: boolean;
  /** 屏蔽无用组件开关 */
  hideUseless?: boolean;
  /** 题目复制辅助开关 */
  copyTopic?: boolean;
  /** 配色主题 */
  theme?: PtaTheme;
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  // 默认走硅基流动：OpenAI 兼容，/v1/chat/completions 正好对上下面拼的 /chat/completions
  baseURL: 'https://api.siliconflow.cn/v1',
  model: 'deepseek-ai/DeepSeek-V4.1-Flash',
  vlmMode: 'auto',
  // 默认不强制：还是用插件内置的编译器（PTA 自己的运行环境留给没有内置编译器的语言）
  forcePtaRun: false,
  // 默认没有自定义提供商：内置的两家已经够用
  providers: [],
  // 默认 Chat Completions：兼容面最广
  protocol: 'chat',
  // 下面三个页面增强默认全关：用户要手动在设置里打开，免得突然改掉输入习惯
  hyphenate: false,
  indentGuides: false,
  codeHints: false,
  // 页面增强默认也关着：不打开就不改 PTA 页面
  hideUseless: false,
  copyTopic: false,
  // 默认不改配色
  theme: 'off',
};

/** 设置页「教程」按钮跳到的地址（作者自己的站点，讲清楚怎么配 Key 怎么用） */
export const TUTORIAL_URL = 'https://me.octest.top/pta-assist-plugin';

export function normalizeBaseURL(baseURL: string): string {
  return baseURL.trim().replace(/\/+$/, '');
}

/** 接口地址填完整了没有：要能当成 http(s) 地址用，才好去问它「有哪些模型」 */
export function isCompleteBaseURL(baseURL: string): boolean {
  const value = normalizeBaseURL(baseURL);
  if (!value) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/**
 * 已知能看图的模型前缀，命中才允许按 VLM 模式工作。
 *
 * 能力表集中在 shared/model-capabilities.ts：这里只是老名字的兼容入口，
 * 别再把前缀列表抄回来。
 */
export function modelSupportsVlm(model: string): boolean {
  return modelSupportsVision(model);
}

/** 判断题面文字里是否包含图片占位（read_problem 把图片摊平成 [图片 ...]） */
export function statementHasImages(text: string): boolean {
  return /\[图片/.test(text ?? '');
}

/**
 * 模型的上下文窗口（估算值）。
 *
 * 接口只回传用量、不回传窗口大小，所以这里按模型名猜一个：
 * 猜不准只影响那个小圆环的百分比，tooltip 里会写明是按多少算的。
 */
export const DEFAULT_CONTEXT_WINDOW = 128_000;

export function contextWindowFor(model: string): number {
  const name = (model ?? '').toLowerCase();
  if (name.startsWith('claude-')) return 200_000;
  if (name.startsWith('gemini-')) return 1_000_000;
  if (name.startsWith('gpt-4')) return 128_000;
  if (name.startsWith('qwen')) return 128_000;
  return DEFAULT_CONTEXT_WINDOW;
}

/**
 * 顶栏圆环用的窗口大小。
 *
 * exact 是后台查接口 / models.dev 拿到的真实值，有就用它；
 * 查不到（没存 / 不是正数）才退回按模型名猜的那张表，并标记 exact=false，
 * 好让 tooltip 告诉用户「这是估的」。
 */
export function pickContextWindow(model: string, exact?: number | null): { window: number; exact: boolean } {
  if (typeof exact === 'number' && Number.isFinite(exact) && exact > 0) {
    return { window: exact, exact: true };
  }
  return { window: contextWindowFor(model), exact: false };
}
