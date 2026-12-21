import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

// Node 24 strips TypeScript types; these same extensionless imports are resolved by Vite.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const candidate = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { formatParsedInput, parseInput, collectFirstLevelContainerPaths } =
  await import('../src/lib/parse/parse.ts');
const { serializeForCopy } = await import('../src/lib/parse/indent.ts');
const { buildTreeRows } = await import('../src/lib/tree/tree-rows.ts');
const { buildTreeSearchIndex } = await import('../src/lib/tree/tree-search.ts');
const { getMinimapTokens } = await import('../src/lib/tree/tree-minimap-text.ts');
const { getNumberText } = await import('../src/lib/parse/exact-number.ts');

const parse = input => {
  const result = parseInput(input);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
};

const input = String.raw`{"messageId":9007199254740993, "text":"9007199254740993", "fraction":0.1234567890123456789, "over":1e400, "under":1e-400, "zero":-0, "escape":"\u0061", "duplicate":1, "duplicate":2}`;
const result = parse(input);
for (const key of ['messageId', 'fraction', 'over', 'under', 'zero']) {
  const raw = input.match(new RegExp('"' + key + '":([^,}]+)'))[1];
  const leaf = structuredClone(result.data)[key];
  assert.equal(getNumberText(leaf), raw);
  assert.equal(serializeForCopy(leaf, 2), raw);
  const search = buildTreeSearchIndex(result.data).find(entry => entry.keyText === key);
  assert.equal(search.valueText, raw);
}
const compact = formatParsedInput(input, result, 0);
assert.equal(compact, input.replaceAll(', ', ','));
assert.equal(formatParsedInput(formatParsedInput(input, result, 2), result, 0), compact);
assert.equal(result.stats.nodes, 9);
assert.equal(result.data.text, '9007199254740993');
assert.deepEqual([...collectFirstLevelContainerPaths(result.data)], []);
assert.match(serializeForCopy(result.data, 2), /"messageId": 9007199254740993/);
const rows = buildTreeRows(result.data, new Set());
const numericRow = rows.find(row => row.label === 'messageId');
assert.equal(
  getMinimapTokens(numericRow).find(token => token.kind === 'number').text,
  '9007199254740993',
);
assert.equal(rows.at(-1).lineNumber, 10);
assert.equal(parse('9007199254740993').stats.rootType, 'number');
assert.equal(serializeForCopy(parse('[9007199254740993]').data, 2), '[\n  9007199254740993\n]');
assert.equal(
  formatParsedInput('{"a":[],"b":[{},true]}', parse('{"a":[],"b":[{},true]}'), 2),
  '{\n  "a": [],\n  "b": [\n    {},\n    true\n  ]\n}',
);

const extended = String.raw`{a1_2: 0x20000000000001, __proto__: +.1234567890123456789, z: -0x0, e: 1.e-400, \u0062: +12, marker: '\x5f_deepbrace_number__:0', note:'9007199254740993', // 12e900
  end: 2,}`;
const extendedResult = parse(extended);
const normalized = formatParsedInput(extended, extendedResult, 0);
assert.equal(
  normalized,
  '{"a1_2":9007199254740993,"__proto__":0.1234567890123456789,"z":-0,"e":1.0e-400,"b":12,"marker":"__deepbrace_number__:0","note":"9007199254740993","end":2}',
);
assert.equal(Object.getPrototypeOf(extendedResult.data), Object.prototype);
assert.equal(
  serializeForCopy(parse('{a:NaN,b:-Infinity}').data, 2),
  '{\n  "a": NaN,\n  "b": -Infinity\n}',
);
assert.throws(() => formatParsedInput('{a:Infinity}', parse('{a:Infinity}'), 2), /Infinity/);
assert.equal(parseInput('{a:1, bad }').ok, false);
assert.equal(parse('plain text').isDegraded, true);
assert.equal(formatParsedInput('plain text', parse('plain text'), 2), '"plain text"');

const large = '{"padding":"' + 'x'.repeat(550000) + '","tail":9007199254740993}';
const cloned = structuredClone(parse(large));
assert.equal(serializeForCopy(cloned.data.tail, 2), '9007199254740993');
assert.equal(buildTreeSearchIndex(cloned.data).at(-1).valueText, '9007199254740993');
assert.equal(formatParsedInput(large, cloned, 0), large);

console.log('Number fidelity checks passed.');
