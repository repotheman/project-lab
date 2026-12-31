'use client';

import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { formatMoney } from '@/lib/money';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  DataTable,
  DataTableFooter,
  EmptyState,
  Input,
  LoadingState,
} from '@/components/ui';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  BarcodeIcon,
  CheckCircleIcon,
  ReceiptIcon,
  SearchIcon,
} from '@/components/pilot/icons';
import { SyntheticOrderCancellation } from './synthetic-order-cancellation';

const order = z.object({
  id: z.uuid(),
  visit: z.uuid(),
  patient: z.uuid(),
  urgent: z.boolean(),
  createdAt: z.string(),
  cancelled: z.boolean(),
  cancelledItem: z.uuid().nullish(),
});
const details = z.object({
  order,
  items: z.array(z.object({ id: z.uuid(), name: z.string(), group: z.uuid().nullish() })),
  invoice: z.uuid().nullish(),
});
const readiness = z.object({
  ready: z.boolean(),
  specimens: z.array(
    z.object({
      requirement: z.uuid().nullish(),
      specimen: z.uuid().nullish(),
      state: z.string().nullish(),
      blocked: z.boolean(),
    }),
  ),
});
const patientSchema = z.object({
  id: z.uuid(),
  patientNo: z.string(),
  fullName: z.string(),
  contacts: z.array(z.object({ kind: z.string(), value: z.string() })).default([]),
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
const invoiceSummarySchema = z.object({
  document: z.object({ id: z.uuid(), number: z.string(), currency: z.string(), amount: z.string() }),
  version: z.number().int(),
  cancelled: z.boolean(),
  balance: z.object({
    billed: z.string(),
    paid: z.string(),
    due: z.string(),
    state: z.string(),
  }),
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function read(revision: string, path: string, signal: AbortSignal) {
  const response = await fetch('/api/v1/reception/synthetic/' + path, {
    signal,
    cache: 'no-store',
    headers: { 'X-Context-Revision': revision },
  });
  if (!response.ok) throw new Error('This information is unavailable in the selected branch.');
  return response.json() as Promise<unknown>;
}

export function SyntheticOrders({
  revision,
  permissions,
  close,
  onSessionUpdate,
  onOpenBilling,
  onOpenSpecimens,
}: {
  revision: string;
  permissions: string[];
  close: () => void;
  onSessionUpdate: ComponentProps<typeof SyntheticOrderCancellation>['onSessionUpdate'];
  onOpenBilling?: (orderId: string, invoiceId?: string | null) => void;
  onOpenSpecimens?: (orderId?: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const [item, setItem] = useState<string>();
  const [urgent, setUrgent] = useState(false);
  const [page, setPage] = useState(0);
  const [patientInput, setPatientInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [visitPatient, setVisitPatient] = useState('');
  const [visitPatientLabel, setVisitPatientLabel] = useState('');

  const canLeave = () => window.dispatchEvent(new Event('staff-exit', { cancelable: true }));

  const canReadPatient = permissions.includes('patient.read');
  const canReadInvoice = permissions.includes('invoice.read');
  const canVisitSearch = permissions.includes('visit.read') && canReadPatient;
  const canOpenBilling =
    Boolean(onOpenBilling) &&
    (canReadInvoice || permissions.includes('invoice.create'));
  const canOpenSpecimens = Boolean(onOpenSpecimens) && permissions.includes('sample.read');

  useEffect(() => {
    const trimmed = patientInput.trim();
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [patientInput]);

  const patientSearch = useQuery({
    queryKey: ['orders-patient-search', revision, debouncedQuery],
    enabled:
      canVisitSearch &&
      !visitPatient &&
      debouncedQuery.length >= 2 &&
      !UUID_PATTERN.test(debouncedQuery),
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const csrfRes = await fetch('/api/v1/auth/csrf', { cache: 'no-store', signal });
      if (!csrfRes.ok) throw new Error('Security token unavailable.');
      const token = z.object({ token: z.string() }).parse(await csrfRes.json()).token;
      const body = /^PAT-/i.test(debouncedQuery)
        ? { patientNo: debouncedQuery, page: 0, size: 6 }
        : /^\+?\d[\d\s-]{4,}$/.test(debouncedQuery)
          ? { mobile: debouncedQuery.replace(/\D/g, ''), page: 0, size: 6 }
          : { name: debouncedQuery, page: 0, size: 6 };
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
      if (!res.ok) throw new Error('Patient search unavailable.');
      return patientSearchPageSchema.parse(await res.json());
    },
  });

  const list = useQuery({
    queryKey: ['synthetic-orders', revision, page, urgent, visitPatient],
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(order).parse(
        await read(
          revision,
          visitPatient
            ? 'patients/' + visitPatient + '/visits?page=' + page
            : 'orders?page=' + page + (urgent ? '&urgent=true' : ''),
          signal,
        ),
      ),
  });

  const orders = list.data ?? [];

  // Deduplicate patient lookups across visible orders.
  const uniquePatientIds = useMemo(
    () => Array.from(new Set(orders.map(o => o.patient))),
    [orders],
  );

  const patientQueries = useQueries({
    queries: uniquePatientIds.map(id => ({
      queryKey: ['orders-patient', revision, id],
      enabled: canReadPatient,
      retry: false,
      staleTime: 60_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch('/api/v1/patients/' + id, {
          signal,
          cache: 'no-store',
          headers: { 'X-Context-Revision': revision },
        });
        if (!res.ok) return null;
        return patientSchema.parse(await res.json());
      },
    })),
  });

  const patientsById = useMemo(() => {
    const map = new Map<string, z.infer<typeof patientSchema>>();
    uniquePatientIds.forEach((id, idx) => {
      const data = patientQueries[idx]?.data;
      if (data) map.set(id, data);
    });
    return map;
  }, [uniquePatientIds, patientQueries]);

  // Fetch order details (test names + invoice ID) for visible rows.
  const detailQueries = useQueries({
    queries: orders.map(entry => ({
      queryKey: ['orders-row-detail', revision, entry.id],
      retry: false,
      staleTime: 30_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch('/api/v1/reception/synthetic/orders/' + entry.id, {
          signal,
          cache: 'no-store',
          headers: { 'X-Context-Revision': revision },
        });
        if (!res.ok) return null;
        return details.parse(await res.json());
      },
    })),
  });

  const detailsByOrderId = useMemo(() => {
    const map = new Map<string, z.infer<typeof details>>();
    orders.forEach((entry, idx) => {
      const data = detailQueries[idx]?.data;
      if (data) map.set(entry.id, data);
    });
    return map;
  }, [orders, detailQueries]);

  const uniqueInvoiceIds = useMemo(
    () =>
      Array.from(
        new Set(
          orders
            .map(o => detailsByOrderId.get(o.id)?.invoice)
            .filter((id): id is string => Boolean(id)),
        ),
      ),
    [orders, detailsByOrderId],
  );

  const invoiceQueries = useQueries({
    queries: uniqueInvoiceIds.map(id => ({
      queryKey: ['orders-invoice', revision, id],
      enabled: canReadInvoice,
      retry: false,
      staleTime: 30_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch('/api/v1/billing/synthetic/invoices/' + id, {
          signal,
          cache: 'no-store',
          headers: { 'X-Context-Revision': revision },
        });
        if (!res.ok) return null;
        return invoiceSummarySchema.parse(await res.json());
      },
    })),
  });

  const invoicesById = useMemo(() => {
    const map = new Map<string, z.infer<typeof invoiceSummarySchema>>();
    uniqueInvoiceIds.forEach((id, idx) => {
      const data = invoiceQueries[idx]?.data;
      if (data) map.set(id, data);
    });
    return map;
  }, [uniqueInvoiceIds, invoiceQueries]);

  const current = useQuery({
    queryKey: ['synthetic-order', revision, selected],
    enabled: !!selected,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => details.parse(await read(revision, 'orders/' + selected, signal)),
  });

  const assessment = useQuery({
    queryKey: ['synthetic-readiness', revision, selected, item],
    enabled: !!item && !!selected,
    retry: false,
    queryFn: async ({ signal }) =>
      readiness.parse(
        await read(revision, 'orders/' + selected + '/items/' + item + '/readiness', signal),
      ),
  });

  const currentPatient = current.data ? patientsById.get(current.data.order.patient) : undefined;
  const currentInvoice = current.data?.invoice ? invoicesById.get(current.data.invoice) : undefined;

  const applyPatientFilter = (id: string, label: string) => {
    if (!canLeave()) return;
    setVisitPatient(id);
    setVisitPatientLabel(label);
    setDropdownOpen(false);
    setPage(0);
    setSelected(undefined);
    setItem(undefined);
  };

  const clearPatientFilter = () => {
    setPatientInput('');
    setDebouncedQuery('');
    setVisitPatient('');
    setVisitPatientLabel('');
    setDropdownOpen(false);
    setPage(0);
    setSelected(undefined);
    setItem(undefined);
  };

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (canLeave()) close();
              }}
            >
              <ArrowLeftIcon size={14} />
              Back to workspace
            </Button>
          </div>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
            Order history
          </h2>
          <p className="text-xs text-muted-foreground">
            Review confirmed bookings, payment status, specimen readiness, and protected cancellations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canOpenSpecimens && (
            <Button variant="secondary" size="sm" onClick={() => { if (canLeave()) onOpenSpecimens?.(); }}>
              <BarcodeIcon size={14} />
              Specimen tracking
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-[12px] border border-border bg-card p-4">
        {canVisitSearch ? (
          <form
            className="flex flex-wrap items-end gap-2.5"
            onSubmit={event => {
              event.preventDefault();
              const trimmed = patientInput.trim();
              if (!trimmed) return;
              if (UUID_PATTERN.test(trimmed)) {
                applyPatientFilter(trimmed, 'Filtered patient');
                return;
              }
              const first = patientSearch.data?.items[0];
              if (first) {
                applyPatientFilter(first.id, `${first.fullName} · ${first.patientNo}`);
              }
            }}
          >
            <div className="relative grid gap-1 text-xs font-medium text-muted-foreground">
              <label htmlFor="orders-patient-filter">Filter by patient</label>
              {visitPatient ? (
                <div className="flex h-9 items-center gap-2 rounded-[8px] border border-border bg-[var(--lb-surface-subtle)] px-3 text-xs text-foreground">
                  <span className="font-medium">{visitPatientLabel || visitPatient}</span>
                  <button
                    type="button"
                    onClick={clearPatientFilter}
                    className="ml-1 text-muted-foreground hover:text-foreground"
                    aria-label="Clear patient filter"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <>
                  <Input
                    id="orders-patient-filter"
                    className="w-80 text-xs"
                    value={patientInput}
                    placeholder="Name, mobile, PAT- number, or UUID"
                    autoComplete="off"
                    onFocus={() => setDropdownOpen(true)}
                    onChange={event => {
                      setPatientInput(event.target.value);
                      setDropdownOpen(true);
                    }}
                  />
                  {dropdownOpen &&
                    !UUID_PATTERN.test(debouncedQuery) &&
                    debouncedQuery.length >= 2 && (
                      <div className="absolute left-0 top-[62px] z-30 w-80 overflow-hidden rounded-[10px] border border-border bg-[var(--lb-surface-elevated)] shadow-md">
                        {patientSearch.isFetching && (
                          <p className="px-3 py-2.5 text-xs text-muted-foreground">Searching…</p>
                        )}
                        {patientSearch.isError && (
                          <p className="px-3 py-2.5 text-xs text-destructive">
                            {patientSearch.error.message}
                          </p>
                        )}
                        {!patientSearch.isFetching &&
                          patientSearch.data &&
                          patientSearch.data.items.length === 0 && (
                            <p className="px-3 py-2.5 text-xs text-muted-foreground">
                              No matching patients found.
                            </p>
                          )}
                        {patientSearch.data && patientSearch.data.items.length > 0 && (
                          <ul className="divide-y divide-border" role="listbox" aria-label="Matching patients">
                            {patientSearch.data.items.map(match => (
                              <li key={match.id}>
                                <button
                                  type="button"
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--lb-hover-bg)]"
                                  onClick={() =>
                                    applyPatientFilter(match.id, `${match.fullName} · ${match.patientNo}`)
                                  }
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate font-medium text-foreground">
                                      {match.fullName}
                                    </span>
                                    <span className="lb-mono text-[11px] text-muted-foreground">
                                      {match.patientNo}
                                      {match.ageDisplay ? ` · ${match.ageDisplay}` : ''}
                                      {match.maskedMobile ? ` · ${match.maskedMobile}` : ''}
                                    </span>
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                </>
              )}
            </div>
            <Button type="submit" variant="secondary" size="md" disabled={Boolean(visitPatient)}>
              <SearchIcon size={14} />
              Find patient visits
            </Button>
            {visitPatient && (
              <Button variant="ghost" size="md" onClick={clearPatientFilter}>
                Clear
              </Button>
            )}
          </form>
        ) : (
          <span className="text-xs text-muted-foreground">Showing orders in active branch</span>
        )}
        <Checkbox
          label="Urgent only"
          disabled={!!visitPatient}
          checked={urgent}
          onChange={event => {
            setUrgent(event.target.checked);
            setPage(0);
            setSelected(undefined);
            setItem(undefined);
          }}
        />
      </div>

      {/* Orders Table */}
      {list.isPending && <LoadingState label="Loading orders…" />}
      {list.isError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {list.error.message}
        </Alert>
      )}
      {list.data?.length === 0 && (
        <EmptyState
          title="No orders found"
          description={
            urgent
              ? 'No urgent orders match this page. Try turning off Urgent only.'
              : 'Confirmed bookings from Reception will appear here.'
          }
        />
      )}
      {orders.length > 0 && (
        <div className="overflow-hidden rounded-[12px] border border-border bg-card">
          <DataTable ariaLabel="Orders" className="rounded-none border-0">
            <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5">Patient</th>
                <th scope="col" className="px-4 py-2.5">Tests</th>
                <th scope="col" className="px-4 py-2.5">Booked at</th>
                {canReadInvoice && <th scope="col" className="px-4 py-2.5">Payment</th>}
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orders.map(entry => {
                const isSelected = entry.id === selected;
                const pat = patientsById.get(entry.patient);
                const rowDetail = detailsByOrderId.get(entry.id);
                const inv = rowDetail?.invoice ? invoicesById.get(rowDetail.invoice) : undefined;
                const mobile = pat?.contacts.find(c => c.kind === 'MOBILE')?.value;
                const maskedMobile =
                  mobile && mobile.length > 4 ? `••••• ${mobile.slice(-4)}` : mobile;
                const testsSummary = rowDetail
                  ? rowDetail.items.length === 0
                    ? '—'
                    : rowDetail.items.length <= 2
                      ? rowDetail.items.map(i => i.name).join(', ')
                      : `${rowDetail.items[0].name} +${rowDetail.items.length - 1} more`
                  : 'Loading…';

                return (
                  <tr
                    key={entry.id}
                    className={
                      isSelected
                        ? 'bg-mint-soft/50 dark:bg-mint-soft'
                        : 'hover:bg-[var(--lb-hover-bg)]'
                    }
                  >
                    <td className="px-4 py-3 text-sm">
                      <div className="min-w-[155px] space-y-0.5">
                        <p className="font-semibold text-foreground">
                          {pat ? pat.fullName : canReadPatient ? 'Loading…' : 'Restricted'}
                        </p>
                        <p className="lb-mono text-[11px] text-muted-foreground">
                          {pat
                            ? [pat.patientNo, maskedMobile].filter(Boolean).join(' · ')
                            : '—'}
                        </p>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs text-foreground">
                      <div
                        className="max-w-[230px] truncate"
                        title={rowDetail?.items.map(i => i.name).join(', ')}
                      >
                        {testsSummary}
                      </div>
                    </td>

                    <td className="lb-tabular whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>

                    {canReadInvoice && (
                      <td className="px-4 py-3 text-xs">
                        {inv ? (
                          <div className="space-y-0.5">
                            <p className="lb-mono font-semibold text-foreground">
                              {formatMoney(inv.balance.billed, inv.document.currency)}
                            </p>
                            <p className="lb-mono text-[11px] text-muted-foreground">
                              {inv.document.number} ·{' '}
                              <span
                                className={
                                  inv.cancelled
                                    ? 'text-destructive'
                                    : inv.balance.state === 'PAID'
                                      ? 'font-medium text-success'
                                      : 'font-medium text-[var(--lb-amber-text)]'
                                }
                              >
                                {inv.cancelled
                                  ? 'Cancelled'
                                  : inv.balance.state === 'PAID'
                                    ? 'Paid'
                                    : `Due ${formatMoney(inv.balance.due, inv.document.currency)}`}
                              </span>
                            </p>
                          </div>
                        ) : rowDetail?.invoice ? (
                          <span className="text-muted-foreground">Loading…</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    )}

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entry.cancelled ? (
                          <Badge tone="danger">Cancelled</Badge>
                        ) : entry.cancelledItem ? (
                          <Badge tone="warning">Partial cancel</Badge>
                        ) : (
                          <Badge tone="forest">Active</Badge>
                        )}
                        {entry.urgent && <Badge tone="warning">Urgent</Badge>}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {canOpenBilling &&
                          rowDetail?.invoice &&
                          !inv?.cancelled &&
                          inv?.balance.state !== 'PAID' && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                if (canLeave()) onOpenBilling?.(entry.id, rowDetail.invoice);
                              }}
                            >
                              <ReceiptIcon size={13} />
                              Pay
                            </Button>
                          )}
                        <Button
                          variant={isSelected ? 'primary' : 'secondary'}
                          size="sm"
                          aria-label={`Open order ${entry.id}`}
                          onClick={() => {
                            if (isSelected) {
                              setSelected(undefined);
                              setItem(undefined);
                            } else if (canLeave()) {
                              setSelected(entry.id);
                              setItem(undefined);
                            }
                          }}
                        >
                          {isSelected ? 'Hide' : 'Details'}
                        </Button>
                        {canOpenSpecimens && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              if (canLeave()) onOpenSpecimens?.(entry.id);
                            }}
                          >
                            <BarcodeIcon size={13} />
                            Sample
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          <DataTableFooter
            page={page}
            hasNext={orders.length === 25}
            onPrev={() => {
              setPage(value => Math.max(0, value - 1));
              setSelected(undefined);
              setItem(undefined);
            }}
            onNext={() => {
              setPage(value => value + 1);
              setSelected(undefined);
              setItem(undefined);
            }}
          />
        </div>
      )}

      {/* Order Details Panel */}
      {current.isError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {current.error.message}
        </Alert>
      )}
      {current.data && current.data.order.id === selected && (
        <section
          aria-label="Order details"
          className="space-y-4 rounded-[12px] border border-border bg-card p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-foreground">
                  {currentPatient
                    ? `${currentPatient.fullName} · ${currentPatient.patientNo}`
                    : 'Order details'}
                </h3>
                {current.data.order.urgent && <Badge tone="warning">Urgent</Badge>}
                {current.data.order.cancelled ? (
                  <Badge tone="danger">Cancelled</Badge>
                ) : current.data.order.cancelledItem ? (
                  <Badge tone="warning">Partial cancel</Badge>
                ) : (
                  <Badge tone="forest">Active</Badge>
                )}
              </div>
              <p className="lb-tabular text-xs text-muted-foreground">
                Booked {new Date(current.data.order.createdAt).toLocaleString()}
                {currentInvoice ? ` · Invoice ${currentInvoice.document.number}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canOpenBilling && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (canLeave()) onOpenBilling?.(current.data!.order.id, current.data!.invoice);
                  }}
                >
                  <ReceiptIcon size={14} />
                  Open in Billing
                </Button>
              )}
              {canOpenSpecimens && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (canLeave()) onOpenSpecimens?.(current.data!.order.id);
                  }}
                >
                  <BarcodeIcon size={14} />
                  Specimen tracking
                </Button>
              )}
            </div>
          </div>

          {currentInvoice && (
            <div className="flex flex-wrap gap-6 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] px-4 py-3 text-xs">
              <span className="text-muted-foreground">
                Total:{' '}
                <strong className="lb-mono text-foreground">
                  {formatMoney(currentInvoice.balance.billed, currentInvoice.document.currency)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Received:{' '}
                <strong className="lb-mono text-foreground">
                  {formatMoney(currentInvoice.balance.paid, currentInvoice.document.currency)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Outstanding:{' '}
                <strong
                  className={
                    currentInvoice.balance.state === 'PAID'
                      ? 'lb-mono text-success'
                      : 'lb-mono text-foreground'
                  }
                >
                  {formatMoney(currentInvoice.balance.due, currentInvoice.document.currency)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Invoice:{' '}
                <strong className="lb-mono text-foreground">{currentInvoice.document.number}</strong>
              </span>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              Booked services ({current.data.items.length})
            </h4>
            <ul className="divide-y divide-border rounded-[10px] border border-border">
              {current.data.items.map(entry => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                >
                  <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                    <span>{entry.name}</span>
                    {current.data!.order.cancelledItem === entry.id && (
                      <Badge tone="danger">Cancelled</Badge>
                    )}
                  </span>
                  {permissions.includes('sample.read') && (
                    <Button variant="secondary" size="sm" onClick={() => setItem(entry.id)}>
                      Check specimen readiness
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {assessment.isPending && item && <LoadingState label="Checking specimen evidence…" />}
          {assessment.isError && (
            <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
              {assessment.error.message}
            </Alert>
          )}
          {assessment.data && (
            <section
              aria-label="Specimen readiness"
              className="space-y-2 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4"
            >
              <div className="flex items-center gap-2">
                {assessment.data.ready ? (
                  <Badge tone="mint">
                    <CheckCircleIcon size={11} />
                    Ready
                  </Badge>
                ) : (
                  <Badge tone="warning">
                    <AlertTriangleIcon size={11} />
                    Pending
                  </Badge>
                )}
                <p className="text-sm font-medium text-foreground">
                  {assessment.data.ready
                    ? 'Specimen requirements met'
                    : 'Specimen requirements pending'}
                </p>
              </div>
              <ul className="divide-y divide-border text-xs text-muted-foreground">
                {assessment.data.specimens.map((entry, index) => (
                  <li key={entry.requirement ?? index} className="flex flex-wrap justify-between gap-2 py-1.5">
                    <span className="lb-mono text-foreground">
                      {entry.specimen ?? 'Missing specimen'}
                    </span>
                    <span>{entry.state ?? 'Missing evidence'}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {current.data.invoice && permissions.includes('invoice.read') && (
            <div className="border-t border-border pt-4">
              <SyntheticOrderCancellation
                key={current.data.order.id}
                revision={revision}
                order={current.data.order.id}
                invoice={current.data.invoice}
                items={current.data.items}
                recorded={current.data.order.cancelled || !!current.data.order.cancelledItem}
                permissions={permissions}
                onSessionUpdate={onSessionUpdate}
              />
            </div>
          )}

          <details className="text-[11px] text-muted-foreground">
            <summary className="cursor-pointer select-none hover:text-foreground">
              Technical references
            </summary>
            <p className="lb-mono mt-1">
              Order {current.data.order.id} · Visit {current.data.order.visit} · Patient{' '}
              {current.data.order.patient}
              {current.data.invoice ? ` · Invoice ${current.data.invoice}` : ''}
            </p>
          </details>
        </section>
      )}
    </section>
  );
}
