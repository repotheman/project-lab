import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CloseIcon, SearchIcon } from '@/components/pilot/icons';

const controlBase =
  'w-full rounded-[8px] border border-[var(--lb-divider-strong)] bg-[var(--lb-input-bg)] text-sm text-foreground placeholder:text-[var(--lb-placeholder)] transition-colors focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-[var(--lb-disabled-bg)] disabled:text-[var(--lb-disabled-text)] aria-[invalid=true]:border-vermilion';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(controlBase, 'h-9.5 px-3', className)} {...props} />;
}

export function SearchInput({
  className,
  value,
  onClear,
  shortcutHint,
  ...props
}: ComponentProps<'input'> & {
  onClear?: () => void;
  shortcutHint?: string;
}) {
  const hasValue = typeof value === 'string' && value.length > 0;
  return (
    <span className="relative block w-full">
      <SearchIcon
        size={15}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        type="search"
        value={value}
        className={cn(controlBase, 'h-9.5 pl-9 pr-10', className)}
        {...props}
      />
      {!hasValue && shortcutHint && (
        <kbd
          aria-hidden="true"
          className="lb-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[var(--lb-divider-strong)] bg-[var(--lb-soft-grey)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
        >
          {shortcutHint}
        </kbd>
      )}
      {hasValue && onClear && (
        <button
          type="button"
          data-lb-control="true"
          aria-label="Clear search"
          onClick={onClear}
          className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-[8px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <CloseIcon size={13} />
        </button>
      )}
    </span>
  );
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(controlBase, 'h-9.5 px-2.5', className)} {...props} />;
}

export function Textarea({ className, rows = 3, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={rows} className={cn(controlBase, 'px-3 py-2', className)} {...props} />;
}

export function Checkbox({
  label,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { label?: ReactNode }) {
  if (!label) {
    return (
      <input
        type="checkbox"
        className={cn(
          'size-4 shrink-0 cursor-pointer rounded border border-[var(--lb-divider-strong)] accent-[var(--lb-primary-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      />
    );
  }
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-normal text-foreground">
      <input
        type="checkbox"
        className={cn(
          'size-4 shrink-0 cursor-pointer rounded border border-[var(--lb-divider-strong)] accent-[var(--lb-primary-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <label
        htmlFor={htmlFor}
        className="text-[13px] font-medium text-foreground"
      >
        {label}
        {required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p role="alert" data-tone="danger" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
