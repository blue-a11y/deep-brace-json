import type { ResetSnapshot } from '../../store/types';
import { useStore } from '../../store/use-store';
import { capturePanelLayoutSnapshot } from '../storage/panel-layout-storage';
import { captureActiveTabScrollPositions, captureTabScrollSnapshot } from '../storage/tab-scroll';
import { toast } from './toast';

const RESET_TOAST_TIMEOUT = 8000;

/** 重置全部数据并弹出可撤销的 Toast;撤销窗口内可完整恢复重置前的
   标签页、偏好、滚动位置与分栏布局(根容器 key 变化驱动整树重挂载) */
export const resetAllWithUndo = async () => {
  const {
    tabs,
    activeTabId,
    isFocusMode,
    isDark,
    codeFont,
    isCodeBold,
    isCodeItalic,
    indentSize,
    treeTheme,
    shouldWrap,
    treeSearchPosition,
    shortcutModifiers,
  } = useStore.getState();
  // 冻结并把实时滚动位置写入记忆后拍快照,保证撤销时连滚动位置一起还原
  captureActiveTabScrollPositions();
  const snapshot: ResetSnapshot = {
    shortcutModifiers,
    tabs,
    activeTabId,
    isFocusMode,
    isDark,
    codeFont,
    isCodeBold,
    isCodeItalic,
    indentSize,
    treeTheme,
    shouldWrap,
    treeSearchPosition,
    scroll: captureTabScrollSnapshot(),
    splitLayout: capturePanelLayoutSnapshot(),
  };

  toast.clear();
  const pending = useStore.getState().resetAll();
  const epoch = useStore.getState().resetEpoch;
  const didSave = await pending;
  if (useStore.getState().resetEpoch !== epoch) return;

  const handleUndo = async () => {
    if (useStore.getState().resetEpoch !== epoch) return;
    toast.clear();
    const didRestore = await useStore.getState().restoreResetSnapshot(snapshot);
    if (!didRestore) toast.warning('已在本页撤销，未能完整保存');
  };
  toast(didSave ? '已重置全部数据' : '重置未能完整保存', {
    variant: didSave ? 'default' : 'warning',
    description: didSave ? undefined : '刷新后可能恢复旧数据，请先保留需要的内容。',
    actionProps: {
      children: '撤销',
      className: 'tab-close-toast-action h-7 rounded-lg px-3 text-xs',
      onPress: handleUndo,
      size: 'sm',
      variant: 'tertiary',
    },
    timeout: RESET_TOAST_TIMEOUT,
  });
};
