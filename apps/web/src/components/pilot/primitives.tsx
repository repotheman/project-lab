import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'mint' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-black text-white border border-black hover:bg-[#1a1a1a] disabled:bg-[#d4d4d4] disabled:border-[#d4d4d4] disabled:text-[#59606a]',
  mint:
    'bg-[#6bff91] text-black border border-[#36c95d] hover:bg-[#52f07b] disabled:opacity-50',
  secondary:
    'bg-white text-[#1a1a1a] border border-[#d0d0d0] hover:bg-[#f5f5f5] hover:border-[#a8a8a8] disabled:opacity-50',
  ghost:
    'bg-transparent text-[#1a1a1a] border border-transparent hover:bg-[#f5f5f5] disabled:opacity-50',
  danger:
    'bg-[#fff1ee] text-[#b8220d] border border-[#f5b4aa] hover:bg-[#ffe4de] disabled:opacity-50',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-2.5 py-1 text-xs rounded-[8px] gap-1.5',
  md: 'min-h-9.5 px-3.5 py-2 text-sm rounded-[8px] gap-2',
  lg: 'min-h-11 px-4 py-2.5 text-sm rounded-[10px] gap-2',
};

export function PilotButton({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className,
  ...props
}: ComponentProps<'button'> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-medium leading-none transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-not-allowed',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}

type BadgeTone = 'neutral' | 'mint' | 'forest' | 'warning' | 'danger' | 'stone' | 'acid';

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-[#f5f5f5] text-[#1a1a1a] border-[#e6e6e6]',
  mint: 'bg-[#6bff91] text-black border-[#36c95d]',
  forest: 'bg-[#eaf2f0] text-[#1c3b36] border-[#bdd4cf]',
  warning: 'bg-[#fff9e6] text-[#6e5000] border-[#e5c65c]',
  danger: 'bg-[#fff1ee] text-[#b8220d] border-[#f5b4aa]',
  stone: 'bg-[#f6f2ee] text-[#1a1a1a] border-[#dfd5cb]',
  acid: 'bg-[#bfff04] text-black border-[#9cd100]',
};

export function PilotBadge({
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

type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const alertTones: Record<AlertTone, string> = {
  info: 'bg-[#f5f5f5] text-[#1a1a1a] border-[#e6e6e6]',
  success: 'bg-[#ebfff0] text-[#14472a] border-[#8ee5a4]',
  warning: 'bg-[#fff9e6] text-[#6e5000] border-[#e5c65c]',
  danger: 'bg-[#fff1ee] text-[#b8220d] border-[#f5b4aa]',
};

export function PilotAlert({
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

export function PilotEmptyState({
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
        'flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#d0d0d0] bg-[#fafafa] px-6 py-8 text-center',
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex size-9 items-center justify-center rounded-full border border-[#e6e6e6] bg-white text-[#59606a]">
          {icon}
        </div>
      )}
      <p className="text-sm font-medium text-[#1a1a1a]">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-5 text-[#59606a]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
