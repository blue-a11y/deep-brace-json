import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { shallow } from 'zustand/vanilla/shallow';
import { DEFAULT_INDENT_SIZE, INDENT_OPTIONS, type IndentSize } from '../lib/parse/indent';
import { parseInput } from '../lib/parse/parse';
import { SAMPLE } from '../lib/parse/sample';
import { DEFAULT_SHORTCUT_MODIFIERS, isShortcutModifiers } from '../lib/shortcuts/shortcuts';
import { restorePanelLayoutSnapshot } from '../lib/storage/panel-layout-storage';
import {
  getInitialIsDark,
  readColorMode,
  STORAGE_KEYS,
  writeColorMode,
} from '../lib/storage/storage';
import {
  captureActiveTabScrollPositions,
  replaceTabScrollPositions,
  syncScrollTabs,
} from '../lib/storage/tab-scroll';
import { createWorkspaceStorage } from '../lib/storage/workspace-storage';
import { DEFAULT_CODE_FONT, isCodeFont, type CodeFont } from '../lib/theme/code-font';
import { isTreeSearchPosition } from '../lib/tree/tree-search-position';
import { DEFAULT_TREE_THEME, TREE_THEME_OPTIONS, type TreeTheme } from '../lib/tree/tree-theme';
import { createTabSlice } from './tabs/tab-slice';
import {
  applyParseResult,
  createDefaultTabs,
  getActiveTab,
  INITIAL_TAB_ID,
  prepareTabForStorage,
  restoreJsonTab,
} from './tabs/tab-state';
import type { DeepBraceState } from './types';

type PersistedDeepBraceState = Pick<
  DeepBraceState,
  | 'tabs'
  | 'activeTabId'
  | 'isFocusMode'
  | 'codeFont'
  | 'isCodeBold'
  | 'isCodeItalic'
  | 'indentSize'
  | 'treeTheme'
  | 'shouldWrap'
  | 'treeSearchPosition'
  | 'shortcutModifiers'
>;

const appStateStorage = createWorkspaceStorage<PersistedDeepBraceState>((previous, next) => {
  const { tabs, ...preferences } = previous;
  const { tabs: nextTabs, ...nextPreferences } = next;
  if (
    !Array.isArray(tabs) ||
    tabs.length !== nextTabs.length ||
    !shallow(preferences, nextPreferences)
  )
    return false;
  return nextTabs.every((tab, index) => {
    const previousTab = tabs[index];
    if (!previousTab) return false;
    const { collapsed, touched, ...fields } = previousTab;
    const { collapsed: nextCollapsed, touched: nextTouched, ...nextFields } = tab;
    return (
      shallow(fields, nextFields) &&
      shallow(collapsed, nextCollapsed) &&
      shallow(touched, nextTouched)
    );
  });
});

export const applyTheme = (isDark: boolean) => {
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  return writeColorMode(isDark);
};

export const applyCodeFont = (codeFont: CodeFont) => {
  document.documentElement.dataset.codeFont = codeFont;
};

export const applyCodeStyle = (isCodeBold: boolean, isCodeItalic: boolean) => {
  document.documentElement.dataset.codeBold = String(isCodeBold);
  document.documentElement.dataset.codeItalic = String(isCodeItalic);
};

const isIndentSize = (value: unknown): value is IndentSize =>
  INDENT_OPTIONS.includes(value as IndentSize);

const isTreeTheme = (value: unknown): value is TreeTheme =>
  TREE_THEME_OPTIONS.some(option => option.value === value);

const DEFAULT_TREE_VIEW_STATE = { shouldWrap: false } as const;

const isPreviousDefaultShortcutModifiers = (value: unknown) =>
  isShortcutModifiers(value) &&
  value.ctrl === false &&
  value.alt === true &&
  value.meta === false &&
  value.shift === true;

