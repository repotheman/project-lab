import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { AlertTriangleIcon, RefreshIcon } from '@/components/pilot/icons';
import { Button } from './button';

export type BadgeTone = 'neutral' | 'mint' | 'forest' | 'warning' | 'danger' | 'stone' | 'acid';

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--lb-soft-grey)] text-[var(--lb-text)] border-border',
  mint: 'bg-[#6bff91] text-[#111111] border-[#36c95d]',
  forest: 'bg-[var(--lb-forest-soft)] text-[var(--lb-info-text)] border-[var(--lb-forest-border)]',
  warning: 'bg-[var(--lb-amber-bg)] text-[var(--lb-amber-text)] border-[var(--lb-amber-border)]',
  danger: 'bg-[var(--lb-vermilion-soft)] text-[var(--lb-vermilion-text)] border-[var(--lb-vermilion-border)]',
  stone: 'bg-[var(--lb-stone-soft)] text-[var(--lb-text)] border-[var(--lb-stone)]',
  acid: 'bg-[#bfff04] text-[#111111] border-[#9cd100]',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      data-lb-surface={tone === 'mint' || tone === 'acid' ? 'fixed-light' : undefined}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-[0.01em]',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const alertTones: Record<AlertTone, string> = {
  info: 'bg-[var(--lb-soft-grey)] text-[var(--lb-text)] border-border',
  success: 'bg-mint-soft text-success border-[var(--lb-success-border)]',
  warning: 'bg-[var(--lb-amber-bg)] text-[var(--lb-amber-text)] border-[var(--lb-amber-border)]',
  danger: 'bg-[var(--lb-vermilion-soft)] text-[var(--lb-vermilion-text)] border-[var(--lb-vermilion-border)]',
};

export function Alert({
  tone = 'info',
  role,
  id,
  tabIndex,
  className,
  icon,
  children,
}: {
  tone?: AlertTone;
  role?: 'alert' | 'status';
  id?: string;
  tabIndex?: number;
  className?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role={role}
      data-tone={tone}
      tabIndex={tabIndex}
      className={cn(
        'flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-sm leading-5',
        alertTones[tone],
        className,
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--lb-divider-strong)] bg-[var(--lb-surface-subtle)] px-6 py-8 text-center',
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
          {icon}
        </div>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingState({
  label = 'Loading…',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex items-center gap-2.5 py-6 text-sm text-muted-foreground', className)}
    >
      <span
        aria-hidden="true"
        className="size-4 animate-spin rounded-full border-2 border-[var(--lb-divider-strong)] border-t-foreground"
      />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load this view',
  message,
  onRetry,
  retryLabel = 'Try again',
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <Alert
      tone="danger"
      role="alert"
      icon={<AlertTriangleIcon size={16} />}
      className={cn('items-center justify-between gap-4 py-3', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs leading-5">{message}</p>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RefreshIcon size={13} />
            {retryLabel}
          </Button>
        )}
      </div>
    </Alert>
  );
}
