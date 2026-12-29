import { EditorView } from '@codemirror/view';
import type { ParseResult } from '../parse/parse';
import {
  enqueueWorkspaceWrite,
  getAllIndexedDbEntries,
  INDEXED_DB_STORES,
} from './indexed-db-storage';

type TabScrollArea = 'editor' | 'tree';

export type ScrollAnchor = {
  kind: TabScrollArea;
  value: number;
  viewportOffset: number;
  nodeKey?: string;
};

type ScrollPosition = {
  left: number;
  scrollWidth?: number;
  isPinnedToBottom: boolean;
  isPinnedToRight: boolean;
  top: number;
  anchor?: ScrollAnchor;
};

type ScrollTab = {
  id: string;
  input: string;
  isDirty: boolean;
  result: ParseResult | null;
};

type ScrollAdapter = {
  element: HTMLElement;
  prepareRestore?: (position: ScrollPosition) => void;
  restoreTimeoutMs?: number;
  isLayoutReady?: () => boolean;
  readAnchor: () => ScrollAnchor | undefined;
  resolveAnchorTop: (anchor: ScrollAnchor) => number | null;
};

type ActiveScrollElement = {
  adapter: ScrollAdapter;
  isRestoring: () => boolean;
  isFrozen: boolean;
  latest: ScrollPosition;
  tabId: string;
};

const EDGE_THRESHOLD = 1;
const MAX_RESTORE_DURATION = 1000;
const PERSIST_DELAY = 120;
const REQUIRED_STABLE_FRAMES = 2;
const SCROLL_STORAGE_VERSION = 1;
const TREE_CHILDREN_SELECTOR = '.tree-children';
const TREE_LINE_SELECTOR = '.tree-line';

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const restoreAnchor = (value: unknown): ScrollAnchor | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const anchor = value as Partial<ScrollAnchor>;
  return (anchor.kind === 'editor' || anchor.kind === 'tree') &&
    isFiniteNumber(anchor.value) &&
    isFiniteNumber(anchor.viewportOffset)
    ? {
        kind: anchor.kind,
        value: anchor.value,
        viewportOffset: anchor.viewportOffset,
        ...(typeof anchor.nodeKey === 'string' ? { nodeKey: anchor.nodeKey } : {}),
      }
    : undefined;
};

const restorePosition = (value: unknown): ScrollPosition | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const position = value as Partial<ScrollPosition> & {
    pinnedBottom?: unknown;
    pinnedRight?: unknown;
  };
  const isPinnedToBottom =
    typeof position.isPinnedToBottom === 'boolean'
      ? position.isPinnedToBottom
      : position.pinnedBottom;
  const isPinnedToRight =
    typeof position.isPinnedToRight === 'boolean' ? position.isPinnedToRight : position.pinnedRight;
  return isFiniteNumber(position.left) &&
    typeof isPinnedToBottom === 'boolean' &&
    typeof isPinnedToRight === 'boolean' &&
    isFiniteNumber(position.top)
    ? {
        left: position.left,
        scrollWidth:
          isFiniteNumber(position.scrollWidth) && position.scrollWidth > position.left
            ? position.scrollWidth
            : undefined,
        isPinnedToBottom,
        isPinnedToRight,
        top: position.top,
        anchor: restoreAnchor(position.anchor),
      }
    : undefined;
};

const scrollPositions = new Map<string, ScrollPosition>();
const pendingScrollKeys = new Set<string>();
const activeScrollElements = new Map<TabScrollArea, ActiveScrollElement>();
let allowedKeys = new Set<string>();
let shouldReplaceScroll = false;
let persistTimer: number | null = null;

const getScrollKey = (tabId: string, area: TabScrollArea) => `${tabId}:${area}`;

export const getSavedTreeScrollPosition = (tabId: string): Readonly<ScrollPosition> | undefined =>
  scrollPositions.get(getScrollKey(tabId, 'tree'));

