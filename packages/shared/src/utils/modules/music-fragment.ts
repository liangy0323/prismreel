/**
 * 限制模型编写的片段着色器规模和可用输入。渲染进程仍需实际编译和试绘。
 */
export const validateMusicFragment = (code: string): string | undefined => {
  if (code.length > 24_000) return '着色器超过 24,000 字符。';
  const source = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if (
    !/^\s*#version\s+300\s+es\b/.test(source) ||
    !/\bout\s+vec4\s+outColor\s*;/.test(source) ||
    !/\bvoid\s+main\s*\(/.test(source)
  ) {
    return '需要 #version 300 es、out vec4 outColor 和 void main()。';
  }
  if (/#\s*(?:extension|include|define)\b|\b(?:while|do|sampler\w*)\b/.test(source)) {
    return '自定义片段不能包含扩展、宏、外部采样器或不定长循环。';
  }
  const loops = [...source.matchAll(/\bfor\s*\(([^)]*)\)/g)];
  if (
    loops.length > 4 ||
    loops.some(([, loop]) => {
      const bound = /;\s*\w+\s*<\s*(\d{1,3})\s*;/.exec(loop ?? '');
      return !bound || Number(bound[1]) > 64;
    })
  )
    return 'for 需要固定小于等于 64 的整数上限，整段最多四个循环。';
  return undefined;
};
