'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError } from '@/lib/api/session';
import { sumDecimals } from '@/lib/decimal';
import { formatMoney, getInitials } from '@/lib/money';
import { CommercialApiError, getJson } from '../price-draft-preview/api';
import { formatPatientSex } from '../patient/patients-ui';
import { Patients, type PatientChoice } from '../patient/patients';
import {
  BookingReviewView,
  BookingSuccessPanel,
  bookingTermsSchema,
  type BookingInput,
  type BookingReceipt,
  type BookingTerms,
} from './synthetic-booking';
import { TodaysBookingsTab } from './todays-bookings';
import {
  item,
  option,
  overlappingCodes,
  reopenSelections,
  type Option,
  type SelectedItem,
} from './reception-selection';
import { EstimateStateBadge } from './reception-ui';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, Input, Select, Tabs } from '@/components/ui';
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  FileTextIcon,
  PhoneIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SwapIcon,
  UserIcon,
} from '@/components/pilot/icons';

type ReceptionTab = 'booking' | 'estimates' | 'today';
type KindFilter = 'ALL' | 'TEST' | 'PACKAGE' | 'PROFILE';

const draftSchema = z.object({
  estimateId: z.uuid(),
  id: z.uuid(),
  revision: z.number(),
  state: z.enum(['DRAFT', 'CANCELLED']),
  note: z.string(),
  recordedAt: z.string(),
  items: z.array(item),
});
type Draft = z.infer<typeof draftSchema>;

const estimateChangesSchema = z.object({
  revision: z.number(),
  selections: z.array(
    z.object({
      original: z.uuid(),
      current: option.nullable(),
      configuration: z.enum(['UNCHANGED', 'CHANGED', 'UNAVAILABLE']),
      pricing: z.enum(['UNCHANGED', 'CHANGED', 'UNAVAILABLE', 'RESTRICTED']),
      originalPrice: option.shape.price,
      components: z.array(
        z.object({
          code: z.string(),
          before: z.uuid().nullish(),
          after: z.uuid().nullish(),
          change: z.enum(['ADDED', 'REMOVED', 'REVISED']),
        }),
      ),
    }),
  ),
});

const patientSummarySchema = z.object({
  id: z.uuid(),
  patientNo: z.string(),
  fullName: z.string(),
  ageDisplay: z.string(),
  maskedMobile: z.string().nullish(),
  possibleDuplicate: z.boolean(),
});
const patientSearchPageSchema = z.object({
  items: z.array(patientSummarySchema),
  total: z.number(),
});
const doctorPageSchema = z.object({
  items: z.array(z.object({ id: z.uuid(), name: z.string() })),
  total: z.number(),
});

