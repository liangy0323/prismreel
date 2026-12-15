const MAX_LOOP_COUNT = 4;
const MAX_LOOP_BOUND = 64;
const MAX_NESTED_ITERATIONS = 256;

const findBalancedClose = (source: string, openIndex: number, openChar: string, closeChar: string): number => {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const parseStrictForHeader = (header: string): { varName: string; iterations: number } | null => {
  const parts = header.split(';');
  if (parts.length !== 3) return null;
  const [initRaw, condRaw, updateRaw] = parts;

  const initMatch = /^\s*(?:int\s+)?([A-Za-z_]\w*)\s*=\s*(\d{1,3})\s*$/.exec(initRaw ?? '');
  if (!initMatch) return null;
  const varName = initMatch[1]!;
  const start = Number(initMatch[2]);
  if (!Number.isInteger(start) || start < 0 || start > MAX_LOOP_BOUND) return null;

  const condMatch = /^\s*([A-Za-z_]\w*)\s*(<=|<)\s*(\d{1,3})\s*$/.exec(condRaw ?? '');
  if (!condMatch || condMatch[1] !== varName) return null;
  const op = condMatch[2]!;
  const limit = Number(condMatch[3]);
  if (!Number.isInteger(limit) || limit > MAX_LOOP_BOUND) return null;

  const update = (updateRaw ?? '').trim();
  const resolvePositiveStep = (): number => {
    if (update === `${varName}++` || update === `++${varName}`) return 1;
    const addAssign = new RegExp(`^${varName}\\s*\\+=\\s*(\\d{1,3})$`).exec(update);
    const addLeft = new RegExp(`^${varName}\\s*=\\s*${varName}\\s*\\+\\s*(\\d{1,3})$`).exec(update);
    const addRight = new RegExp(`^${varName}\\s*=\\s*(\\d{1,3})\\s*\\+\\s*${varName}$`).exec(update);
    const rawStep = addAssign?.[1] ?? addLeft?.[1] ?? addRight?.[1];
    return rawStep ? Number(rawStep) : 0;
  };
  const step = resolvePositiveStep();
  if (!Number.isInteger(step) || step < 1) return null;

  const span = op === '<=' ? limit - start + 1 : limit - start;
  const iterations = span > 0 ? Math.ceil(span / step) : 0;
  if (iterations > MAX_LOOP_BOUND) return null;
  return { varName, iterations };
};

const extractLoopBodyRange = (source: string, afterParenIndex: number): { start: number; end: number } | null => {
  let cursor = afterParenIndex;
  while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
  if (cursor >= source.length) return null;
  if (source[cursor] === '{') {
    const closeBrace = findBalancedClose(source, cursor, '{', '}');
    if (closeBrace < 0) return null;
    return { start: cursor + 1, end: closeBrace };
  }
  const nestedFor = /^for\s*\(/.exec(source.slice(cursor));
  if (nestedFor) {
    const innerOpenParen = cursor + nestedFor[0].length - 1;
    const innerCloseParen = findBalancedClose(source, innerOpenParen, '(', ')');
    if (innerCloseParen < 0) return null;
    const innerBody = extractLoopBodyRange(source, innerCloseParen + 1);
    if (!innerBody) return null;
    return { start: cursor, end: innerBody.end };
  }
  const semi = source.indexOf(';', cursor);
  if (semi < 0) return null;
  return { start: cursor, end: semi + 1 };
};

const mutatesLoopVariable = (body: string, varName: string): boolean => {
  const assignPattern = new RegExp(`(?:^|[^\\w.])${varName}\\s*(?:[+\\-*/%&|^]?=)(?!=)`);
  const incDecPattern = new RegExp(`(?:^|[^\\w.])(?:(?:\\+\\+|--)\\s*${varName}\\b|${varName}\\s*(?:\\+\\+|--))`);
  return assignPattern.test(body) || incDecPattern.test(body);
};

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

  const loops: Array<{ varName: string; iterations: number; bodyStart: number; bodyEnd: number }> = [];
  for (const match of source.matchAll(/\bfor\s*\(/g)) {
    const openParen = match.index + match[0].length - 1;
    const closeParen = findBalancedClose(source, openParen, '(', ')');
    if (closeParen < 0) return 'for 循环括号不匹配。';
    const parsed = parseStrictForHeader(source.slice(openParen + 1, closeParen));
    if (!parsed) {
      return 'for 需要固定非负整数起止（上限不超过 64）与正整数递增步进，整段最多四个循环。';
    }
    const bodyRange = extractLoopBodyRange(source, closeParen + 1);
    if (!bodyRange) return 'for 循环缺少合法循环体。';
    const body = source.slice(bodyRange.start, bodyRange.end);
    if (mutatesLoopVariable(body, parsed.varName)) {
      return `for 循环体内禁止修改循环变量 ${parsed.varName}。`;
    }
    loops.push({ ...parsed, bodyStart: bodyRange.start, bodyEnd: bodyRange.end });
  }

  if (loops.length > MAX_LOOP_COUNT) {
    return 'for 需要固定小于等于 64 的整数上限，整段最多四个循环。';
  }

  // 检查嵌套循环总迭代次数上限，防止 64x64 等多重嵌套卡死 GPU。
  for (let i = 0; i < loops.length; i += 1) {
    const current = loops[i]!;
    let nestedProduct = Math.max(1, current.iterations);
    for (let j = 0; j < loops.length; j += 1) {
      if (i === j) continue;
      const outer = loops[j]!;
      if (outer.bodyStart <= current.bodyStart && current.bodyEnd <= outer.bodyEnd) {
        nestedProduct *= Math.max(1, outer.iterations);
      }
    }
    if (nestedProduct > MAX_NESTED_ITERATIONS) {
      return `嵌套 for 循环总迭代次数超过上限 ${MAX_NESTED_ITERATIONS}。`;
    }
  }

  return undefined;
};