// 被动恢复、重新测量和卸载只更新本页快照，避免用旧视口覆盖其它页面的滚动记录。
const rememberScrollPosition = (
  tabId: string,
  area: TabScrollArea,
  position: ScrollPosition,
  shouldPersist = false,
) => {
  const key = getScrollKey(tabId, area);
  if (!allowedKeys.has(key)) return;
  scrollPositions.set(key, position);
  if (shouldPersist) {
    pendingScrollKeys.add(key);
    scheduleScrollPersistence();
  }
};

const toStorageKey = (key: string) => {
  const separatorIndex = key.lastIndexOf(':');
  return [key.slice(0, separatorIndex), key.slice(separatorIndex + 1)];
};

const parseScrollEntryKey = (key: IDBValidKey): { tabId: string; area: TabScrollArea } | null => {
  if (!Array.isArray(key) || key.length !== 2) return null;
  const [tabId, area] = key;
  return typeof tabId === 'string' && (area === 'editor' || area === 'tree')
    ? { tabId, area }
    : null;
};

// Zustand 的同步订阅先于 persist.setItem 执行。旧树在自动解析期间仍可见，但不能再写旧路径。
export const syncScrollTabs = (tabs: ScrollTab[], previous: ScrollTab[] = []) => {
  const next = new Set<string>();
  const oldTabs = new Map(previous.map(tab => [tab.id, tab]));
  const invalidate = (id: string, area: TabScrollArea) => {
    const key = getScrollKey(id, area);
    scrollPositions.delete(key);
    pendingScrollKeys.add(key);
    const active = activeScrollElements.get(area);
    if (area === 'tree' && active?.tabId === id) active.isFrozen = true;
  };
  for (const tab of tabs) {
    const prior = oldTabs.get(tab.id);
    oldTabs.delete(tab.id);
    const hasContent = tab.input.trim().length > 0;
    if (hasContent) next.add(getScrollKey(tab.id, 'editor'));
    if (hasContent && !tab.isDirty && tab.result?.ok !== false)
      next.add(getScrollKey(tab.id, 'tree'));
    if (!prior || shouldReplaceScroll) continue;
    // 空白标签已清理过两区记录，撤销清空时保留随正文一起恢复的快照。
    if (prior.input === '' && hasContent) continue;
    if (prior.input !== tab.input || (tab.result?.ok === false && tab.result !== prior.result)) {
      invalidate(tab.id, 'tree');
      if (!hasContent) invalidate(tab.id, 'editor');
    }
  }
  if (!shouldReplaceScroll) {
    for (const id of oldTabs.keys()) {
      invalidate(id, 'editor');
      invalidate(id, 'tree');
    }
  }
  allowedKeys = next;
};

export const hydrateTabScrollStorage = async () => {
  const entries = await getAllIndexedDbEntries<unknown>(INDEXED_DB_STORES.tabScroll);
  const obsolete: IDBValidKey[] = [];
  for (const { key, value } of entries) {
    const parsed = parseScrollEntryKey(key);
    const memoryKey = parsed && getScrollKey(parsed.tabId, parsed.area);
    const position =
      value &&
      typeof value === 'object' &&
      'version' in value &&
      value.version === SCROLL_STORAGE_VERSION
        ? restorePosition(value)
        : undefined;
    if (memoryKey && allowedKeys.has(memoryKey) && position) {
      scrollPositions.set(memoryKey, position);
    } else {
      obsolete.push(key);
    }
  }
  if (obsolete.length) {
    await enqueueWorkspaceWrite(transaction => {
      const store = transaction.objectStore(INDEXED_DB_STORES.tabScroll);
      for (const key of obsolete) store.delete(key);
    });
  }
};

// 在排队时固定本批值。关闭 / 清空的删除与正文同事务提交，重置 / 撤销则整表替换。
export const takeScrollChanges = () => {
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = null;
  const replace = shouldReplaceScroll;
  shouldReplaceScroll = false;
  const changes = [...pendingScrollKeys].map(key => ({
    key: toStorageKey(key),
    position: scrollPositions.get(key),
  }));
  pendingScrollKeys.clear();
  if (!replace && !changes.length) return null;
  const write = (transaction: IDBTransaction) => {
    const store = transaction.objectStore(INDEXED_DB_STORES.tabScroll);
    if (replace) store.clear();
    for (const { key, position } of changes) {
      if (position) store.put({ version: SCROLL_STORAGE_VERSION, ...position }, key);
      else store.delete(key);
    }
  };
  return { write, replace };
};

