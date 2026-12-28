import { useState, type MouseEvent } from 'react';

type TruncatedTextProps = {
  children: string;
  className?: string;
  role?: 'status';
  title?: string;
};

/** 标签和搜索计数只在省略时补全文，额外的操作说明优先。 */
export const TruncatedText = ({ children, className, role, title }: TruncatedTextProps) => {
  const [isTruncated, setIsTruncated] = useState(false);
  const handleMouseEnter = ({ currentTarget }: MouseEvent<HTMLSpanElement>) => {
    setIsTruncated(currentTarget.scrollWidth > currentTarget.clientWidth);
  };
  return (
    <span
      role={role}
      className={`truncate ${className ?? ''}`}
      title={title ?? (isTruncated ? children : undefined)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={() => setIsTruncated(false)}
    >
      {children}
    </span>
  );
};
