import type { StateCreator } from 'zustand';
import { startBackgroundParse, type ParseTask } from '../../lib/parse/background-parse';
import { LARGE_INPUT_LENGTH, shouldVirtualizeTree } from '../../lib/parse/large-document';
import {
  escapeText,
  formatParsedInput,
  parseInput,
  unescapeText,
  type ParseResult,
} from '../../lib/parse/parse';
import { isSampleId, SAMPLE, SAMPLE_OPTIONS } from '../../lib/parse/sample';
import { captureActiveTabScrollPositions } from '../../lib/storage/tab-scroll';
import { toast } from '../../lib/workspace/toast';
import type { DeepBraceState, JsonTab, JsonTabsSlice } from '../types';
import {
  applyParseResult,
  createDefaultTabs,
  createInitialTab,
  createJsonTab,
  createTabId,
  getActiveTab,
  getNextTabTitle,
  INITIAL_TAB_ID,
  updateJsonTab,
} from './tab-state';

const AUTO_PARSE_DELAY = 300;

const markTouched = (tab: JsonTab, keys: Iterable<string>) => {
  // 虚拟行没有折叠动画，批量折叠时无需再复制一份路径。
  if (shouldVirtualizeTree(tab.input, tab.result)) return tab.touched;
  const touched = new Set(tab.touched);
  for (const key of keys) touched.add(key);
  return touched;
};

const notifyResult = (result: ParseResult) => {
  if (result.ok && result.isDegraded) {
    toast.info(`已按纯文本字符串处理 · ${(result.data as string).length} 字符`);
  } else if (result.ok) {
    toast.success(`已解析 · ${result.stats.nodes} 节点 · 深度 ${result.stats.maxDepth}`);
  } else {
    toast.danger(`解析失败${result.line ? ` · ${result.line}:${result.column}` : ''}`, {
      description: result.message,
    });
  }
};

