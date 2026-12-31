'use client';

import { type ComponentProps, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DataTableFooter,
  EmptyState,
  Tabs,
} from '@/components/ui';
import { BarcodeIcon, CheckCircleIcon, SearchIcon } from '@/components/pilot/icons';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, readProblemCode } from '../price-draft-preview/api';

const states = ['PENDING_COLLECTION', 'COLLECTED', 'RECEIVED', 'PROCESSING', 'PROCESSED', 'REJECTED'] as const;
const stateNames: Record<string, string> = {
  PENDING_COLLECTION: 'Pending collection',
  COLLECTED: 'Collected',
  RECEIVED: 'Received',
  PROCESSING: 'Processing',
  PROCESSED: 'Processed',
  REJECTED: 'Rejected',
};
type SpecimenTab = 'collection' | 'receiving' | 'processing' | 'history';

const specimen = z.object({
  id: z.uuid(),
  patient: z.uuid(),
  order: z.uuid(),
  sampleNumber: z.string(),
  state: z.enum(states),
  version: z.number().int(),
  urgent: z.boolean(),
  replaces: z.uuid().nullish(),
  replacement: z.uuid().nullish(),
  cancelled: z.boolean(),
  plannedAt: z.string(),
  replacementReason: z.string().nullish(),
});
const event = z.object({
  state: z.string(),
  version: z.number(),
  recordedAt: z.string(),
  reason: z.string().nullish(),
});
const reason = z.object({ code: z.string(), description: z.string() });
const patientSummary = z.object({
  id: z.uuid(),
  fullName: z.string(),
  patientNo: z.string(),
  maskedMobile: z.string().nullish(),
});
const labelEvent = z.object({
  id: z.uuid(),
  kind: z.string(),
  reason: z.string().nullish(),
  recordedAt: z.string(),
});
const groupedSpecimen = z.object({
  id: z.uuid(),
  sampleNumber: z.string(),
  state: z.enum(states),
  version: z.number().int(),
  material: z.string().nullish(),
  container: z.string().nullish(),
  tests: z.array(z.string()).default([]),
  labelIssued: z.boolean().nullish(),
  collectedAt: z.string().nullish(),
  receivedAt: z.string().nullish(),
  processedAt: z.string().nullish(),
});
const groupedBooking = z.object({
  order: z.uuid(),
  patient: z.uuid(),
  patientNumber: z.string(),
  patientName: z.string(),
  bookedAt: z.string(),
  urgent: z.boolean(),
  collected: z.number().int(),
  total: z.number().int(),
  specimens: z.array(groupedSpecimen),
});
type Specimen = z.infer<typeof specimen>;
type Props = {
  revision: string;
  permissions: string[];
  close: () => void;
  onSessionUpdate: ComponentProps<typeof AccessReauthPrompt>['onVerified'];
  initialOrder?: string;
  onInitialOrderConsumed?: () => void;
  onOpenWorklist?: (sampleNumber: string) => void;
};
const endpoint = '/api/v1/reception/synthetic/specimens';

