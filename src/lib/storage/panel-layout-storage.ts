import type { PanelGroupStorage } from 'react-resizable-panels';
import { WORKSPACE_PANEL_LAYOUT_KEY } from '../layout/panel-layout-config';
import { enqueueWorkspaceWrite, getIndexedDbValue, INDEXED_DB_STORES } from './indexed-db-storage';
import { getSplitLayoutStorageKey, readPanelLayout, writePanelLayout } from './storage';

const PANEL_GROUP_STORAGE_KEY = getSplitLayoutStorageKey();
let currentLayout: string | null = null;

const isValidLayout = (value: unknown) => {
  if (!value || typeof value !== 'object' || !(WORKSPACE_PANEL_LAYOUT_KEY in value)) return false;
  const group = (value as Record<string, unknown>)[WORKSPACE_PANEL_LAYOUT_KEY];
  if (!group || typeof group !== 'object' || !('layout' in group)) return false;
  const sizes = group.layout;
  return (
    Array.isArray(sizes) &&
    sizes.length === 2 &&
    sizes.every(size => Number.isFinite(size) && size > 0) &&
    Number.isFinite(sizes[0] + sizes[1])
  );
};

const hasValidLayout = (serialized: string | null) => {
  if (!serialized) return false;
  try {
    return isValidLayout(JSON.parse(serialized));
  } catch {
    return false;
  }
};

export const hydratePanelLayoutStorage = async () => {
  let legacy: unknown;
  try {
    legacy = await getIndexedDbValue<unknown>(
      INDEXED_DB_STORES.panelLayout,
      PANEL_GROUP_STORAGE_KEY,
    );
  } finally {
    // 即使旧库不可读，也要使用骨架首帧对应的本地分栏。
    const saved = readPanelLayout();
    currentLayout = hasValidLayout(saved) ? saved : null;
  }
  if (legacy === null) return;
  if (!currentLayout) {
    if (!isValidLayout(legacy)) return;
    currentLayout = JSON.stringify(legacy);
    if (!writePanelLayout(currentLayout)) return;
  }
  // 上次迁移若在写入新来源后中断，重试删除旧记录。
  await enqueueWorkspaceWrite(transaction => {
    transaction.objectStore(INDEXED_DB_STORES.panelLayout).delete(PANEL_GROUP_STORAGE_KEY);
  });
};

export const panelLayoutStorage: PanelGroupStorage = {
  getItem: name => (name === PANEL_GROUP_STORAGE_KEY ? currentLayout : null),
  setItem: (name, value) => {
    if (name !== PANEL_GROUP_STORAGE_KEY || !hasValidLayout(value)) return;
    currentLayout = value;
    writePanelLayout(value);
  },
};

export const capturePanelLayoutSnapshot = () => currentLayout;

export const restorePanelLayoutSnapshot = (snapshot: string | null) => {
  currentLayout = snapshot;
  return writePanelLayout(snapshot);
};
