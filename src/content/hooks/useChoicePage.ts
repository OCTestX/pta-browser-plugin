import { useEffect, useState } from 'react';

/**
 * 当前页面是不是选择题/判断题（type/2 选择题、type/1 判断题——判断题也按单选处理）。
 * PTA 是单页应用，换题不刷新页面，所以定时看一眼地址/单选框。
 */
export function detectChoicePage(doc: Document = document, href: string = location.href): boolean {
  try {
    const url = new URL(href, 'https://pintia.cn');
    const match = /\/problems\/type\/(\d+)(?:\/|$)/.exec(url.pathname);
    if (match) return match[1] === '2' || match[1] === '1';
  } catch {
    // 地址解析不了就退回看页面
  }
  return doc.querySelectorAll('input[type=radio]').length >= 2;
}

export function useChoicePage(): boolean {
  const [isChoice, setIsChoice] = useState(() => detectChoicePage());

  useEffect(() => {
    const refresh = () => setIsChoice(detectChoicePage());
    refresh();
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener('popstate', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', refresh);
    };
  }, []);

  return isChoice;
}
