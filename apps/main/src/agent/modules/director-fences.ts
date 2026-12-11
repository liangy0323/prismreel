import type { DirectorFenceCallbacks, DirectorFenceRule, DirectorFenceReader } from '@/types';

/**
 * 过滤已注册的 Markdown 围栏并透传普通正文和代码。只缓冲可形成围栏的行首、信息串与受控产物正文。
 *
 * @param rules 本轮需要拦截的围栏及其阶段标识。
 * @param callbacks 接收正文、围栏开始和结束的回调。
 * @returns 接收分片及结束输入的方法，未闭合协议围栏仍会交付原文。
 */
export const createDirectorFenceReader = (
  rules: readonly DirectorFenceRule[],
  callbacks: DirectorFenceCallbacks
): DirectorFenceReader => {
  const byName = new Map(rules.map((rule) => [rule.name.toLowerCase(), rule]));
  let lineStart = true;
  let prefix = '';
  let marker = '';
  let meta = '';
  let activeRule: DirectorFenceRule | undefined;
  let body = '';

  const emit = (value: string): void => {
    if (activeRule) body += value;
    else if (value) callbacks.prose(value);
  };

  const finishLine = (line: string): void => {
    const match = /^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)\r?\n?$/.exec(line);
    if (match && !marker && (match[1][0] !== '\x60' || !match[2].includes('\x60'))) {
      marker = match[1];
      const info = match[2].trim();
      const name = info.split(/\s/, 1)[0].toLowerCase();
      activeRule = byName.get(name);
      meta = info.slice(name.length).trim();
      if (activeRule) callbacks.start?.(activeRule, meta);
      else emit(line);
    } else if (match && marker && match[1].startsWith(marker) && !match[2].trim()) {
      if (activeRule) callbacks.block?.({ fence: activeRule.name.toLowerCase(), meta, content: body, closed: true });
      else emit(line);
      marker = '';
      activeRule = undefined;
      meta = '';
      body = '';
    } else {
      emit(line);
    }
  };

  return {
    push(chunk) {
      let offset = 0;
      while (offset < chunk.length) {
        const newline = chunk.indexOf('\n', offset);
        const end = newline === -1 ? chunk.length : newline + 1;
        const part = chunk.slice(offset, end);
        offset = end;
        if (!lineStart) {
          emit(part);
          lineStart = newline !== -1;
          continue;
        }
        prefix += part;
        if (newline !== -1) {
          finishLine(prefix);
          prefix = '';
        } else if (!/^ {0,3}(?:\x60{1,2}|~{1,2}|\x60{3,}[^\x60\r\n]*|~{3,}[^\r\n]*)?\r?$/.test(prefix)) {
          emit(prefix);
          prefix = '';
          lineStart = false;
        }
      }
    },
    finish() {
      if (prefix) finishLine(prefix);
      prefix = '';
      if (activeRule) callbacks.block?.({ fence: activeRule.name.toLowerCase(), meta, content: body, closed: false });
      activeRule = undefined;
      marker = '';
      body = '';
      meta = '';
      lineStart = true;
    },
  };
};