const mergePersistedState = (persistedState: unknown, currentState: DeepBraceState) => {
  const colorMode = readColorMode();
  const persisted =
    persistedState && typeof persistedState === 'object'
      ? (persistedState as Partial<PersistedDeepBraceState>)
      : {};
  const tabs =
    Array.isArray(persisted.tabs) && persisted.tabs.length > 0
      ? persisted.tabs.map(restoreJsonTab)
      : createDefaultTabs(SAMPLE);
  const activeTabId =
    typeof persisted.activeTabId === 'string' && tabs.some(tab => tab.id === persisted.activeTabId)
      ? persisted.activeTabId
      : tabs[0].id;

  return {
    ...currentState,
    shortcutModifiers: isShortcutModifiers(persisted.shortcutModifiers)
      ? persisted.shortcutModifiers
      : DEFAULT_SHORTCUT_MODIFIERS,
    tabs,
    activeTabId,
    isFocusMode: persisted.isFocusMode !== false,
    isDark: colorMode === null ? currentState.isDark : colorMode === 'dark',
    codeFont: isCodeFont(persisted.codeFont) ? persisted.codeFont : currentState.codeFont,
    isCodeBold: typeof persisted.isCodeBold === 'boolean' ? persisted.isCodeBold : false,
    isCodeItalic: typeof persisted.isCodeItalic === 'boolean' ? persisted.isCodeItalic : false,
    indentSize: isIndentSize(persisted.indentSize) ? persisted.indentSize : currentState.indentSize,
    treeTheme: isTreeTheme(persisted.treeTheme) ? persisted.treeTheme : currentState.treeTheme,
    shouldWrap:
      typeof persisted.shouldWrap === 'boolean' ? persisted.shouldWrap : currentState.shouldWrap,
    treeSearchPosition: isTreeSearchPosition(persisted.treeSearchPosition)
      ? persisted.treeSearchPosition
      : null,
  };
};

const partializeState = (state: DeepBraceState): PersistedDeepBraceState => ({
  shortcutModifiers: state.shortcutModifiers,
  tabs: state.tabs.map(prepareTabForStorage),
  activeTabId: state.activeTabId,
  isFocusMode: state.isFocusMode,
  codeFont: state.codeFont,
  isCodeBold: state.isCodeBold,
  isCodeItalic: state.isCodeItalic,
  indentSize: state.indentSize,
  treeTheme: state.treeTheme,
  shouldWrap: state.shouldWrap,
  treeSearchPosition: state.treeSearchPosition,
});

