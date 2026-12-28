import type { PersistStorage } from 'zustand/middleware';
import { enqueueWorkspaceWrite, INDEXED_DB_STORES, readWorkspace } from './indexed-db-storage';
import { STORAGE_KEYS } from './storage-keys';
import { reportStorageIssue } from './storage-status';
import { takeScrollChanges } from './tab-scroll';

type WorkspaceStorage<State> = PersistStorage<State, Promise<void>> & {
  flush: () => Promise<boolean>;
};

type WorkspaceLayout = { tabs: unknown[]; isFocusMode: boolean };

// 骨架只读布局摘要，避免在首屏重复克隆大文档。
const saveStartupLayout = (store: IDBObjectStore, state: WorkspaceLayout) => {
  store.put(
    { isFocusMode: state.isFocusMode !== false, tabCount: state.tabs.length },
    STORAGE_KEYS.startupLayout,
  );
};

export const createWorkspaceStorage = <State extends WorkspaceLayout>(
  equals: (previous: State, next: State) => boolean,
): WorkspaceStorage<State> => {
  let previous: State | undefined;
  let previousVersion: number | undefined;
  let lastSave = Promise.resolve(true);
  return {
    getItem: async () => {
      try {
        const { value, hasLayout } = await readWorkspace<State & { persistVersion?: number }>();
        if (!value) return null;
        // 为旧快照补齐摘要，不改正文，也不推进工作区修订号。
        if (!hasLayout && Array.isArray(value.tabs)) {
          await enqueueWorkspaceWrite(transaction =>
            saveStartupLayout(transaction.objectStore(INDEXED_DB_STORES.appState), value),
          );
        }
        const { persistVersion, ...state } = value;
        previousVersion = persistVersion;
        previous = state as State;
        return { state: previous, version: persistVersion };
      } catch (error) {
        reportStorageIssue('database', error);
        return null;
      }
    },
    setItem: async (name, { state, version }) => {
      // 只重建解析结果、切换明暗主题等不改变持久化快照的操作不能抢占其他页面的版本。
      const scroll = takeScrollChanges();
      if (!scroll?.replace && previous && previousVersion === version && equals(previous, state)) {
        if (scroll) await enqueueWorkspaceWrite(scroll.write);
        return;
      }
      previousVersion = version;
      previous = state;
      lastSave = enqueueWorkspaceWrite(transaction => {
        const store = transaction.objectStore(INDEXED_DB_STORES.appState);
        store.put({ ...state, persistVersion: version }, name);
        saveStartupLayout(store, state);
        scroll?.write(transaction);
        if (scroll?.replace) transaction.objectStore(INDEXED_DB_STORES.panelLayout).clear();
      }, true);
      if (!(await lastSave) && previous === state) previous = undefined;
    },
    removeItem: async name => {
      previous = undefined;
      lastSave = enqueueWorkspaceWrite(transaction => {
        const store = transaction.objectStore(INDEXED_DB_STORES.appState);
        store.delete(name);
        store.delete(STORAGE_KEYS.startupLayout);
        transaction.objectStore(INDEXED_DB_STORES.tabScroll).clear();
      }, true);
      await lastSave;
    },
    flush: () => lastSave,
  };
};