export const createTabSlice: StateCreator<DeepBraceState, [], [], JsonTabsSlice> = (set, get) => {
  const autoParseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const parseTasks = new Map<string, ParseTask>();
  const cancelAutoParse = (id: string) => {
    clearTimeout(autoParseTimers.get(id));
    autoParseTimers.delete(id);
    parseTasks.get(id)?.cancel();
    parseTasks.delete(id);
  };

  const patchTab = (id: string, updater: Parameters<typeof updateJsonTab>[2]) =>
    set(state => ({ tabs: updateJsonTab(state.tabs, id, updater) }));

  const parseTab = (id: string, isQuiet = false, shouldPreserveView = false) => {
    cancelAutoParse(id);
    const tab = get().tabs.find(item => item.id === id);
    if (!tab) return;
    const apply = (result: ParseResult) => {
      patchTab(id, current => {
        const parsed = applyParseResult(current, result);
        return shouldPreserveView && result.ok
          ? {
              ...parsed,
              collapsed: tab.collapsed,
              touched: tab.touched,
              isExpandingTree: tab.isExpandingTree,
            }
          : parsed;
      });
      if (!isQuiet) notifyResult(result);
    };
    if (tab.input.length < LARGE_INPUT_LENGTH) {
      apply(parseInput(tab.input));
      return;
    }
    const epoch = get().resetEpoch;
    patchTab(id, current => ({ ...current, isParsing: true }));
    const task = startBackgroundParse(tab.input, result => {
      if (parseTasks.get(id) !== task) return;
      parseTasks.delete(id);
      const current = get().tabs.find(item => item.id === id);
      if (!current || current.input !== tab.input || get().resetEpoch !== epoch) return;
      apply(result);
    });
    parseTasks.set(id, task);
  };

  const resumeTabParse = (tab: JsonTab) => {
    if (!tab.isDirty && !tab.isParsing) return;
    autoParseTimers.set(
      tab.id,
      setTimeout(() => parseTab(tab.id, true, !tab.isDirty), AUTO_PARSE_DELAY),
    );
  };

  const rewrite = (indent: number, successMessage: string) => {
    const tab = getActiveTab(get());
    cancelAutoParse(tab.id);
    const result = parseInput(tab.input);
    if (!result.ok) {
      patchTab(tab.id, current => applyParseResult(current, result));
      notifyResult(result);
      return false;
    }
    let input: string;
    try {
      input = formatParsedInput(tab.input, result, indent);
    } catch (error) {
      patchTab(tab.id, current => applyParseResult(current, result));
      toast.danger('无法无损转换', {
        description: error instanceof Error ? error.message : '已保留原文。',
      });
      return false;
    }
    patchTab(tab.id, current => applyParseResult({ ...current, input }, result));
    toast.success(successMessage);
    return true;
  };

  /** 直接把编辑器内容替换为给定文本并立即解析 */
  const rewriteInput = (nextInput: string, successMessage: string) => {
    const tab = getActiveTab(get());
    cancelAutoParse(tab.id);
    const result = parseInput(nextInput);
    patchTab(tab.id, current => applyParseResult({ ...current, input: nextInput }, result));
    toast.success(successMessage);
  };

  const closeTabs = (ids: string[]) => {
    const idsToClose = new Set(ids);
    const currentState = get();
    const existingTabs = currentState.tabs.filter(tab => idsToClose.has(tab.id));
    if (existingTabs.length === 0) return;
    if (idsToClose.has(currentState.activeTabId)) captureActiveTabScrollPositions();
    for (const tab of existingTabs) cancelAutoParse(tab.id);

    set(state => {
      const tabs = state.tabs.filter(tab => !idsToClose.has(tab.id));
      if (tabs.length === 0) {
        const tab = createInitialTab('');
        return { tabs: [tab], activeTabId: tab.id };
      }
      if (!idsToClose.has(state.activeTabId)) return { tabs };

      const activeIndex = state.tabs.findIndex(tab => tab.id === state.activeTabId);
      const nextActiveTab =
        state.tabs.slice(activeIndex + 1).find(tab => !idsToClose.has(tab.id)) ??
        state.tabs
          .slice(0, activeIndex)
          .toReversed()
          .find(tab => !idsToClose.has(tab.id));
      return { tabs, activeTabId: nextActiveTab?.id ?? tabs[0].id };
    });
  };

  return {
    tabs: createDefaultTabs(SAMPLE),
    activeTabId: INITIAL_TAB_ID,

    cancelPendingParses: () => {
      for (const id of new Set([...autoParseTimers.keys(), ...parseTasks.keys()]))
        cancelAutoParse(id);
    },

    bootstrap: () => {
      for (const tab of get().tabs) {
        if (tab.input.trim()) parseTab(tab.id, true, !tab.isDirty);
      }
    },

    setActiveTab: activeTabId => {
      if (activeTabId !== get().activeTabId && get().tabs.some(tab => tab.id === activeTabId)) {
        captureActiveTabScrollPositions();
        set({ activeTabId });
      }
    },

    openTab: (input = '', title, insertIndex) => {
      captureActiveTabScrollPositions();
      const id = createTabId();
      set(state => {
        const customTitle = title?.trim();
        const nextTitle = customTitle || getNextTabTitle(state.tabs);
        const baseTab = createJsonTab(input, nextTitle, id, Boolean(customTitle));
        const tab =
          input.trim() && input.length < LARGE_INPUT_LENGTH
            ? applyParseResult(baseTab, parseInput(input))
            : baseTab;
        const insertAt =
          typeof insertIndex === 'number'
            ? Math.min(Math.max(insertIndex, 0), state.tabs.length)
            : (() => {
                const activeIndex = state.tabs.findIndex(item => item.id === state.activeTabId);
                return activeIndex < 0 ? state.tabs.length : activeIndex + 1;
              })();
        const tabs = [...state.tabs.slice(0, insertAt), tab, ...state.tabs.slice(insertAt)];
        return { tabs, activeTabId: id };
      });
      if (input.length >= LARGE_INPUT_LENGTH) parseTab(id, true);
    },

    renameTab: (id, title) => {
      const nextTitle = title.trim();
      if (!nextTitle || !get().tabs.some(tab => tab.id === id)) return false;
      patchTab(id, tab =>
        tab.title === nextTitle && tab.hasCustomTitle
          ? tab
          : { ...tab, title: nextTitle, hasCustomTitle: true },
      );
      return true;
    },

    closeTab: id => closeTabs([id]),
    closeTabs,

    restoreTabs: (closed, activeTabId) => {
      const current = get();
      const tabs = [...current.tabs];
      for (const { tab, target } of closed) {
        if (tabs.some(item => item.id === tab.id)) continue;
        const nextIndex = tabs.findIndex(item => item.id === target.nextTabId);
        const previousIndex = tabs.findIndex(item => item.id === target.previousTabId);
        const insertAt =
          nextIndex >= 0 ? nextIndex : previousIndex >= 0 ? previousIndex + 1 : target.index;
        tabs.splice(insertAt, 0, tab);
        resumeTabParse(tab);
      }
      const nextActiveId = tabs.some(tab => tab.id === activeTabId)
        ? activeTabId
        : current.activeTabId;
      if (nextActiveId !== current.activeTabId) captureActiveTabScrollPositions();
      // 整批只发布一次状态，避免刷新时读到部分恢复的标签。
      set({ tabs, activeTabId: nextActiveId });
    },

    editInput: input => {
      const id = get().activeTabId;
      cancelAutoParse(id);
      patchTab(id, tab => ({ ...tab, input, isDirty: true, isParsing: false }));
      autoParseTimers.set(
        id,
        setTimeout(() => parseTab(id, true), AUTO_PARSE_DELAY),
      );
    },

    parse: (isQuiet = false) => parseTab(get().activeTabId, isQuiet),
    format: () => rewrite(2, '已格式化 · JSON5 → 标准 JSON'),
    minify: () => rewrite(0, '已压缩为单行'),

    escape: () => {
      rewriteInput(escapeText(getActiveTab(get()).input), '已转义 · 包成字符串字面量');
      return true;
    },
    unescape: () => {
      const nextInput = unescapeText(getActiveTab(get()).input);
      if (nextInput == null) {
        toast.warning('没有可反转义的内容', {
          description: '需要 JSON 字符串字面量，或保留转义的裸容器文本',
        });
        return false;
      }
      rewriteInput(nextInput, '已反转义 · 剥开一层');
      return true;
    },

    loadSample: (sampleId = 'default') => {
      if (!isSampleId(sampleId)) return;
      const id = get().activeTabId;
      cancelAutoParse(id);
      if (sampleId === 'default') {
        patchTab(id, tab => applyParseResult({ ...tab, input: SAMPLE }, parseInput(SAMPLE)));
        toast.info('已载入示例');
        return;
      }
      const originalInput = getActiveTab(get()).input;
      const epoch = get().resetEpoch;
      patchTab(id, tab => ({ ...tab, isParsing: true }));
      const task = startBackgroundParse({ sample: sampleId }, (result, sampleInput) => {
        if (parseTasks.get(id) !== task) return;
        parseTasks.delete(id);
        const current = get().tabs.find(tab => tab.id === id);
        if (!current || current.input !== originalInput || get().resetEpoch !== epoch) return;
        if (!result.ok || sampleInput === undefined) {
          patchTab(id, tab => ({ ...tab, isParsing: false }));
          toast.danger(result.ok ? '示例生成失败，请重试' : result.message);
          return;
        }
        patchTab(id, tab => applyParseResult({ ...tab, input: sampleInput }, result));
        toast.info(`已载入${SAMPLE_OPTIONS.find(option => option.id === sampleId)!.label}`);
      });
      parseTasks.set(id, task);
    },

    clear: () => {
      const id = get().activeTabId;
      cancelAutoParse(id);
      patchTab(id, tab => ({
        ...tab,
        input: '',
        result: null,
        isDirty: false,
        isParsing: false,
        isExpandingTree: false,
        collapsed: new Set<string>(),
        touched: new Set<string>(),
      }));
    },

    restoreClearedTab: tab => {
      if (get().activeTabId !== tab.id) captureActiveTabScrollPositions();
      set(state => ({
        tabs: updateJsonTab(state.tabs, tab.id, () => tab),
        activeTabId: tab.id,
      }));
      resumeTabParse(tab);
    },

    toggleCollapse: key => {
      if (key === '[]') return;
      const id = get().activeTabId;
      patchTab(id, tab => {
        const collapsed = new Set(tab.collapsed);
        if (collapsed.has(key)) collapsed.delete(key);
        else collapsed.add(key);
        return {
          ...tab,
          collapsed,
          isExpandingTree: tab.isExpandingTree && collapsed.size > 0,
          touched: markTouched(tab, [key]),
        };
      });
    },

    applyTreeFoldStep: ({ isExpanding, keys }) => {
      if (!keys.length) return;
      patchTab(get().activeTabId, tab => {
        const collapsed = new Set(tab.collapsed);
        for (const key of keys) {
          if (isExpanding) collapsed.delete(key);
          else collapsed.add(key);
        }
        return {
          ...tab,
          collapsed,
          isExpandingTree: isExpanding && collapsed.size > 0,
          touched: markTouched(tab, keys),
        };
      });
    },
  };
};
