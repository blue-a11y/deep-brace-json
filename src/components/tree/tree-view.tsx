import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Eye,
  FoldVertical,
  OctagonAlert,
  Search,
  Trash2,
  UnfoldVertical,
  WrapText,
} from 'lucide-react';
import { serializeForCopy, TREE_INDENT_PIXEL_RATIO } from '../../lib/parse/indent';
import { isLargeResult, LARGE_INPUT_LENGTH } from '../../lib/parse/large-document';
import { collectFirstLevelContainerPaths } from '../../lib/parse/parse';
import { useShortcutLabels } from '../../lib/shortcuts/use-shortcut-labels';
import { bindTreeTabScrollPosition } from '../../lib/storage/tab-scroll';
import { getTreeLineCount } from '../../lib/tree/tree-metrics';
import { buildTreeRows } from '../../lib/tree/tree-rows';
import { toast } from '../../lib/workspace/toast';
import { useWorkspaceCommand } from '../../lib/workspace/use-workspace-command';
import { selectActiveTab, useStore } from '../../store/use-store';
import { PaneAction } from '../shared/pane-action';
import { TreeMinimap } from './tree-minimap';
import { TreeNode } from './tree-node';
import { TreePathMenu, type TreePathMenuTarget } from './tree-path-menu';
import { TreeSearchBar } from './tree-search-bar';
import { useTreeSearch } from './use-tree-search';
import { VirtualTree } from './virtual-tree';

const COPY_FEEDBACK_DURATION_MS = 1500;
/* ---------- 面板头部 / 各状态面板 ---------- */

const PREVIEW_TITLE = '预览';

const PaneHeader = ({ extra }: { extra?: ReactNode }) => (
  <div className="flex min-h-10 min-w-0 shrink-0 flex-wrap items-center gap-x-2 px-4 py-1 text-xs text-foreground/55">
    <Eye size={13} className="shrink-0" />
    <span className="shrink-0 whitespace-nowrap font-medium">{PREVIEW_TITLE}</span>
    <div className="panel-header-actions ml-auto flex min-w-0 flex-wrap justify-end gap-2">
      {extra}
    </div>
  </div>
);

