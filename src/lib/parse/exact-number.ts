// JSON 本身不能产生 Map；它可以跨 Worker 的结构化克隆保留数字身份。
type ExactNumber = Map<'number', string>;

export const isExactNumber = (value: unknown): value is ExactNumber =>
  value instanceof Map && value.size === 1 && typeof value.get('number') === 'string';

export const getNumberText = (value: unknown): string | undefined =>
  isExactNumber(value)
    ? value.get('number')
    : typeof value === 'number'
      ? String(value)
      : undefined;

export const isJsonContainer = (value: unknown): value is unknown[] | Record<string, unknown> =>
  value !== null && typeof value === 'object' && !isExactNumber(value);

const validJsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const normalizeNumber = (raw: string): string => {
  if (validJsonNumber.test(raw)) return raw;
  const negative = raw.startsWith('-');
  const unsigned = raw.replace(/^[+-]/, '');
  if (/^0[xX]/.test(unsigned)) return (negative ? '-' : '') + BigInt(unsigned).toString();
  return (negative ? '-' : '') + unsigned.replace(/^\./, '0.').replace(/\.(?=[eE]|$)/, '.0');
};

// 输入已由 JSON/JSON5 验证。跳过字符串、注释和完整标识符，避免误读里面的数字。
const json5Tokens =
  /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4})(?:[\p{ID_Continue}$\u200c\u200d]|\\u[\da-fA-F]{4})*|([+-]?(?:0[xX][\da-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?))/gu;
const strictTokens = /"(?:[^"\\]|\\[\s\S])*"|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

export function preserveNumberTokens(
  text: string,
  data: unknown,
  parse: (text: string) => unknown,
  isStrict: boolean,
): unknown {
  const tokens = isStrict ? strictTokens : json5Tokens;
  const replacements: RegExpMatchArray[] = [];
  for (const match of text.matchAll(tokens)) {
    const numeric = match[1];
    if (numeric !== undefined && numeric !== String(Number(numeric))) replacements.push(match);
  }
  if (!replacements.length) return data;

  // 选择与任何原有字符串均不冲突的前缀（包括转义拼出的字符串）。
  const base = '__deepbrace_number__:';
  let extraColons = 0;
  const pending = [data];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string' && value.startsWith(base)) {
      let end = base.length;
      while (value[end] === ':') end += 1;
      extraColons = Math.max(extraColons, end - base.length + 1);
    } else if (isJsonContainer(value)) {
      for (const child of Object.values(value)) pending.push(child);
    }
  }
  const marker = base + ':'.repeat(extraColons);

  let offset = 0;
  const parts: string[] = [];
  for (const [index, match] of replacements.entries()) {
    const from = match.index!;
    parts.push(text.slice(offset, from), JSON.stringify(marker + index));
    offset = from + match[0].length;
  }
  parts.push(text.slice(offset));
  const restore = (value: unknown): unknown => {
    if (typeof value !== 'string' || !value.startsWith(marker)) return value;
    const raw = replacements[Number(value.slice(marker.length))][0];
    return new Map([['number', normalizeNumber(raw)]]);
  };
  const result = restore(parse(parts.join('')));
  pending.push(result);
  while (pending.length) {
    const value = pending.pop();
    if (!isJsonContainer(value)) continue;
    for (const [key, child] of Object.entries(value)) {
      if (isJsonContainer(child)) pending.push(child);
      else if (typeof child === 'string' && child.startsWith(marker)) {
        Reflect.set(value, key, restore(child));
      }
    }
  }
  return result;
}

export function stringifyExact(data: unknown, indent = 0, isStrict = true): string {
  const gap = ' '.repeat(indent);
  const render = (value: unknown, depth: number): string => {
    const number = getNumberText(value);
    if (number !== undefined) {
      if (isStrict && !validJsonNumber.test(number)) {
        throw new Error('标准 JSON 不支持 NaN 或 Infinity，已保留原文。');
      }
      return number;
    }
    if (!isJsonContainer(value)) return JSON.stringify(value);
    const isArray = Array.isArray(value);
    const [open, close] = isArray ? ['[', ']'] : ['{', '}'];
    const entries = Object.entries(value);
    if (!entries.length) return open + close;
    const prefix = indent ? '\n' + gap.repeat(depth + 1) : '';
    const suffix = indent ? '\n' + gap.repeat(depth) : '';
    const members = entries.map(([key, child]) =>
      isArray
        ? render(child, depth + 1)
        : JSON.stringify(key) + (indent ? ': ' : ':') + render(child, depth + 1),
    );
    return open + prefix + members.join(',' + prefix) + suffix + close;
  };
  return render(data, 0);
}

// 严格 JSON 的格式化只改空白，不重排键、不合并重名键或改写字符串转义。
export function formatStrictJson(text: string, indent: number): string {
  const tokens = text.match(/"(?:[^"\\]|\\[\s\S])*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  if (!indent) return tokens.join('');
  const gap = ' '.repeat(indent);
  let depth = 0;
  return tokens
    .map((token, index) => {
      const previous = tokens[index - 1];
      const closing = token === '}' || token === ']';
      if (closing) depth -= 1;
      const empty = (previous === '{' && token === '}') || (previous === '[' && token === ']');
      const prefix =
        !empty && (closing || previous === '{' || previous === '[' || previous === ',')
          ? '\n' + gap.repeat(depth)
          : previous === ':'
            ? ' '
            : '';
      if (token === '{' || token === '[') depth += 1;
      return prefix + token;
    })
    .join('');
}