async function request(path: string, revision: string, body?: object, key?: string, cancel?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout;
  const options = { signal, cache: 'no-store', redirect: 'error' } as const;
  const headers = new Headers({ 'X-Context-Revision': revision });
  if (body) {
    const csrf = await fetch('/api/v1/auth/csrf', options);
    if (!csrf.ok) throw new AccessError(csrf.status);
    headers.set('X-CSRF-TOKEN', z.object({ token: z.string() }).parse(await csrf.json()).token);
    headers.set('Idempotency-Key', key!);
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch('/api/v1/reception/' + path, {
    ...options,
    headers,
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new AccessError(response.status);
  return (await response.json()) as unknown;
}

function SuccessorReview({
  changes,
  catalog,
  pending,
  save,
}: {
  changes: z.infer<typeof estimateChangesSchema>['selections'];
  catalog: Option[];
  pending: boolean;
  save: (selections: string[]) => void;
}) {
  const [alternates, setAlternates] = useState<Record<string, string>>({});
  const [reviewed, setReviewed] = useState<string>();
  const selections = changes.map(
    change => alternates[change.original] ?? change.current?.configurationRevision ?? '',
  );
  const signature = JSON.stringify(selections);
  const complete = selections.every(Boolean) && new Set(selections).size === selections.length;
  return (
    <section aria-label="Replacement estimate" className="space-y-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4">
      <p className="text-xs text-muted-foreground">
        Keep the issued estimate and start a linked replacement draft. Review and issue the replacement in Billing before booking.
      </p>
      {changes.map(change =>
        change.current ? (
          <p key={change.original} className="text-xs font-medium text-foreground">
            {change.configuration === 'UNCHANGED' ? 'Keep' : 'Replace with'} {change.current.name}{' '}
            <span className="lb-mono text-muted-foreground">({change.current.code})</span>
          </p>
        ) : (
          <label key={change.original} className="grid gap-1 text-xs font-medium text-muted-foreground">
            Choose an alternative for an unavailable test
            <Select
              value={alternates[change.original] ?? ''}
              onChange={event => {
                setAlternates(prev => ({ ...prev, [change.original]: event.target.value }));
                setReviewed(undefined);
              }}
            >
              <option value="">Choose from the current catalog</option>
              {catalog
                .filter(candidate => candidate.price)
                .map(candidate => (
                  <option key={candidate.configurationRevision} value={candidate.configurationRevision}>
                    {candidate.name} ({candidate.code})
                  </option>
                ))}
            </Select>
          </label>
        ),
      )}
      <Checkbox
        label="I reviewed the replacement selections"
        checked={reviewed === signature}
        onChange={event => setReviewed(event.target.checked ? signature : undefined)}
      />
      <Button size="sm" variant="primary" disabled={!complete || reviewed !== signature || pending} onClick={() => save(selections)}>
        Create linked replacement draft
      </Button>
    </section>
  );
}

export function Reception({
  revision,
  permissions,
  close,
  openSettings,
  initialPatient,
  onInitialPatientConsumed,
  onOpenBilling,
  onOpenSpecimens,
  onOpenOrders,
}: {
  revision: string;
  permissions: string[];
  close: () => void;
  openSettings?: () => void;
  initialPatient?: PatientChoice;
  onInitialPatientConsumed?: () => void;
  onOpenBilling?: (ctx: { orderId?: string; estimateId?: string; invoiceId?: string }) => void;
  onOpenSpecimens?: (orderId: string) => void;
  onOpenOrders?: () => void;
}) {
  const can = (permission: string) => permissions.includes(permission);
  const canBook = can('order.create') && can('patient.read') && can('catalog.read');
  const canEstimates = can('estimate.create') || can('estimate.read');
  const canToday = can('order.read');

  const defaultTab: ReceptionTab = initialPatient && canBook
    ? 'booking'
    : canBook
      ? 'booking'
      : canEstimates
        ? 'estimates'
        : 'today';

  const [tab, setTab] = useState<ReceptionTab>(defaultTab);
  const [patientsOverlay, setPatientsOverlay] = useState<'search' | 'new' | 'doctor'>();
  const [patientSearch, setPatientSearch] = useState('');
  const [debouncedPatientQuery, setDebouncedPatientQuery] = useState('');
  const [patientHighlight, setPatientHighlight] = useState(0);
  const [patientDropdownOpen, setPatientDropdownOpen] = useState(false);

  const [patient, setPatient] = useState<PatientChoice | undefined>(initialPatient);
  const [doctorId, setDoctorId] = useState(initialPatient?.doctorId ?? '');
  const [urgent, setUrgent] = useState(false);
  const [estimateSource, setEstimateSource] = useState<BookingInput['estimate']>();

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [department, setDepartment] = useState('');
  const [showDeptFilter, setShowDeptFilter] = useState(false);
  const [catalogPage, setCatalogPage] = useState(0);

  const [historyPage, setHistoryPage] = useState(0);
  const [revisionPage, setRevisionPage] = useState(0);
  const [stateFilter, setStateFilter] = useState('');
  const [draftId] = useState('');
  const [filters, setFilters] = useState({ createdFrom: '', createdThrough: '', employee: '', mine: false });
  const [compare, setCompare] = useState(false);

  const [selected, setSelected] = useState<SelectedItem[]>([]);
  const [opened, setOpened] = useState<Draft>();
  const [note, setNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const [reviewError, setReviewError] = useState('');

  const [reviewTerms, setReviewTerms] = useState<BookingTerms>();
  const [confirmedReceipt, setConfirmedReceipt] = useState<BookingReceipt>();

  const [pendingAction, setPendingAction] = useState<
    | { kind: 'change-patient'; choice: PatientChoice }
    | { kind: 'adopt'; payload: object; code: string; estimateId: string }
    | { kind: 'cancel-estimate'; estimateId: string; expectedRevision: number; reason: string }
  >();

  const retry = useRef<{ signature: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);
  const serviceSearchRef = useRef<HTMLInputElement>(null);
  const patientSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialPatient) onInitialPatientConsumed?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcut: `/` focuses test search
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || patientsOverlay || reviewTerms || confirmedReceipt) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (serviceSearchRef.current) {
        e.preventDefault();
        serviceSearchRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [patientsOverlay, reviewTerms, confirmedReceipt]);

  // Debounce inline patient search (200ms)
  useEffect(() => {
    const trimmed = patientSearch.trim();
    if (!trimmed) {
      setDebouncedPatientQuery('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedPatientQuery(trimmed), 200);
    return () => window.clearTimeout(timer);
  }, [patientSearch]);

  const cache = useQueryClient();
  const scope = ['reception', revision] as const;
  const isBooking = tab === 'booking';
  const editable = can('estimate.create') && opened?.state !== 'CANCELLED';

  const durable = useQuery({
    queryKey: [...scope, 'booking-availability'],
    retry: false,
    gcTime: 0,
    enabled: canBook && can('invoice.create') && can('invoice.read'),
    queryFn: async ({ signal }) =>
      z
        .object({ available: z.boolean() })
        .parse(await request('synthetic/bookings/availability', revision, undefined, undefined, signal)).available,
  });

  // Inline referring doctors list (single request, no modal bounce)
  const doctorsQuery = useQuery({
    queryKey: ['reception-doctors', revision],
    enabled: can('patient.read') && isBooking,
    retry: false,
    staleTime: 60000,
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/v1/doctors?size=100&page=0&name=', {
        cache: 'no-store',
        headers: { 'X-Context-Revision': revision },
        signal,
      });
      if (!res.ok) return { items: [], total: 0 };
      return doctorPageSchema.parse(await res.json());
    },
  });

  // Inline patient search query (detects mobile / patient no / name)
  const patientSearchQuery = useQuery({
    queryKey: ['reception-inline-patient-search', revision, debouncedPatientQuery],
    enabled: can('patient.read') && isBooking && !patient && debouncedPatientQuery.length >= 2 && !patientsOverlay,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const csrfRes = await fetch('/api/v1/auth/csrf', { cache: 'no-store', signal });
      if (!csrfRes.ok) throw new AccessError(csrfRes.status);
      const token = z.object({ token: z.string() }).parse(await csrfRes.json()).token;
      const q = debouncedPatientQuery;
      const body = /^PAT-/i.test(q)
        ? { patientNo: q, page: 0, size: 8 }
        : /^\+?\d[\d\s-]{4,}$/.test(q)
          ? { mobile: q.replace(/\D/g, ''), page: 0, size: 8 }
          : { name: q, page: 0, size: 8 };
      const res = await fetch('/api/v1/patients/search', {
        method: 'POST',
        cache: 'no-store',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-TOKEN': token,
          'X-Context-Revision': revision,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new AccessError(res.status);
      return patientSearchPageSchema.parse(await res.json());
    },
  });

  const catalog = useQuery({
    queryKey: [...scope, 'catalog', search, department, catalogPage],
    gcTime: 0,
    retry: false,
    enabled:
      (isBooking ? canBook && !estimateSource && !reviewTerms && !confirmedReceipt : editable && can('catalog.read')) &&
      !patientsOverlay &&
      tab !== 'today',
    queryFn: async ({ signal }) =>
      z.array(option).parse(
        await request(
          'catalog?' + new URLSearchParams({ q: search, department, page: String(catalogPage) }),
          revision,
          undefined,
          undefined,
          signal,
        ),
      ),
  });

  const drafts = useQuery({
    queryKey: [...scope, 'drafts', stateFilter, draftId, filters, historyPage],
    gcTime: 0,
    retry: false,
    enabled: can('estimate.read') && !patientsOverlay && tab === 'estimates',
    queryFn: async ({ signal }) =>
      z.array(draftSchema).parse(
        await request(
          'estimates?' +
            new URLSearchParams({
              state: stateFilter,
              page: String(historyPage),
              ...(draftId ? { id: draftId } : {}),
              ...(filters.createdFrom ? { createdFrom: filters.createdFrom } : {}),
              ...(filters.createdThrough ? { createdThrough: filters.createdThrough } : {}),
              ...(filters.mine ? { mine: 'true' } : filters.employee ? { employee: filters.employee } : {}),
            }),
          revision,
          undefined,
          undefined,
          signal,
        ),
      ),
  });

  const history = useQuery({
    queryKey: [...scope, 'history', opened?.estimateId, revisionPage],
    gcTime: 0,
    retry: false,
    enabled: !!opened && can('estimate.read') && !patientsOverlay && tab === 'estimates',
    queryFn: async ({ signal }) =>
      z.array(draftSchema).parse(
        await request('estimates/' + opened!.estimateId + '/revisions?page=' + revisionPage, revision, undefined, undefined, signal),
      ),
  });

  const changes = useQuery({
    queryKey: [...scope, 'changes', opened?.estimateId, opened?.revision],
    gcTime: 0,
    retry: false,
    enabled: compare && !!opened && !patientsOverlay && tab === 'estimates' && can('estimate.read') && can('catalog.read'),
    queryFn: async ({ signal }) =>
      estimateChangesSchema.parse(
        await request(
          'estimates/' + opened!.estimateId + '/changes?expectedRevision=' + opened!.revision,
          revision,
          undefined,
          undefined,
          signal,
        ),
      ),
  });

  const issuance = useQuery({
    queryKey: [...scope, 'issuance', opened?.estimateId],
    retry: false,
    enabled: !!opened && compare && !patientsOverlay && tab === 'estimates' && can('estimate.read'),
    queryFn: async ({ signal }) => {
      try {
        return z.object({ state: z.string() }).parse(
          await getJson('billing/synthetic/estimates/' + opened!.estimateId, revision, signal),
        );
      } catch (error) {
        if (error instanceof CommercialApiError && error.status === 404) return null;
        throw error;
      }
    },
  });

  function loadDraft(record?: Draft) {
    setOpened(record);
    setSelected(reopenSelections(record?.items ?? []));
    setNote(record?.note ?? '');
    setCancelReason('');
    setDirty(false);
    setConflict(false);
    setCompare(false);
    setRevisionPage(0);
    retry.current = undefined;
  }

  function startNewBooking() {
    loadDraft();
    setPatient(undefined);
    setPatientSearch('');
    setDebouncedPatientQuery('');
    setDoctorId('');
    setUrgent(false);
    setEstimateSource(undefined);
    setReviewTerms(undefined);
    setConfirmedReceipt(undefined);
    setReviewError('');
    setNotice('');
    setTab('booking');
    window.setTimeout(() => patientSearchRef.current?.focus(), 30);
  }

  const save = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async ({ path, body, key }: { path: string; body: object; key: string }) =>
      draftSchema.parse(await request(path, revision, body, key)),
    onSuccess: async record => {
      loadDraft(record);
      setNotice(record.state === 'CANCELLED' ? 'Estimate cancelled.' : `Estimate saved (revision ${record.revision}).`);
      await cache.invalidateQueries({ queryKey: scope });
    },
    onError: async error => {
      if (error instanceof AccessError && error.status === 409) {
        setConflict(true);
        await cache.invalidateQueries({ queryKey: [...scope, 'drafts'] });
      }
      setNotice(
        error instanceof AccessError && error.status === 422
          ? 'One or more selected tests are unavailable. Review your selection.'
          : 'Could not save the estimate. Retry with the same details to check the outcome.',
      );
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  const quoteMutation = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (input: BookingInput) =>
      bookingTermsSchema.parse(await request('synthetic/bookings/quote', revision, input, crypto.randomUUID())),
    onSuccess: result => {
      setReviewError('');
      setReviewTerms(result);
    },
    onError: error => {
      setReviewError(
        error instanceof AccessError && error.status === 409
          ? 'Prices or test configurations changed. Review your selections and try again.'
          : error instanceof AccessError && error.status === 422
            ? 'One or more selected tests cannot be booked together or lack pricing.'
            : 'Could not fetch the booking total right now. Please try again.',
      );
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  const pending = save.isPending || quoteMutation.isPending;

  function canLeave() {
    return !submitting.current && !pending && (!dirty || confirm('Discard unsaved changes?'));
  }

  function submitDraft(path: string, body: object) {
    if (submitting.current || conflict) return;
    submitting.current = true;
    const signature = JSON.stringify([path, body]);
    if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
    setNotice('');
    save.mutate({ path, body, key: retry.current.key });
  }

  useEffect(() => {
    const guard = (event: Event) => {
      if (pending || (dirty && !confirm('Discard unsaved reception changes?'))) event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty || pending) event.preventDefault();
    };
    window.addEventListener('staff-exit', guard);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('staff-exit', guard);
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty, pending]);

  const errors = [catalog.error, drafts.error, history.error, changes.error, save.error];
  const lost =
    errors.some(error => error instanceof AccessError && [401, 403, 423].includes(error.status)) ||
    [catalog.error, drafts.error].some(error => error instanceof AccessError && error.status === 404);

  useEffect(() => {
    if (!lost) return;
    setOpened(undefined);
    setSelected([]);
    setNote('');
    setCancelReason('');
    setDirty(false);
    setNotice('');
    setPatient(undefined);
    setDoctorId('');
    setUrgent(false);
    setReviewTerms(undefined);
    setConfirmedReceipt(undefined);
    retry.current = undefined;
  }, [lost]);

  const overlaps = overlappingCodes(selected);
  const pricedItems = selected
    .map(s => s.price)
    .filter((p): p is NonNullable<SelectedItem['price']> => Boolean(p));
  const singleCurrency =
    pricedItems.length > 0 && new Set(pricedItems.map(p => p.currency)).size === 1
      ? pricedItems[0].currency
      : undefined;
  const proposedSubtotal =
    singleCurrency && pricedItems.length === selected.length
      ? sumDecimals(pricedItems.map(p => p.amount))
      : null;

  const hasProfiles = useMemo(() => (catalog.data ?? []).some(c => c.kind === 'PROFILE'), [catalog.data]);
  const filteredCatalog = useMemo(() => {
    const items = catalog.data ?? [];
    if (kindFilter === 'ALL') return items;
    return items.filter(entry => entry.kind === kindFilter);
  }, [catalog.data, kindFilter]);

  const bookingInput: BookingInput | undefined =
    patient && selected.length && !overlaps.length
      ? {
          patient: patient.id,
          doctor: doctorId || undefined,
          urgent,
          selection: { selections: selected.map(value => value.configurationRevision) },
          estimate: estimateSource,
        }
      : undefined;

  const selectedDoctorName = doctorsQuery.data?.items.find(d => d.id === doctorId)?.name;

  function addOption(choice: Option) {
    if (selected.some(value => value.configurationRevision === choice.configurationRevision)) return;
    setSelected(previous => [
      ...previous,
      {
        ...choice,
        componentCodes: choice.components.map(part => part.code),
        name: choice.kind === 'TEST' ? choice.name : `${choice.name}`,
      },
    ]);
    setDirty(true);
    setReviewError('');
  }

  function removeSelection(configRev: string) {
    setSelected(previous => previous.filter(entry => entry.configurationRevision !== configRev));
    setDirty(true);
    setReviewError('');
  }

  function selectInlinePatient(summary: z.infer<typeof patientSummarySchema>) {
    const chosen: PatientChoice = {
      id: summary.id,
      patientNo: summary.patientNo,
      fullName: summary.fullName,
      ageDisplay: summary.ageDisplay,
      maskedMobile: summary.maskedMobile ?? undefined,
    };
    setPatient(chosen);
    setPatientSearch('');
    setDebouncedPatientQuery('');
    setPatientDropdownOpen(false);
    setDirty(true);
    setReviewError('');
  }

  function onPatientSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const results = patientSearchQuery.data?.items ?? [];
    if (event.key === 'Escape') {
      setPatientDropdownOpen(false);
      return;
    }
    if (!results.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setPatientDropdownOpen(true);
      setPatientHighlight(prev => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setPatientDropdownOpen(true);
      setPatientHighlight(prev => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && patientDropdownOpen && results[patientHighlight]) {
      event.preventDefault();
      selectInlinePatient(results[patientHighlight]);
    }
  }

  function handleTabChange(next: ReceptionTab) {
    if (next === tab) return;
    if (!canLeave()) return;
    if (next === 'estimates' && tab === 'booking') {
      // Carry over selected tests safely when jumping from "Only checking prices? Create estimate".
      setReviewTerms(undefined);
      setConfirmedReceipt(undefined);
      setEstimateSource(undefined);
      setTab('estimates');
      return;
    }
    setReviewTerms(undefined);
    setConfirmedReceipt(undefined);
    setReviewError('');
    setNotice('');
    setTab(next);
  }

  function startReviewBooking() {
    if (!bookingInput || submitting.current || !durable.data) return;
    submitting.current = true;
    setReviewError('');
    quoteMutation.mutate(bookingInput);
  }

  const tabItems = [
    ...(canBook ? [{ id: 'booking' as const, label: 'New booking' }] : []),
    ...(canEstimates ? [{ id: 'estimates' as const, label: 'Estimates' }] : []),
    ...(canToday ? [{ id: 'today' as const, label: "Today's bookings" }] : []),
  ];

  if (lost) {
    return (
      <section className="lb-reception space-y-4 rounded-[12px] border border-border bg-card p-6">
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          Reception is unavailable. Refresh your session or return to the workspace.
        </Alert>
        <Button variant="secondary" onClick={close}>
          Back to workspace
        </Button>
      </section>
    );
  }

  const patientMeta = patient
    ? [patient.ageDisplay, formatPatientSex(patient.sex), patient.patientNo].filter(Boolean).join(' · ')
    : '';
  const serviceCountLabel = `${selected.length} test${selected.length === 1 ? '' : 's'}`;

  return (
    <section className="lb-reception space-y-5">
      {/* Header matching approved reference: Reception + Demo pill + clean underline Tabs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-foreground">
              Reception
            </h2>
            <Badge tone="mint" className="bg-mint-soft text-success border-mint-border dark:bg-mint-soft">
              Demo
            </Badge>
            {dirty && (
              <Badge tone="warning">
                <ClockIcon size={11} />
                Unsaved changes
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {openSettings && (
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => {
                  if (canLeave()) openSettings();
                }}
              >
                <SettingsIcon size={14} />
                Estimate settings
              </Button>
            )}
            {onOpenBilling && opened?.estimateId && tab === 'estimates' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => {
                  if (canLeave()) onOpenBilling({ estimateId: opened.estimateId });
                }}
              >
                <FileTextIcon size={14} />
                Open in Billing
              </Button>
            )}
          </div>
        </div>

        {tabItems.length > 0 && (
          <Tabs
            ariaLabel="Reception sections"
            items={tabItems}
            value={tab}
            onChange={handleTabChange}
          />
        )}
      </div>

      {/* Inline Patient Registration / Full Search Overlay */}
      {patientsOverlay ? (
        <Patients
          revision={revision}
          permissions={permissions.filter(code => code !== 'patient.notes')}
          close={() => setPatientsOverlay(undefined)}
          closeLabel="Back to Reception"
          initialDirectory={patientsOverlay === 'doctor' ? 'doctors' : undefined}
          onChoose={
            isBooking
              ? choice => {
                  if (patient && patient.id !== choice.id) {
                    setPendingAction({ kind: 'change-patient', choice });
                    return;
                  }
                  setPatient(choice);
                  setDoctorId(choice.doctorId ?? '');
                  setDirty(true);
                  setReviewError('');
                  setPatientsOverlay(undefined);
                }
              : undefined
          }
          onChooseDoctor={
            patientsOverlay === 'doctor'
              ? choice => {
                  setDoctorId(choice.id);
                  setDirty(true);
                  setPatientsOverlay(undefined);
                }
              : undefined
          }
        />
      ) : tab === 'today' ? (
        <TodaysBookingsTab
          revision={revision}
          permissions={permissions}
          onCollectPayment={onOpenBilling ? invoiceId => onOpenBilling({ invoiceId }) : undefined}
          onCollectSample={onOpenSpecimens}
          onOpenOrderHistory={onOpenOrders}
        />
      ) : isBooking && confirmedReceipt ? (
        <BookingSuccessPanel
          confirmed={confirmedReceipt}
          revision={revision}
          patientLabel={patient ? `${patient.fullName} · ${patient.patientNo}` : undefined}
          patientName={patient?.fullName}
          patientMeta={patientMeta}
          canReadInvoice={can('invoice.read')}
          canReadSamples={can('sample.read')}
          canLabelSamples={can('sample.label')}
          onCollectPayment={onOpenBilling ? invoiceId => onOpenBilling({ invoiceId }) : undefined}
          onCollectSample={onOpenSpecimens}
          onNewBooking={startNewBooking}
        />
      ) : isBooking && reviewTerms && bookingInput && patient ? (
        <BookingReviewView
          review={reviewTerms}
          input={bookingInput}
          patientName={patient.fullName}
          patientMeta={patientMeta}
          doctorName={selectedDoctorName}
          urgent={urgent}
          request={(path, body, key) => request(path, revision, body, key)}
          onBack={() => setReviewTerms(undefined)}
          onConfirmed={confirmed => {
            setDirty(false);
            setReviewTerms(undefined);
            setConfirmedReceipt(confirmed);
          }}
          onStale={() => setReviewTerms(undefined)}
        />
      ) : (
        <div className="space-y-4">
          {/* Status / Error Alerts */}
          {notice && (
            <Alert
              tone={
                notice.includes('Could not') || notice.includes('unavailable') || notice.includes('valid')
                  ? 'warning'
                  : 'success'
              }
              role="status"
              icon={<CheckCircleIcon size={15} />}
            >
              {notice}
            </Alert>
          )}
          {conflict && (
            <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              This estimate changed elsewhere. Open the latest revision before saving again.
            </Alert>
          )}
          {overlaps.length > 0 && (
            <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              Selected services include <span className="lb-mono font-semibold">{overlaps.join(', ')}</span> more than once.
              Remove a duplicate selection before continuing.
            </Alert>
          )}
          {reviewError && (
            <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              {reviewError}
            </Alert>
          )}

          {/* MAIN TWO-COLUMN BOOKING LAYOUT (~62% / ~38%) matching visual reference */}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.62fr)_minmax(340px,1fr)]">
            {/* LEFT COLUMN: Patient + Add tests */}
            <div className="min-w-0 space-y-4">
              {/* CARD 1: PATIENT (only in New booking mode; Estimates remain registration-free!) */}
              {isBooking ? (
                <section
                  aria-label="Patient"
                  className="rounded-[12px] border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5">
                    <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                      Patient
                    </h3>
                    {patient && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        onClick={() => {
                          setPatient(undefined);
                          setDoctorId('');
                          setPatientSearch('');
                          setDebouncedPatientQuery('');
                          setDirty(true);
                          setReviewError('');
                          window.setTimeout(() => patientSearchRef.current?.focus(), 20);
                        }}
                      >
                        <SwapIcon size={13} />
                        Change patient
                      </Button>
                    )}
                  </div>

                  {!patient ? (
                    <div className="space-y-2.5">
                      <div className="relative flex flex-wrap gap-2.5 sm:flex-nowrap">
                        <div className="relative min-w-0 flex-1">
                          <SearchIcon
                            size={15}
                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                          />
                          <Input
                            ref={patientSearchRef}
                            type="search"
                            aria-label="Search by name, mobile or patient number"
                            placeholder="Search by name, mobile or patient number"
                            value={patientSearch}
                            onFocus={() => setPatientDropdownOpen(true)}
                            onKeyDown={onPatientSearchKeyDown}
                            onChange={event => {
                              setPatientSearch(event.target.value);
                              setPatientDropdownOpen(true);
                              setPatientHighlight(0);
                            }}
                            className="h-10 pl-9"
                          />

                          {/* Live keyboard-navigable dropdown */}
                          {patientDropdownOpen && debouncedPatientQuery.length >= 2 && (
                            <div
                              role="listbox"
                              aria-label="Matching patients"
                              className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-72 overflow-y-auto rounded-[10px] border border-border bg-[var(--lb-surface-elevated)] p-1 shadow-[var(--lb-shadow-overlay)]"
                            >
                              {patientSearchQuery.isFetching && (
                                <p className="px-3 py-2 text-xs text-muted-foreground">Searching patients…</p>
                              )}
                              {patientSearchQuery.isError && (
                                <p className="px-3 py-2 text-xs text-destructive">
                                  Search failed. Try again or use full search.
                                </p>
                              )}
                              {patientSearchQuery.data?.items.length === 0 && (
                                <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
                                  <span>No matching patients found.</span>
                                  <button
                                    type="button"
                                    data-lb-control="true"
                                    className="cursor-pointer font-semibold text-foreground underline"
                                    onClick={() => setPatientsOverlay('new')}
                                  >
                                    + Register new
                                  </button>
                                </div>
                              )}
                              {patientSearchQuery.data?.items.map((match, idx) => (
                                <button
                                  key={match.id}
                                  type="button"
                                  role="option"
                                  data-lb-control="true"
                                  aria-selected={idx === patientHighlight}
                                  onClick={() => selectInlinePatient(match)}
                                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left transition-colors ${
                                    idx === patientHighlight
                                      ? 'bg-[var(--lb-hover-bg)] text-foreground'
                                      : 'hover:bg-[var(--lb-hover-bg)]'
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint-soft text-xs font-semibold text-success">
                                      {getInitials(match.fullName)}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-medium text-foreground">
                                        {match.fullName}
                                      </p>
                                      <p className="truncate text-xs text-muted-foreground">
                                        {[match.ageDisplay, match.patientNo].filter(Boolean).join(' · ')}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2">
                                    {match.maskedMobile && (
                                      <span className="lb-mono text-xs text-muted-foreground">
                                        {match.maskedMobile}
                                      </span>
                                    )}
                                    {match.possibleDuplicate && (
                                      <Badge tone="warning">Duplicate</Badge>
                                    )}
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {can('patient.create') && (
                          <Button
                            variant="secondary"
                            size="md"
                            className="h-10 shrink-0"
                            disabled={pending}
                            onClick={() => setPatientsOverlay('new')}
                          >
                            <PlusIcon size={14} />
                            New patient
                          </Button>
                        )}
                      </div>
                      {estimateSource && (
                        <p className="text-xs text-success">
                          Converting saved estimate into a booking. Select or register the patient to continue.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Exact visual match to reference Selected Patient Card */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sm font-semibold text-success ring-1 ring-mint-border/50">
                            {getInitials(patient.fullName)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-base font-semibold tracking-[-0.01em] text-foreground">
                              {patient.fullName}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {patientMeta}
                            </p>
                          </div>
                        </div>

                        {patient.maskedMobile && (
                          <div className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                            <PhoneIcon size={14} className="text-muted-foreground" />
                            <span className="lb-mono text-xs sm:text-sm">{patient.maskedMobile}</span>
                          </div>
                        )}
                      </div>

                      {/* Referring doctor dropdown & Urgent checkbox */}
                      <div className="flex flex-wrap items-end gap-4 border-t border-border pt-3.5">
                        <label className="grid min-w-[200px] flex-1 gap-1.5 text-xs font-medium text-muted-foreground">
                          Referring doctor (optional)
                          <Select
                            value={doctorId}
                            disabled={pending}
                            onChange={event => {
                              setDoctorId(event.target.value);
                              setDirty(true);
                            }}
                          >
                            <option value="">Select doctor</option>
                            {doctorsQuery.data?.items.map(doc => (
                              <option key={doc.id} value={doc.id}>
                                {doc.name}
                              </option>
                            ))}
                          </Select>
                        </label>
                        <div className="flex h-9.5 items-center pb-0.5">
                          <Checkbox
                            label="Urgent"
                            checked={urgent}
                            disabled={pending}
                            onChange={event => {
                              setUrgent(event.target.checked);
                              setDirty(true);
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-5 py-3.5">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground">
                      {opened ? 'Editing draft estimate' : 'New price estimate'}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {opened ? (
                        <>
                          <EstimateStateBadge state={opened.state} />{' '}
                          <span className="ml-1.5">Revision {opened.revision}</span>
                        </>
                      ) : (
                        'No patient registration required to check prices or save an estimate.'
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opened && can('estimate.create') && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        onClick={() => {
                          if (canLeave()) loadDraft();
                        }}
                      >
                        <PlusIcon size={13} />
                        New estimate
                      </Button>
                    )}
                    {can('patient.read') && (
                      <Button variant="secondary" size="sm" onClick={() => setPatientsOverlay('search')}>
                        <UserIcon size={13} />
                        Find patient
                      </Button>
                    )}
                  </div>
                </section>
              )}

              {/* CARD 2: ADD TESTS */}
              {(isBooking ? canBook && !estimateSource : editable) && (
                <section
                  aria-label="Add tests"
                  className="rounded-[12px] border border-border bg-card p-5"
                >
                  <div className="space-y-3 pb-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                        Add tests
                      </h3>
                      <div className="flex items-center gap-2">
                        {catalog.isFetching && (
                          <span role="status" className="text-xs text-muted-foreground">
                            Searching…
                          </span>
                        )}
                        <button
                          type="button"
                          data-lb-control="true"
                          onClick={() => setShowDeptFilter(v => !v)}
                          className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                          {showDeptFilter ? 'Hide department' : 'Filter by department'}
                        </button>
                      </div>
                    </div>

                    {/* Prominent search input with / shortcut badge */}
                    <div className="relative">
                      <SearchIcon
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        ref={serviceSearchRef}
                        type="search"
                        aria-label="Search tests or packages"
                        placeholder="Search tests or packages"
                        value={search}
                        maxLength={160}
                        onChange={event => {
                          setSearch(event.target.value);
                          setCatalogPage(0);
                        }}
                        className="h-10 pl-9 pr-10"
                      />
                      {!search && (
                        <kbd
                          aria-hidden="true"
                          className="lb-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[var(--lb-divider-strong)] bg-[var(--lb-soft-grey)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                        >
                          /
                        </kbd>
                      )}
                    </div>

                    {showDeptFilter && (
                      <Input
                        type="search"
                        aria-label="Filter by department"
                        placeholder="Department name"
                        value={department}
                        maxLength={120}
                        onChange={event => {
                          setDepartment(event.target.value);
                          setCatalogPage(0);
                        }}
                        className="h-9"
                      />
                    )}

                    {/* All | Tests | Packages chips matching visual reference */}
                    <div role="tablist" aria-label="Service type" className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'ALL' as const, label: 'All' },
                          { id: 'TEST' as const, label: 'Tests' },
                          { id: 'PACKAGE' as const, label: 'Packages' },
                          ...(hasProfiles ? [{ id: 'PROFILE' as const, label: 'Profiles' }] : []),
                        ] as const
                      ).map(chip => {
                        const active = kindFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            role="tab"
                            data-lb-control="true"
                            aria-selected={active}
                            onClick={() => setKindFilter(chip.id)}
                            className={`cursor-pointer rounded-[8px] px-3 py-1 text-xs font-medium transition-colors ${
                              active
                                ? 'bg-mint-soft text-success ring-1 ring-mint-border/60'
                                : 'text-muted-foreground hover:bg-[var(--lb-hover-bg)] hover:text-foreground'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Clean Service Result Rows */}
                  {filteredCatalog.length === 0 ? (
                    <EmptyState
                      title="No matching tests found"
                      description="Try another name, code, or switch the filter back to All."
                    />
                  ) : (
                    <ul className="divide-y divide-border border-t border-border">
                      {filteredCatalog.map(choice => {
                        const isAdded = selected.some(
                          value => value.configurationRevision === choice.configurationRevision,
                        );
                        const subtitle =
                          choice.kind === 'TEST'
                            ? choice.code
                            : `${choice.code} · ${choice.kind === 'PACKAGE' ? 'Package' : 'Profile'}${
                                choice.components.length
                                  ? ` (${choice.components.map(p => p.code).join(', ')})`
                                  : ''
                              }`;
                        return (
                          <li
                            key={choice.configurationRevision}
                            className="flex items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {choice.name}
                              </p>
                              <p className="lb-mono truncate text-xs text-muted-foreground">
                                {subtitle}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              <span className="lb-mono text-sm font-medium text-foreground">
                                {choice.price
                                  ? formatMoney(choice.price.amount, choice.price.currency)
                                  : 'No price'}
                              </span>
                              <button
                                type="button"
                                data-lb-control="true"
                                aria-label={isAdded ? `Added ${choice.name}` : `Add ${choice.name}`}
                                disabled={pending || selected.length >= 50 || isAdded}
                                onClick={() => addOption(choice)}
                                className={
                                  isAdded
                                    ? 'inline-flex h-8 min-w-[78px] cursor-default items-center justify-center gap-1 rounded-[8px] border border-mint-border/70 bg-mint-soft px-2.5 text-xs font-semibold text-success'
                                    : 'inline-flex h-8 min-w-[78px] cursor-pointer items-center justify-center gap-1 rounded-[8px] border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--lb-hover-bg)] disabled:cursor-not-allowed disabled:opacity-50'
                                }
                              >
                                {isAdded ? (
                                  <>
                                    <CheckCircleIcon size={13} />
                                    Added
                                  </>
                                ) : (
                                  <>
                                    <PlusIcon size={12} />
                                    Add
                                  </>
                                )}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {(catalogPage > 0 || catalog.data?.length === 25) && (
                    <div className="mt-2 flex items-center justify-between border-t border-border pt-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={catalogPage === 0}
                        onClick={() => setCatalogPage(catalogPage - 1)}
                      >
                        Previous
                      </Button>
                      <span className="lb-mono text-xs text-muted-foreground">
                        Page {catalogPage + 1}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={catalog.data?.length !== 25}
                        onClick={() => setCatalogPage(catalogPage + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </section>
              )}

              {/* Estimate Revision Comparison Panel */}
              {compare && opened && tab === 'estimates' && (
                <section
                  aria-label="Estimate comparison"
                  className="space-y-3 rounded-[12px] border border-border bg-card p-5"
                >
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <h4 className="text-sm font-semibold text-foreground">Compare saved selections</h4>
                    {changes.isPending && (
                      <span role="status" className="text-xs text-muted-foreground">Checking current prices…</span>
                    )}
                  </div>
                  {changes.isError && (
                    <Alert tone="danger" role="alert">Could not load comparison. Reopen the latest estimate.</Alert>
                  )}
                  {issuance.data && ['ISSUED', 'EXPIRED'].includes(issuance.data.state) &&
                    can('estimate.create') && can('price.read') && changes.data && (
                      <SuccessorReview
                        key={opened.estimateId}
                        changes={changes.data.selections}
                        catalog={catalog.data ?? []}
                        pending={dirty || pending || conflict}
                        save={selections =>
                          submitDraft('synthetic/estimates/' + opened.estimateId + '/successors', {
                            expectedRevision: opened.revision,
                            selections,
                          })
                        }
                      />
                    )}
                  <div className="divide-y divide-border">
                    {changes.data?.selections.map(change => {
                      const curr = change.current;
                      const orig = selected.find(entry => entry.configurationRevision === change.original);
                      return (
                        <div key={change.original} className="space-y-2 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-foreground">
                              {orig?.name ?? curr?.name ?? 'Saved selection'}
                            </p>
                            <div className="flex gap-1.5">
                              <Badge tone={change.configuration !== 'UNCHANGED' ? 'warning' : 'mint'}>
                                Config: {change.configuration.toLowerCase()}
                              </Badge>
                              <Badge tone={change.pricing !== 'UNCHANGED' ? 'warning' : 'neutral'}>
                                Price: {change.pricing.toLowerCase()}
                              </Badge>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                            {change.originalPrice && (
                              <span className="lb-mono">
                                Saved: {formatMoney(change.originalPrice.amount, change.originalPrice.currency)}
                              </span>
                            )}
                            {curr?.price && (
                              <span className="lb-mono">
                                Current: {formatMoney(curr.price.amount, curr.price.currency)}
                              </span>
                            )}
                          </div>
                          {editable && curr && (change.configuration === 'CHANGED' || change.pricing === 'CHANGED') && (
                            <Button
                              variant="mint"
                              size="sm"
                              disabled={dirty || pending || conflict}
                              onClick={() =>
                                setPendingAction({
                                  kind: 'adopt',
                                  code: curr.code,
                                  estimateId: opened.estimateId,
                                  payload: {
                                    expectedRevision: opened.revision,
                                    originalSelection: change.original,
                                    currentSelection: curr.configurationRevision,
                                    proposedPriceRevision: curr.price?.revision ?? null,
                                  },
                                })
                              }
                            >
                              Adopt current {curr.name}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* RIGHT COLUMN: Sticky Booking summary + Create estimate footer card */}
            <aside className="space-y-3 lg:sticky lg:top-[72px]">
              <div className="rounded-[12px] border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-2 pb-4">
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                    {isBooking ? 'Booking summary' : 'Estimate summary'}
                  </h3>
                  <Badge
                    tone={selected.length > 0 ? 'mint' : 'neutral'}
                    className={
                      selected.length > 0
                        ? 'bg-mint-soft text-success border-mint-border/70 dark:bg-mint-soft'
                        : ''
                    }
                  >
                    <span className="lb-tabular">{serviceCountLabel}</span>
                  </Badge>
                </div>

                {selected.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Select tests from the left to see your summary.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/70 pb-3">
                    {selected.map(value => (
                      <li key={value.configurationRevision} className="space-y-1 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 text-sm font-medium text-foreground">
                            {value.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="lb-mono text-sm text-foreground">
                              {value.price
                                ? formatMoney(value.price.amount, value.price.currency)
                                : '—'}
                            </span>
                            {(isBooking ? !estimateSource : editable) && (
                              <button
                                type="button"
                                data-lb-control="true"
                                aria-label={`Remove ${value.name}`}
                                title={`Remove ${value.name}`}
                                disabled={pending}
                                onClick={() => removeSelection(value.configurationRevision)}
                                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-[var(--lb-danger-hover)] hover:text-destructive disabled:opacity-50"
                              >
                                <CloseIcon size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                        {(value.proposedPriceChanged || value.configurationChanged) && (
                          <p className="text-[11px] text-[var(--lb-amber-text)]">
                            {value.proposedPriceChanged
                              ? 'Price updated since saving — compare before issuing.'
                              : 'Newer test configuration available.'}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {/* Subtotal / Discount / Tax / Total payable matching reference */}
                <dl className="space-y-2 border-t border-border pt-3.5 text-sm">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <dt>Subtotal</dt>
                    <dd className="lb-mono font-medium text-foreground">
                      {proposedSubtotal !== null && singleCurrency
                        ? formatMoney(proposedSubtotal, singleCurrency)
                        : singleCurrency
                          ? formatMoney('0', singleCurrency)
                          : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <dt>Discount</dt>
                    <dd className="lb-mono font-medium text-foreground">
                      {singleCurrency ? formatMoney('0', singleCurrency) : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <dt>Tax</dt>
                    <dd className="lb-mono font-medium text-foreground">
                      {singleCurrency ? formatMoney('0', singleCurrency) : '—'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3.5 flex items-baseline justify-between border-t border-border pt-3.5">
                  <span className="text-base font-semibold text-foreground">Total payable</span>
                  <span className="lb-mono text-2xl font-bold tracking-[-0.02em] text-foreground">
                    {proposedSubtotal !== null && singleCurrency
                      ? formatMoney(proposedSubtotal, singleCurrency)
                      : '—'}
                  </span>
                </div>

                {/* Primary Action */}
                {isBooking ? (
                  <div className="mt-4 space-y-2">
                    <Button
                      variant="primary"
                      size="lg"
                      className="h-11 w-full text-sm font-semibold"
                      loading={quoteMutation.isPending}
                      disabled={!patient || !selected.length || pending || overlaps.length > 0 || !durable.data}
                      onClick={startReviewBooking}
                    >
                      <span>Review booking</span>
                      <ArrowRightIcon size={15} />
                    </Button>
                    <p className="text-center text-xs text-muted-foreground">
                      {!patient
                        ? 'Select or register a patient to continue.'
                        : !selected.length
                          ? 'Add at least one test to continue.'
                          : 'You can check the details before confirming.'}
                    </p>
                  </div>
                ) : editable ? (
                  <form
                    className="mt-4 space-y-3"
                    onSubmit={event => {
                      event.preventDefault();
                      submitDraft(opened ? 'estimates/' + opened.estimateId + '/revisions' : 'estimates', {
                        expectedRevision: opened?.revision ?? 0,
                        note,
                        selections: selected.map(value => value.configurationRevision),
                      });
                    }}
                  >
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Note (optional)
                      <textarea
                        value={note}
                        maxLength={500}
                        rows={2}
                        placeholder="Customer note or reference"
                        disabled={save.isPending}
                        onChange={event => {
                          setNote(event.target.value);
                          setDirty(true);
                        }}
                        className="w-full rounded-[8px] border border-[var(--lb-divider-strong)] bg-[var(--lb-input-bg)] px-3 py-2 text-sm text-foreground"
                      />
                    </label>
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      className="h-11 w-full font-semibold"
                      loading={save.isPending}
                      disabled={save.isPending || !selected.length || conflict || overlaps.length > 0}
                    >
                      Save estimate
                    </Button>
                  </form>
                ) : null}

                {/* Estimate secondary actions when viewing a saved draft */}
                {!isBooking && opened && (
                  <div className="mt-3 space-y-2 border-t border-border pt-3">
                    <div className="flex flex-wrap gap-2">
                      {opened.state === 'DRAFT' && durable.data && can('estimate.convert') && can('estimate.read') && (
                        <Button
                          variant="mint"
                          size="sm"
                          disabled={dirty || pending || conflict || !selected.length}
                          onClick={() => {
                            setEstimateSource({ id: opened.estimateId, revision: opened.revision });
                            setCompare(false);
                            setTab('booking');
                          }}
                        >
                          Convert to booking
                        </Button>
                      )}
                      {can('estimate.read') && can('catalog.read') && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setCompare(v => !v)}
                        >
                          {compare ? 'Hide comparison' : 'Check price changes'}
                        </Button>
                      )}
                    </div>
                    {opened.state === 'DRAFT' && can('estimate.cancel') && (
                      <form
                        className="space-y-2 pt-1"
                        onSubmit={event => {
                          event.preventDefault();
                          if (dirty) return;
                          setPendingAction({
                            kind: 'cancel-estimate',
                            estimateId: opened.estimateId,
                            expectedRevision: opened.revision,
                            reason: cancelReason,
                          });
                        }}
                      >
                        <Input
                          value={cancelReason}
                          required
                          maxLength={500}
                          aria-label="Cancellation reason"
                          placeholder="Reason for cancelling estimate"
                          onChange={event => setCancelReason(event.target.value)}
                          className="h-9"
                        />
                        <Button
                          type="submit"
                          variant="danger"
                          size="sm"
                          className="w-full"
                          disabled={dirty || save.isPending || conflict || !cancelReason.trim()}
                        >
                          Cancel estimate
                        </Button>
                      </form>
                    )}
                  </div>
                )}
              </div>

              {/* Exact visual match: "Only checking prices? Create estimate" */}
              {isBooking && canEstimates && (
                <div className="rounded-[12px] border border-border bg-card px-4 py-3 text-center text-sm text-muted-foreground">
                  Only checking prices?{' '}
                  <button
                    type="button"
                    data-lb-control="true"
                    onClick={() => handleTabChange('estimates')}
                    className="cursor-pointer font-semibold text-foreground underline underline-offset-4 hover:opacity-80"
                  >
                    Create estimate
                  </button>
                </div>
              )}
            </aside>
          </div>

          {/* Saved Estimates List (inside Estimates tab only) */}
          {!isBooking && can('estimate.read') && (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Saved estimates</h3>
                    <p className="text-xs text-muted-foreground">
                      Reopen a draft to edit, compare prices, or convert into a booking.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Checkbox
                      label="Created by me"
                      checked={filters.mine}
                      onChange={event => {
                        setFilters(prev => ({ ...prev, mine: event.target.checked }));
                        setHistoryPage(0);
                      }}
                    />
                    <Select
                      aria-label="Estimate status"
                      value={stateFilter}
                      onChange={event => {
                        setStateFilter(event.target.value);
                        setHistoryPage(0);
                      }}
                      className="h-9 w-36"
                    >
                      <option value="">All statuses</option>
                      <option value="DRAFT">Draft</option>
                      <option value="CANCELLED">Cancelled</option>
                    </Select>
                  </div>
                </div>

                {drafts.isFetching && (
                  <p role="status" className="px-5 py-4 text-xs text-muted-foreground">Loading estimates…</p>
                )}
                {drafts.data?.length === 0 && (
                  <div className="p-5">
                    <EmptyState
                      title="No saved estimates"
                      description="Save a price enquiry above to keep it ready for follow-up."
                    />
                  </div>
                )}
                {drafts.data && drafts.data.length > 0 && (
                  <ul className="divide-y divide-border">
                    {drafts.data.map(record => (
                      <li
                        key={record.id}
                        className={
                          opened?.estimateId === record.estimateId
                            ? 'bg-mint-soft/60 dark:bg-mint-soft'
                            : 'hover:bg-[var(--lb-hover-bg)]'
                        }
                      >
                        <button
                          type="button"
                          data-lb-control="true"
                          disabled={pending}
                          onClick={() => {
                            if (canLeave()) loadDraft(record);
                          }}
                          className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-3 text-left disabled:opacity-50"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="truncate text-sm font-medium text-foreground">
                              {record.note?.trim() || `${record.items.length} service${record.items.length === 1 ? '' : 's'} · ${new Date(record.recordedAt).toLocaleDateString()}`}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {new Date(record.recordedAt).toLocaleString()} · Rev {record.revision} · {record.items.length} item{record.items.length === 1 ? '' : 's'}
                            </p>
                          </div>
                          <EstimateStateBadge state={record.state} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {(historyPage > 0 || drafts.data?.length === 25) && (
                  <div className="flex items-center justify-between border-t border-border px-5 py-2.5">
                    <Button variant="secondary" size="sm" disabled={historyPage === 0} onClick={() => setHistoryPage(historyPage - 1)}>
                      Previous
                    </Button>
                    <span className="lb-mono text-xs text-muted-foreground">Page {historyPage + 1}</span>
                    <Button variant="secondary" size="sm" disabled={drafts.data?.length !== 25} onClick={() => setHistoryPage(historyPage + 1)}>
                      Next
                    </Button>
                  </div>
                )}
              </div>

              {opened && history.data && history.data.length > 0 && (
                <div className="rounded-[12px] border border-border bg-card">
                  <div className="border-b border-border px-5 py-3">
                    <h4 className="text-sm font-semibold text-foreground">Revision history</h4>
                  </div>
                  <ul className="divide-y divide-border">
                    {history.data.map(record => (
                      <li key={record.id} className="px-5 py-3">
                        <details>
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-foreground">
                            <span>Revision {record.revision} · {new Date(record.recordedAt).toLocaleString()}</span>
                            <EstimateStateBadge state={record.state} />
                          </summary>
                          <div className="mt-2 space-y-1.5 border-l-2 border-border pl-3 text-xs text-muted-foreground">
                            {record.note && <p className="text-foreground">{record.note}</p>}
                            <ol className="space-y-0.5 text-foreground">
                              {record.items.map(value => (
                                <li key={value.configurationRevision}>
                                  {value.name} <span className="lb-mono text-muted-foreground">({value.code})</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {(revisionPage > 0 || history.data.length === 25) && (
                    <div className="flex items-center justify-between border-t border-border px-5 py-2.5">
                      <Button variant="secondary" size="sm" disabled={revisionPage === 0} onClick={() => setRevisionPage(revisionPage - 1)}>
                        Previous
                      </Button>
                      <span className="lb-mono text-xs text-muted-foreground">Page {revisionPage + 1}</span>
                      <Button variant="secondary" size="sm" disabled={history.data.length !== 25} onClick={() => setRevisionPage(revisionPage + 1)}>
                        Next
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === 'change-patient'
            ? 'Change selected patient?'
            : pendingAction?.kind === 'adopt'
              ? `Adopt updated ${pendingAction.code}?`
              : 'Cancel draft estimate?'
        }
        description={
          pendingAction?.kind === 'change-patient'
            ? 'Changing the patient will clear the current booking selections and urgency setting.'
            : pendingAction?.kind === 'adopt'
              ? 'Save the updated configuration and price in a new draft revision?'
              : 'Cancel this draft estimate with the entered reason. This cannot be undone.'
        }
        confirmLabel={
          pendingAction?.kind === 'change-patient'
            ? 'Change patient'
            : pendingAction?.kind === 'adopt'
              ? 'Adopt revision'
              : 'Cancel estimate'
        }
        tone={pendingAction?.kind === 'cancel-estimate' ? 'danger' : 'primary'}
        busy={pending}
        onCancel={() => setPendingAction(undefined)}
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(undefined);
          if (!action) return;
          if (action.kind === 'change-patient') {
            if (!estimateSource) setSelected([]);
            setUrgent(false);
            setPatient(action.choice);
            setDoctorId(action.choice.doctorId ?? '');
            setDirty(true);
            setReviewError('');
            setPatientsOverlay(undefined);
          } else if (action.kind === 'adopt') {
            submitDraft('estimates/' + action.estimateId + '/adopt', action.payload);
          } else {
            submitDraft('estimates/' + action.estimateId + '/cancel', {
              expectedRevision: action.expectedRevision,
              reason: action.reason,
            });
          }
        }}
      />
    </section>
  );
}
