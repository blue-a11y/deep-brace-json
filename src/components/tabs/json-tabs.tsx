import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type Key,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefCallback,
} from 'react';
import { Button, Dropdown, Popover, Tabs } from '@heroui/react';
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  Braces,
  ChevronsDown,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUp,
  CircleX,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import { useShortcutLabels } from '../../lib/shortcuts/use-shortcut-labels';
import {
  closeTabWithUndo,
  getTabDisplayTitle,
  handleTabCloseMenuAction,
  openNewTab,
  openTabRelative,
  type TabCloseMenuAction,
} from '../../lib/workspace/tab-actions';
import { useWorkspaceCommand } from '../../lib/workspace/use-workspace-command';
import { useStore, type JsonTab } from '../../store/use-store';
import { TruncatedText } from '../shared/truncated-text';
import { ShortcutKbd } from '../shortcuts/shortcut-hint';
import { useTabListMotion } from './use-tab-list-motion';

type JsonTabItemProps = {
  tab: JsonTab;
  index: number;
  isCloseDisabled: boolean;
  isIndicatorSelected: boolean;
  tabRef?: RefCallback<HTMLDivElement>;
  onClose: (tab: JsonTab, index: number) => void;
  onOpenContextMenu: (tab: JsonTab, x: number, y: number) => void;
};

const JsonTabItem = ({
  tab,
  index,
  isCloseDisabled,
  isIndicatorSelected,
  tabRef,
  onClose,
  onOpenContextMenu,
}: JsonTabItemProps) => {
  const { getAriaShortcut, getShortcutRef } = useShortcutLabels();
  const displayTitle = getTabDisplayTitle(tab, index);
  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };
  const handleClose = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onClose(tab, index);
  };
  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    onOpenContextMenu(tab, event.clientX, event.clientY);
  };

  return (
    <Tabs.Tab
      ref={tabRef}
      id={tab.id}
      aria-label={displayTitle}
      className="h-7 w-auto flex-none scroll-mx-10 gap-1 rounded-lg pr-1 pl-2.5 text-foreground/65 only:pr-2.5 hover:bg-foreground/5 hover:opacity-100 data-[selected=true]:bg-transparent data-[selected=true]:text-blue-700 dark:data-[selected=true]:text-blue-300"
      onContextMenu={handleContextMenu}
    >
      <span data-tab-label className="flex min-w-0 items-center gap-1.5 overflow-hidden">
        <Braces size={12} className="shrink-0" />
        <TruncatedText className="max-w-32 min-w-0 text-[13px]">{displayTitle}</TruncatedText>
      </span>
      <button
        type="button"
        aria-label={`关闭 ${displayTitle}`}
        aria-keyshortcuts={getAriaShortcut('closeTab')}
        ref={getShortcutRef('closeTab')}
        disabled={isCloseDisabled}
        className="grid size-6 shrink-0 place-items-center rounded-full text-foreground/55 transition-[color,background-color,opacity] hover:bg-foreground/10 hover:text-foreground disabled:hidden motion-reduce:transition-none"
        onPointerDown={handlePointerDown}
        onClick={handleClose}
      >
        <X size={12} />
      </button>
      <Tabs.Indicator
        isSelected={isIndicatorSelected}
        className="rounded-[inherit] bg-accent/10 shadow-none dark:bg-accent/20"
      />
    </Tabs.Tab>
  );
};

type TabContextMenuState = {
  tabId: string;
  x: number;
  y: number;
};

type TabRenamePopoverState = TabContextMenuState;

