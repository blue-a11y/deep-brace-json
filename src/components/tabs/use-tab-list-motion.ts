import { useCallback, useLayoutEffect, useRef } from 'react';
import { useStore } from '../../store/use-store';

const TIMING = { duration: 250, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };

const revealClippedTab = (list: HTMLElement, behavior: ScrollBehavior) => {
  const selected = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (!selected) return;
  const bounds = selected.getBoundingClientRect();
  const viewport = list.getBoundingClientRect();
  if (bounds.left < viewport.left - 1 || bounds.right > viewport.right + 1) {
    selected.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
  }
};

// 关闭立即提交。仅保留可见标签的文字和图标用于退场，不复制按钮或焦点。
const fadeTab = (tab: HTMLElement, list: HTMLElement, scrollLeft: number) => {
  const label = tab.querySelector('[data-tab-label]');
  const nav = list.parentElement;
  if (!label || !nav) return;
  const bounds = tab.getBoundingClientRect();
  const viewport = list.getBoundingClientRect();
  if (bounds.left < viewport.left - 1 || bounds.right > viewport.right + 1) return;
  const ghost = document.createElement('span');
  ghost.className =
    'pointer-events-none absolute flex items-center rounded-lg pl-2.5 text-sm font-medium text-foreground/65';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.left = `${bounds.left - nav.getBoundingClientRect().left}px`;
  ghost.style.width = `${bounds.width}px`;
  ghost.style.height = `${bounds.height}px`;
  ghost.append(label.cloneNode(true));
  nav.append(ghost);
  const isAtScrollEnd = scrollLeft > 0 && bounds.right >= viewport.right - 1;
  const animation = ghost.animate(
    {
      opacity: [1, 0],
      clipPath: ['inset(0)', isAtScrollEnd ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)'],
    },
    TIMING,
  );
  animation.onfinish = animation.oncancel = () => ghost.remove();
  return animation;
};

type TabLayout = { starts: Map<string, number>; width: number; scrollLeft: number };

const measureTabs = (list: HTMLElement): TabLayout => {
  const starts = new Map<string, number>();
  const tabList = list.querySelector('[role="tablist"]');
  const row = tabList?.getBoundingClientRect();
  if (!row) return { starts, width: 0, scrollLeft: 0 };
  for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
    if (tab.dataset.key) starts.set(tab.dataset.key, tab.getBoundingClientRect().left - row.left);
  }
  return { starts, width: row.width, scrollLeft: tabList?.parentElement?.scrollLeft ?? 0 };
};

// 只收缩被删除的空位，后续标签和加号跟随布局一起移动。
const collapseGaps = (list: HTMLElement, before: TabLayout) => {
  const after = measureTabs(list);
  const shrink = before.width - after.width;
  const animations: Animation[] = [];
  const items = list.querySelectorAll<HTMLElement>('[role="tab"]');
  // 关闭左侧全部时，视口外的前缀和对应滚动量一起扣除，只收拢屏幕内的空位。
  const firstKey = items[0]?.dataset.key;
  const hidden = Math.min(before.scrollLeft, firstKey ? (before.starts.get(firstKey) ?? 0) : 0);
  let covered = hidden;
  for (const item of items) {
    const key = item.dataset.key;
    if (!key) continue;
    const delta = (before.starts.get(key) ?? 0) - (after.starts.get(key) ?? 0);
    // 默认标题重新编号后字宽可能变化，累计空位不能超过整行的收缩量。
    const gap = Math.min(shrink, delta) - covered;
    if (gap <= 0) continue;
    animations.push(item.animate({ marginInlineStart: [`${gap}px`, '0px'] }, TIMING));
    covered += gap;
  }
  const tail = shrink - covered;
  const last = items[items.length - 1];
  if (last && tail > 0) {
    animations.push(last.animate({ marginInlineEnd: [`${tail}px`, '0px'] }, TIMING));
  }
  // 删除末尾标签会立即截断滚动位置。补回空位后，让滚动边界随动画逐帧回收。
  const scroller = list.querySelector('[role="tablist"]')?.parentElement;
  if (scroller && (hidden > 0 || before.scrollLeft > after.scrollLeft)) {
    scroller.scrollLeft = before.scrollLeft - hidden;
  }
  return animations;
};

