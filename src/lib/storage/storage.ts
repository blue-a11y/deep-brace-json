import { LEGACY_TAB_GUIDE_KEY, PANEL_LAYOUT_STORAGE_KEY, STORAGE_KEYS } from './storage-keys.js';
import { getStorageIssue, reportStorageIssue } from './storage-status';

export { STORAGE_KEYS } from './storage-keys.js';

export const removeLegacyTabGuide = () => {
  try {
    window.localStorage.removeItem(LEGACY_TAB_GUIDE_KEY);
  } catch {
    // 浏览器禁止访问时跳过清理，不能影响工作区启动。
  }
};

export const readColorMode = (): 'light' | 'dark' | null => {
  try {
    const value = window.localStorage.getItem(STORAGE_KEYS.colorMode);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
};

export const writeColorMode = (isDark: boolean) => {
  if (getStorageIssue() === 'conflict') return false;
  try {
    window.localStorage.setItem(STORAGE_KEYS.colorMode, isDark ? 'dark' : 'light');
    return true;
  } catch {
    reportStorageIssue('preferences');
    return false;
  }
};

export const getInitialIsDark = () => {
  return readColorMode() === 'dark';
};

/** react-resizable-panels 会给 autoSaveId 加前缀后再交给 storage */
export const getSplitLayoutStorageKey = () => PANEL_LAYOUT_STORAGE_KEY;

export const readPanelLayout = () => {
  try {
    return window.localStorage.getItem(PANEL_LAYOUT_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const writePanelLayout = (layout: string | null) => {
  if (getStorageIssue() === 'conflict') return false;
  try {
    if (layout === null) window.localStorage.removeItem(PANEL_LAYOUT_STORAGE_KEY);
    else window.localStorage.setItem(PANEL_LAYOUT_STORAGE_KEY, layout);
    return true;
  } catch {
    reportStorageIssue('preferences');
    return false;
  }
};
