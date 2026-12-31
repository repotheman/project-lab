import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'mint' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-foreground border border-primary hover:bg-[var(--lb-primary-hover)] disabled:bg-[var(--lb-disabled-bg)] disabled:border-[var(--lb-disabled-bg)] disabled:text-[var(--lb-disabled-text)]',
  mint:
    'bg-[#6bff91] text-[#111111] border border-[#36c95d] hover:bg-[#52f07b] disabled:opacity-50',
  secondary:
    'bg-card text-[var(--lb-text)] border border-[var(--lb-divider-strong)] hover:bg-[var(--lb-hover-bg)] hover:border-[var(--lb-divider-hover)] disabled:bg-[var(--lb-disabled-bg)] disabled:text-[var(--lb-disabled-text)] disabled:border-border',
  ghost:
    'bg-transparent text-[var(--lb-text)] border border-transparent hover:bg-[var(--lb-hover-bg)] hover:text-foreground disabled:opacity-50',
  danger:
    'bg-[var(--lb-vermilion-soft)] text-[var(--lb-vermilion-text)] border border-[var(--lb-vermilion-border)] hover:bg-[var(--lb-danger-hover)] disabled:opacity-50',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-2.5 py-1 text-xs rounded-[8px] gap-1.5',
  md: 'min-h-9.5 px-3.5 py-2 text-sm rounded-[8px] gap-2',
  lg: 'min-h-11 px-4 py-2.5 text-sm rounded-[10px] gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ComponentProps<'button'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}) {
  return (
    <button
      type={type}
      data-lb-control="true"
      data-lb-surface={variant === 'mint' ? 'fixed-light' : undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-medium leading-none transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}

export function IconButton({
  variant = 'ghost',
  size = 'sm',
  type = 'button',
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-label'> & {
  'aria-label': string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const dims: Record<ButtonSize, string> = {
    sm: 'size-8 rounded-[8px]',
    md: 'size-9.5 rounded-[8px]',
    lg: 'size-11 rounded-[10px]',
  };
  return (
    <button
      type={type}
      data-lb-control="true"
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed',
        variantClasses[variant],
        dims[size],
        className,
      )}
      {...props}
    />
  );
}
