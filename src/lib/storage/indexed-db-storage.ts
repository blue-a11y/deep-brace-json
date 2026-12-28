import { INDEXED_DB_NAME, INDEXED_DB_STORES, STORAGE_KEYS } from './storage-keys';
import { getStorageIssue, reportStorageIssue } from './storage-status';

export { INDEXED_DB_NAME, INDEXED_DB_STORES };

type IndexedDbStoreName = (typeof INDEXED_DB_STORES)[keyof typeof INDEXED_DB_STORES];

const DATABASE_VERSION = 4;
const OPEN_TIMEOUT_MS = 3000;
const BLOCKED_GRACE_MS = 300;
const LEGACY_OBJECT_STORE_NAME = 'key-value';
const REVISION_KEY = 'revision';

let databasePromise: Promise<IDBDatabase> | null = null;
const openDatabase = () => {
  if (databasePromise) return databasePromise;

  // 打开失败后本页进入临时模式。复用失败结果，避免后续读取排在被阻塞的升级之后。
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }

    const request = globalThis.indexedDB.open(INDEXED_DB_NAME, DATABASE_VERSION);
    // 被其他打开请求排在队尾时，连 blocked 事件也可能收不到。
    let hasTimedOut = false;
    const failOpen = (message: string) => {
      hasTimedOut = true;
      reject(new Error(message));
    };
    let timer = window.setTimeout(() => failOpen('打开 IndexedDB 超时'), OPEN_TIMEOUT_MS);
    request.onupgradeneeded = event => {
      window.clearTimeout(timer);
      // 旧连接稍后释放时，本页已放弃升级，交给刷新后的工作区重新发起。
      if (hasTimedOut) {
        request.transaction?.abort();
        return;
      }
      const database = request.result;
      if (database.objectStoreNames.contains(LEGACY_OBJECT_STORE_NAME)) {
        database.deleteObjectStore(LEGACY_OBJECT_STORE_NAME);
      }
      // v3 改用 out-of-line key。IndexedDB 不支持修改既有 Store 的 keyPath，
      // 且当前无需兼容未发布的 v2 数据，因此升级时直接重建三个 Store。
      if (event.oldVersion > 0 && event.oldVersion < 3) {
        for (const storeName of Object.values(INDEXED_DB_STORES)) {
          if (database.objectStoreNames.contains(storeName)) {
            database.deleteObjectStore(storeName);
          }
        }
      }
      if (!database.objectStoreNames.contains(INDEXED_DB_STORES.appState)) {
        database.createObjectStore(INDEXED_DB_STORES.appState);
      }
      if (!database.objectStoreNames.contains(INDEXED_DB_STORES.panelLayout)) {
        database.createObjectStore(INDEXED_DB_STORES.panelLayout);
      }
      if (!database.objectStoreNames.contains(INDEXED_DB_STORES.tabScroll)) {
        database.createObjectStore(INDEXED_DB_STORES.tabScroll);
      }
    };
    request.onsuccess = () => {
      window.clearTimeout(timer);
      if (hasTimedOut) {
        request.result.close();
        return;
      }
      request.result.onversionchange = () => {
        request.result.close();
        reportStorageIssue('conflict');
      };
      resolve(request.result);
    };
    request.onerror = () => {
      window.clearTimeout(timer);
      reject(request.error ?? new Error('打开 IndexedDB 失败'));
    };
    request.onblocked = () => {
      // 骨架的只读事务也可能短暂占用旧库，允许它和响应 versionchange 的页面正常退出。
      window.clearTimeout(timer);
      timer = window.setTimeout(() => failOpen('IndexedDB 升级被其他页面阻塞'), BLOCKED_GRACE_MS);
    };
  });

  return databasePromise;
};

export const getIndexedDbValue = async <Value>(storeName: IndexedDbStoreName, key: IDBValidKey) => {
  const database = await openDatabase();
  return new Promise<Value | null>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(key);
    transaction.oncomplete = () => resolve((request.result as Value | undefined) ?? null);
    transaction.onabort = () => reject(transaction.error ?? new Error('读取 IndexedDB 失败'));
  });
};

export type IndexedDbEntry<Value> = {
  key: IDBValidKey;
  value: Value;
};

