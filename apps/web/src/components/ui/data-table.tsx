import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export function DataTable({
  ariaLabel,
  className,
  children,
}: {
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'lb-scroll-region overflow-x-auto rounded-[10px] border border-border bg-card',
        className,
      )}
      tabIndex={0}
      role="region"
      aria-label={ariaLabel}
    >
      <table className="w-full border-collapse text-left text-sm text-foreground">
        {children}
      </table>
    </div>
  );
}

export function DataTableFooter({
  page,
  hasNext,
  totalLabel,
  onPrev,
  onNext,
  className,
}: {
  page: number;
  hasNext: boolean;
  totalLabel?: string;
  onPrev: () => void;
  onNext: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[var(--lb-surface-subtle)] px-4 py-2.5 text-xs text-muted-foreground',
        className,
      )}
    >
      <span className="lb-mono">
        Page {page + 1}
        {totalLabel ? ` · ${totalLabel}` : ''}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 0} onClick={onPrev}>
          Previous
        </Button>
        <Button variant="secondary" size="sm" disabled={!hasNext} onClick={onNext}>
          Next
        </Button>
      </div>
    </div>
  );
}
