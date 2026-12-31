'use client';

import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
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
  LoadingState,
} from '@/components/ui';
import { AlertTriangleIcon, BarcodeIcon, ReceiptIcon } from '@/components/pilot/icons';

const orderSummarySchema = z.object({
  id: z.uuid(),
  visit: z.uuid(),
  patient: z.uuid(),
  urgent: z.boolean(),
  createdAt: z.string(),
  cancelled: z.boolean(),
  cancelledItem: z.uuid().nullish(),
});

const orderDetailSchema = z.object({
  order: orderSummarySchema,
  items: z.array(z.object({ id: z.uuid(), name: z.string(), group: z.uuid().nullish() })),
  invoice: z.uuid().nullish(),
});

const patientSchema = z.object({
  id: z.uuid(),
  patientNo: z.string(),
  fullName: z.string(),
  sex: z.string().nullish(),
  birthDate: z.string().nullish(),
  age: z
    .object({ value: z.number(), unit: z.string(), observedOn: z.string() })
    .nullish(),
  contacts: z.array(z.object({ kind: z.string(), value: z.string() })).default([]),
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

export function TodaysBookingsTab({
  revision,
  permissions,
  onCollectPayment,
  onCollectSample,
  onOpenOrderHistory,
}: {
  revision: string;
  permissions: string[];
  onCollectPayment?: (invoiceId: string) => void;
  onCollectSample?: (orderId: string) => void;
  onOpenOrderHistory?: () => void;
}) {
  const [page, setPage] = useState(0);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string>();

  const canReadPatient = permissions.includes('patient.read');
  const canReadInvoice = permissions.includes('invoice.read');

  const listQuery = useQuery({
    queryKey: ['reception-todays-bookings', revision, page, urgentOnly],
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await fetch(
        '/api/v1/reception/synthetic/orders?page=' + page + (urgentOnly ? '&urgent=true' : ''),
        { signal, cache: 'no-store', headers: { 'X-Context-Revision': revision } },
      );
      if (!res.ok) throw new Error('Recent bookings could not be loaded.');
      return z.array(orderSummarySchema).parse(await res.json());
    },
  });

  const orders = listQuery.data ?? [];

  // Deduplicate patient lookups across visible orders.
  const uniquePatientIds = useMemo(
    () => Array.from(new Set(orders.map(o => o.patient))),
    [orders],
  );

  const patientQueries = useQueries({
    queries: uniquePatientIds.map(id => ({
      queryKey: ['reception-booking-patient', revision, id],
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
      queryKey: ['reception-todays-booking-detail', revision, entry.id],
      retry: false,
      staleTime: 30_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch('/api/v1/reception/synthetic/orders/' + entry.id, {
          signal,
          cache: 'no-store',
          headers: { 'X-Context-Revision': revision },
        });
        if (!res.ok) return null;
        return orderDetailSchema.parse(await res.json());
      },
    })),
  });

  const detailsByOrderId = useMemo(() => {
    const map = new Map<string, z.infer<typeof orderDetailSchema>>();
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
      queryKey: ['reception-booking-invoice', revision, id],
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

  const selectedOrder = selectedOrderId
    ? orders.find(o => o.id === selectedOrderId)
    : undefined;
  const selectedDetail = selectedOrderId ? detailsByOrderId.get(selectedOrderId) : undefined;
  const selectedPatient = selectedOrder ? patientsById.get(selectedOrder.patient) : undefined;
  const selectedInvoice = selectedDetail?.invoice
    ? invoicesById.get(selectedDetail.invoice)
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Recent bookings in this branch</h3>
          <p className="text-xs text-muted-foreground">
            Open payment or specimen tracking directly from any confirmed booking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Checkbox
            label="Urgent only"
            checked={urgentOnly}
            onChange={event => {
              setUrgentOnly(event.target.checked);
              setPage(0);
              setSelectedOrderId(undefined);
            }}
          />
          {onOpenOrderHistory && (
            <Button variant="secondary" size="sm" onClick={onOpenOrderHistory}>
              Full order history
            </Button>
          )}
        </div>
      </div>

      {listQuery.isPending && <LoadingState label="Loading bookings…" />}
      {listQuery.isError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {listQuery.error.message}
        </Alert>
      )}
      {listQuery.data?.length === 0 && (
        <EmptyState
          title="No bookings found"
          description="Confirmed bookings created from New booking will appear here."
        />
      )}

      {orders.length > 0 && (
        <div className="overflow-hidden rounded-[12px] border border-border bg-card">
          <DataTable ariaLabel="Today's bookings" className="rounded-none border-0">
            <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5">Patient</th>
                <th scope="col" className="px-4 py-2.5">Tests</th>
                <th scope="col" className="px-4 py-2.5">Booked</th>
                {canReadInvoice && <th scope="col" className="px-4 py-2.5">Payment</th>}
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orders.map(entry => {
                const isSelected = selectedOrderId === entry.id;
                const pat = patientsById.get(entry.patient);
                const detail = detailsByOrderId.get(entry.id);
                const inv = detail?.invoice ? invoicesById.get(detail.invoice) : undefined;
                const mobile = pat?.contacts.find(c => c.kind === 'MOBILE')?.value;
                const maskedMobile =
                  mobile && mobile.length > 4 ? `••••• ${mobile.slice(-4)}` : mobile;
                const testsSummary = detail
                  ? detail.items.length === 0
                    ? '—'
                    : detail.items.length <= 2
                      ? detail.items.map(i => i.name).join(', ')
                      : `${detail.items[0].name} +${detail.items.length - 1} more`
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
                      <div className="min-w-[150px] space-y-0.5">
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
                      <div className="max-w-[230px] truncate" title={detail?.items.map(i => i.name).join(', ')}>
                        {testsSummary}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <span className="lb-tabular whitespace-nowrap">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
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
                                      ? 'text-success font-medium'
                                      : 'text-[var(--lb-amber-text)] font-medium'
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
                        ) : detail?.invoice ? (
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
                          <Badge tone="mint">Booked</Badge>
                        )}
                        {entry.urgent && <Badge tone="warning">Urgent</Badge>}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {onCollectPayment && detail?.invoice && !inv?.cancelled && inv?.balance.state !== 'PAID' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onCollectPayment(detail.invoice!)}
                          >
                            <ReceiptIcon size={13} />
                            Pay
                          </Button>
                        )}
                        <Button
                          variant={isSelected ? 'primary' : 'secondary'}
                          size="sm"
                          onClick={() => setSelectedOrderId(isSelected ? undefined : entry.id)}
                        >
                          {isSelected ? 'Hide' : 'Details'}
                        </Button>
                        {onCollectSample && permissions.includes('sample.read') && (
                          <Button variant="secondary" size="sm" onClick={() => onCollectSample(entry.id)}>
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
              setPage(v => Math.max(0, v - 1));
              setSelectedOrderId(undefined);
            }}
            onNext={() => {
              setPage(v => v + 1);
              setSelectedOrderId(undefined);
            }}
          />
        </div>
      )}

      {selectedOrderId && selectedDetail && (
        <section className="space-y-3 rounded-[12px] border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
            <div className="space-y-0.5">
              <h4 className="text-sm font-semibold text-foreground">
                {selectedPatient
                  ? `${selectedPatient.fullName} · ${selectedPatient.patientNo}`
                  : 'Booking details'}
              </h4>
              <p className="lb-tabular text-xs text-muted-foreground">
                Booked {new Date(selectedDetail.order.createdAt).toLocaleString()}
                {selectedInvoice ? ` · Invoice ${selectedInvoice.document.number}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {onCollectPayment && selectedDetail.invoice && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onCollectPayment(selectedDetail.invoice!)}
                >
                  <ReceiptIcon size={13} />
                  Collect payment
                </Button>
              )}
              {onCollectSample && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onCollectSample(selectedDetail.order.id)}
                >
                  <BarcodeIcon size={13} />
                  Collect sample
                </Button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-border text-sm">
            {selectedDetail.items.map(item => (
              <li key={item.id} className="flex items-center justify-between gap-2 py-2 text-foreground">
                <span>{item.name}</span>
                {selectedDetail.order.cancelledItem === item.id && (
                  <Badge tone="danger">Cancelled</Badge>
                )}
              </li>
            ))}
          </ul>

          {selectedInvoice && (
            <div className="flex flex-wrap gap-5 border-t border-border pt-3 text-xs">
              <span className="text-muted-foreground">
                Total:{' '}
                <strong className="lb-mono text-foreground">
                  {formatMoney(selectedInvoice.balance.billed, selectedInvoice.document.currency)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Received:{' '}
                <strong className="lb-mono text-foreground">
                  {formatMoney(selectedInvoice.balance.paid, selectedInvoice.document.currency)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Outstanding:{' '}
                <strong className="lb-mono text-foreground">
                  {formatMoney(selectedInvoice.balance.due, selectedInvoice.document.currency)}
                </strong>
              </span>
            </div>
          )}

          <details className="text-[11px] text-muted-foreground">
            <summary className="cursor-pointer select-none hover:text-foreground">
              Technical references
            </summary>
            <p className="lb-mono mt-1">
              Order {selectedDetail.order.id} · Visit {selectedDetail.order.visit}
              {selectedDetail.invoice ? ` · Invoice ${selectedDetail.invoice}` : ''}
            </p>
          </details>
        </section>
      )}
    </div>
  );
}
