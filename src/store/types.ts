import type { IndentSize } from '../lib/parse/indent';
import type { ParseResult } from '../lib/parse/parse';
import type { SampleId } from '../lib/parse/sample';
import type { ShortcutModifiers } from '../lib/shortcuts/shortcuts';
import type { TabScrollSnapshot } from '../lib/storage/tab-scroll';
import type { CodeFont } from '../lib/theme/code-font';
import type { TreeFoldStep } from '../lib/tree/tree-rows';
import type { TreeSearchPosition } from '../lib/tree/tree-search-position';
import type { TreeTheme } from '../lib/tree/tree-theme';

export type JsonTab = {
  id: string;
  title: string;
  hasCustomTitle: boolean;
  input: string;
  result: ParseResult | null;
  isDirty: boolean;
  isParsing: boolean;
  isExpandingTree: boolean;
  collapsed: Set<string>;
  touched: Set<string>;
};

export type JsonTabRestoreTarget = {
  index: number;
  previousTabId?: string;
  nextTabId?: string;
};

export type JsonTabsSlice = {
  tabs: JsonTab[];
  activeTabId: string;
  bootstrap: () => void;
  cancelPendingParses: () => void;
  setActiveTab: (id: string) => void;
  /** insertIndex 指定时插入到该下标(越界时收敛到首尾),未指定时插入到当前激活标签之后 */
  openTab: (input?: string, title?: string, insertIndex?: number) => void;
  renameTab: (id: string, title: string) => boolean;
  closeTab: (id: string) => void;
  closeTabs: (ids: string[]) => void;
  restoreTabs: (
    closed: { tab: JsonTab; target: JsonTabRestoreTarget }[],
    activeTabId: string,
  ) => void;
  editInput: (value: string) => void;
  parse: (isQuiet?: boolean) => void;
  /** 以下变换类 action 返回是否成功（用于触发图标反馈动画） */
  format: () => boolean;
  minify: () => boolean;
  escape: () => boolean;
  unescape: () => boolean;
  loadSample: (sampleId?: SampleId) => void;
  clear: () => void;
  restoreClearedTab: (tab: JsonTab) => void;
  toggleCollapse: (key: string) => void;
  applyTreeFoldStep: (step: TreeFoldStep) => void;
};

type PreferencesSlice = {
  shortcutModifiers: ShortcutModifiers;
  setShortcutModifiers: (value: ShortcutModifiers) => void;
  isFocusMode: boolean;
  toggleFocusMode: () => void;
  isDark: boolean;
  codeFont: CodeFont;
  isCodeBold: boolean;
  isCodeItalic: boolean;
  indentSize: IndentSize;
  treeTheme: TreeTheme;
  treeSearchPosition: TreeSearchPosition | null;
  toggleTheme: () => void;
  setCodeFont: (value: CodeFont) => void;
  setIsCodeBold: (value: boolean) => void;
  setIsCodeItalic: (value: boolean) => void;
  setIndentSize: (value: IndentSize) => void;
  setTreeTheme: (value: TreeTheme) => void;
  setTreeSearchPosition: (value: TreeSearchPosition | null) => void;
};

type TreeViewSlice = {
  shouldWrap: boolean;
  toggleWrap: () => void;
};

/** 重置前状态的完整快照,用于 Toast 撤销恢复 */
export type ResetSnapshot = {
  shortcutModifiers: ShortcutModifiers;
  isFocusMode: boolean;
  tabs: JsonTab[];
  activeTabId: string;
  isDark: boolean;
  codeFont: CodeFont;
  isCodeBold: boolean;
  isCodeItalic: boolean;
  indentSize: IndentSize;
  treeTheme: TreeTheme;
  shouldWrap: boolean;
  treeSearchPosition: TreeSearchPosition | null;
  scroll: TabScrollSnapshot;
  /** 分栏面板宽度的原始持久化值,撤销时还原;重置前不存在则为 null */
  splitLayout: string | null;
};

type AppResetSlice = {
  /** 重置代数:每次重置/撤销自增,作为工作区容器 key 驱动整棵子树重挂载 */
  resetEpoch: number;
  /** 清空全部数据恢复出厂默认:恢复示例和空白标签,偏好回到默认值,滚动/分栏记忆一并清除 */
  resetAll: () => Promise<boolean>;
  /** 撤销重置:恢复快照里的标签页、偏好、滚动与分栏布局 */
  restoreResetSnapshot: (snapshot: ResetSnapshot) => Promise<boolean>;
};

export type DeepBraceState = JsonTabsSlice & PreferencesSlice & TreeViewSlice & AppResetSlice;
