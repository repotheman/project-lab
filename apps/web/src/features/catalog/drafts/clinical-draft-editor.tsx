'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  DraftApiError,
  appendClinicalDraft,
  fetchDraftHistory,
  formatDraftError,
  isAccessLossError,
  isConflictError,
} from './api';
import { DraftSnapshotView, formatUtcTimestamp } from './draft-snapshot-view';
import { ParameterEditor } from './parameter-editor';
import {
  blankDraftForm,
  clinicalDraftFormSchema,
  emptyParameter,
  fromDraftRecord,
  toCreateDraftPayload,
  type ClinicalDraftFormValues,
} from './schema';
import type {
  ClinicalDraftRecord,
  DraftDepartmentOption,
  DraftPage,
  DraftTestTarget,
} from './types';

const PRIMARY_BUTTON_CLASS =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60';
const SECONDARY_BUTTON_CLASS =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50';
const INPUT_CLASS =
  'rounded border border-border bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const HISTORY_PAGE_SIZE = 10;

export interface ClinicalDraftEditorProps {
  loadLatest?: boolean;
  revision: string;
  organizationPermissions: ReadonlyArray<string>;
  test: DraftTestTarget;
  departments: ReadonlyArray<DraftDepartmentOption>;
  onDirtyChange?: (dirty: boolean) => void;
  onClose: () => void;
}