const persistScrollPositions = () => {
  const changes = takeScrollChanges();
  if (changes) void enqueueWorkspaceWrite(changes.write);
};

const scheduleScrollPersistence = () => {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistScrollPositions();
  }, PERSIST_DELAY);
};

if (typeof window !== 'undefined') {
  const handlePageHide = () => {
    persistScrollPositions();
  };
  window.addEventListener('pagehide', handlePageHide);
  import.meta.hot?.dispose(() => {
    persistScrollPositions();
    window.removeEventListener('pagehide', handlePageHide);
  });
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(Math.max(value, minimum), maximum);
const isNear = (actual: number, expected: number) => Math.abs(actual - expected) < 1;
const getMaximumLeft = (element: HTMLElement) =>
  Math.max(0, element.scrollWidth - element.clientWidth);
const getMaximumTop = (element: HTMLElement) =>
  Math.max(0, element.scrollHeight - element.clientHeight);

const readPosition = (adapter: ScrollAdapter): ScrollPosition => {
  const { element } = adapter;
  const maximumLeft = getMaximumLeft(element);
  const maximumTop = getMaximumTop(element);
  return {
    left: element.scrollLeft,
    scrollWidth: element.scrollLeft > 0 ? element.scrollWidth : undefined,
    isPinnedToBottom:
      maximumTop > EDGE_THRESHOLD && maximumTop - element.scrollTop <= EDGE_THRESHOLD,
    isPinnedToRight:
      maximumLeft > EDGE_THRESHOLD && maximumLeft - element.scrollLeft <= EDGE_THRESHOLD,
    top: element.scrollTop,
    anchor: adapter.readAnchor(),
  };
};

const resolvePosition = (adapter: ScrollAdapter, position: ScrollPosition) => {
  const { element } = adapter;
  const maximumLeft = getMaximumLeft(element);
  const maximumTop = getMaximumTop(element);
  const anchorTop = position.anchor ? adapter.resolveAnchorTop(position.anchor) : null;
  const anchoredTop =
    anchorTop === null || !position.anchor
      ? position.top
      : anchorTop - position.anchor.viewportOffset;

  return {
    isAnchorPending: Boolean(!position.isPinnedToBottom && position.anchor && anchorTop === null),
    layoutKey: `${element.scrollHeight}:${anchorTop?.toFixed(2) ?? 'pending'}`,
    left: position.isPinnedToRight ? maximumLeft : clamp(position.left, 0, maximumLeft),
    top: position.isPinnedToBottom ? maximumTop : clamp(anchoredTop, 0, maximumTop),
  };
};

const bindScrollPosition = (tabId: string, area: TabScrollArea, adapter: ScrollAdapter) => {
  const key = getScrollKey(tabId, area);
  const saved = scrollPositions.get(key);
  let restoreFrame: number | null = null;
  let isRestoring = false;
  let isUserInteractionPending = false;
  let viewportWidth = adapter.element.clientWidth;
  let viewportHeight = adapter.element.clientHeight;
  const active: ActiveScrollElement = {
    adapter,
    isRestoring: () => isRestoring,
    isFrozen: false,
    latest: saved ?? readPosition(adapter),
    tabId,
  };
  activeScrollElements.set(area, active);

  const finishRestore = (shouldPersist: boolean) => {
    isRestoring = false;
    restoreFrame = null;
    if (active.isFrozen) return;
    active.latest = readPosition(adapter);
    rememberScrollPosition(tabId, area, active.latest, shouldPersist);
  };

  const interruptRestore = () => {
    if (!isRestoring) return;
    isUserInteractionPending = true;
    isRestoring = false;
    if (restoreFrame !== null) window.cancelAnimationFrame(restoreFrame);
    restoreFrame = null;
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (event.target === adapter.element) interruptRestore();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (
      [
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'End',
        'Home',
        'PageDown',
        'PageUp',
      ].includes(event.key)
    ) {
      interruptRestore();
    }
  };

  const startRestore = (position: ScrollPosition, shouldPersist = false) => {
    if (restoreFrame !== null) window.cancelAnimationFrame(restoreFrame);
    isRestoring = true;
    active.latest = position;
    const startedAt = performance.now();
    let stableFrames = 0;
    let previousLayoutKey: string | null = null;

    const restoreWhenReady = () => {
      const target = resolvePosition(adapter, position);
      adapter.element.scrollLeft = target.left;
      adapter.element.scrollTop = target.top;

      const isRestored =
        (adapter.isLayoutReady?.() ?? true) &&
        !target.isAnchorPending &&
        isNear(adapter.element.scrollLeft, target.left) &&
        isNear(adapter.element.scrollTop, target.top);
      stableFrames = isRestored && target.layoutKey === previousLayoutKey ? stableFrames + 1 : 0;
      previousLayoutKey = target.layoutKey;

      if (
        stableFrames >= REQUIRED_STABLE_FRAMES ||
        performance.now() - startedAt >= (adapter.restoreTimeoutMs ?? MAX_RESTORE_DURATION)
      ) {
        finishRestore(shouldPersist);
        return;
      }
      restoreFrame = window.requestAnimationFrame(restoreWhenReady);
    };

    restoreWhenReady();
  };

  const save = (shouldPersist = false) => {
    if (isRestoring || active.isFrozen) return;
    // 跨断点重挂载和浏览器自动回收滚动位置都可能先于 ResizeObserver。
    // 保留上一个稳定视口的快照，让新布局按实际尺寸恢复。
    const { element } = adapter;
    if (element.clientWidth !== viewportWidth || element.clientHeight !== viewportHeight) return;
    active.latest = readPosition(adapter);
    rememberScrollPosition(tabId, area, active.latest, shouldPersist);
    isUserInteractionPending = false;
  };

  const handleScroll = () => save(true);

  const resizeObserver = new ResizeObserver(() => {
    const nextWidth = adapter.element.clientWidth;
    const nextHeight = adapter.element.clientHeight;
    if (nextWidth === viewportWidth && nextHeight === viewportHeight) return;
    viewportWidth = nextWidth;
    viewportHeight = nextHeight;
    if (!isRestoring && !active.isFrozen && !isUserInteractionPending) {
      startRestore(active.latest);
    }
  });

  const restoreSaved = () => {
    const position = scrollPositions.get(key);
    if (!position || active.isFrozen) return;
    adapter.prepareRestore?.(position);
    startRestore(position);
  };
  if (saved) restoreSaved();
  adapter.element.addEventListener('scroll', handleScroll, { passive: true });
  adapter.element.addEventListener('wheel', interruptRestore, { passive: true });
  adapter.element.addEventListener('touchstart', interruptRestore, { passive: true });
  adapter.element.addEventListener('pointerdown', handlePointerDown);
  adapter.element.addEventListener('keydown', handleKeyDown, true);
  resizeObserver.observe(adapter.element);

  const dispose = () => {
    save();
    if (activeScrollElements.get(area)?.adapter.element === adapter.element) {
      activeScrollElements.delete(area);
    }
    if (restoreFrame !== null) window.cancelAnimationFrame(restoreFrame);
    resizeObserver.disconnect();
    adapter.element.removeEventListener('scroll', handleScroll);
    adapter.element.removeEventListener('wheel', interruptRestore);
    adapter.element.removeEventListener('touchstart', interruptRestore);
    adapter.element.removeEventListener('pointerdown', handlePointerDown);
    adapter.element.removeEventListener('keydown', handleKeyDown, true);
  };
  return Object.assign(dispose, {
    save,
    restoreSaved,
    interrupt: () => {
      isUserInteractionPending = true;
      if (isRestoring) interruptRestore();
    },
    scrollToEdge: (edge: 'start' | 'end') =>
      startRestore(
        {
          ...readPosition(adapter),
          top: edge === 'end' ? getMaximumTop(adapter.element) : 0,
          isPinnedToBottom: edge === 'end',
          anchor: undefined,
        },
        true,
      ),
    refresh: () => {
      if (!active.isFrozen) startRestore(active.latest);
    },
  });
};

export const captureActiveTabScrollPositions = () => {
  for (const [area, active] of activeScrollElements) {
    if (active.isFrozen) continue;
    if (!active.isRestoring()) active.latest = readPosition(active.adapter);
    active.isFrozen = true;
    rememberScrollPosition(active.tabId, area, active.latest);
  }
};

export type TabScrollSnapshot = ReadonlyMap<string, ScrollPosition>;

export const captureTabScrollSnapshot = (ids?: Set<string>): TabScrollSnapshot => {
  if (!ids) return new Map(scrollPositions);
  const snapshot = new Map<string, ScrollPosition>();
  for (const id of ids) {
    for (const area of ['editor', 'tree'] as const) {
      const key = getScrollKey(id, area);
      const position = scrollPositions.get(key);
      if (position) snapshot.set(key, position);
    }
  }
  return snapshot;
};

export const restoreTabScrollSnapshot = (snapshot: TabScrollSnapshot) => {
  for (const [key, position] of snapshot) {
    scrollPositions.set(key, position);
    pendingScrollKeys.add(key);
  }
};

export const replaceTabScrollPositions = (snapshot?: TabScrollSnapshot) => {
  scrollPositions.clear();
  pendingScrollKeys.clear();
  shouldReplaceScroll = true;
  if (snapshot) restoreTabScrollSnapshot(snapshot);
};

export const bindEditorTabScrollPosition = (tabId: string, view: EditorView) =>
  bindScrollPosition(tabId, 'editor', {
    element: view.scrollDOM,
    prepareRestore: saved => {
      if (saved.top <= 0 || saved.anchor?.kind !== 'editor') return;
      const end = view.state.doc.length;
      const target = saved.isPinnedToBottom ? end : clamp(saved.anchor.value, 0, end);
      view.dispatch({
        effects: EditorView.scrollIntoView(target, {
          y: saved.isPinnedToBottom ? 'end' : 'start',
          yMargin: 0,
        }),
      });
      // 读取布局以完成 CodeMirror 的首轮定位和测量，避免按估算行高写入滚动位置。
      view.lineBlockAtHeight(view.scrollDOM.scrollTop);
    },
    readAnchor: () => {
      const line = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
      return {
        kind: 'editor',
        value: line.from,
        viewportOffset: line.top - view.scrollDOM.scrollTop,
      };
    },
    resolveAnchorTop: anchor =>
      anchor.kind === 'editor'
        ? view.lineBlockAt(clamp(anchor.value, 0, view.state.doc.length)).top
        : null,
  });

const getTreeLines = (element: HTMLElement) =>
  Array.from(element.querySelectorAll<HTMLElement>(TREE_LINE_SELECTOR));

export const bindVirtualTreeTabScrollPosition = (tabId: string, adapter: ScrollAdapter) =>
  bindScrollPosition(tabId, 'tree', adapter);

export const bindTreeTabScrollPosition = (tabId: string, element: HTMLElement) =>
  bindScrollPosition(tabId, 'tree', {
    element,
    isLayoutReady: () =>
      Array.from(element.querySelectorAll<HTMLElement>(TREE_CHILDREN_SELECTOR)).every(children => {
        const isWaitingToExpand =
          children.dataset.expanded === 'true' && children.dataset.open !== 'true';
        const isTransitioning = children
          .getAnimations()
          .some(animation => animation.playState === 'running');
        return !isWaitingToExpand && !isTransitioning;
      }),
    readAnchor: () => {
      const viewportTop = element.getBoundingClientRect().top;
      const lines = getTreeLines(element);
      const index = lines.findIndex(line => {
        const rect = line.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > viewportTop + 0.5;
      });
      if (index < 0) return undefined;
      return {
        kind: 'tree',
        value: index,
        viewportOffset: lines[index].getBoundingClientRect().top - viewportTop,
      };
    },
    resolveAnchorTop: anchor => {
      if (anchor.kind !== 'tree') return null;
      const line = getTreeLines(element)[anchor.value];
      const rect = line?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return null;
      return rect.top - element.getBoundingClientRect().top + element.scrollTop;
    },
  });