export const JsonTabs = () => {
  const { getAriaShortcut, getShortcutRef } = useShortcutLabels();
  const tabs = useStore(state => state.tabs);
  const { listRef, addRef, revealTab, handleAddPressChange } = useTabListMotion(tabs.length);
  const activeTabId = useStore(state => state.activeTabId);
  const setActiveTab = useStore(state => state.setActiveTab);
  const renameTab = useStore(state => state.renameTab);
  const isFocusMode = useStore(state => state.isFocusMode);
  const handleToggleFocusMode = useStore(state => state.toggleFocusMode);
  const toolbarLabel = isFocusMode ? '展开工具栏' : '收起工具栏';
  const handleSelectionChange = (key: Key) => setActiveTab(String(key));
  const handleCloseTab = (tab: JsonTab) => closeTabWithUndo(tab.id);
  const handleNewTab = () => openNewTab();
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const contextMenuRef = useRef<TabContextMenuState | null>(null);
  const [renamePopover, setRenamePopover] = useState<TabRenamePopoverState | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const activeTabRef = useRef<HTMLDivElement>(null);
  const [indicatorTabId, setIndicatorTabId] = useState(activeTabId);
  // 当前标签挂载或切换时，确保它在横向滚动区域内可见。
  const handleActiveTabRef = useCallback(
    (element: HTMLDivElement | null) => {
      activeTabRef.current = element;
      if (!element) return;
      // 快捷键切换时只跟随标签内的焦点，保留编辑器和其它控件的焦点行为。
      const focusedTab = document.activeElement?.closest('[role="tab"]');
      if (focusedTab && focusedTab !== element && listRef.current?.contains(focusedTab)) {
        element.focus({ preventScroll: true });
      }
      revealTab(element);
      // 新标签进入集合后再交接指示器，保留旧标签的动画起点。
      setIndicatorTabId(activeTabId);
    },
    [activeTabId, listRef, revealTab],
  );
  useWorkspaceCommand('focusActiveTab', () => activeTabRef.current?.focus({ preventScroll: true }));
  const renameReturnFocusFrameRef = useRef(0);
  const handleStartRename = (target: TabRenamePopoverState) => {
    const tabIndex = tabs.findIndex(tab => tab.id === target.tabId);
    const tab = tabs[tabIndex];
    if (!tab) return;
    setRenamePopover(target);
    setRenameDraft(getTabDisplayTitle(tab, tabIndex));
  };
  useWorkspaceCommand('renameTab', () => {
    const bounds = activeTabRef.current?.getBoundingClientRect();
    if (bounds) handleStartRename({ tabId: activeTabId, x: bounds.left, y: bounds.bottom });
  });
  useEffect(() => {
    if (!renamePopover) return;
    let frameId = 0;
    const focusInput = () => {
      if (document.querySelector('[data-slot="dropdown-popover"][data-exiting]')) {
        frameId = requestAnimationFrame(focusInput);
        return;
      }
      renameInputRef.current?.select();
    };
    frameId = requestAnimationFrame(focusInput);
    return () => cancelAnimationFrame(frameId);
  }, [renamePopover]);

  useEffect(
    () => () => {
      cancelAnimationFrame(renameReturnFocusFrameRef.current);
    },
    [],
  );

  // 菜单打开期间在捕获阶段接管全局右键:再右键一律关闭自定义菜单,并阻止唤出系统菜单。
  useEffect(() => {
    if (!contextMenu) return;
    const handleDocumentContextMenu = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      contextMenuRef.current = null;
      setContextMenu(null);
    };
    document.addEventListener('contextmenu', handleDocumentContextMenu, true);
    return () => document.removeEventListener('contextmenu', handleDocumentContextMenu, true);
  }, [contextMenu]);

  const handleOpenContextMenu = (tab: JsonTab, x: number, y: number) => {
    const nextContextMenu = { tabId: tab.id, x, y };
    contextMenuRef.current = nextContextMenu;
    setContextMenu(nextContextMenu);
  };
  const handleContextMenuKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
    const targetElement = event.target instanceof HTMLElement ? event.target : null;
    const tabElement = targetElement?.closest<HTMLElement>('[role="tab"]');
    if (!tabElement || !event.currentTarget.contains(tabElement)) return;
    const tabElements = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
    );
    const tab = tabs[tabElements.indexOf(tabElement)];
    if (!tab) return;

    event.preventDefault();
    const bounds = tabElement.getBoundingClientRect();
    handleOpenContextMenu(tab, bounds.left + bounds.width / 2, bounds.bottom);
  };
  const handleContextMenuOpenChange = (isOpen: boolean) => {
    if (!isOpen) setContextMenu(null);
  };
  const handleContextMenuAction = (key: Key) => {
    const currentContextMenu = contextMenuRef.current;
    if (!currentContextMenu) return;
    const action = String(key);
    if (action === 'rename') {
      setContextMenu(null);
      handleStartRename(currentContextMenu);
      contextMenuRef.current = null;
      return;
    }
    if (action === 'insert-left' || action === 'insert-right') {
      openTabRelative(currentContextMenu.tabId, action === 'insert-left' ? 'left' : 'right');
      contextMenuRef.current = null;
      setContextMenu(null);
      return;
    }
    handleTabCloseMenuAction(currentContextMenu.tabId, action as TabCloseMenuAction);
    contextMenuRef.current = null;
    setContextMenu(null);
  };
  const handleRenameCancel = () => {
    setRenamePopover(null);
    setRenameDraft('');
    cancelAnimationFrame(renameReturnFocusFrameRef.current);
    const settleRenameFocus = () => {
      if (document.querySelector('[data-slot="popover-dialog"]')) {
        renameReturnFocusFrameRef.current = requestAnimationFrame(settleRenameFocus);
        return;
      }
      activeTabRef.current?.focus();
    };
    renameReturnFocusFrameRef.current = requestAnimationFrame(settleRenameFocus);
  };
  const handleRenameChange = (title: string) => setRenameDraft(title);
  const handleRenameSubmit = () => {
    if (!renamePopover || !renameTab(renamePopover.tabId, renameDraft)) return;
    handleRenameCancel();
  };
  const handleRenamePopoverOpenChange = (isOpen: boolean) => {
    if (!isOpen) handleRenameCancel();
  };
  const handleRenameFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handleRenameSubmit();
  };
  const isRenameInvalid = renameDraft.trim().length === 0;
  const contextMenuTabIndex = contextMenu
    ? tabs.findIndex(tab => tab.id === contextMenu.tabId)
    : -1;
  const contextMenuTitle =
    contextMenuTabIndex >= 0
      ? getTabDisplayTitle(tabs[contextMenuTabIndex], contextMenuTabIndex)
      : '';

  return (
    <nav
      aria-label="JSON 标签"
      data-focus-mode={isFocusMode}
      className="workspace-tabs relative flex min-w-0 items-center gap-3 px-1"
      onKeyDownCapture={handleContextMenuKeyDown}
    >
      <Tabs
        ref={listRef}
        selectedKey={activeTabId}
        className="json-tabs min-w-0"
        onSelectionChange={handleSelectionChange}
      >
        <Tabs.ListContainer className="rounded-none bg-transparent">
          <Tabs.List aria-label="已打开的 JSON" className="gap-1 p-0">
            {tabs.map((tab, index) => (
              <JsonTabItem
                key={tab.id}
                tab={tab}
                index={index}
                isCloseDisabled={tabs.length === 1}
                isIndicatorSelected={indicatorTabId === tab.id}
                tabRef={activeTabId === tab.id ? handleActiveTabRef : undefined}
                onClose={handleCloseTab}
                onOpenContextMenu={handleOpenContextMenu}
              />
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      <Dropdown isOpen={contextMenu !== null} onOpenChange={handleContextMenuOpenChange}>
        <Dropdown.Trigger
          aria-hidden="true"
          excludeFromTabOrder
          className="pointer-events-none fixed size-px opacity-0"
          style={{ left: contextMenu?.x ?? 0, top: contextMenu?.y ?? 0 }}
        />
        <Dropdown.Popover placement="bottom start">
          <Dropdown.Menu
            aria-label={`${contextMenuTitle} 标签菜单`}
            className="min-w-52"
            onAction={handleContextMenuAction}
          >
            <Dropdown.Item
              id="rename"
              textValue="重命名"
              aria-label="重命名"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('renameTab') : undefined
              }
              ref={getShortcutRef(contextMenu?.tabId === activeTabId ? 'renameTab' : undefined)}
            >
              <Pencil size={16} />
              <span>重命名</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd shortcut="renameTab" className="ml-auto text-xs" variant="light" />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="insert-left"
              textValue="向左添加标签"
              aria-label="向左添加标签"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('insertTabLeft') : undefined
              }
              ref={getShortcutRef(contextMenu?.tabId === activeTabId ? 'insertTabLeft' : undefined)}
              isDisabled={contextMenuTabIndex < 0}
            >
              <BetweenHorizontalStart size={16} />
              <span>向左添加标签</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd shortcut="insertTabLeft" className="ml-auto text-xs" variant="light" />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="insert-right"
              textValue="向右添加标签"
              aria-label="向右添加标签"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('insertTabRight') : undefined
              }
              ref={getShortcutRef(
                contextMenu?.tabId === activeTabId ? 'insertTabRight' : undefined,
              )}
              isDisabled={contextMenuTabIndex < 0}
            >
              <BetweenHorizontalEnd size={16} />
              <span>向右添加标签</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd
                  shortcut="insertTabRight"
                  className="ml-auto text-xs"
                  variant="light"
                />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="close"
              textValue="关闭"
              aria-label="关闭"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('closeTab') : undefined
              }
              ref={getShortcutRef(contextMenu?.tabId === activeTabId ? 'closeTab' : undefined)}
              isDisabled={tabs.length === 1}
            >
              <X size={16} />
              <span>关闭</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd shortcut="closeTab" className="ml-auto text-xs" variant="light" />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="close-left"
              textValue="关闭左侧全部"
              aria-label="关闭左侧全部"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('closeTabsLeft') : undefined
              }
              ref={getShortcutRef(contextMenu?.tabId === activeTabId ? 'closeTabsLeft' : undefined)}
              isDisabled={contextMenuTabIndex <= 0}
            >
              <ChevronsLeft size={16} />
              <span>关闭左侧全部</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd shortcut="closeTabsLeft" className="ml-auto text-xs" variant="light" />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="close-right"
              textValue="关闭右侧全部"
              aria-label="关闭右侧全部"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('closeTabsRight') : undefined
              }
              ref={getShortcutRef(
                contextMenu?.tabId === activeTabId ? 'closeTabsRight' : undefined,
              )}
              isDisabled={contextMenuTabIndex < 0 || contextMenuTabIndex === tabs.length - 1}
            >
              <ChevronsRight size={16} />
              <span>关闭右侧全部</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd
                  shortcut="closeTabsRight"
                  className="ml-auto text-xs"
                  variant="light"
                />
              )}
            </Dropdown.Item>
            <Dropdown.Item
              id="close-others"
              textValue="关闭其它全部"
              aria-label="关闭其它全部"
              aria-keyshortcuts={
                contextMenu?.tabId === activeTabId ? getAriaShortcut('closeOtherTabs') : undefined
              }
              ref={getShortcutRef(
                contextMenu?.tabId === activeTabId ? 'closeOtherTabs' : undefined,
              )}
              isDisabled={tabs.length === 1}
            >
              <CircleX size={16} />
              <span>关闭其它全部</span>
              {contextMenu?.tabId === activeTabId && (
                <ShortcutKbd
                  shortcut="closeOtherTabs"
                  className="ml-auto text-xs"
                  variant="light"
                />
              )}
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <Popover.Root isOpen={renamePopover !== null} onOpenChange={handleRenamePopoverOpenChange}>
        <Popover.Trigger
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none fixed size-px opacity-0"
          style={{ left: renamePopover?.x ?? 0, top: renamePopover?.y ?? 0 }}
        />
        <Popover.Content placement="bottom start" offset={8} className="w-72">
          <Popover.Arrow />
          <Popover.Dialog className="p-4 outline-none">
            <Popover.Heading className="flex items-center gap-2 text-sm font-semibold">
              <Pencil size={15} className="text-primary" />
              重命名标签
            </Popover.Heading>
            <form className="mt-3" onSubmit={handleRenameFormSubmit}>
              <label htmlFor="tab-rename-input" className="text-xs font-medium text-muted">
                标签名称
              </label>
              <input
                ref={renameInputRef}
                id="tab-rename-input"
                value={renameDraft}
                aria-invalid={isRenameInvalid || undefined}
                autoComplete="off"
                className="mt-1.5 h-9 w-full rounded-xl border border-default bg-background px-3 text-sm outline-none transition-colors focus:border-primary aria-invalid:border-danger"
                onChange={event => handleRenameChange(event.currentTarget.value)}
              />
              {isRenameInvalid ? (
                <p className="mt-1.5 text-xs text-danger">标签名称不能为空</p>
              ) : null}
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" size="sm" variant="tertiary" onPress={handleRenameCancel}>
                  取消
                </Button>
                <Button type="submit" size="sm" variant="primary" isDisabled={isRenameInvalid}>
                  保存
                </Button>
              </div>
            </form>
          </Popover.Dialog>
        </Popover.Content>
      </Popover.Root>
      <Button
        isIconOnly
        size="sm"
        aria-label="新建标签"
        variant="ghost"
        aria-keyshortcuts={getAriaShortcut('newTab')}
        ref={element => {
          addRef.current = element;
          getShortcutRef('newTab')(element);
        }}
        className="size-7 shrink-0 rounded-lg bg-accent/10 text-blue-700 hover:bg-accent/15 active:bg-accent/20 dark:bg-accent/20 dark:text-blue-300 dark:hover:bg-accent/25 dark:active:bg-accent/30"
        onPressChange={handleAddPressChange}
        onPress={handleNewTab}
      >
        <Plus className="size-3.5" strokeWidth={2.25} />
      </Button>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={toolbarLabel}
        aria-controls="workspace-toolbar"
        aria-expanded={!isFocusMode}
        className="ml-auto size-7 shrink-0 rounded-lg text-foreground/65 hover:bg-foreground/5 hover:text-foreground"
        onPress={handleToggleFocusMode}
      >
        {isFocusMode ? <ChevronsDown size={18} /> : <ChevronsUp size={18} />}
      </Button>
    </nav>
  );
};
