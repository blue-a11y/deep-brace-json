type StorageIssue = 'preferences' | 'database' | 'conflict';

let issue: StorageIssue | null = null;
const listeners = new Set<() => void>();

export const getStorageIssue = () => issue;

export const subscribeStorageIssue = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const reportStorageIssue = (next: StorageIssue, error?: unknown) => {
  if (issue === next || issue === 'conflict' || (issue && next === 'preferences')) return;
  issue = next;
  if (error) console.warn('本地存储不可用，部分更改仅保留在当前页面。', error);
  for (const listener of listeners) listener();
};
