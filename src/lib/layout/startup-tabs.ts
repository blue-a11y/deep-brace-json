import { INDEXED_DB_NAME, INDEXED_DB_STORES, STORAGE_KEYS } from '../storage/storage-keys.js';

/** 内联在骨架之后，独立于应用脚本。只读取已有库，建库和升级交给工作区。 */
export const createStartupTabsScript = () => `(() => {
  const shell = document.querySelector('.startup-shell');
  const tabs = shell.querySelector('.startup-tab-list');
  const show = () => shell.removeAttribute('data-pending');
  const apply = layout => {
    if (!shell.isConnected) return;
    const focus = String(layout?.isFocusMode !== false);
    shell.querySelector('.startup-toolbar').dataset.focusMode = focus;
    shell.querySelector('.startup-tabs').dataset.focusMode = focus;
    // 仅生成屏幕能容纳的占位，避免按异常记录创建过多节点。
    const limit = Math.max(2, Math.ceil(Math.max(screen.width, innerWidth) / 100));
    const count = Number.isSafeInteger(layout?.tabCount) && layout.tabCount > 0
      ? Math.min(layout.tabCount, limit) : 2;
    while (tabs.childElementCount > count) tabs.lastElementChild.remove();
    while (tabs.childElementCount < count) tabs.append(tabs.firstElementChild.cloneNode());
    show();
  };

  // 工作区恢复后以实际状态为准，兼容尚无布局摘要的旧记录和样式慢加载。
  let hydrated = false;
  shell.addEventListener('workspace-layout', event => {
    hydrated = true;
    apply(event.detail);
  }, { once: true });

  try {
    const request = indexedDB.open(${JSON.stringify(INDEXED_DB_NAME)});
    shell.setAttribute('data-pending', '');
    setTimeout(show, 100);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = request.onblocked = show;
    request.onsuccess = () => {
      const database = request.result;
      const name = ${JSON.stringify(INDEXED_DB_STORES.appState)};
      try {
        if (!database.objectStoreNames.contains(name)) return show();
        const transaction = database.transaction(name, 'readonly');
        const layout = transaction.objectStore(name).get(${JSON.stringify(STORAGE_KEYS.startupLayout)});
        transaction.onabort = show;
        transaction.oncomplete = () => {
          if (!hydrated && layout.result) apply(layout.result);
        };
      } catch {
        show();
      } finally {
        database.close();
      }
    };
  } catch {
    show();
  }
})();`;