export function ClinicalDraftEditor({
  loadLatest = false,
  revision,
  organizationPermissions,
  test,
  departments,
  onDirtyChange,
  onClose,
}: ClinicalDraftEditorProps) {
  // Dual explicit organization grants required; branch permissions never qualify.
  const hasDualOrgGrant =
    organizationPermissions.includes('catalog.read') &&
    organizationPermissions.includes('catalog.manage');
  const isEligible = hasDualOrgGrant && !test.active;

  const queryClient = useQueryClient();
  const [historyPage, setHistoryPage] = useState(0);
  const [selectedSnapshot, setSelectedSnapshot] = useState<ClinicalDraftRecord | null>(null);
  const [baseRevision, setBaseRevision] = useState<number | null>(null);
  const [conflictActive, setConflictActive] = useState(false);
  const [conflictReloadedPage, setConflictReloadedPage] = useState<DraftPage | null>(null);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);
  const [conflictReloadError, setConflictReloadError] = useState('');
  const [accessLost, setAccessLost] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorText, setErrorText] = useState('');

  const mountedRef = useRef(true);
  const contextEpochRef = useRef(0);
  const conflictEpochRef = useRef(0);
  const reloadAbortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const retryRef = useRef<{ digest: string; key: string }>({ digest: '', key: '' });

  const form = useForm<ClinicalDraftFormValues>({
    resolver: zodResolver(clinicalDraftFormSchema),
    defaultValues: blankDraftForm(test),
    shouldFocusError: true,
  });

  const parametersArray = useFieldArray({ control: form.control, name: 'parameters' });
  const specimensArray = useFieldArray({ control: form.control, name: 'specimens' });

  const abortPendingReload = useCallback(() => {
    if (reloadAbortRef.current) {
      reloadAbortRef.current.abort();
      reloadAbortRef.current = null;
    }
  }, []);

  const clearDraftState = useCallback(
    (resetFormValues = true) => {
      abortPendingReload();
      contextEpochRef.current += 1;
      conflictEpochRef.current += 1;
      submittingRef.current = false;
      retryRef.current = { digest: '', key: '' };
      setSelectedSnapshot(null);
      setBaseRevision(null);
      setConflictActive(false);
      setConflictReloadedPage(null);
      setIsReloadingConflict(false);
      setConflictReloadError('');
      setHistoryPage(0);
      if (resetFormValues) {
        form.reset(blankDraftForm(test));
      }
      queryClient.removeQueries({ queryKey: ['catalog', 'drafts', revision, test.id] });
    },
    [abortPendingReload, form, queryClient, revision, test],
  );

  // Track mount lifecycle and clean up in-flight reloads & cached draft data on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortPendingReload();
      contextEpochRef.current += 1;
      queryClient.removeQueries({ queryKey: ['catalog', 'drafts', revision, test.id] });
    };
  }, [abortPendingReload, queryClient, revision, test.id]);

  // Clear conflict and any draft data if context revision or target test changes while mounted.
  const prevContextRef = useRef(`${revision}:${test.id}`);
  useEffect(() => {
    const nextKey = `${revision}:${test.id}`;
    if (prevContextRef.current !== nextKey) {
      prevContextRef.current = nextKey;
      setAccessLost(false);
      setNotice('');
      setErrorText('');
      clearDraftState(true);
    }
  }, [clearDraftState, revision, test.id]);

  // While conflicted, disable passive background query fetches so only an explicit
  // post-conflict page-zero reload can satisfy the reload gate.
  const historyQuery = useQuery({
    queryKey: ['catalog', 'drafts', revision, test.id, historyPage],
    enabled: isEligible && !accessLost && !conflictActive,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => fetchDraftHistory(revision, test.id, historyPage, HISTORY_PAGE_SIZE, signal),
  });

  // Sync access-loss clearing whenever GET returns 401/403/423.
  useEffect(() => {
    if (historyQuery.error && isAccessLossError(historyQuery.error)) {
      setAccessLost(true);
      setErrorText(formatDraftError(historyQuery.error));
      clearDraftState(true);
    }
  }, [clearDraftState, historyQuery.error]);

  // Capture initial server revision once; never silently overwrite baseRevision while editing/conflicted.
  useEffect(() => {
    if (!historyQuery.data) return;
    if (baseRevision === null && !conflictActive) {
      const latest = historyQuery.data.items[0];
      if (loadLatest && historyPage === 0 && latest && !form.formState.isDirty && latest.testId === test.id) {
        const saved = fromDraftRecord(latest);
        form.reset({ ...saved, name: test.name, department: test.departmentId, reason: '' });
        setNotice(`Editing a copy of revision #${latest.revision} with the current catalog name and department. Saving creates a new revision.`);
      }
      setBaseRevision(historyQuery.data.total);
    }
  }, [historyQuery.data, baseRevision, conflictActive, form, loadLatest, historyPage, test]);

  // Clear editor state if eligibility drops while mounted.
  useEffect(() => {
    if (!isEligible) {
      setNotice('');
      setErrorText('');
      clearDraftState(true);
    }
  }, [clearDraftState, isEligible]);

  const isDirty = form.formState.isDirty;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const saveMutation = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (values: ClinicalDraftFormValues) => {
      if (baseRevision === null) {
        throw new DraftApiError(409, 'REVISION_NOT_LOADED');
      }
      const payload = toCreateDraftPayload(baseRevision, values);
      const digest = JSON.stringify({ testId: test.id, payload });
      if (retryRef.current.digest !== digest) {
        retryRef.current = { digest, key: crypto.randomUUID() };
      }
      return appendClinicalDraft(revision, test.id, payload, retryRef.current.key);
    },
    onSuccess: async created => {
      submittingRef.current = false;
      retryRef.current = { digest: '', key: '' };
      conflictEpochRef.current += 1;
      setConflictActive(false);
      setConflictReloadedPage(null);
      setIsReloadingConflict(false);
      setConflictReloadError('');
      setErrorText('');
      setNotice(`Saved immutable draft revision #${created.revision} (unavailable for clinical use).`);
      setBaseRevision(created.revision);
      setSelectedSnapshot(created);
      setHistoryPage(0);
      form.reset(fromDraftRecord(created));
      await queryClient.invalidateQueries({ queryKey: ['catalog', 'drafts', revision, test.id] });
    },
    onError: error => {
      submittingRef.current = false;
      setNotice('');
      if (isAccessLossError(error)) {
        setAccessLost(true);
        setErrorText(formatDraftError(error));
        clearDraftState(true);
        return;
      }
      if (isConflictError(error)) {
        // Preserve unsaved edits in memory and invalidate any prior reload so a
        // fresh page-zero GET started after this conflict is required before rebase.
        abortPendingReload();
        conflictEpochRef.current += 1;
        setConflictActive(true);
        setConflictReloadedPage(null);
        setIsReloadingConflict(false);
        setConflictReloadError('');
        retryRef.current = { digest: '', key: '' };
      }
      setErrorText(formatDraftError(error));
    },
  });

  // Warn on tab close or workstation logout/switch with unsaved edits.
  useEffect(() => {
    if (!isEligible || accessLost) return;
    const pending = saveMutation.isPending;
    const guardExit = (event: Event) => {
      if (pending || (isDirty && !confirm('Discard unsaved clinical draft edits?'))) {
        event.preventDefault();
      }
    };
    const guardUnload = (event: BeforeUnloadEvent) => {
      if (pending || isDirty) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener('staff-exit', guardExit);
    window.addEventListener('beforeunload', guardUnload);
    return () => {
      window.removeEventListener('staff-exit', guardExit);
      window.removeEventListener('beforeunload', guardUnload);
    };
  }, [isEligible, accessLost, isDirty, saveMutation.isPending]);

  const handleClose = () => {
    if (saveMutation.isPending || isReloadingConflict) return;
    if (isDirty && !confirm('Discard unsaved clinical draft edits?')) return;
    onClose();
  };

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (
      submittingRef.current ||
      saveMutation.isPending ||
      form.formState.isSubmitting ||
      conflictActive ||
      isReloadingConflict ||
      baseRevision === null
    ) {
      event.preventDefault();
      return;
    }
    void form.handleSubmit(values => {
      if (
        submittingRef.current ||
        saveMutation.isPending ||
        conflictActive ||
        isReloadingConflict ||
        baseRevision === null
      ) {
        return;
      }
      submittingRef.current = true;
      saveMutation.mutate(values);
    })(event);
  };

  const handleReloadLatest = async () => {
    if (!isEligible || accessLost) return;
    if (!conflictActive) {
      if (historyPage !== 0) {
        setHistoryPage(0);
      } else {
        await historyQuery.refetch();
      }
      return;
    }

    // Explicitly fetch page 0 started strictly after this conflict.
    abortPendingReload();
    const controller = new AbortController();
    reloadAbortRef.current = controller;
    const contextEpoch = contextEpochRef.current;
    const conflictEpoch = conflictEpochRef.current;

    setIsReloadingConflict(true);
    setConflictReloadedPage(null);
    setConflictReloadError('');
    setNotice('');

    try {
      const freshZeroPage = await fetchDraftHistory(
        revision,
        test.id,
        0,
        HISTORY_PAGE_SIZE,
        controller.signal,
      );
      if (
        !mountedRef.current ||
        contextEpochRef.current !== contextEpoch ||
        conflictEpochRef.current !== conflictEpoch
      ) {
        return;
      }
      reloadAbortRef.current = null;
      setIsReloadingConflict(false);
      setConflictReloadedPage(freshZeroPage);
      setConflictReloadError('');
      setErrorText('');
      setHistoryPage(0);
    } catch (error) {
      if (
        !mountedRef.current ||
        contextEpochRef.current !== contextEpoch ||
        conflictEpochRef.current !== conflictEpoch
      ) {
        return;
      }
      reloadAbortRef.current = null;
      if (isAccessLossError(error)) {
        setAccessLost(true);
        setErrorText(formatDraftError(error));
        clearDraftState(true);
        return;
      }
      setIsReloadingConflict(false);
      setConflictReloadedPage(null);
      const safeMsg = formatDraftError(error);
      setConflictReloadError(
        `Failed to reload page 0 latest revisions. Your unsaved edits are preserved and submission remains locked. (${safeMsg})`,
      );
    }
  };

  const handleRebaseOntoLatest = () => {
    if (!conflictActive || isReloadingConflict || !conflictReloadedPage) return;
    const nextBase = conflictReloadedPage.total;
    queryClient.setQueryData(['catalog', 'drafts', revision, test.id, 0], conflictReloadedPage);
    conflictEpochRef.current += 1;
    setBaseRevision(nextBase);
    setHistoryPage(0);
    setConflictActive(false);
    setConflictReloadedPage(null);
    setConflictReloadError('');
    retryRef.current = { digest: '', key: '' };
    setErrorText('');
    setNotice(
      `Your unsaved edits are now targeted against revision #${nextBase}. Review changes carefully before saving.`,
    );
  };

  const handleCopySnapshot = (record: ClinicalDraftRecord) => {
    if (conflictActive || isReloadingConflict || saveMutation.isPending) return;
    if (isDirty && !confirm('Replace your unsaved form edits with this immutable snapshot?')) {
      return;
    }
    form.reset(fromDraftRecord(record));
    retryRef.current = { digest: '', key: '' };
    if (historyQuery.data) {
      setBaseRevision(historyQuery.data.total);
    }
    setErrorText('');
    setNotice(
      `Loaded snapshot #${record.revision} into the editor. Saving will append a new revision after #${historyQuery.data?.total ?? baseRevision ?? 0}.`,
    );
  };

  const handleDiscardAndLoadBlank = () => {
    if (conflictActive || isReloadingConflict || saveMutation.isPending) return;
    if (isDirty && !confirm('Discard unsaved clinical draft edits?')) return;
    form.reset(blankDraftForm(test));
    retryRef.current = { digest: '', key: '' };
    if (historyQuery.data) {
      setBaseRevision(historyQuery.data.total);
    }
    setErrorText('');
    setNotice('Form reset to blank draft structure (no medical content prefilled).');
  };

  const handlePageChange = (nextPage: number) => {
    if (conflictActive || isReloadingConflict || historyQuery.isFetching) return;
    setHistoryPage(Math.max(0, nextPage));
  };

  if (!hasDualOrgGrant) {
    return (
      <section role="alert" className="space-y-3 rounded-md border border-destructive/40 bg-card p-5">
        <h3 className="text-base font-semibold text-destructive">Clinical draft access denied</h3>
        <p className="text-sm text-foreground">
          Both explicit organization-level <code>catalog.read</code> and <code>catalog.manage</code> grants are
          required. Branch-scoped permissions cannot satisfy this requirement.
        </p>
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onClose}>
          Back to test definitions
        </button>
      </section>
    );
  }

  if (test.active) {
    return (
      <section role="alert" className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-5">
        <h3 className="text-base font-semibold text-[#92400E]">Draft editing unavailable</h3>
        <p className="text-sm text-foreground">
          Private clinical drafts are permitted only for inactive test definitions.
        </p>
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onClose}>
          Back to test definitions
        </button>
      </section>
    );
  }

  if (accessLost) {
    return (
      <section role="alert" className="space-y-3 rounded-md border border-destructive/40 bg-red-50 p-5">
        <h3 className="text-base font-semibold text-destructive">Draft session or access unavailable</h3>
        <p className="text-sm text-foreground">
          {errorText || 'Your access changed or expired. Cached draft content has been cleared.'}
        </p>
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onClose}>
          Back to test definitions
        </button>
      </section>
    );
  }

  const displayedPage = conflictActive && conflictReloadedPage ? conflictReloadedPage : historyQuery.data;
  const reloadedRevision = conflictReloadedPage?.total ?? null;
  const totalPages = displayedPage
    ? Math.max(1, Math.ceil(displayedPage.total / HISTORY_PAGE_SIZE))
    : 1;
  const actionsLocked = saveMutation.isPending || conflictActive || isReloadingConflict;

  return (
    <section
      aria-label={`Clinical draft editor for ${test.code}`}
      className="space-y-6 rounded-md border border-border bg-card p-5 text-foreground"
    >
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-xl font-semibold text-foreground">
              Clinical draft configuration — <span className="font-mono">{test.code}</span>
            </h3>
            <p className="text-sm text-muted-foreground">
              Inactive test: <strong className="text-foreground">{test.name}</strong> · Drafts are stored in memory only (never in browser storage).
            </p>
          </div>
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            disabled={saveMutation.isPending || isReloadingConflict}
            onClick={handleClose}
          >
            Back to test definitions
          </button>
        </div>

        <div
          role="note"
          className="flex flex-wrap items-center gap-2 rounded-md border border-amber-700/40 bg-amber-50 px-3 py-2 text-sm font-semibold text-[#92400E]"
        >
          <span aria-hidden="true">!</span>
          <span>Draft — unavailable for clinical use</span>
          <span className="font-normal text-foreground">
            Editing creates a new immutable revision. No approval, review request, publication, activation, clinical calculation, or operational use is available here.
          </span>
        </div>
      </div>

      {notice && (
        <p role="status" aria-live="polite" className="rounded-md border border-success/40 bg-emerald-50 p-3 text-sm text-success">
          {notice}
        </p>
      )}
      {errorText && (
        <p role="alert" aria-live="assertive" className="rounded-md border border-destructive/40 bg-red-50 p-3 text-sm text-destructive">
          {errorText}
        </p>
      )}

      {conflictActive && (
        <div
          role="alert"
          className="space-y-3 rounded-md border border-amber-700/40 bg-amber-50 p-4 text-sm"
        >
          <p className="font-semibold text-[#92400E]">
            Reload required before submitting — unsaved edits are preserved
          </p>
          <p className="text-foreground tabular-nums">
            Your form was opened against revision #{baseRevision ?? 0}.{' '}
            {reloadedRevision !== null
              ? `Fresh page 0 reload completed — latest server revision is #${reloadedRevision}.`
              : 'Reload page 0 latest revisions before rebasing or submitting. Reset, snapshot copy, and pagination are locked until reloaded.'}
          </p>
          {conflictReloadError && (
            <p role="alert" className="rounded border border-destructive/40 bg-red-50 px-3 py-2 text-xs font-semibold text-destructive">
              {conflictReloadError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              disabled={isReloadingConflict}
              onClick={() => void handleReloadLatest()}
            >
              {isReloadingConflict ? 'Reloading latest revisions…' : 'Reload latest revisions'}
            </button>
            <button
              type="button"
              className={PRIMARY_BUTTON_CLASS}
              disabled={isReloadingConflict || reloadedRevision === null}
              onClick={handleRebaseOntoLatest}
            >
              {reloadedRevision !== null
                ? `Rebase draft onto revision #${reloadedRevision}`
                : 'Rebase unavailable until reloaded'}
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        <section aria-label="Immutable draft history" className="space-y-3 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-base font-semibold text-foreground">Immutable revision history</h4>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              disabled={isReloadingConflict || historyQuery.isFetching}
              onClick={() => void handleReloadLatest()}
            >
              Refresh history
            </button>
          </div>

          {isReloadingConflict ? (
            <p role="status" className="text-sm text-muted-foreground">Reloading page 0 latest revisions…</p>
          ) : !displayedPage && historyQuery.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">Loading draft revisions…</p>
          ) : !displayedPage && historyQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">{formatDraftError(historyQuery.error)}</p>
          ) : !displayedPage || displayedPage.items.length === 0 ? (
            <p className="rounded border border-border bg-background p-3 text-sm text-muted-foreground">
              No draft revisions recorded yet. Save the form to create revision #1.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground tabular-nums">
                Newest revision first · Latest revision #{displayedPage.total} · {displayedPage.total} total
              </p>
              <ul className="space-y-2">
                {displayedPage.items.map(item => (
                  <li
                    key={item.id}
                    className={`space-y-2 rounded-md border p-3 text-sm ${
                      selectedSnapshot?.id === item.id
                        ? 'border-primary/60 bg-background'
                        : 'border-border bg-card'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums text-foreground">
                        Revision #{item.revision}
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {formatUtcTimestamp(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-foreground">{item.reason}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {item.definition.parameters.length} parameter(s) · {item.definition.specimens.length} specimen(s)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={SECONDARY_BUTTON_CLASS}
                        onClick={() => setSelectedSnapshot(item)}
                      >
                        View snapshot
                      </button>
                      <button
                        type="button"
                        className={SECONDARY_BUTTON_CLASS}
                        disabled={actionsLocked}
                        onClick={() => handleCopySnapshot(item)}
                      >
                        Copy into new draft
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Page {displayedPage.page + 1} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={SECONDARY_BUTTON_CLASS}
                    disabled={actionsLocked || displayedPage.page === 0 || historyQuery.isFetching}
                    onClick={() => handlePageChange(displayedPage.page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={SECONDARY_BUTTON_CLASS}
                    disabled={
                      actionsLocked ||
                      (displayedPage.page + 1) * HISTORY_PAGE_SIZE >= displayedPage.total ||
                      historyQuery.isFetching
                    }
                    onClick={() => handlePageChange(displayedPage.page + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}

          {selectedSnapshot && (
            <DraftSnapshotView
              record={selectedSnapshot}
              previous={displayedPage?.items.find(item =>
                item.testId === selectedSnapshot.testId && item.revision === selectedSnapshot.revision - 1
              )}
              departments={departments}
              onClose={() => setSelectedSnapshot(null)}
              onCopy={() => handleCopySnapshot(selectedSnapshot)}
              copyDisabled={actionsLocked}
            />
          )}
        </section>

        <form
          onSubmit={onFormSubmit}
          noValidate
          className="space-y-5 rounded-md border border-border bg-card p-4 xl:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h4 className="text-base font-semibold text-foreground">Create new draft revision</h4>
              <p className="text-xs text-muted-foreground tabular-nums">
                {baseRevision === null
                  ? 'Waiting for current server revision…'
                  : `Expected base revision: #${baseRevision} → will create revision #${baseRevision + 1}`}
              </p>
            </div>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              disabled={actionsLocked}
              onClick={handleDiscardAndLoadBlank}
            >
              Reset blank form
            </button>
          </div>

          <label className="grid gap-1 text-sm">
            <span>Revision reason (required, max 500 characters)</span>
            <textarea
              rows={2}
              className={INPUT_CLASS}
              placeholder="Explain what this draft revision changes"
              disabled={saveMutation.isPending}
              aria-invalid={!!form.formState.errors.reason}
              {...form.register('reason')}
            />
            {form.formState.errors.reason && (
              <span className="text-xs text-destructive">{form.formState.errors.reason.message}</span>
            )}
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span>Test name</span>
              <input
                className={INPUT_CLASS}
                disabled={saveMutation.isPending}
                aria-invalid={!!form.formState.errors.name}
                {...form.register('name')}
              />
              {form.formState.errors.name && (
                <span className="text-xs text-destructive">{form.formState.errors.name.message}</span>
              )}
            </label>

            <label className="grid gap-1 text-sm">
              <span>Short name (optional)</span>
              <input className={INPUT_CLASS} maxLength={64} disabled={saveMutation.isPending} {...form.register('shortName')} />
            </label>
            <label className="grid gap-1 text-sm">
              <span>Report label (optional)</span>
              <input className={INPUT_CLASS} maxLength={160} disabled={saveMutation.isPending} {...form.register('reportLabel')} />
            </label>
            <label className="grid gap-1 text-sm">
              <span>Active department</span>
              <select
                className={INPUT_CLASS}
                disabled={saveMutation.isPending}
                aria-invalid={!!form.formState.errors.department}
                {...form.register('department')}
              >
                <option value="">Select active department…</option>
                {departments
                  .filter(d => d.active)
                  .map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
              </select>
              {form.formState.errors.department && (
                <span className="text-xs text-destructive">{form.formState.errors.department.message}</span>
              )}
            </label>
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-sm font-semibold text-foreground">
                Ordered parameters ({parametersArray.fields.length})
              </h5>
              <button
                type="button"
                className={SECONDARY_BUTTON_CLASS}
                disabled={saveMutation.isPending}
                onClick={() => parametersArray.append(emptyParameter())}
              >
                Add parameter
              </button>
            </div>
            {parametersArray.fields.length === 0 ? (
              <p className="rounded border border-border bg-background p-3 text-xs text-muted-foreground">
                No parameters added yet. Leave blank or click “Add parameter” to specify structure.
              </p>
            ) : (
              <div className="space-y-4">
                {parametersArray.fields.map((field, index) => (
                  <ParameterEditor
                    key={field.id}
                    index={index}
                    total={parametersArray.fields.length}
                    control={form.control}
                    register={form.register}
                    setValue={form.setValue}
                    errors={form.formState.errors}
                    disabled={saveMutation.isPending}
                    onMoveUp={() => parametersArray.swap(index, index - 1)}
                    onMoveDown={() => parametersArray.swap(index, index + 1)}
                    onRemove={() => parametersArray.remove(index)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-sm font-semibold text-foreground">
                Specimen metadata ({specimensArray.fields.length})
              </h5>
              <button
                type="button"
                className={SECONDARY_BUTTON_CLASS}
                disabled={saveMutation.isPending}
                onClick={() => specimensArray.append({ material: '', instructions: '', container: '', quantity: '', quantityUnit: '' })}
              >
                Add specimen
              </button>
            </div>
            {specimensArray.fields.length === 0 ? (
              <p className="rounded border border-border bg-background p-3 text-xs text-muted-foreground">
                No specimen metadata added.
              </p>
            ) : (
              <ul className="space-y-2">
                {specimensArray.fields.map((field, sIdx) => {
                  const specErr = form.formState.errors.specimens?.[sIdx];
                  return (
                    <li key={field.id} className="grid gap-3 rounded border border-border bg-background p-3 md:grid-cols-2">
                      <label className="grid gap-1 text-sm">
                        <span>Material</span>
                        <input
                          className={INPUT_CLASS}
                          placeholder="Specimen material description"
                          disabled={saveMutation.isPending}
                          aria-invalid={!!specErr?.material}
                          {...form.register(`specimens.${sIdx}.material`)}
                        />
                        {specErr?.material && (
                          <span className="text-xs text-destructive">{specErr.material.message}</span>
                        )}
                      </label>
                      <div className="flex items-end gap-2">
                        <label className="grid flex-1 gap-1 text-sm">
                          Collection quantity
                          <input className={INPUT_CLASS} inputMode="decimal" disabled={saveMutation.isPending} {...form.register(`specimens.${sIdx}.quantity`)} />
                          {specErr?.quantity && <span role="alert">{specErr.quantity.message}</span>}
                        </label>
                        <label className="grid flex-1 gap-1 text-sm">
                          Quantity unit
                          <input className={INPUT_CLASS} disabled={saveMutation.isPending} {...form.register(`specimens.${sIdx}.quantityUnit`)} />
                        </label>
                        <label className="grid flex-1 gap-1 text-sm">
                          Container (optional)
                          <input className={INPUT_CLASS} disabled={saveMutation.isPending} {...form.register(`specimens.${sIdx}.container`)} />
                        </label>
                        <label className="grid flex-1 gap-1 text-sm">
                          <span>Instructions (optional)</span>
                          <input
                            className={INPUT_CLASS}
                            placeholder="Draft collection/handling notes"
                            disabled={saveMutation.isPending}
                            {...form.register(`specimens.${sIdx}.instructions`)}
                          />
                        </label>
                        <button
                          type="button"
                          className={SECONDARY_BUTTON_CLASS}
                          disabled={saveMutation.isPending}
                          onClick={() => specimensArray.remove(sIdx)}
                        >
                          Remove specimen
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <label className="grid gap-1 text-sm">
            <span>Proposed turnaround start event</span>
            <input className={INPUT_CLASS} {...form.register('startEvent')} />
          </label>
          <label className="grid gap-1 text-sm">
            Proposed end event
            <input className={INPUT_CLASS} {...form.register('endEvent')} />
          </label>
          <label className="grid gap-1 text-sm">
            Target minutes
            <input className={INPUT_CLASS} inputMode="numeric" {...form.register('minutes')} />
            {form.formState.errors.minutes && <span role="alert">{form.formState.errors.minutes.message}</span>}
          </label>
          <label className="grid gap-1 text-sm">
            <span>Turnaround review note (optional)</span>
            <textarea
              rows={2}
              className={INPUT_CLASS}
              placeholder="Unreviewed turnaround notes only — not an active SLA"
              disabled={saveMutation.isPending}
              {...form.register('turnaroundReviewNote')}
            />
          </label>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-3">
            <span className="mr-auto text-xs text-muted-foreground">
              {isDirty ? 'Unsaved draft edits present.' : 'No unsaved edits.'}
            </span>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              disabled={saveMutation.isPending || isReloadingConflict}
              onClick={handleClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={PRIMARY_BUTTON_CLASS}
              disabled={actionsLocked || form.formState.isSubmitting || baseRevision === null}
            >
              {saveMutation.isPending ? 'Saving draft revision…' : 'Save new draft revision'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
