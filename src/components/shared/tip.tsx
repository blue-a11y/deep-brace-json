import type { ComponentProps, ReactNode } from 'react';
import { Tooltip } from '@heroui/react';

type TipProps = {
  label: ReactNode;
  children: ReactNode;
  isChildTrigger?: boolean;
  triggerClassName?: string;
} & Pick<ComponentProps<typeof Tooltip>, 'isOpen' | 'onOpenChange'>;

/** v3 Tooltip compound 结构的便捷封装 */
export const Tip = ({
  label,
  children,
  isChildTrigger,
  triggerClassName,
  ...tooltipProps
}: TipProps) => {
  return (
    <Tooltip delay={300} {...tooltipProps}>
      {isChildTrigger ? (
        children
      ) : (
        <Tooltip.Trigger className={triggerClassName}>{children}</Tooltip.Trigger>
      )}
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
};