export const useStore = create<DeepBraceState>()(
  persist(
    (set, get, store) => ({
      ...createTabSlice(set, get, store),
      shortcutModifiers: DEFAULT_SHORTCUT_MODIFIERS,
      setShortcutModifiers: shortcutModifiers => {
        if (isShortcutModifiers(shortcutModifiers)) set({ shortcutModifiers });
      },
      isDark: getInitialIsDark(),
      isFocusMode: true,
      toggleFocusMode: () => set(state => ({ isFocusMode: !state.isFocusMode })),
      codeFont: DEFAULT_CODE_FONT,
      isCodeBold: false,
      isCodeItalic: false,
      indentSize: DEFAULT_INDENT_SIZE,
      treeTheme: DEFAULT_TREE_THEME,
      shouldWrap: DEFAULT_TREE_VIEW_STATE.shouldWrap,
      treeSearchPosition: null,
      toggleTheme: () => {
        const isDark = !get().isDark;
        set({ isDark });
        applyTheme(isDark);
      },
      setCodeFont: codeFont => {
        set({ codeFont });
        applyCodeFont(codeFont);
      },
      setIsCodeBold: isCodeBold => {
        set({ isCodeBold });
        applyCodeStyle(isCodeBold, get().isCodeItalic);
      },
      setIsCodeItalic: isCodeItalic => {
        set({ isCodeItalic });
        applyCodeStyle(get().isCodeBold, isCodeItalic);
      },
      setIndentSize: indentSize => {
        set({ indentSize });
      },
      setTreeTheme: treeTheme => {
        set({ treeTheme });
      },
      toggleWrap: () => {
        set(state => ({ shouldWrap: !state.shouldWrap }));
      },
      setTreeSearchPosition: treeSearchPosition => {
        set({ treeSearchPosition });
      },

      resetEpoch: 0,

      resetAll: async () => {
        get().cancelPendingParses();
        captureActiveTabScrollPositions();
        replaceTabScrollPositions();
        const didSaveLayout = restorePanelLayoutSnapshot(null);
        const didSaveTheme = applyTheme(false);
        applyCodeFont(DEFAULT_CODE_FONT);
        applyCodeStyle(false, false);
        const tabs = createDefaultTabs(SAMPLE).map(tab =>
          tab.input.trim() ? applyParseResult(tab, parseInput(tab.input)) : tab,
        );
        set(state => ({
          tabs,
          activeTabId: INITIAL_TAB_ID,
          shortcutModifiers: DEFAULT_SHORTCUT_MODIFIERS,
          isDark: false,
          isFocusMode: true,
          codeFont: DEFAULT_CODE_FONT,
          isCodeBold: false,
          isCodeItalic: false,
          indentSize: DEFAULT_INDENT_SIZE,
          treeTheme: DEFAULT_TREE_THEME,
          shouldWrap: DEFAULT_TREE_VIEW_STATE.shouldWrap,
          treeSearchPosition: null,
          resetEpoch: state.resetEpoch + 1,
        }));
        return (await appStateStorage.flush()) && didSaveLayout && didSaveTheme;
      },

      restoreResetSnapshot: async snapshot => {
        get().cancelPendingParses();
        captureActiveTabScrollPositions();
        replaceTabScrollPositions(snapshot.scroll);
        const didSaveLayout = restorePanelLayoutSnapshot(snapshot.splitLayout);
        const didSaveTheme = applyTheme(snapshot.isDark);
        applyCodeFont(snapshot.codeFont);
        applyCodeStyle(snapshot.isCodeBold, snapshot.isCodeItalic);
        set(state => ({
          tabs: snapshot.tabs,
          shortcutModifiers: snapshot.shortcutModifiers,
          activeTabId: snapshot.activeTabId,
          isDark: snapshot.isDark,
          isFocusMode: snapshot.isFocusMode,
          codeFont: snapshot.codeFont,
          isCodeBold: snapshot.isCodeBold,
          isCodeItalic: snapshot.isCodeItalic,
          indentSize: snapshot.indentSize,
          treeTheme: snapshot.treeTheme,
          shouldWrap: snapshot.shouldWrap,
          treeSearchPosition: snapshot.treeSearchPosition,
          resetEpoch: state.resetEpoch + 1,
        }));
        if (snapshot.tabs.some(tab => tab.isDirty || tab.isParsing)) get().bootstrap();
        return (await appStateStorage.flush()) && didSaveLayout && didSaveTheme;
      },
    }),
    {
      name: STORAGE_KEYS.appState,
      storage: appStateStorage,
      skipHydration: true,
      version: 3,
      migrate: (persistedState): PersistedDeepBraceState => {
        // 迁移旧明暗值，并将原内置 Alt+Shift 默认值更新为当前默认组合；用户自定义组合保持不变。
        const persisted =
          persistedState && typeof persistedState === 'object'
            ? (persistedState as Partial<PersistedDeepBraceState> & { isDark?: unknown })
            : {};
        const migratedState = isPreviousDefaultShortcutModifiers(persisted.shortcutModifiers)
          ? { ...persisted, shortcutModifiers: DEFAULT_SHORTCUT_MODIFIERS }
          : persisted;
        if (readColorMode() === null && typeof persisted.isDark === 'boolean') {
          writeColorMode(persisted.isDark);
        }
        return partializeState(mergePersistedState(migratedState, useStore.getInitialState()));
      },
      merge: mergePersistedState,
      partialize: partializeState,
    },
  ),
);

// persist 在 set 的同步订阅结束后序列化，确保旧滚动锚点和新正文不会分别落盘。
useStore.subscribe((state, previous) => {
  if (state.tabs !== previous.tabs) {
    syncScrollTabs(state.tabs, useStore.persist.hasHydrated() ? previous.tabs : []);
  }
});

export const selectActiveTab = (state: DeepBraceState) => getActiveTab(state);

export type { JsonTab } from './types';
