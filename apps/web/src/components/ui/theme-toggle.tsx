'use client';

import type { KeyboardEvent } from 'react';
import { MonitorIcon, MoonIcon, SunIcon } from '../pilot/icons';
import { useTheme } from '../theme-provider';
import { THEME_MODES, type ThemeMode } from '../../lib/theme';

const OPTIONS: Array<{ value: ThemeMode; label: string; Icon: typeof SunIcon }> = [
  { value: 'light', label: 'Light theme', Icon: SunIcon },
  { value: 'dark', label: 'Dark theme', Icon: MoonIcon },
  { value: 'system', label: 'System theme', Icon: MonitorIcon },
];

export type ThemeToggleProps = {
  variant?: 'default' | 'compact';
  className?: string;
};

export function ThemeToggle({ variant = 'default', className = '' }: ThemeToggleProps) {
  const { mode, setMode } = useTheme();

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let targetIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIndex = (index + 1) % THEME_MODES.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIndex = (index - 1 + THEME_MODES.length) % THEME_MODES.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = THEME_MODES.length - 1;
    }
    if (targetIndex < 0) return;
    event.preventDefault();
    const nextMode = THEME_MODES[targetIndex];
    setMode(nextMode);
    const parent = event.currentTarget.parentElement;
    const nextBtn = parent?.querySelector<HTMLButtonElement>(`[data-theme-option="${nextMode}"]`);
    nextBtn?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      data-lb-theme-toggle=""
      className={`inline-flex items-center rounded-[8px] border border-border bg-[var(--lb-soft-grey)] p-0.5 print:hidden ${className}`.trim()}
    >
      {OPTIONS.map(({ value, label, Icon }, index) => {
        const selected = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            data-lb-control=""
            data-theme-option={value}
            tabIndex={selected ? 0 : -1}
            onClick={() => setMode(value)}
            onKeyDown={event => onKeyDown(event, index)}
            className={`inline-flex items-center justify-center rounded-[6px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--lb-ink)] ${
              variant === 'compact' ? 'h-6 w-6' : 'h-7 w-7'
            } ${
              selected
                ? 'bg-[var(--lb-surface-elevated)] text-[var(--lb-charcoal)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-[var(--lb-divider-strong)]'
                : 'text-[var(--lb-muted)] hover:text-[var(--lb-charcoal)]'
            }`}
          >
            <Icon size={variant === 'compact' ? 13 : 14} />
          </button>
        );
      })}
    </div>
  );
}
