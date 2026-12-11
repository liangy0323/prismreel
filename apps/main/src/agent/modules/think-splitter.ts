/**
 * 拆分正文中的内联思考标签。支持大小写、嵌套与跨分片标签，未闭合思考留在思考流。
 *
 * @param onReasoning 接收标签内正文，不包含标签本身。
 * @param onContent 接收标签外正文。
 * @returns 接收增量与冲刷剩余标签前缀的方法。
 */
export const createThinkSplitter = (
  onReasoning: (chunk: string) => void,
  onContent: (chunk: string) => void
): { push: (chunk: string) => void; finish: () => void } => {
  let depth = 0;
  let pending = '';

  const emit = (text: string): void => {
    if (text) (depth > 0 ? onReasoning : onContent)(text);
  };

  return {
    push(chunk) {
      const text = pending + chunk;
      pending = '';
      let offset = 0;
      while (offset < text.length) {
        const start = text.indexOf('<', offset);
        if (start === -1) {
          emit(text.slice(offset));
          break;
        }
        emit(text.slice(offset, start));

        const closing = depth > 0 && text[start + 1] === '/';
        const openTag = '<think>';
        const closeTag = '</think>';
        const tag = closing ? closeTag : openTag;
        const candidate = text.slice(start, start + tag.length).toLowerCase();
        if (candidate === tag) {
          depth += closing ? -1 : 1;
          offset = start + tag.length;
        } else if (tag.startsWith(candidate)) {
          pending = text.slice(start);
          break;
        } else {
          emit('<');
          offset = start + 1;
        }
      }
    },
    finish() {
      emit(pending);
      pending = '';
      depth = 0;
    },
  };
};