export const TreeView = () => {
  const { getAriaShortcut } = useShortcutLabels();
  const activeTab = useStore(selectActiveTab);
  const result = activeTab.result;
  const data = result?.ok ? result.data : null;
  const stats = result?.ok ? result.stats : null;
  const { collapsed, touched } = activeTab;
  const shouldWrap = useStore(state => state.shouldWrap);
  const indentSize = useStore(state => state.indentSize);
  const treeTheme = useStore(state => state.treeTheme);
  const isDark = useStore(state => state.isDark);
  const treeSearchPosition = useStore(state => state.treeSearchPosition);
  const handleTreeSearchPositionChange = useStore(state => state.setTreeSearchPosition);
  const handleClear = useStore(state => state.clear);
  const handleToggleWrap = useStore(state => state.toggleWrap);
  const handleToggleNode = useStore(state => state.toggleCollapse);
  const handleToggleTreeCollapse = useStore(state => state.toggleTreeCollapse);
  const canCollapseFirstLevel = useMemo(
    () => collectFirstLevelContainerPaths(data).size > 0,
    [data],
  );
  const hasCollapsedNodes = collapsed.size > 0;
  const isLargeDocument = activeTab.input.length >= LARGE_INPUT_LENGTH || isLargeResult(result);
  const [pathMenuTarget, setPathMenuTarget] = useState<TreePathMenuTarget | null>(null);
  const handleOpenPathMenu = useCallback((target: TreePathMenuTarget) => {
    setPathMenuTarget(target);
  }, []);
  const handlePathMenuOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) setPathMenuTarget(null);
  }, []);
  const treeSearch = useTreeSearch({
    tabId: activeTab.id,
    input: activeTab.input,
    data,
    collapsed,
    isLargeDocument,
  });
  const minimapRows = useMemo(
    () =>
      result?.ok && !isLargeDocument
        ? buildTreeRows(data, treeSearch.effectiveCollapsed, treeSearch.forcedOpenPaths)
        : [],
    [result?.ok, isLargeDocument, data, treeSearch.effectiveCollapsed, treeSearch.forcedOpenPaths],
  );
  const treePaneRef = useRef<HTMLElement>(null);
  const handleCloseSearch = () => {
    treeSearch.handleClose();
    treePaneRef.current?.focus({ preventScroll: true });
  };
  const handleToggleSearch = () => {
    if (treeSearch.isOpen) handleCloseSearch();
    else treeSearch.handleOpen();
  };
  useWorkspaceCommand('toggleTreeSearch', handleToggleSearch);
  // 输入去抖期间仍展示同一份解析结果，不让旧树随每次击键、Toast 或主题开关重渲染。
  const treeContent = useMemo(
    () => (
      <TreeNode
        label={null}
        value={data}
        path={[]}
        collapsed={treeSearch.effectiveCollapsed}
        touched={touched}
        onToggle={handleToggleNode}
        indent={indentSize * TREE_INDENT_PIXEL_RATIO}
        forcedOpenPaths={treeSearch.forcedOpenPaths}
        searchMatchKeys={treeSearch.searchMatchKeys}
        activeSearchKey={treeSearch.activeEntry?.key}
        searchOptions={treeSearch.searchOptions}
        onOpenPathMenu={handleOpenPathMenu}
      />
    ),
    [
      data,
      treeSearch.effectiveCollapsed,
      treeSearch.forcedOpenPaths,
      treeSearch.searchMatchKeys,
      treeSearch.activeEntry?.key,
      treeSearch.searchOptions,
      touched,
      handleToggleNode,
      handleOpenPathMenu,
      indentSize,
    ],
  );
  const [isCopied, setIsCopied] = useState(false);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const treeScrollRef = useRef<HTMLDivElement>(null);
  const treeScrollBindingRef = useRef<ReturnType<typeof bindTreeTabScrollPosition> | null>(null);
  const treeStyle = {
    '--tree-indent-size': `${indentSize * TREE_INDENT_PIXEL_RATIO}px`,
    '--tree-line-number-width': `${Math.max(3, String(getTreeLineCount(data)).length)}ch`,
  } as CSSProperties;

  useLayoutEffect(() => {
    const element = treeScrollRef.current;
    if (!element) return;
    const binding = bindTreeTabScrollPosition(activeTab.id, element);
    treeScrollBindingRef.current = binding;
    return () => {
      binding();
      if (treeScrollBindingRef.current === binding) treeScrollBindingRef.current = null;
    };
  }, [activeTab.id, result, isLargeDocument]);
  const handleMinimapNavigateStart = useCallback(() => {
    treeScrollBindingRef.current?.interrupt();
  }, []);

  useLayoutEffect(() => {
    if (isLargeDocument || !treeSearch.activeEntry) return;
    const element = treeScrollRef.current;
    const activeRow = Array.from(
      element?.querySelectorAll<HTMLElement>('[data-node-key]') ?? [],
    ).find(row => row.dataset.nodeKey === treeSearch.activeEntry?.key);
    activeRow?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [isLargeDocument, treeSearch.activeEntry, treeSearch.effectiveCollapsed]);

  useEffect(
    () => () => {
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => setPathMenuTarget(null), [activeTab.id, data]);

  const handleCopy = async () => {
    if (!result?.ok) return;
    try {
      await navigator.clipboard.writeText(serializeForCopy(data, indentSize));
      setIsCopied(true);
      toast.success('已复制到剪贴板');
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setIsCopied(false);
        copyFeedbackTimerRef.current = null;
      }, COPY_FEEDBACK_DURATION_MS);
    } catch {
      /* 剪贴板不可用时静默 */
    }
  };
  useWorkspaceCommand('copyTree', handleCopy);
  useWorkspaceCommand('scrollTreeTop', () => {
    if (!isLargeDocument) treeScrollRef.current?.scrollTo({ top: 0 });
  });
  useWorkspaceCommand('scrollTreeBottom', () => {
    if (!isLargeDocument) {
      const element = treeScrollRef.current;
      element?.scrollTo({ top: element.scrollHeight });
    }
  });

  if (!result?.ok || !stats) return null;

  return (
    <section
      ref={treePaneRef}
      tabIndex={-1}
      aria-label={PREVIEW_TITLE}
      aria-keyshortcuts={
        !isLargeDocument
          ? `${getAriaShortcut('scrollTreeTop')} ${getAriaShortcut('scrollTreeBottom')}`
          : undefined
      }
      className="pane-responsive-actions relative flex h-full min-h-0 flex-col outline-none"
    >
      <PaneHeader
        extra={
          <>
            <PaneAction
              shortcut="searchTree"
              label="搜索"
              aria-label="搜索树节点"
              aria-pressed={treeSearch.isOpen}
              onPress={handleToggleSearch}
            >
              <Search size={14} />
            </PaneAction>
            <PaneAction
              shortcut="copyTree"
              label={isCopied ? '已复制' : '复制'}
              onPress={handleCopy}
            >
              <span className="relative inline-grid place-items-center">
                <Copy
                  size={14}
                  className={`col-start-1 row-start-1 transition-all duration-200 ${!isCopied ? 'scale-100 opacity-100' : 'scale-50 opacity-0'}`}
                />
                <Check
                  size={14}
                  className={`col-start-1 row-start-1 text-emerald-500 transition-all duration-200 ${isCopied ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-90 opacity-0'}`}
                />
              </span>
            </PaneAction>
            <PaneAction shortcut="clear" label="清空" onPress={handleClear}>
              <Trash2 size={14} />
            </PaneAction>
            <PaneAction
              shortcut="toggleWrap"
              label={shouldWrap ? '换行已开' : '换行已关'}
              className="tree-wrap-toggle"
              aria-label={shouldWrap ? '自动换行已开启，点击关闭' : '自动换行已关闭，点击开启'}
              aria-pressed={shouldWrap}
              onPress={handleToggleWrap}
            >
              <span className="relative inline-grid place-items-center">
                <WrapText
                  size={14}
                  className={`col-start-1 row-start-1 transition-all duration-200 ${shouldWrap ? 'rotate-0 opacity-100' : 'rotate-90 opacity-0'}`}
                />
                <ArrowLeftRight
                  size={14}
                  className={`col-start-1 row-start-1 transition-all duration-200 ${!shouldWrap ? 'rotate-0 opacity-100' : '-rotate-90 opacity-0'}`}
                />
              </span>
            </PaneAction>
            <PaneAction
              shortcut="toggleCollapse"
              label={hasCollapsedNodes ? '展开' : '折叠'}
              aria-label={hasCollapsedNodes ? '展开全部' : '折叠一级对象 / 数组'}
              isDisabled={!hasCollapsedNodes && !canCollapseFirstLevel}
              onPress={handleToggleTreeCollapse}
            >
              <span className="relative inline-grid place-items-center">
                <UnfoldVertical
                  size={14}
                  className={`col-start-1 row-start-1 transition-all duration-200 ${hasCollapsedNodes ? 'rotate-0 opacity-100' : 'rotate-180 opacity-0'}`}
                />
                <FoldVertical
                  size={14}
                  className={`col-start-1 row-start-1 transition-all duration-200 ${!hasCollapsedNodes ? 'rotate-0 opacity-100' : '-rotate-180 opacity-0'}`}
                />
              </span>
            </PaneAction>
          </>
        }
      />
      <TreeSearchBar
        anchorRef={treePaneRef}
        isOpen={treeSearch.isOpen}
        focusRequest={treeSearch.focusRequest}
        query={treeSearch.query}
        scope={treeSearch.scope}
        isCaseSensitive={treeSearch.isCaseSensitive}
        status={treeSearch.status}
        total={treeSearch.result.total}
        currentIndex={treeSearch.currentIndex}
        navigableCount={treeSearch.result.matches.length}
        position={treeSearchPosition}
        onQueryChange={treeSearch.setQuery}
        onScopeChange={treeSearch.setScope}
        onCaseSensitiveChange={treeSearch.setIsCaseSensitive}
        onPrevious={treeSearch.handlePrevious}
        onNext={treeSearch.handleNext}
        onClose={handleCloseSearch}
        onPositionChange={handleTreeSearchPositionChange}
      />
      {isLargeDocument ? (
        <VirtualTree
          key={activeTab.id}
          tabId={activeTab.id}
          result={result}
          collapsed={treeSearch.effectiveCollapsed}
          touched={touched}
          shouldWrap={shouldWrap}
          indent={indentSize * TREE_INDENT_PIXEL_RATIO}
          theme={treeTheme}
          paletteKey={`${treeTheme}:${isDark}`}
          style={treeStyle}
          onToggle={handleToggleNode}
          forcedOpenPaths={treeSearch.forcedOpenPaths}
          searchMatchKeys={treeSearch.searchMatchKeys}
          activeSearchKey={treeSearch.activeEntry?.key}
          searchOptions={treeSearch.searchOptions}
          onOpenPathMenu={handleOpenPathMenu}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div
            ref={treeScrollRef}
            role="region"
            aria-label="预览内容"
            className={`tree-body min-h-0 min-w-0 flex-1 overflow-auto px-4 ${shouldWrap ? 'tree-wrap' : 'tree-nowrap'}`}
            data-tree-theme={treeTheme}
            style={treeStyle}
          >
            {treeContent}
          </div>
          <TreeMinimap
            key={activeTab.id}
            rows={minimapRows}
            scrollRef={treeScrollRef}
            paletteKey={`${treeTheme}:${isDark}`}
            onNavigateStart={handleMinimapNavigateStart}
          />
        </div>
      )}
      <TreePathMenu target={pathMenuTarget} onOpenChange={handlePathMenuOpenChange} />
    </section>
  );
};

export const EmptyPane = ({ hint }: { hint: string }) => {
  return (
    <section aria-label={PREVIEW_TITLE} className="flex h-full min-h-0 flex-col">
      <PaneHeader />
      <div className="grid flex-1 place-items-center">
        <div className="flex flex-col items-center gap-2 text-foreground/35">
          <Eye size={22} />
          <p className="text-xs">{hint}</p>
        </div>
      </div>
    </section>
  );
};

export const ErrorPane = ({
  message,
  line,
  column,
}: {
  message: string;
  line?: number;
  column?: number;
}) => {
  return (
    <section aria-label={PREVIEW_TITLE} className="flex h-full min-h-0 flex-col">
      <PaneHeader />
      <div className="flex-1 overflow-auto p-4">
        <div className="rounded-xl bg-red-500/10 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-red-500">
            <OctagonAlert size={15} />
            解析失败
          </div>
          <p className="code-text-style mt-2 break-all font-mono text-xs leading-5 text-red-500/90">
            {message}
          </p>
          {line !== undefined && column !== undefined && (
            <p className="mt-2 text-xs text-foreground/60">
              位置：第 {line} 行 · 第 {column} 列
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
