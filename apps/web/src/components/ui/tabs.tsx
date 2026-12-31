'use client';

import { useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export type TabItem<T extends string = string> = {
  id: T;
  label: string;
  badge?: string | number;
  disabled?: boolean;
};

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'underline',
  className,
}: {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  variant?: 'underline' | 'pill';
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabledIndices = items
    .map((item, idx) => (item.disabled ? -1 : idx))
    .filter(idx => idx >= 0);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!enabledIndices.length) return;
    const pos = enabledIndices.indexOf(currentIndex);
    let targetPos = -1;
    if (event.key === 'ArrowRight') targetPos = (pos + 1) % enabledIndices.length;
    else if (event.key === 'ArrowLeft') targetPos = (pos - 1 + enabledIndices.length) % enabledIndices.length;
    else if (event.key === 'Home') targetPos = 0;
    else if (event.key === 'End') targetPos = enabledIndices.length - 1;
    if (targetPos < 0) return;
    event.preventDefault();
    const targetIdx = enabledIndices[targetPos];
    onChange(items[targetIdx].id);
    refs.current[targetIdx]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        variant === 'pill'
          ? 'inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-[var(--lb-soft-grey)] p-1'
          : 'flex flex-wrap items-center gap-1 border-b border-border',
        className,
      )}
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={el => { refs.current[idx] = el; }}
            type="button"
            role="tab"
            data-lb-control="true"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={e => handleKeyDown(e, idx)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
              variant === 'pill'
                ? active
                  ? 'min-h-8 rounded-full bg-primary px-3.5 text-primary-foreground'
                  : 'min-h-8 rounded-full px-3.5 text-[var(--lb-text)] hover:bg-card'
                : active
                  ? '-mb-px border-b-2 border-foreground px-3 py-2 text-foreground'
                  : '-mb-px border-b-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground',
            )}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  'lb-tabular rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none',
                  active && variant === 'pill'
                    ? 'bg-current/15 text-primary-foreground'
                    : 'bg-[var(--lb-hover-bg)] text-muted-foreground',
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
