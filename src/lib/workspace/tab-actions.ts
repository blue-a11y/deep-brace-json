import { flushSync } from 'react-dom';
import type { JsonTab, JsonTabRestoreTarget } from '../../store/types';
import { selectActiveTab, useStore } from '../../store/use-store';
import {
  captureActiveTabScrollPositions,
  captureTabScrollSnapshot,
  restoreTabScrollSnapshot,
} from '../storage/tab-scroll';
import { toast } from './toast';
import { dispatchWorkspaceCommand } from './workspace-commands';

export const getTabDisplayTitle = (tab: JsonTab, index: number) =>
  tab.hasCustomTitle ? tab.title : `JSON ${index + 1}`;

const showTabUndo = (message: string, undo: () => void, onClose?: () => void) => {
  const key = toast(message, {
    shouldAnimate: false,
    onClose,
    actionProps: {
      children: '撤销',
      className: 'tab-close-toast-action h-7 rounded-lg px-3 text-xs',
      onClick: () => {
        undo();
        toast.close(key);
      },
      size: 'sm',
      variant: 'tertiary',
    },
  });
  return key;
};

export const clearTabWithUndo = () => {
  const { clear, resetEpoch } = useStore.getState();
  const tab = selectActiveTab(useStore.getState());
  if (!tab.input) {
    if (tab.isParsing || tab.isDirty) clear();
    return;
  }
  const scroll = captureTabScrollSnapshot(new Set([tab.id]));
  clear();
  const cleared = selectActiveTab(useStore.getState());
  // 仅对本次清空产生的空白标签有效。再次编辑、关闭或重置后立即移除旧提示。
  const isCurrent = () => {
    const current = useStore.getState();
    return current.resetEpoch === resetEpoch && current.tabs.includes(cleared);
  };
  const unsubscribe = useStore.subscribe(() => {
    if (isCurrent()) return;
    unsubscribe();
    toast.close(key);
  });
  const key = showTabUndo(
    '已清空',
    () => {
      if (!isCurrent()) return;
      unsubscribe();
      restoreTabScrollSnapshot(scroll);
      useStore.getState().restoreClearedTab(tab);
    },
    unsubscribe,
  );
};

export type TabCloseMenuAction = 'close' | 'close-left' | 'close-right' | 'close-others';

// 新建时保留提示，但不让页面级 View Transition 截图覆盖标签栏的滑动动画。
export const openNewTab = () => {
  useStore.getState().openTab();
  toast.info('已新建标签', { shouldAnimate: false });
};

export type TabInsertDirection = 'left' | 'right';

/** 在指定标签的左侧或右侧插入新标签并激活它 */
export const openTabRelative = (tabId: string, direction: TabInsertDirection) => {
  const index = useStore.getState().tabs.findIndex(tab => tab.id === tabId);
  if (index < 0) return false;
  useStore.getState().openTab('', undefined, direction === 'left' ? index : index + 1);
  toast.info('已新建标签', { shouldAnimate: false });
  return true;
};

const getRestoreTarget = (tabIds: string[], index: number): JsonTabRestoreTarget => ({
  index,
  previousTabId: tabIds[index - 1],
  nextTabId: tabIds[index + 1],
});

const closeTabsWithUndo = (tabIds: string[], successMessage: string) => {
  const { tabs, activeTabId, closeTabs, resetEpoch } = useStore.getState();
  const idsToClose = new Set(tabIds);
  const originalTabIds = tabs.map(tab => tab.id);
  const closedTabs = tabs.flatMap((tab, index) =>
    idsToClose.has(tab.id) ? [{ tab, target: getRestoreTarget(originalTabIds, index) }] : [],
  );
  if (closedTabs.length === 0 || closedTabs.length >= tabs.length) return false;

  if (idsToClose.has(activeTabId)) captureActiveTabScrollPositions();
  const scroll = captureTabScrollSnapshot(idsToClose);
  flushSync(() => closeTabs(closedTabs.map(({ tab }) => tab.id)));
  showTabUndo(successMessage, () => {
    if (useStore.getState().resetEpoch !== resetEpoch) return;
    flushSync(() => {
      restoreTabScrollSnapshot(scroll);
      useStore.getState().restoreTabs(closedTabs, activeTabId);
    });
    dispatchWorkspaceCommand('focusActiveTab');
  });
  return true;
};

export const closeTabWithUndo = (tabId: string) => {
  const tabs = useStore.getState().tabs;
  const index = tabs.findIndex(tab => tab.id === tabId);
  if (index < 0) return false;
  return closeTabsWithUndo([tabId], `已关闭 ${getTabDisplayTitle(tabs[index], index)}`);
};

export const handleTabCloseMenuAction = (tabId: string, action: TabCloseMenuAction) => {
  if (action === 'close') return closeTabWithUndo(tabId);

  const tabs = useStore.getState().tabs;
  const targetIndex = tabs.findIndex(tab => tab.id === tabId);
  if (targetIndex < 0) return false;
  const tabIds = tabs.map(tab => tab.id);
  const idsToClose =
    action === 'close-left'
      ? tabIds.slice(0, targetIndex)
      : action === 'close-right'
        ? tabIds.slice(targetIndex + 1)
        : tabIds.filter(id => id !== tabId);
  const successMessage =
    action === 'close-left'
      ? `已关闭左侧 ${idsToClose.length} 个标签`
      : action === 'close-right'
        ? `已关闭右侧 ${idsToClose.length} 个标签`
        : `已关闭其它 ${idsToClose.length} 个标签`;
  return closeTabsWithUndo(idsToClose, successMessage);
};
