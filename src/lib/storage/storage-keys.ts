/** 浏览器存储与 HTML 首屏脚本共用；保持纯常量，允许构建工具导入。 */
export const STORAGE_KEYS = {
  appState: 'current',
  startupLayout: 'startup-layout',
  splitLayout: 'deep-brace-json-split',
  colorMode: 'deep-brace-json:color-mode',
} as const;

export const INDEXED_DB_NAME = 'deep-brace-json';
export const LEGACY_TAB_GUIDE_KEY = 'deep-brace-json:tab-guide-dismissed';

export const INDEXED_DB_STORES = {
  appState: 'app-state',
  panelLayout: 'panel-layout',
  tabScroll: 'tab-scroll',
} as const;

export const PANEL_LAYOUT_STORAGE_KEY = `react-resizable-panels:${STORAGE_KEYS.splitLayout}`;
