import { isJsonContainer } from '../parse/exact-number';
import { TREE_PREVIEW_DEPTH } from '../parse/large-document';
import { pathKey, type NodePath } from '../parse/parse';
import { getTreeLineCount } from './tree-metrics';

const entryCache = new WeakMap<object, [string | number, unknown][]>();
export const getTreeEntries = (value: unknown): [string | number, unknown][] => {
  if (!isJsonContainer(value)) return [];
  const cached = entryCache.get(value);
  if (cached) return cached;
  const entries: [string | number, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [index, item])
    : Object.entries(value);
  entryCache.set(value, entries);
  return entries;
};

export type TreeRow = {
  key: string;
  path: NodePath;
  value: unknown;
  label: string | null;
  arrayIndex?: number;
  depth: number;
  lineNumber: number;
  isClosing: boolean;
  hasTrailingComma: boolean;
};

// 只生成直接子行和结束括号。行号按完整子树递增，与当前折叠状态无关。
const buildChildRows = (row: TreeRow): TreeRow[] => {
  const entries = getTreeEntries(row.value);
  if (!entries.length) return [];
  const isArray = Array.isArray(row.value);
  const children: TreeRow[] = [];
  let lineNumber = row.lineNumber + 1;
  for (let index = 0; index < entries.length; index++) {
    const [key, value] = entries[index];
    const path = [...row.path, key];
    children.push({
      key: pathKey(path),
      path,
      value,
      label: isArray ? null : String(key),
      arrayIndex: isArray ? index : undefined,
      depth: row.depth + 1,
      lineNumber,
      isClosing: false,
      hasTrailingComma: index < entries.length - 1,
    });
    lineNumber += getTreeLineCount(value);
  }
  children.push({ ...row, key: row.key + ':close', lineNumber, isClosing: true });
  return children;
};

/** 每份不可变解析结果独享大纲。仅在容器首次展开时生成子行，重复折叠复用路径和行对象。 */
export const createTreeRowBuilder = (data: unknown) => {
  const root: TreeRow = {
    key: pathKey([]),
    path: [],
    value: data,
    label: null,
    depth: 0,
    lineNumber: 1,
    isClosing: false,
    hasTrailingComma: false,
  };
  const childrenByRow = new WeakMap<TreeRow, TreeRow[]>();
  let defaultRows: TreeRow[] | undefined;
  return (collapsed: Set<string>, forcedOpenPaths: Set<string>): TreeRow[] => {
    const isDefault = collapsed.size === 0 && forcedOpenPaths.size === 0;
    if (isDefault && defaultRows) return defaultRows;
    const rows: TreeRow[] = [];
    const stack = [root];
    while (stack.length) {
      const row = stack.pop()!;
      rows.push(row);
      if (row.isClosing || !isJsonContainer(row.value)) continue;
      if (
        row.depth > 0 &&
        (row.depth >= TREE_PREVIEW_DEPTH || collapsed.has(row.key)) &&
        !forcedOpenPaths.has(row.key)
      )
        continue;
      let children = childrenByRow.get(row);
      if (!children) {
        children = buildChildRows(row);
        childrenByRow.set(row, children);
      }
      for (let index = children.length - 1; index >= 0; index--) stack.push(children[index]);
    }
    if (isDefault) defaultRows = rows;
    return rows;
  };
};

export const buildTreeRows = (
  data: unknown,
  collapsed: Set<string>,
  forcedOpenPaths: Set<string> = new Set(),
): TreeRow[] => createTreeRowBuilder(data)(collapsed, forcedOpenPaths);

export type TreeFoldStep = {
  isExpanding: boolean;
  keys: string[];
};

/** 复用可见大纲。收起最深的展开层，触底后从最浅的折叠层向下展开。 */
export const getTreeFoldStep = (
  rows: TreeRow[],
  collapsed: Set<string>,
  isExpanding: boolean,
): TreeFoldStep => {
  const openKeys: string[] = [];
  const closedKeys: string[] = [];
  let deepestOpen = 0;
  let shallowestClosed = Infinity;
  let hiddenBelow = Infinity;

  for (const row of rows) {
    const { depth, key } = row;
    // 搜索临时展开的子树不参与层级计算。
    if (depth > hiddenBelow) continue;
    hiddenBelow = Infinity;
    if (
      depth === 0 ||
      depth >= TREE_PREVIEW_DEPTH ||
      row.isClosing ||
      !isJsonContainer(row.value) ||
      getTreeLineCount(row.value) === 1
    )
      continue;
    if (collapsed.has(key)) {
      hiddenBelow = depth;
      if (depth < shallowestClosed) {
        shallowestClosed = depth;
        closedKeys.length = 0;
      }
      if (depth === shallowestClosed) closedKeys.push(key);
    } else {
      if (depth > deepestOpen) {
        deepestOpen = depth;
        openKeys.length = 0;
      }
      if (depth === deepestOpen) openKeys.push(key);
    }
  }
  return closedKeys.length && (isExpanding || !openKeys.length)
    ? { isExpanding: true, keys: closedKeys }
    : { isExpanding: false, keys: openKeys };
};

/** 锚点节点已折叠时，回退到之前最近的可见行（通常是它的父节点）。 */
export const findTreeRowIndex = (rows: TreeRow[], lineNumber: number): number => {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (rows[middle].lineNumber <= lineNumber) low = middle;
    else high = middle - 1;
  }
  return low;
};
