import { useCallback, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ParseResult } from '../../lib/parse/parse';
import { useShortcutLabels } from '../../lib/shortcuts/use-shortcut-labels';
import {
  bindVirtualTreeTabScrollPosition,
  getSavedTreeScrollPosition,
} from '../../lib/storage/tab-scroll';
import { buildTreeRows, findTreeRowIndex } from '../../lib/tree/tree-rows';
import type { TreeSearchOptions } from '../../lib/tree/tree-search';
import { useWorkspaceCommand } from '../../lib/workspace/use-workspace-command';
import { useStore } from '../../store/use-store';
import { TreeMinimap } from './tree-minimap';
import { TreeNode } from './tree-node';
import type { TreePathMenuTarget } from './tree-path-menu';

type VirtualTreeProps = {
  tabId: string;
  result: Extract<ParseResult, { ok: true }>;
  collapsed: Set<string>;
  touched: Set<string>;
  shouldWrap: boolean;
  indent: number;
  theme: string;
  paletteKey: string;
  style: CSSProperties;
  onToggle: (key: string) => void;
  forcedOpenPaths: Set<string>;
  searchMatchKeys: Set<string>;
  activeSearchKey?: string;
  searchOptions?: TreeSearchOptions;
  onOpenPathMenu: (target: TreePathMenuTarget) => void;
};

const measuredRowSizes = new WeakMap<
  object,
  { config: string; sizes: ReadonlyMap<string | number | bigint, number> }
>();

const measuredWidths = new WeakMap<
  object,
  { config: string; collapsed: Set<string>; width: number }
>();