export const useTabListMotion = (tabCount: number) => {
  const countRef = useRef(tabCount);
  const listRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const widthRef = useRef(0);
  const animationsRef = useRef<Animation[]>([]);
  const beforeCloseRef = useRef<TabLayout | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // 列表本身也会随增删动画改变宽度，只有外层可用空间变化时才校正选中项。
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (entry.target === list) widthRef.current = entry.contentRect.width;
        else revealClippedTab(list, 'instant');
      }
    });
    observer.observe(list);
    if (list.parentElement) observer.observe(list.parentElement);
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.tabs.length >= previous.tabs.length || state.resetEpoch !== previous.resetEpoch)
        return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      // 在 React 移除节点前记录当前布局，连续关闭时也从正在显示的位置起步。
      const before = measureTabs(list);
      const button = addRef.current;
      if (button) before.width += Number.parseFloat(getComputedStyle(button).translate) || 0;
      beforeCloseRef.current = before;
      const remaining = new Set(state.tabs.map(tab => tab.id));
      const exits: Animation[] = [];
      for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
        if (!tab.dataset.key || remaining.has(tab.dataset.key)) continue;
        const exit = fadeTab(tab, list, before.scrollLeft);
        if (exit) exits.push(exit);
      }
      for (const animation of animationsRef.current) animation.cancel();
      animationsRef.current = exits;
    });
    return () => {
      unsubscribe();
      observer.disconnect();
      for (const animation of animationsRef.current) animation.cancel();
    };
  }, []);

  // 在新标签实际挂载时测量，列表溢出后宽度不变，加号也无需移动。
  const revealTab = useCallback(
    (element: HTMLElement) => {
      const isAdding = tabCount > countRef.current;
      countRef.current = tabCount;
      const shouldAnimate =
        widthRef.current > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      element.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: shouldAnimate ? 'smooth' : 'instant',
      });
      const beforeClose = beforeCloseRef.current;
      beforeCloseRef.current = null;
      if (!shouldAnimate) return;
      const list = listRef.current;
      const button = addRef.current;
      if (!list || !button) return;
      if (beforeClose) {
        const gaps = collapseGaps(list, beforeClose);
        animationsRef.current.push(...gaps);
        // 切换或连续关闭时旧动画可能被取消，不能抢回滚动位置。
        if (gaps.length) {
          gaps[0].onfinish = () => {
            if (!element.isConnected || element.getAttribute('aria-selected') !== 'true') return;
            revealClippedTab(list, 'smooth');
          };
        }
        return;
      }
      if (!isAdding) return;
      // 连续增删时先记录加号位置，再清掉尚未收拢的空位测量终点。
      const offset = Number.parseFloat(getComputedStyle(button).translate) || 0;
      for (const animation of animationsRef.current) animation.cancel();
      const width = list.getBoundingClientRect().width;
      const growth = width - widthRef.current - offset;
      widthRef.current = width;
      if (!growth) return;
      animationsRef.current = [button.animate({ translate: [`${-growth}px`, '0px'] }, TIMING)];
      if (growth > 0) {
        animationsRef.current.push(
          list.animate({ clipPath: [`inset(0 ${growth}px 0 0)`, 'inset(0)'] }, TIMING),
        );
      }
    },
    [tabCount],
  );

  // 连点时让加号停在按下的位置，避免抬起时指针已经落在新标签上。
  const handleAddPressChange = (isPressed: boolean) => {
    for (const animation of animationsRef.current) {
      if (isPressed && animation.playState === 'running') {
        // pause() 要到下一帧才生效，显式锁定当前进度。
        const time = animation.currentTime;
        animation.pause();
        animation.currentTime = time;
      }
      if (!isPressed && animation.playState === 'paused') animation.play();
    }
  };

  return { listRef, addRef, revealTab, handleAddPressChange };
};
