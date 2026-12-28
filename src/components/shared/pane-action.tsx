import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@heroui/react';
import type { ShortcutId } from '../../lib/shortcuts/shortcuts';
import { useShortcutLabels } from '../../lib/shortcuts/use-shortcut-labels';
import { ShortcutHint } from '../shortcuts/shortcut-hint';
import { Tip } from './tip';

type PaneActionProps = Pick<
  ComponentProps<typeof Button>,
  'aria-label' | 'aria-pressed' | 'className' | 'isDisabled' | 'onPress'
> & {
  children: ReactNode;
  label: string;
  shortcut: ShortcutId;
};

export const PaneAction = ({ children, label, shortcut, ...props }: PaneActionProps) => {
  const { getAriaShortcut, getShortcutRef } = useShortcutLabels();
  const labelRef = useRef<HTMLSpanElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  // 以容器查询控制的文字是否可见为准，左右分栏各自判断。
  const handleOpenChange = (shouldOpen: boolean) => {
    setIsOpen(shouldOpen && labelRef.current?.offsetWidth === 0);
  };

  useEffect(() => {
    const element = labelRef.current;
    if (!isOpen || !element) return;
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth > 0) setIsOpen(false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [isOpen]);

  return (
    <Tip
      isChildTrigger
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      label={<ShortcutHint shortcut={shortcut}>{label}</ShortcutHint>}
    >
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        aria-keyshortcuts={getAriaShortcut(shortcut)}
        ref={getShortcutRef(shortcut)}
        {...props}
      >
        {children}
        <span ref={labelRef} className="pane-action-label">
          {label}
        </span>
      </Button>
    </Tip>
  );
};
