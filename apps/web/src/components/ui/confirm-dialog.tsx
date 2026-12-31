'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './button';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      cancelRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="lb-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-[12px] border border-border bg-[var(--lb-surface-elevated)] p-0 text-foreground shadow-[var(--lb-shadow-overlay)]"
    >
      <div className="space-y-2 px-5 pt-5 pb-4">
        <h2 id={titleId} className="text-base font-semibold text-foreground">
          {title}
        </h2>
        {description && (
          <p id={descId} className="text-sm leading-5 text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-[var(--lb-surface-subtle)] px-5 py-3 rounded-b-[12px]">
        <button
          ref={cancelRef}
          type="button"
          data-lb-control="true"
          disabled={busy}
          onClick={onCancel}
          className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--lb-divider-strong)] bg-card px-3.5 py-1.5 text-sm font-medium text-[var(--lb-text)] hover:bg-[var(--lb-hover-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <Button
          variant={tone === 'danger' ? 'danger' : 'primary'}
          size="md"
          loading={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