export const getAllIndexedDbEntries = async <Value>(storeName: IndexedDbStoreName) => {
  const database = await openDatabase();
  return new Promise<IndexedDbEntry<Value>[]>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).openCursor();
    const entries: IndexedDbEntry<Value>[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      entries.push({ key: cursor.primaryKey, value: cursor.value as Value });
      cursor.continue();
    };
    transaction.oncomplete = () => resolve(entries);
    transaction.onabort = () => reject(transaction.error ?? new Error('读取 IndexedDB 列表失败'));
  });
};

// v4 在 app-state 内单独保存修订号。滚动写入只读这个小记录，不克隆整份工作区。
let revision: number | undefined;
let hasReadWorkspace = false;
let writeQueue = Promise.resolve(true);

// 通知只携带版本，供旧页面尽早提示。真正的并发检查始终由 IndexedDB 事务完成。
const openUpdatesChannel = () => {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel(INDEXED_DB_NAME) : null;
  } catch {
    return null;
  }
};
const updates = openUpdatesChannel();
if (updates) {
  updates.onmessage = ({ data }) => {
    if (hasReadWorkspace && Number.isSafeInteger(data) && data > (revision ?? 0))
      reportStorageIssue('conflict');
  };
  import.meta.hot?.dispose(() => updates.close());
}

export const readWorkspace = async <State>() => {
  const database = await openDatabase();
  return new Promise<{ value: State | undefined; hasLayout: boolean }>((resolve, reject) => {
    const transaction = database.transaction(INDEXED_DB_STORES.appState, 'readonly');
    const store = transaction.objectStore(INDEXED_DB_STORES.appState);
    const state = store.get(STORAGE_KEYS.appState);
    const layout = store.getKey(STORAGE_KEYS.startupLayout);
    const version = store.get(REVISION_KEY);
    transaction.onabort = () => reject(transaction.error ?? new Error('读取工作区已中止'));
    transaction.oncomplete = () => {
      if (version.result !== undefined && !Number.isSafeInteger(version.result)) {
        reject(new Error('工作区修订号无效'));
        return;
      }
      revision = version.result;
      hasReadWorkspace = true;
      resolve({ value: state.result, hasLayout: layout.result !== undefined });
    };
  });
};

type WorkspaceWrite = (transaction: IDBTransaction) => void;

const commitWorkspace = async (write: WorkspaceWrite, shouldAdvance: boolean) => {
  // 事务失败后不能跳过丢失的增量继续写入，刷新后再从已提交的快照开始。
  const issue = getStorageIssue();
  if (!hasReadWorkspace || issue === 'conflict' || issue === 'database') return false;
  const database = await openDatabase();
  return new Promise<boolean>((resolve, reject) => {
    const transaction = database.transaction(Object.values(INDEXED_DB_STORES), 'readwrite');
    const store = transaction.objectStore(INDEXED_DB_STORES.appState);
    const check = store.get(REVISION_KEY);
    const next = (revision ?? 0) + 1;
    let hasConflict = false;
    let writeError: unknown;
    // 比较和写入必须在同一个读写事务内，不能依赖跨页面通知到达的顺序。
    check.onsuccess = () => {
      if (check.result !== revision) {
        hasConflict = true;
        transaction.abort();
        return;
      }
      try {
        write(transaction);
        if (shouldAdvance) store.put(next, REVISION_KEY);
      } catch (error) {
        writeError = error;
        // 同步异常（如 structured clone 失败）也要回滚本事务中已提交的请求。
        try {
          transaction.abort();
        } catch {
          // 事务可能已中止。
        }
      }
    };
    transaction.onabort = () => {
      if (hasConflict) {
        reportStorageIssue('conflict');
        resolve(false);
      } else {
        reject(writeError ?? transaction.error ?? new Error('工作区写入已中止'));
      }
    };
    transaction.oncomplete = () => {
      if (shouldAdvance) {
        revision = next;
        try {
          updates?.postMessage(next);
        } catch {
          // 页面销毁时通知通道可能已关闭，事务已提交。
        }
      }
      resolve(true);
    };
  });
};

// 应用状态、滚动和清理共用顺序。失败不会变成成功，也不会产生未处理的 Promise 拒绝。
export const enqueueWorkspaceWrite = (write: WorkspaceWrite, shouldAdvance = false) => {
  writeQueue = writeQueue
    .then(() => commitWorkspace(write, shouldAdvance))
    .catch(error => {
      reportStorageIssue('database', error);
      return false;
    });
  return writeQueue;
};