async function call(revision: string, path: string, body?: object, key?: string, abort?: AbortSignal) {
  const headers = new Headers({ 'X-Context-Revision': revision });
  const timeout = AbortSignal.timeout(15000);
  const signal = abort ? AbortSignal.any([abort, timeout]) : timeout;
  if (body) {
    const csrf = await fetch('/api/v1/auth/csrf', { signal, cache: 'no-store' });
    if (!csrf.ok) throw new Error('Refresh the session before continuing.');
    headers.set('X-CSRF-TOKEN', z.object({ token: z.string() }).parse(await csrf.json()).token);
    headers.set('Idempotency-Key', key!);
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(endpoint + path, {
    headers,
    signal,
    cache: 'no-store',
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new CommercialApiError(response.status, await readProblemCode(response));
  return response;
}
function failure(error: unknown) {
  if (error instanceof CommercialApiError) {
    if (error.code === 'FRESH_MFA_REQUIRED') return 'Verify MFA and retry this action.';
    if (error.status === 409) return 'The specimen or session changed. Reopen the specimen before trying again.';
    if (error.status === 404) return 'No matching specimen is available in this branch.';
    if (error.status === 403) return 'Check your specimen permissions for this branch.';
  }
  return 'Check the specimen details and try again.';
}
const time = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = (value: string) =>
  new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function initials(name?: string) {
  if (!name) return 'SP';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function SyntheticSpecimens({
  revision,
  permissions,
  close,
  onSessionUpdate,
  initialOrder,
  onInitialOrderConsumed,
  onOpenWorklist,
}: Props) {
  const cache = useQueryClient();
  const has = (code: string) => permissions.includes(code);
  const [tab, setTab] = useState<SpecimenTab>(() =>
    initialOrder
      ? 'collection'
      : has('sample.collect')
        ? 'collection'
        : has('sample.receive')
          ? 'receiving'
          : has('sample.process')
            ? 'processing'
            : 'history',
  );
  const [selected, setSelected] = useState<string>();
  const selectedHeading = useRef<HTMLHeadingElement>(null);
  const barcodeInput = useRef<HTMLInputElement>(null);
  const [scanned, setScanned] = useState<{ id: string; version: number; revision: string }>();
  const [actionChoice, setActionChoice] = useState<{ id: string; version: number; action: string }>();
  const [state, setState] = useState<string>(() =>
    initialOrder
      ? ''
      : has('sample.collect')
        ? 'PENDING_COLLECTION'
        : has('sample.receive')
          ? 'COLLECTED'
          : has('sample.process')
            ? 'RECEIVED'
            : '',
  );
  const [page, setPage] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [patientFilter, setPatientFilter] = useState<z.infer<typeof patientSummary>>();
  const [validation, setValidation] = useState('');
  const [patientConfirmInput, setPatientConfirmInput] = useState('');
  const [sampleConfirmInput, setSampleConfirmInput] = useState('');
  const [labelHistory, setLabelHistory] = useState(false);
  const [lastReceiptNotice, setLastReceiptNotice] = useState('');
  const [confirmation, setConfirmation] = useState<{
    path: string;
    body: object;
    label: string;
    sample: string;
  }>();

  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const [filters, setFilters] = useState<Record<string, string>>((): Record<string, string> =>
    initialOrder ? { order: initialOrder } : {},
  );

  useEffect(() => {
    if (initialOrder) onInitialOrderConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [verify, setVerify] = useState(false);
  const retry = useRef<{ request: string; key: string }>(undefined);
  const submitting = useRef(false);
  const key = ['synthetic-specimens', revision];

  function handleTabChange(nextTab: SpecimenTab) {
    setTab(nextTab);
    setPage(0);
    setValidation('');
    setLastReceiptNotice('');
    if (nextTab === 'collection') setState(filters.order ? '' : 'PENDING_COLLECTION');
    else if (nextTab === 'receiving') {
      setState('COLLECTED');
      requestAnimationFrame(() => barcodeInput.current?.focus());
    } else if (nextTab === 'processing') setState('RECEIVED');
    else setState('');
  }

  const canGroupedBookings = has('sample.read') && has('patient.read') && has('order.read');

  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);

  const groupedBookingsQuery = useQuery({
    queryKey: [...key, 'bookings', state, page, urgent, filters, patientFilter?.id],
    enabled: canGroupedBookings && !bookingsUnavailable && tab === 'collection' && !filters.from && !filters.before,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        page: String(page),
        ...(filters.order ? { order: filters.order } : {}),
        ...(patientFilter ? { patient: patientFilter.id } : {}),
      });
      if (state) params.set('state', state);
      if (urgent) params.set('urgent', 'true');
      try {
        return z
          .array(groupedBooking)
          .parse(await (await call(revision, '/bookings?' + params, undefined, undefined, signal)).json());
      } catch (err) {
        if (err instanceof CommercialApiError && (err.status === 400 || err.status === 404)) {
          setBookingsUnavailable(true);
          return null;
        }
        throw err;
      }
    },
  });

  const queue = useQuery({
    queryKey: [...key, state, page, urgent, filters, patientFilter?.id],
    enabled: !(canGroupedBookings && !bookingsUnavailable && tab === 'collection' && !filters.from && !filters.before),
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        ...filters,
        page: String(page),
        ...(patientFilter ? { patient: patientFilter.id } : {}),
      });
      if (state) params.set('state', state);
      if (urgent) params.set('urgent', 'true');
      return z
        .array(specimen)
        .parse(await (await call(revision, '?' + params, undefined, undefined, signal)).json());
    },
  });

  // Recent received list for the Receiving tab right panel.
  const recentlyReceivedQuery = useQuery({
    queryKey: [...key, 'recently-received'],
    enabled: tab === 'receiving',
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z
        .array(specimen)
        .parse(
          await (
            await call(revision, '?state=RECEIVED&page=0', undefined, undefined, signal)
          ).json(),
        ),
  });

  const detail = useQuery({
    queryKey: [...key, selected, 'detail'],
    enabled: !!selected,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      specimen.parse(
        await (await call(revision, '/' + selected, undefined, undefined, signal)).json(),
      ),
  });

  // Load authoritative booking group for the selected/scanned specimen (material, container, tests, timestamps).
  const selectedOrderId = detail.data?.order;
  const selectedGroupQuery = useQuery({
    queryKey: [...key, 'selected-booking', selectedOrderId],
    enabled: canGroupedBookings && !bookingsUnavailable && !!selectedOrderId,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const groups = z
        .array(groupedBooking)
        .parse(
          await (
            await call(revision, '/bookings?order=' + encodeURIComponent(selectedOrderId!) + '&page=0', undefined, undefined, signal)
          ).json(),
        );
      return groups.find(g => g.order === selectedOrderId) ?? null;
    },
  });
  const selectedGroup = selectedGroupQuery.data;
  const selectedGroupSpecimen = selectedGroup?.specimens.find(s => s.id === selected);

  const history = useQuery({
    queryKey: [...key, selected, 'history'],
    enabled: !!selected,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z
        .array(event)
        .parse(
          await (await call(revision, '/' + selected + '/events', undefined, undefined, signal)).json(),
        ),
  });

  const labels = useQuery({
    queryKey: [...key, selected, 'label-history'],
    enabled: !!selected && labelHistory && has('sample.label'),
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z
        .array(labelEvent)
        .parse(
          await (
            await call(revision, '/' + selected + '/label-history', undefined, undefined, signal)
          ).json(),
        ),
  });

  const reasons = useQuery({
    queryKey: [...key, 'reasons'],
    enabled: !!selected && has('sample.reject'),
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z
        .array(reason)
        .parse(
          await (
            await call(revision, '/rejection-reasons', undefined, undefined, signal)
          ).json(),
        ),
  });

  const patientIds = has('patient.read')
    ? [
        ...new Set([
          ...(detail.data ? [detail.data.patient] : []),
          ...(queue.data ?? []).map(entry => entry.patient),
          ...(recentlyReceivedQuery.data ?? []).slice(0, 8).map(entry => entry.patient),
        ]),
      ].filter(id => id !== patientFilter?.id || id === detail.data?.patient)
    : [];

  const patientQueries = useQueries({
    queries: patientIds.map(id => ({
      queryKey: [...key, id, 'patient'],
      retry: false,
      staleTime: 30_000,
      gcTime: 0,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        patientSummary.parse(
          await getJson('patients/' + id + '?receptionSelection=true', revision, signal),
        ),
    })),
  });

  const patientsById = new Map(
    patientQueries.flatMap(query => (query.data ? [[query.data.id, query.data] as const] : [])),
  );
  const patient = detail.data ? patientsById.get(detail.data.patient) : undefined;
  if (patientFilter && has('patient.read') && !patientsById.has(patientFilter.id)) {
    patientsById.set(patientFilter.id, patientFilter);
  }

  // Prefer authoritative V94 grouped bookings when permitted; fall back to flat queue grouping.
  const useGroupedEndpoint =
    canGroupedBookings && !bookingsUnavailable && tab === 'collection' && !filters.from && !filters.before;

  const bookingGroups = useMemo(() => {
    if (useGroupedEndpoint && groupedBookingsQuery.data) {
      return groupedBookingsQuery.data.map(g => ({
        orderId: g.order,
        patientId: g.patient,
        patientName: g.patientName,
        patientNumber: g.patientNumber,
        bookedAt: g.bookedAt,
        items: g.specimens.map(s => ({
          id: s.id,
          sampleNumber: s.sampleNumber,
          state: s.state,
          material: s.material ?? null,
          container: s.container ?? null,
          tests: s.tests,
          labelIssued: s.labelIssued ?? null,
        })),
        collectedCount: g.collected,
        activeCount: g.total,
        urgent: g.urgent,
      }));
    }
    const groups = new Map<string, Specimen[]>();
    for (const item of queue.data ?? []) {
      const list = groups.get(item.order);
      if (list) list.push(item);
      else groups.set(item.order, [item]);
    }
    return Array.from(groups.entries()).map(([orderId, items]) => {
      const collectedCount = items.filter(
        i => !i.cancelled && ['COLLECTED', 'RECEIVED', 'PROCESSING', 'PROCESSED'].includes(i.state),
      ).length;
      const activeCount = items.filter(i => !i.cancelled).length;
      return {
        orderId,
        patientId: items[0].patient,
        patientName: undefined as string | undefined,
        patientNumber: undefined as string | undefined,
        bookedAt: undefined as string | undefined,
        items: items.map(s => ({
          id: s.id,
          sampleNumber: s.sampleNumber,
          state: s.state,
          material: null as string | null,
          container: null as string | null,
          tests: [] as string[],
          labelIssued: null as boolean | null,
        })),
        collectedCount,
        activeCount,
        urgent: items.some(i => i.urgent),
      };
    });
  }, [useGroupedEndpoint, groupedBookingsQuery.data, queue.data]);

  const patientSearch = useQuery({
    queryKey: [...key, 'patient-search', term],
    enabled: has('patient.read') && !patientFilter && term.length >= 2,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/auth/csrf', { signal, cache: 'no-store' });
      if (!response.ok) throw new CommercialApiError(response.status);
      const { token } = z.object({ token: z.string() }).parse(await response.json());
      const match = /^PAT-/i.test(term)
        ? { patientNo: term }
        : /^\+?\d[\d\s-]{4,}$/.test(term)
          ? { mobile: term.replace(/\D/g, '') }
          : { name: term };
      const result = await fetch('/api/v1/patients/search', {
        method: 'POST',
        signal,
        cache: 'no-store',
        headers: {
          'X-CSRF-TOKEN': token,
          'X-Context-Revision': revision,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...match, page: 0, size: 6 }),
      });
      if (!result.ok) throw new CommercialApiError(result.status);
      return z.object({ items: z.array(patientSummary) }).parse(await result.json()).items;
    },
  });

  const scan = useMutation({
    mutationFn: async (value: string) =>
      specimen.parse(
        await (
          await call(revision, '/scan?barcode=' + encodeURIComponent(value))
        ).json(),
      ),
    onSuccess: value => {
      openSample(value.id);
      setScanned({ id: value.id, version: value.version, revision });
      if (barcodeInput.current) barcodeInput.current.value = '';
    },
  });

  const mutation = useMutation({
    mutationFn: async ({
      path,
      body,
      label,
      print,
    }: {
      path: string;
      body: object;
      label?: Specimen;
      print?: boolean;
    }) => {
      const signature = JSON.stringify([path, body]);
      if (retry.current?.request !== signature) {
        retry.current = { request: signature, key: crypto.randomUUID() };
      }
      const response = await call(revision, path, body, retry.current.key);
      if (label) {
        const url = URL.createObjectURL(await response.blob());
        if (print) {
          const frame = document.createElement('iframe');
          frame.hidden = true;
          frame.title = 'Specimen label';
          frame.onload = () => frame.contentWindow?.print();
          frame.src = url;
          document.body.append(frame);
          setTimeout(() => frame.remove(), 60_000);
        } else {
          const link = document.createElement('a');
          link.href = url;
          link.download = label.sampleNumber + '.pdf';
          link.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else if (path.endsWith('/recollect')) {
        openSample(specimen.parse(await response.json()).id);
      } else if (path.endsWith('/events/RECEIVED') && tab === 'receiving') {
        setLastReceiptNotice('Specimen received. Ready to scan next barcode.');
        requestAnimationFrame(() => barcodeInput.current?.focus());
      }
    },
    onSuccess: async () => {
      retry.current = undefined;
      setPatientConfirmInput('');
      setSampleConfirmInput('');
      await cache.invalidateQueries({ queryKey: key });
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  function openSample(id?: string) {
    setSelected(id);
    setValidation('');
    setLabelHistory(false);
    setScanned(undefined);
    setActionChoice(undefined);
    setPatientConfirmInput('');
    setSampleConfirmInput('');
  }

  function choosePatient(match: z.infer<typeof patientSummary>) {
    setPatientFilter(match);
    openSample();
    setPage(0);
    setState('');
  }

  function submit(form: FormEvent<HTMLFormElement>, sample: Specimen) {
    form.preventDefault();
    if (submitting.current) return;
    const data = new FormData(form.currentTarget);
    const action = String(data.get('action') ?? selectedAction);
    const explanation = String(data.get('reason') ?? '').trim();
    setValidation('');
    if (action === 'issue-label' || action === 'reprint-label') {
      if (action === 'reprint-label' && !explanation) {
        setValidation('Enter a reason for reprinting.');
        return;
      }
      submitting.current = true;
      const trigger = (form.nativeEvent as SubmitEvent).submitter;
      mutation.mutate({
        path: '/' + sample.id + '/label',
        body: action === 'issue-label' ? {} : { reason: explanation },
        label: sample,
        print: trigger instanceof HTMLButtonElement && trigger.value === 'print',
      });
    } else {
      if (
        !patient ||
        patient.id !== sample.patient ||
        String(data.get('patient')).trim().toUpperCase() !== patient.patientNo.toUpperCase()
      ) {
        setValidation('The patient number does not match this specimen. Check the patient and try again.');
        return;
      }
      if (!actions.some(available => available.id === action)) return;
      const sampleNumber = scanConfirmed
        ? sample.sampleNumber
        : String(data.get('sample')).trim().toUpperCase();
      if (sampleNumber !== sample.sampleNumber) {
        setValidation('The label number does not match this specimen. Scan the label again or check the printed number.');
        return;
      }
      const request = {
        path: '/' + sample.id + (action === 'recollect' ? '/recollect' : '/events/' + action),
        body: {
          patient: sample.patient,
          order: sample.order,
          sampleNumber,
          expectedVersion: sample.version,
          reason: explanation || null,
          rejectionCode: data.get('rejectionCode') || null,
        },
      };
      if (action === 'REJECTED' || action === 'recollect') {
        setConfirmation({
          ...request,
          label: action === 'REJECTED' ? 'Reject specimen' : 'Plan replacement specimen',
          sample: sample.sampleNumber,
        });
        return;
      }
      submitting.current = true;
      mutation.mutate(request);
    }
  }

  const sample = detail.data;
  useEffect(() => {
    if (sample?.id === selected) selectedHeading.current?.focus();
  }, [sample?.id, selected, scanned]);

  const actions: { id: string; label: string }[] = [];
  if (sample && !sample.cancelled) {
    if (sample.state === 'PENDING_COLLECTION' && has('sample.collect')) {
      actions.push({ id: 'COLLECTED', label: 'Record collection' });
    }
    if (sample.state === 'COLLECTED' && has('sample.receive')) {
      actions.push({ id: 'RECEIVED', label: 'Record receipt' });
    }
    if (sample.state === 'RECEIVED' && has('sample.process')) {
      actions.push({ id: 'PROCESSING', label: 'Start processing' });
    }
    if (sample.state === 'PROCESSING' && has('sample.process')) {
      actions.push({ id: 'PROCESSED', label: 'Complete processing' });
    }
    if (['COLLECTED', 'RECEIVED', 'PROCESSING'].includes(sample.state) && has('sample.reject')) {
      actions.push({ id: 'REJECTED', label: 'Reject specimen' });
    }
    if (sample.state === 'REJECTED' && !sample.replacement && has('sample.collect')) {
      actions.push({ id: 'recollect', label: 'Plan replacement specimen' });
    }
  }

  const scanConfirmed =
    !!sample && scanned?.id === sample.id && scanned.version === sample.version && scanned.revision === revision;
  const selectedAction =
    actionChoice?.id === sample?.id && actionChoice?.version === sample?.version
      ? actionChoice?.action
      : actions[0]?.id;
  const actionLabel = actions.find(action => action.id === selectedAction)?.label;

  const patientMatchState =
    patient && patientConfirmInput.trim().length > 0
      ? patientConfirmInput.trim().toUpperCase() === patient.patientNo.toUpperCase()
      : null;
  const sampleMatchState =
    sample && sampleConfirmInput.trim().length > 0
      ? sampleConfirmInput.trim().toUpperCase() === sample.sampleNumber.toUpperCase()
      : null;

  const siblingSamples = sample
    ? (queue.data ?? []).filter(entry => entry.order === sample.order)
    : [];

  return (
    <section className="space-y-4">
      {/* Header matching 02-collection.png / 03-receiving.png */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-2xl font-bold tracking-[-0.025em] text-foreground">Specimens</h2>
          <Badge tone="mint">Demo</Badge>
        </div>
        <Button variant="ghost" size="sm" onClick={close} disabled={mutation.isPending}>
          Back to workspace
        </Button>
      </div>

      {/* Primary Workflow Tabs */}
      <Tabs
        variant="underline"
        ariaLabel="Specimen workflow"
        value={tab}
        onChange={val => handleTabChange(val as SpecimenTab)}
        items={[
          ...(has('sample.collect') ? [{ id: 'collection', label: 'Collection' }] : []),
          ...(has('sample.receive') ? [{ id: 'receiving', label: 'Receiving' }] : []),
          ...(has('sample.process') ? [{ id: 'processing', label: 'Processing' }] : []),
          { id: 'history', label: 'History' },
        ]}
      />

      {filters.order && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-mint-border bg-mint-soft/60 px-3 py-2 text-xs text-foreground dark:bg-mint-soft">
          <span>Showing specimens for the selected booking</span>
          <button
            type="button"
            data-lb-control="true"
            className="cursor-pointer rounded-[6px] border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-[var(--lb-hover-bg)]"
            onClick={() => {
              setFilters(prev => {
                const next = { ...prev };
                delete next.order;
                return next;
              });
              setPage(0);
            }}
          >
            Clear order filter
          </button>
        </div>
      )}

      {/* Prominent Mint-Bordered Barcode Scanner Bar */}
      <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <form
          className="flex items-center gap-2 rounded-[10px] border-2 border-mint bg-card px-3 py-1.5 shadow-sm"
          onSubmit={e => {
            e.preventDefault();
            const barcode = barcodeInput.current?.value.trim();
            if (barcode && !scan.isPending && !mutation.isPending) scan.mutate(barcode);
          }}
        >
          <BarcodeIcon size={18} className="shrink-0 text-foreground" />
          <label className="min-w-0 flex-1">
            <span className="sr-only">Specimen barcode</span>
            <input
              ref={barcodeInput}
              name="barcode"
              required
              autoComplete="off"
              placeholder={
                tab === 'receiving'
                  ? 'Scan next specimen barcode'
                  : 'Scan specimen barcode or enter label number'
              }
              className="w-full border-0 bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </label>
          <Button type="submit" variant="primary" size="sm" loading={scan.isPending} disabled={mutation.isPending}>
            Find specimen
          </Button>
        </form>

        {has('patient.read') && (
          <div className="relative">
            {patientFilter ? (
              <div className="flex h-[46px] items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{patientFilter.fullName}</p>
                  <p className="lb-mono text-[11px] text-muted-foreground">{patientFilter.patientNo}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPatientFilter(undefined);
                    setSearch('');
                    setPage(0);
                  }}
                >
                  Clear patient filter
                </Button>
              </div>
            ) : (
              <>
                <div className="flex h-[46px] items-center gap-2 rounded-[10px] border border-border bg-card px-3">
                  <SearchIcon size={15} className="shrink-0 text-muted-foreground" />
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Find a patient</span>
                    <input
                      type="search"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Filter by patient name, mobile or PAT-"
                      className="w-full border-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                      onKeyDown={event => {
                        if (term !== search.trim() || !patientSearch.data?.length) return;
                        if (event.key === 'Enter' && patientSearch.data.length === 1) {
                          event.preventDefault();
                          choosePatient(patientSearch.data[0]);
                        }
                      }}
                    />
                  </label>
                </div>
                {term === search.trim() && term.length >= 2 && (
                  <div className="absolute left-0 right-0 top-[50px] z-30 overflow-hidden rounded-[10px] border border-border bg-[var(--lb-surface-elevated)] shadow-md">
                    {patientSearch.isFetching && (
                      <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Searching patients…</p>
                    )}
                    {patientSearch.isError && (
                      <p role="alert" className="px-3 py-2 text-xs text-destructive">Patient search is unavailable.</p>
                    )}
                    {patientSearch.data?.length === 0 && (
                      <p className="px-3 py-2 text-xs text-muted-foreground">No matching patients.</p>
                    )}
                    {!!patientSearch.data?.length && (
                      <ul className="divide-y divide-border">
                        {patientSearch.data.map(match => (
                          <li key={match.id}>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={match.fullName + ' · ' + match.patientNo}
                              className="w-full justify-between whitespace-normal text-left"
                              onClick={() => choosePatient(match)}
                            >
                              <span>{match.fullName}</span>
                              <span className="lb-mono text-[11px] text-muted-foreground">
                                {match.patientNo}
                                {match.maskedMobile ? ' · ' + match.maskedMobile : ''}
                              </span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Secondary Filters (State pills shown in History/Processing) */}
      {(tab === 'history' || tab === 'processing') && (
        <div role="group" aria-label="Specimen queue state" className="flex flex-wrap gap-1 border-b border-border pb-2">
          {(tab === 'processing' ? ['RECEIVED', 'PROCESSING'] : ['', ...states]).map(value => (
            <Button
              key={value}
              size="sm"
              aria-pressed={state === value}
              variant={state === value ? 'primary' : 'ghost'}
              onClick={() => {
                setState(value);
                setPage(0);
              }}
            >
              {stateNames[value] ?? 'All specimens'}
            </Button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={urgent}
            onChange={e => {
              setUrgent(e.target.checked);
              setPage(0);
            }}
          />
          Urgent only
        </label>
        <details className="text-xs">
          <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
            Planning dates{filters.from || filters.before ? ' · Applied' : ''}
          </summary>
          <form
            className="mt-2 flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-3"
            onSubmit={event => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const next: Record<string, string> = filters.order ? { order: filters.order } : {};
              const from = String(form.get('from') ?? '');
              const through = String(form.get('through') ?? '');
              if (from) next.from = from + 'T00:00:00Z';
              if (through) next.before = new Date(Date.parse(through + 'T00:00:00Z') + 86400000).toISOString();
              setFilters(next);
              setPage(0);
            }}
          >
            <label className="grid gap-1">
              Planned from (UTC)
              <input type="date" name="from" className="rounded border border-border bg-background px-2 py-1" />
            </label>
            <label className="grid gap-1">
              Planned through (UTC)
              <input type="date" name="through" className="rounded border border-border bg-background px-2 py-1" />
            </label>
            <Button type="submit" variant="secondary" size="sm">
              Filter specimens
            </Button>
          </form>
        </details>
      </div>

      {lastReceiptNotice && (
        <Alert tone="success" role="status" icon={<CheckCircleIcon size={15} />}>
          {lastReceiptNotice}
        </Alert>
      )}
      {scan.isError && <Alert tone="danger" role="alert">{failure(scan.error)}</Alert>}

      {/* Two-Column Main Workspace */}
      <div
        className={
          tab === 'receiving'
            ? 'grid gap-4 xl:grid-cols-[minmax(420px,1.25fr)_minmax(300px,0.9fr)] xl:items-start'
            : 'grid gap-4 xl:grid-cols-[minmax(330px,0.95fr)_minmax(420px,1.2fr)] xl:items-start'
        }
      >
        {/* Left Queue Panel (Collection / Processing / History) */}
        {tab !== 'receiving' && (
          <section aria-label="Specimen list" className="min-w-0 space-y-3 rounded-[12px] border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-foreground">
                {tab === 'collection'
                  ? 'Pending collection'
                  : tab === 'processing'
                    ? 'Processing queue'
                    : stateNames[state] ?? 'Specimen history'}
              </h3>
              {tab === 'collection' && bookingGroups.length > 0 && (
                <Badge tone="neutral">
                  {bookingGroups.length} booking{bookingGroups.length === 1 ? '' : 's'}
                </Badge>
              )}
            </div>

            {(useGroupedEndpoint ? groupedBookingsQuery.isPending : queue.isPending) && (
              <p role="status" className="text-xs text-muted-foreground">Loading specimens…</p>
            )}
            {(useGroupedEndpoint ? groupedBookingsQuery.isError : queue.isError) && (
              <Alert tone="danger" role="alert">Specimen queue is unavailable.</Alert>
            )}
            {(useGroupedEndpoint
              ? groupedBookingsQuery.data?.length === 0
              : queue.data?.length === 0) && (
              <EmptyState
                title="No matching specimens"
                description="Try another patient or change the queue filters."
              />
            )}

            {tab === 'collection' && bookingGroups.length > 0 && (
              <div className="divide-y divide-border overflow-hidden rounded-[10px] border border-border">
                {bookingGroups.map(group => {
                  const identity = patientsById.get(group.patientId);
                  const displayName = group.patientName ?? identity?.fullName ?? 'Patient booking';
                  const displayNo = group.patientNumber ?? identity?.patientNo ?? '—';
                  const pct =
                    group.activeCount > 0
                      ? Math.round((group.collectedCount / group.activeCount) * 100)
                      : 0;
                  const containsSelected = group.items.some(i => i.id === selected);
                  return (
                    <div
                      key={group.orderId}
                      className={
                        containsSelected
                          ? 'space-y-2 bg-mint-soft/55 p-3 dark:bg-mint-soft'
                          : 'space-y-2 p-3 hover:bg-[var(--lb-hover-bg)]'
                      }
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {displayName}
                          </p>
                          <p className="lb-mono text-[11px] text-muted-foreground">
                            {displayNo} · {group.items.length} sample{group.items.length === 1 ? '' : 's'}
                            {group.bookedAt ? ` · ${shortTime(group.bookedAt)}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {group.urgent && <Badge tone="warning">Urgent</Badge>}
                          <span className="lb-tabular text-[11px] font-medium text-muted-foreground">
                            {group.collectedCount} of {group.activeCount} collected
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                        <div
                          className="h-full rounded-full bg-mint transition-[width]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {group.items.map(value => (
                          <button
                            key={value.id}
                            type="button"
                            data-lb-control="true"
                            aria-current={selected === value.id || undefined}
                            aria-label={
                              displayName
                                ? 'Open specimen ' + value.sampleNumber + ' for ' + displayName
                                : value.sampleNumber
                            }
                            disabled={mutation.isPending || scan.isPending}
                            onClick={() => openSample(value.id)}
                            className={
                              selected === value.id
                                ? 'lb-mono cursor-pointer rounded-[6px] border border-mint-border bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground'
                                : 'lb-mono cursor-pointer rounded-[6px] border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-[var(--lb-hover-bg)]'
                            }
                          >
                            {value.sampleNumber}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab !== 'collection' && !!queue.data?.length && (
              <DataTable ariaLabel="Specimen queue" className="[&_td]:p-2 [&_th]:bg-[var(--lb-surface-subtle)] [&_th]:p-2">
                <thead>
                  <tr>
                    <th scope="col">Patient and specimen</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.data.map(value => {
                    const identity = patientsById.get(value.patient);
                    return (
                      <tr
                        key={value.id}
                        className={
                          selected === value.id
                            ? 'border-t border-border bg-mint-soft/55 dark:bg-mint-soft'
                            : 'border-t border-border hover:bg-[var(--lb-hover-bg)]'
                        }
                      >
                        <td>
                          <button
                            type="button"
                            data-lb-control="true"
                            aria-current={selected === value.id || undefined}
                            className="block w-full cursor-pointer rounded p-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
                            aria-label={
                              identity
                                ? 'Open specimen ' + value.sampleNumber + ' for ' + identity.fullName
                                : value.sampleNumber
                            }
                            disabled={mutation.isPending || scan.isPending}
                            onClick={() => openSample(value.id)}
                          >
                            <span className="block font-semibold text-foreground">
                              {identity?.fullName ?? 'Specimen'}
                            </span>
                            {identity && (
                              <span className="lb-mono block text-xs text-muted-foreground">
                                {identity.patientNo}
                              </span>
                            )}
                            <span className="lb-mono block break-all text-xs text-muted-foreground">
                              {value.sampleNumber}
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              Planned {time(value.plannedAt)}
                            </span>
                          </button>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            <Badge
                              tone={
                                value.cancelled || value.state === 'REJECTED'
                                  ? 'danger'
                                  : value.state === 'PROCESSED'
                                    ? 'mint'
                                    : 'neutral'
                              }
                            >
                              {value.cancelled ? 'Cancelled' : stateNames[value.state]}
                            </Badge>
                            {value.urgent && <Badge tone="warning">Urgent</Badge>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            )}

            {(page > 0 || queue.data?.length === 25) && (
              <DataTableFooter
                page={page}
                hasNext={queue.data?.length === 25}
                onPrev={() => setPage(value => value - 1)}
                onNext={() => setPage(value => value + 1)}
              />
            )}
          </section>
        )}

        {/* Selected Specimen Detail / Action Card */}
        <div className="min-w-0">
          {!selected && (
            <EmptyState
              title={tab === 'receiving' ? 'Scan a specimen to receive' : 'Open a specimen'}
              description={
                tab === 'receiving'
                  ? 'Use a barcode scanner or type the label number above to inspect, receive, or reject a specimen.'
                  : 'Scan its barcode or choose the patient’s specimen from the queue.'
              }
            />
          )}
          {selected && detail.isPending && (
            <p role="status" className="text-xs text-muted-foreground">Opening specimen…</p>
          )}
          {detail.isError && (
            <Alert tone="danger" role="alert">The selected specimen is unavailable.</Alert>
          )}
          {sample && (
            <section
              aria-label="Selected specimen"
              className="space-y-4 rounded-[12px] border border-border bg-card p-5"
            >
              <header className="space-y-3 border-b border-border pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sm font-bold text-foreground ring-1 ring-mint-border">
                      {initials(patient?.fullName)}
                    </div>
                    <div className="min-w-0">
                      <h3
                        ref={selectedHeading}
                        tabIndex={-1}
                        className="scroll-mt-36 break-words text-lg font-semibold text-foreground"
                      >
                        {patient?.fullName ?? 'Selected specimen'}
                      </h3>
                      <p className="lb-mono text-xs text-muted-foreground">
                        {patient ? `Patient number ${patient.patientNo}` : 'Identity unavailable'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        sample.cancelled || sample.state === 'REJECTED'
                          ? 'danger'
                          : sample.state === 'PROCESSED' || sample.state === 'RECEIVED'
                            ? 'mint'
                            : 'neutral'
                      }
                    >
                      {sample.cancelled ? 'Cancelled' : stateNames[sample.state]}
                    </Badge>
                    {sample.urgent && <Badge tone="warning">Urgent</Badge>}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={mutation.isPending}
                      onClick={() => {
                        openSample();
                        barcodeInput.current?.focus();
                      }}
                    >
                      Close specimen
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-[8px] border border-border bg-[var(--lb-surface-subtle)] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Specimen:{' '}
                      <strong aria-label="Sample number" className="lb-mono text-foreground">
                        {sample.sampleNumber}
                      </strong>
                    </span>
                    <span className="lb-tabular text-muted-foreground">
                      Planned {time(sample.plannedAt)}
                    </span>
                  </div>
                  {(selectedGroupSpecimen?.material ||
                    selectedGroupSpecimen?.container ||
                    selectedGroupSpecimen?.tests.length) && (
                    <p className="text-foreground">
                      {[
                        selectedGroupSpecimen?.material,
                        selectedGroupSpecimen?.container,
                        selectedGroupSpecimen?.tests.length
                          ? selectedGroupSpecimen.tests.join(', ')
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {(selectedGroupSpecimen?.collectedAt ||
                    selectedGroupSpecimen?.receivedAt ||
                    selectedGroupSpecimen?.processedAt) && (
                    <p className="lb-tabular text-[11px] text-muted-foreground">
                      {[
                        selectedGroupSpecimen?.collectedAt
                          ? `Collected ${shortTime(selectedGroupSpecimen.collectedAt)}`
                          : null,
                        selectedGroupSpecimen?.receivedAt
                          ? `Received ${shortTime(selectedGroupSpecimen.receivedAt)}`
                          : null,
                        selectedGroupSpecimen?.processedAt
                          ? `Processed ${shortTime(selectedGroupSpecimen.processedAt)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                {selectedGroup && selectedGroup.total > 1 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Booking collection progress</span>
                      <span className="lb-tabular font-semibold text-foreground">
                        {selectedGroup.collected} of {selectedGroup.total} collected
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedGroup.specimens.map(sib => (
                        <button
                          key={sib.id}
                          type="button"
                          data-lb-control="true"
                          onClick={() => openSample(sib.id)}
                          className={
                            sib.id === sample.id
                              ? 'lb-mono cursor-pointer rounded border border-mint-border bg-mint-soft px-2 py-0.5 text-[11px] font-semibold text-foreground'
                              : 'lb-mono cursor-pointer rounded border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground'
                          }
                        >
                          {sib.sampleNumber} · {stateNames[sib.state]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : siblingSamples.length > 1 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Booking specimen progress (loaded page)</span>
                      <span className="lb-tabular font-semibold text-foreground">
                        {
                          siblingSamples.filter(
                            i =>
                              !i.cancelled &&
                              ['COLLECTED', 'RECEIVED', 'PROCESSING', 'PROCESSED'].includes(i.state),
                          ).length
                        }{' '}
                        of {siblingSamples.filter(i => !i.cancelled).length} collected
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {siblingSamples.map(sib => (
                        <button
                          key={sib.id}
                          type="button"
                          data-lb-control="true"
                          onClick={() => openSample(sib.id)}
                          className={
                            sib.id === sample.id
                              ? 'lb-mono cursor-pointer rounded border border-mint-border bg-mint-soft px-2 py-0.5 text-[11px] font-semibold text-foreground'
                              : 'lb-mono cursor-pointer rounded border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground'
                          }
                        >
                          {sib.sampleNumber} · {stateNames[sib.state]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </header>

              {sample.replacementReason && (
                <p className="text-sm text-foreground">{sample.replacementReason}</p>
              )}

              <div className="flex flex-wrap gap-2">
                {sample.replaces && (
                  <Button size="sm" variant="secondary" onClick={() => openSample(sample.replaces!)}>
                    Open original specimen
                  </Button>
                )}
                {sample.replacement && (
                  <Button size="sm" variant="secondary" onClick={() => openSample(sample.replacement!)}>
                    Open replacement specimen
                  </Button>
                )}
                {!sample.cancelled &&
                  ['RECEIVED', 'PROCESSING', 'PROCESSED'].includes(sample.state) &&
                  onOpenWorklist && (
                    <Button size="sm" variant="secondary" onClick={() => onOpenWorklist(sample.sampleNumber)}>
                      Open laboratory worklist
                    </Button>
                  )}
                {['sample.reject', 'sample.process', 'sample.label'].some(has) && (
                  <Button size="sm" variant="secondary" onClick={() => setVerify(value => !value)}>
                    Re-verify MFA
                  </Button>
                )}
              </div>

              {verify && (
                <AccessReauthPrompt
                  revision={revision}
                  onVerified={session => {
                    setVerify(false);
                    onSessionUpdate(session);
                  }}
                />
              )}

              {actions.length > 0 && (
                <form
                  key={sample.id + ':' + sample.version}
                  className="space-y-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4"
                  onSubmit={e => submit(e, sample)}
                >
                  <div className="space-y-0.5">
                    <h4 className="text-sm font-semibold text-foreground">{actionLabel}</h4>
                    <p className="text-xs text-muted-foreground">
                      Verify the patient paperwork and specimen label before recording this step.
                    </p>
                  </div>

                  {actions.length > 1 && (
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Specimen action
                      <select
                        name="action"
                        value={selectedAction}
                        className="h-9 rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground"
                        onChange={event => {
                          setValidation('');
                          setActionChoice({
                            id: sample.id,
                            version: sample.version,
                            action: event.target.value,
                          });
                        }}
                      >
                        {actions.map(action => (
                          <option key={action.id} value={action.id}>
                            {action.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {!patient ? (
                    <p role="status" className="text-xs text-muted-foreground">
                      {patientQueries.some(query => query.isFetching)
                        ? 'Loading patient identity…'
                        : 'Patient identity is unavailable with your current access.'}
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                        <span className="flex items-center justify-between gap-2">
                          <span>Confirm patient number</span>
                          {patientMatchState === true && <Badge tone="mint">✓ Matched</Badge>}
                          {patientMatchState === false && <Badge tone="danger">Mismatch</Badge>}
                        </span>
                        <input
                          name="patient"
                          autoComplete="off"
                          required
                          value={patientConfirmInput}
                          onChange={e => setPatientConfirmInput(e.target.value)}
                          placeholder="From the patient’s paperwork"
                          className="lb-mono h-9 rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground"
                        />
                      </label>

                      {scanConfirmed ? (
                        <div className="flex items-center rounded-[8px] border border-mint-border bg-mint-soft px-3 py-2 text-xs font-medium text-foreground">
                          ✓ Barcode matched this specimen.
                        </div>
                      ) : (
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                          <span className="flex items-center justify-between gap-2">
                            <span>Confirm sample number</span>
                            {sampleMatchState === true && <Badge tone="mint">✓ Matched</Badge>}
                            {sampleMatchState === false && <Badge tone="danger">Mismatch</Badge>}
                          </span>
                          <input
                            name="sample"
                            autoComplete="off"
                            required
                            value={sampleConfirmInput}
                            onChange={e => setSampleConfirmInput(e.target.value)}
                            placeholder="From the specimen label"
                            className="lb-mono h-9 rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {selectedAction === 'REJECTED' && (
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Rejection reason
                      <select
                        name="rejectionCode"
                        required
                        className="h-9 rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground"
                      >
                        <option value="">Choose reason</option>
                        {reasons.data?.map(value => (
                          <option key={value.code} value={value.code}>
                            {value.description}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <details open={selectedAction === 'REJECTED' || selectedAction === 'recollect'}>
                    <summary className="cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">
                      Reason or note
                    </summary>
                    <label className="mt-2 block">
                      <span className="sr-only">Reason or note</span>
                      <input
                        name="reason"
                        maxLength={500}
                        placeholder="Enter a reason or note"
                        className="h-9 w-full rounded-[8px] border border-border bg-card px-2.5 text-sm text-foreground"
                      />
                    </label>
                  </details>

                  <Button
                    type="submit"
                    variant={selectedAction === 'REJECTED' ? 'danger' : 'primary'}
                    size="md"
                    className="w-full sm:w-auto"
                    loading={mutation.isPending}
                    disabled={!patient || !actionLabel}
                  >
                    {actionLabel ?? 'Record specimen action'}
                  </Button>
                </form>
              )}

              {has('sample.label') && !sample.cancelled && sample.state !== 'REJECTED' && (
                <details className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-3">
                  <summary className="cursor-pointer select-none text-sm font-medium text-foreground">
                    Specimen labels
                  </summary>
                  <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={e => submit(e, sample)}>
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Label action
                      <select
                        name="action"
                        className="h-9 rounded-[8px] border border-border bg-card px-2.5 text-xs text-foreground"
                      >
                        <option value="issue-label">Generate label</option>
                        <option value="reprint-label">Reprint label</option>
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Reprint reason
                      <input
                        name="reason"
                        maxLength={500}
                        className="h-9 rounded-[8px] border border-border bg-card px-2.5 text-xs text-foreground"
                      />
                    </label>
                    <Button type="submit" variant="secondary" size="sm" disabled={mutation.isPending}>
                      Download specimen label
                    </Button>
                    <Button
                      type="submit"
                      value="print"
                      variant="secondary"
                      size="sm"
                      disabled={mutation.isPending}
                    >
                      Print specimen label
                    </Button>
                  </form>
                </details>
              )}

              {validation && <Alert tone="danger" role="alert">{validation}</Alert>}
              {mutation.isError && <Alert tone="danger" role="alert">{failure(mutation.error)}</Alert>}
              {mutation.isSuccess && (
                <p role="status" className="text-xs font-medium text-success">
                  Specimen request recorded.
                </p>
              )}

              <details className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-3">
                <summary className="cursor-pointer select-none text-sm font-medium text-foreground">
                  Specimen history
                </summary>
                {history.isError && <p role="alert" className="mt-2 text-xs text-destructive">Specimen history is unavailable.</p>}
                <ol className="mt-2 space-y-1 text-xs text-foreground">
                  {history.data?.map(entry => (
                    <li key={entry.version}>
                      <strong>{stateNames[entry.state] ?? entry.state}</strong> · {time(entry.recordedAt)}{' '}
                      {entry.reason}
                    </li>
                  ))}
                </ol>
              </details>

              {has('sample.label') && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-expanded={labelHistory}
                  onClick={() => setLabelHistory(show => !show)}
                >
                  Label history
                </Button>
              )}
              {labelHistory && (
                <div className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-3 text-xs">
                  {labels.isPending && <p role="status">Loading label history…</p>}
                  {labels.isError && <p role="alert">Label history is unavailable.</p>}
                  {labels.data?.length === 0 && <p>No labels recorded.</p>}
                  <ol className="space-y-1">
                    {labels.data?.map(entry => (
                      <li key={entry.id}>
                        {entry.kind === 'REPRINTED' ? 'Reprinted' : 'Issued'} · {time(entry.recordedAt)}{' '}
                        {entry.reason}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Panel for Receiving Tab: Recently received (matching 03-receiving.png) */}
        {tab === 'receiving' && (
          <section
            aria-label="Recently received specimens"
            className="min-w-0 space-y-3 rounded-[12px] border border-border bg-card p-4"
          >
            <h3 className="text-base font-semibold text-foreground">Recently received</h3>
            {recentlyReceivedQuery.isPending && (
              <p role="status" className="text-xs text-muted-foreground">Loading received specimens…</p>
            )}
            {recentlyReceivedQuery.data?.length === 0 && (
              <p className="text-xs text-muted-foreground">Received specimens will appear here.</p>
            )}
            {!!recentlyReceivedQuery.data?.length && (
              <div className="overflow-hidden rounded-[10px] border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2">Patient</th>
                      <th scope="col" className="px-3 py-2">Specimen</th>
                      <th scope="col" className="px-3 py-2 text-right">Planned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {recentlyReceivedQuery.data.slice(0, 8).map(item => {
                      const pat = patientsById.get(item.patient);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => openSample(item.id)}
                          className="cursor-pointer hover:bg-[var(--lb-hover-bg)]"
                        >
                          <td className="px-3 py-2">
                            <p className="font-semibold text-foreground">{pat?.fullName ?? 'Patient'}</p>
                            <p className="lb-mono text-[11px] text-muted-foreground">
                              {pat?.patientNo ?? '—'}
                            </p>
                          </td>
                          <td className="lb-mono px-3 py-2 text-foreground">{item.sampleNumber}</td>
                          <td className="lb-tabular px-3 py-2 text-right text-muted-foreground">
                            {shortTime(item.plannedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      <ConfirmDialog
        open={!!confirmation}
        title={confirmation?.label ?? ''}
        description={
          patient
            ? patient.fullName + ' · ' + patient.patientNo + ' · ' + confirmation?.sample
            : confirmation?.sample
        }
        confirmLabel={confirmation?.label ?? ''}
        onCancel={() => setConfirmation(undefined)}
        onConfirm={() => {
          if (!confirmation || submitting.current) return;
          setConfirmation(undefined);
          submitting.current = true;
          mutation.mutate({ path: confirmation.path, body: confirmation.body });
        }}
      />
    </section>
  );
}
