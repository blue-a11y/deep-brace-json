import { useRef, useState } from 'react';

/** 只在请求打开时测量，避免给每个树节点挂载尺寸监听器。 */
export const useOverflowTooltip = (hasPreviewEllipsis = false) => {
  const textRef = useRef<HTMLSpanElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const handleOpenChange = (shouldOpen: boolean) => {
    const element = textRef.current;
    setIsOpen(
      shouldOpen &&
        (hasPreviewEllipsis || (element !== null && element.scrollWidth > element.clientWidth)),
    );
  };
  return { textRef, tooltipProps: { isOpen, onOpenChange: handleOpenChange } };
};