export const VirtualTree = ({
  tabId,
  result,
  collapsed,
  touched,
  shouldWrap,
  indent,
  theme,
  paletteKey,
  style,
  onToggle,
  forcedOpenPaths,
  searchMatchKeys,
  activeSearchKey,
  searchOptions,
  onOpenPathMenu,
}: VirtualTreeProps) => {
  const { data } = result;
  const elementRef = useRef<HTMLDivElement>(null);
  const bindingRef = useRef<ReturnType<typeof bindVirtualTreeTabScrollPosition> | null>(null);
  const shouldStickToEndRef = useRef(false);
  const endFrameRef = useRef<number | null>(null);
  const { getAriaShortcut } = useShortcutLabels();
  const codeFont = useStore(state => state.codeFont);
  const isCodeBold = useStore(state => state.isCodeBold);
  const isCodeItalic = useStore(state => state.isCodeItalic);
  const measurementConfig = `${shouldWrap}:${codeFont}:${isCodeBold}:${isCodeItalic}:${indent}`;
  const rows = useMemo(
    () => buildTreeRows(data, collapsed, forcedOpenPaths),
    [data, collapsed, forcedOpenPaths],
  );
  const indices = useMemo(() => new Map(rows.map((row, index) => [row.key, index])), [rows]);
  const getItemKey = useCallback((index: number) => rows[index].key, [rows]);
  const savedSizes = data && typeof data === 'object' ? measuredRowSizes.get(data) : undefined;
  const estimatedSizes = savedSizes?.config === measurementConfig ? savedSizes.sizes : undefined;
  const initialScrollPosition = useMemo(() => getSavedTreeScrollPosition(tabId), [tabId]);
  const initialOffset = useMemo(() => {
    if (!initialScrollPosition) return 0;
    if (initialScrollPosition.isPinnedToBottom) return initialScrollPosition.top;
    const anchor = initialScrollPosition.anchor;
    const index = anchor?.nodeKey
      ? indices.get(anchor.nodeKey)
      : anchor
        ? findTreeRowIndex(rows, anchor.value + 1)
        : undefined;
    return index === undefined
      ? initialScrollPosition.top
      : Math.max(0, index * 24 - (anchor?.viewportOffset ?? 0));
  }, [initialScrollPosition, indices, rows]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => elementRef.current,
    initialOffset,
    estimateSize: index => estimatedSizes?.get(rows[index].key) ?? 24,
    getItemKey,
    overscan: 8,
    anchorTo: 'end',
    // 动态测量和锚点恢复会在 layout effect 中通知；交由 React 批量更新，避免嵌套 flushSync。
    useFlushSync: false,
    // 滚动尺寸和位移由库同步更新，避免 React 批处理期间旧滚动高度截断末尾定位。
    directDomUpdates: true,
    onChange: () => {
      // 最后一条长行可能在 End 后才完成测量；直到用户再次操作，保持末尾意图。
      if (!shouldStickToEndRef.current || endFrameRef.current !== null) return;
      endFrameRef.current = requestAnimationFrame(() => {
        endFrameRef.current = null;
        if (shouldStickToEndRef.current) bindingRef.current?.scrollToEdge('end');
      });
    },
  });
  const getRowOffset = useCallback(
    (index: number) => virtualizer.measurementsCache[index]?.start ?? index * 24,
    [virtualizer],
  );
  const handleMinimapNavigateStart = useCallback(() => {
    shouldStickToEndRef.current = false;
    pendingAnchorRef.current = null;
    bindingRef.current?.interrupt();
  }, []);
  // 字符数无法精确估算中文和转义序列。保留已渲染行的实际溢出宽度，
  // 避免最长行移出虚拟窗口后浏览器截断 scrollLeft。
  useLayoutEffect(() => {
    const element = elementRef.current;
    const container = element?.firstElementChild;
    if (!element || !(container instanceof HTMLElement)) return;
    const saved = measuredWidths.get(result);
    container.style.minWidth = '';
    if (shouldWrap) return;
    if (saved?.config === measurementConfig && saved.collapsed === collapsed) {
      container.style.minWidth = `${saved.width}px`;
    } else if (!bindingRef.current) {
      // 刷新时最长行可能尚未挂载。读取当前文档实测的内容宽度，避免随新视口放大。
      const position = getSavedTreeScrollPosition(tabId);
      if (!position?.left || !position.scrollWidth) return;
      const style = getComputedStyle(element);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      container.style.minWidth = `${Math.max(0, position.scrollWidth - padding)}px`;
    }
  }, [tabId, result, measurementConfig, collapsed, shouldWrap]);
  useLayoutEffect(() => {
    const container = elementRef.current?.firstElementChild;
    if (shouldWrap || !(container instanceof HTMLElement)) return;
    const width = container.scrollWidth;
    if (width <= container.clientWidth) return;
    container.style.minWidth = `${width}px`;
    measuredWidths.set(result, { config: measurementConfig, collapsed, width });
  });
  const currentRef = useRef({ rows, indices, virtualizer });
  const pendingAnchorRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (data && typeof data === 'object') {
      // 标签重挂载时复用上次测得的行高，避免回到末尾时先只显示少量估算行。
      measuredRowSizes.set(data, { config: measurementConfig, sizes: virtualizer.itemSizeCache });
    }
  }, [data, measurementConfig, virtualizer]);
  useLayoutEffect(() => {
    currentRef.current = { rows, indices, virtualizer };
  }, [rows, indices, virtualizer]);

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const binding = bindVirtualTreeTabScrollPosition(tabId, {
      element,
      restoreTimeoutMs: 5000,
      isLayoutReady: () =>
        !pendingAnchorRef.current ||
        currentRef.current.virtualizer.itemSizeCache.has(pendingAnchorRef.current) ||
        currentRef.current.virtualizer.elementsCache.has(pendingAnchorRef.current),
      readAnchor: () => {
        const current = currentRef.current;
        const viewportTop = element.getBoundingClientRect().top;
        const visibleElement = Array.from(
          element.querySelectorAll<HTMLElement>('.virtual-tree-row'),
        ).find(row => {
          const rect = row.getBoundingClientRect();
          return rect.bottom > viewportTop + 0.5 && rect.top < viewportTop + element.clientHeight;
        });
        if (visibleElement) {
          const row = current.rows[Number(visibleElement.dataset.index)];
          return {
            kind: 'tree',
            nodeKey: row.key,
            value: row.lineNumber - 1,
            viewportOffset: visibleElement.getBoundingClientRect().top - viewportTop,
          };
        }
        const item = current.virtualizer.getVirtualItemForOffset(element.scrollTop);
        const row = item && current.rows[item.index];
        return item && row
          ? {
              kind: 'tree',
              nodeKey: row.key,
              value: row.lineNumber - 1,
              viewportOffset: item.start - element.scrollTop,
            }
          : undefined;
      },
      resolveAnchorTop: anchor => {
        if (anchor.kind !== 'tree') return null;
        const current = currentRef.current;
        const index =
          (anchor.nodeKey ? current.indices.get(anchor.nodeKey) : undefined) ??
          findTreeRowIndex(current.rows, anchor.value + 1);
        // 刷新后尺寸缓存为空。先让锚点行进入视口并测量，再恢复行内偏移；
        // 否则一条跨屏长行的偏移会跳过它，永远无法得到真实高度。
        current.virtualizer.getVirtualItems();
        const item = current.virtualizer.measurementsCache[index];
        if (!item) return null;
        pendingAnchorRef.current = current.rows[index].key;
        return current.virtualizer.itemSizeCache.has(item.key) ||
          current.virtualizer.elementsCache.has(item.key)
          ? item.start + anchor.viewportOffset - Math.max(anchor.viewportOffset, 1 - item.size)
          : item.start + anchor.viewportOffset;
      },
    });
    bindingRef.current = binding;
    return () => {
      if (endFrameRef.current !== null) cancelAnimationFrame(endFrameRef.current);
      endFrameRef.current = null;
      binding();
      bindingRef.current = null;
    };
  }, [tabId, result]);

  const previousMeasurementConfigRef = useRef(measurementConfig);
  useLayoutEffect(() => {
    if (previousMeasurementConfigRef.current === measurementConfig) return;
    previousMeasurementConfigRef.current = measurementConfig;
    virtualizer.measure();
    for (const element of virtualizer.elementsCache.values()) virtualizer.measureElement(element);
    bindingRef.current?.refresh();
  }, [virtualizer, measurementConfig]);
  useLayoutEffect(() => bindingRef.current?.refresh(), [rows]);
  // 虚拟尺寸通知与 DOM 提交不是同一时刻；提交后保存真实行位置，避免缓存领先 DOM。
  useLayoutEffect(() => bindingRef.current?.save());

  useWorkspaceCommand('scrollTreeTop', () => {
    shouldStickToEndRef.current = false;
    pendingAnchorRef.current = null;
    bindingRef.current?.interrupt();
    bindingRef.current?.scrollToEdge('start');
  });
  useWorkspaceCommand('scrollTreeBottom', () => {
    shouldStickToEndRef.current = true;
    pendingAnchorRef.current = null;
    bindingRef.current?.interrupt();
    bindingRef.current?.scrollToEdge('end');
  });

  useLayoutEffect(() => {
    if (!activeSearchKey) return;
    const index = indices.get(activeSearchKey);
    if (index === undefined) return;
    // 搜索结果与强制展开路径会在同一帧改变 rows；下一帧再滚动，确保 virtualizer
    // 已提交最新 count / measurements，避免大文档首次命中仍停在顶部。
    const animationFrame = requestAnimationFrame(() => {
      shouldStickToEndRef.current = false;
      pendingAnchorRef.current = null;
      bindingRef.current?.interrupt();
      const element = elementRef.current;
      const item = virtualizer.measurementsCache[index];
      if (!element || !item) return;
      element.scrollTop = Math.max(0, item.start - (element.clientHeight - item.size) / 2);
      // 某些 Chromium 后台标签不会为 scrollTop 立即派发 scroll；显式同步观察器，
      // 确保虚拟范围随编程式定位更新。真实滚动事件到达时会被 virtualizer 去重。
      element.dispatchEvent(new Event('scroll'));
    });
    return () => cancelAnimationFrame(animationFrame);
  }, [activeSearchKey, indices, virtualizer]);

  return (
    <div className="flex min-h-0 flex-1">
      <div
        ref={elementRef}
        role="region"
        aria-label="预览内容"
        aria-keyshortcuts={`${getAriaShortcut('scrollTreeTop')} ${getAriaShortcut('scrollTreeBottom')}`}
        tabIndex={0}
        onWheel={() => {
          shouldStickToEndRef.current = false;
        }}
        onTouchStart={() => {
          shouldStickToEndRef.current = false;
        }}
        onPointerDown={() => {
          shouldStickToEndRef.current = false;
        }}
        onKeyDown={event => {
          shouldStickToEndRef.current = event.key === 'End' && event.target === event.currentTarget;
          if (event.target !== event.currentTarget) return;
          if (event.key === 'End' || event.key === 'Home') {
            event.preventDefault();
            pendingAnchorRef.current = null;
            bindingRef.current?.scrollToEdge(event.key === 'End' ? 'end' : 'start');
          }
        }}
        className={`tree-body tree-virtual min-h-0 min-w-0 flex-1 overflow-auto px-4 ${shouldWrap ? 'tree-wrap' : 'tree-nowrap'}`}
        data-active-search-key={activeSearchKey}
        data-tree-theme={theme}
        style={style}
      >
        <div ref={virtualizer.containerRef} className="relative w-full">
          {virtualizer.getVirtualItems().map(item => {
            const row = rows[item.index];
            return (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                data-node-key={row.key}
                data-line-number={row.lineNumber}
                className="virtual-tree-row absolute left-0 top-0 w-full font-mono text-[13px] leading-6"
              >
                {row.depth > 0 && (
                  <span
                    aria-hidden="true"
                    className="virtual-tree-guides"
                    style={{
                      width: row.depth * (20 + indent),
                      backgroundSize: `${20 + indent}px 100%`,
                    }}
                  />
                )}
                {row.isClosing ? (
                  <div
                    className="tree-line tree-token-punctuation rounded hover:bg-foreground/5"
                    style={{
                      paddingLeft: `calc(var(--tree-gutter-width) + ${(row.depth + 1) * (20 + indent) - indent}px)`,
                    }}
                  >
                    {Array.isArray(row.value) ? ']' : '}'}
                    {row.hasTrailingComma && ','}
                  </div>
                ) : (
                  <TreeNode
                    label={row.label}
                    value={row.value}
                    path={row.path}
                    arrayIndex={row.arrayIndex}
                    depth={row.depth}
                    hasTrailingComma={row.hasTrailingComma}
                    collapsed={collapsed}
                    touched={touched}
                    onToggle={onToggle}
                    indent={indent}
                    isVirtualRow
                    forcedOpenPaths={forcedOpenPaths}
                    searchMatchKeys={searchMatchKeys}
                    activeSearchKey={activeSearchKey}
                    searchOptions={searchOptions}
                    onOpenPathMenu={onOpenPathMenu}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <TreeMinimap
        rows={rows}
        scrollRef={elementRef}
        paletteKey={paletteKey}
        onNavigateStart={handleMinimapNavigateStart}
        getRowOffset={getRowOffset}
      />
    </div>
  );
};
