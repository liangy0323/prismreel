import MarkdownIt from 'markdown-it-ts';

/**
 * 仅接受可供用户主动复制的绝对 HTTPS 地址，所有链接都不具备原生导航目标。
 */
const safeLink = (value: string): boolean => {
  if (!/^https:\/\//i.test(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * 创建受控 Markdown 解析实例，禁用原始 HTML 与外链图片直插。
 */
export const createDirectorMarkdown = (): InstanceType<typeof MarkdownIt> => {
  const md = new MarkdownIt({ html: false, breaks: true, linkify: true, typographer: true, langPrefix: 'language-' });
  const escape = md.utils.escapeHtml;
  md.validateLink = safeLink;
  md.renderer.rules.image = () => '';
  md.renderer.rules.link_open = (tokens, index) => {
    const url = tokens[index]?.attrGet('href') ?? '';
    if (!safeLink(url)) return '<a>';
    return `<a role="button" tabindex="0" data-copy-url="${escape(url)}" title="复制链接" rel="noopener noreferrer">`;
  };
  md.renderer.rules.fence = (tokens, index) => {
    const token = tokens[index];
    if (!token) return '';
    const language = escape(token.info.trim().split(/\s+/)[0] || '代码');
    return `<div class="director-markdown__code"><div class="director-markdown__code-head"><span>${language}</span><button type="button" class="director-markdown__copy" aria-label="复制代码">复制</button></div><pre><code>${escape(token.content)}</code></pre></div>`;
  };
  md.renderer.rules.table_open = () => '<div class="director-markdown__table-wrap"><table>';
  md.renderer.rules.table_close = () => '</table></div>';
  return md;
};

/**
 * 流式输出期间自动补齐尚未闭合的围栏、行内代码与加粗标记，避免排版闪烁。
 */
export const preprocessMarkdown = (source: string, streaming: boolean): string => {
  if (!streaming) return source;
  let fence = '';
  let inlineTicks = '';
  let bold = false;
  const lines = source.split('\n');
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker && marker[1]) {
      if (!fence) {
        fence = marker[1];
        inlineTicks = '';
        bold = false;
      } else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2]?.trim()) {
        fence = '';
      }
      continue;
    }
    if (fence) continue;
    if (!line.trim()) {
      inlineTicks = '';
      bold = false;
      continue;
    }
    for (const [mark] of line.matchAll(/\\.|`+|\*\*/g)) {
      if (mark.startsWith('`')) {
        if (!inlineTicks) inlineTicks = mark;
        else if (inlineTicks === mark) inlineTicks = '';
      } else if (mark === '**' && !inlineTicks) {
        bold = !bold;
      }
    }
  }
  if (fence) return `${source}\n${fence}`;
  return source.replace(/(^|\n) {0,3}#{1,6}[ \t]*$/, '$1') + inlineTicks + (bold ? '**' : '');
};

/**
 * 将打字机切片位置对齐至完整代理对，避免截断 emoji 或扩展字符。
 */
export const alignSurrogateBoundary = (source: string, end: number): number => {
  const previous = source.charCodeAt(end - 1);
  const next = source.charCodeAt(end);
  return previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff ? end + 1 : end;
};

/**
 * 复用受控 Markdown 解析实例。
 */
export const directorMarkdown = createDirectorMarkdown();
