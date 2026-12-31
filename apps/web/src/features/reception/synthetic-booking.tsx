'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessError } from '@/lib/api/session';
import { formatMoney } from '@/lib/money';
import { sumDecimals } from '@/lib/decimal';
import { Alert, Badge, Button, Checkbox } from '@/components/ui';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  BarcodeIcon,
  CheckCircleIcon,
  FileTextIcon,
  PlusIcon,
  ReceiptIcon,
} from '@/components/pilot/icons';

const financialTerms = z.object({
  currency: z.string(),
  total: z.string(),
  policy: z.uuid(),
  settingsRevision: z.uuid().nullish(),
  discount: z.object({ kind: z.string(), amount: z.string() }).nullish(),
  lines: z.array(
    z.object({
      label: z.string(),
      total: z.string(),
      configuration: z.uuid(),
      priceRevision: z.uuid(),
      components: z.array(z.uuid()),
      discount: z.string(),
      tax: z.string(),
    }),
  ),
});

export const bookingTermsSchema = z.object({
  digest: z.string(),
  financial: financialTerms,
  requirements: z.array(
    z.object({
      id: z.uuid(),
      test: z.uuid(),
      specimen: z.uuid(),
      container: z.uuid(),
      group: z.uuid().nullish(),
      quantity: z.string(),
      unit: z.string(),
    }),
  ),
  estimate: z
    .object({
      number: z.string(),
      state: z.string(),
      changed: z.boolean(),
      original: financialTerms,
      rootNumber: z.string().nullish(),
      rootTerms: financialTerms.nullish(),
    })
    .nullish(),
});

const receipt = z.object({ visit: z.uuid(), order: z.uuid(), invoice: z.uuid() });
const invoiceSummarySchema = z.object({
  document: z.object({ id: z.uuid(), number: z.string(), currency: z.string(), amount: z.string() }),
  version: z.number().int(),
  cancelled: z.boolean(),
  balance: z.object({
    original: z.string(),
    adjustment: z.string(),
    billed: z.string(),
    paid: z.string(),
    refunded: z.string(),
    net: z.string(),
    due: z.string(),
    state: z.string(),
  }),
});

export type BookingTerms = z.infer<typeof bookingTermsSchema>;
export type BookingReceipt = z.infer<typeof receipt>;
export type BookingInput = {
  patient: string;
  doctor?: string;
  urgent: boolean;
  selection: { selections: string[] };
  estimate?: { id: string; revision: number };
};

export function BookingQuotationBreakdown({
  label,
  quote,
  highlight = false,
}: {
  label: string;
  quote: z.infer<typeof financialTerms>;
  highlight?: boolean;
}) {
  const taxTotal = sumDecimals(quote.lines.map(line => line.tax)) ?? '0';
  const lineDiscountTotal = sumDecimals(quote.lines.map(line => line.discount)) ?? '0';
  const discountTotal = quote.discount?.amount ?? lineDiscountTotal;

  return (
    <section
      aria-label={label}
      className={
        highlight
          ? 'space-y-2 rounded-[12px] border border-mint-border bg-mint-soft/50 p-3.5 dark:bg-mint-soft'
          : 'space-y-2 rounded-[12px] border border-border bg-card p-3.5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-sm font-semibold text-foreground">{label}</h5>
        <span className="lb-mono text-base font-bold text-foreground">
          {formatMoney(quote.total, quote.currency)}
        </span>
      </div>

      <ul className="divide-y divide-border rounded-[8px] border border-border bg-card">
        {quote.lines.map(line => (
          <li key={line.configuration} className="space-y-1 px-3 py-2 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-foreground">{line.label}</span>
              <span className="lb-mono shrink-0 font-semibold text-foreground">
                {formatMoney(line.total, quote.currency)}
              </span>
            </div>
            {(line.discount !== '0' && line.discount !== '0.00' || line.tax !== '0' && line.tax !== '0.00') && (
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="lb-mono">Discount {formatMoney(line.discount, quote.currency)}</span>
                <span className="lb-mono">Tax {formatMoney(line.tax, quote.currency)}</span>
              </div>
            )}
          </li>
        ))}
      </ul>

      <dl className="space-y-1.5 border-t border-border pt-2.5 text-xs">
        <div className="flex justify-between gap-3 text-muted-foreground">
          <dt>{quote.discount ? `Discount (${quote.discount.kind})` : 'Discount'}</dt>
          <dd className="lb-mono font-medium text-foreground">{formatMoney(discountTotal, quote.currency)}</dd>
        </div>
        <div className="flex justify-between gap-3 text-muted-foreground">
          <dt>Tax</dt>
          <dd className="lb-mono font-medium text-foreground">{formatMoney(taxTotal, quote.currency)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-2 text-sm font-semibold text-foreground">
          <dt>Total payable</dt>
          <dd className="lb-mono text-base font-bold">{formatMoney(quote.total, quote.currency)}</dd>
        </div>
      </dl>

      <details className="text-[11px] text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">
          Pricing and policy references
        </summary>
        <div className="lb-mono mt-1.5 space-y-0.5 border-l-2 border-border pl-2.5">
          <p>Policy {quote.policy}</p>
          {quote.settingsRevision && <p>Billing settings {quote.settingsRevision}</p>}
          {quote.lines.map(line => (
            <p key={line.configuration}>
              {line.label}: selection {line.configuration} · price {line.priceRevision}
            </p>
          ))}
        </div>
      </details>
    </section>
  );
}

const bookingGroupSpecimenSchema = z.object({
  id: z.uuid(),
  sampleNumber: z.string(),
  state: z.string(),
  version: z.number().int(),
  material: z.string().nullish(),
  container: z.string().nullish(),
  tests: z.array(z.string()).default([]),
  labelIssued: z.boolean().nullish(),
  collectedAt: z.string().nullish(),
  receivedAt: z.string().nullish(),
  processedAt: z.string().nullish(),
});

const bookingGroupSchema = z.object({
  order: z.uuid(),
  patient: z.uuid(),
  patientNumber: z.string(),
  patientName: z.string(),
  bookedAt: z.string(),
  urgent: z.boolean(),
  collected: z.number().int(),
  total: z.number().int(),
  specimens: z.array(bookingGroupSpecimenSchema),
});

type BookingGroupSpecimen = z.infer<typeof bookingGroupSpecimenSchema>;

function patientInitials(name?: string) {
  if (!name) return 'PT';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function BookingSuccessPanel({
  confirmed,
  revision,
  patientLabel,
  patientName,
  patientMeta,
  canReadInvoice,
  canReadSamples,
  canLabelSamples,
  onCollectPayment,
  onCollectSample,
  onNewBooking,
}: {
  confirmed: BookingReceipt;
  revision: string;
  patientLabel?: string;
  patientName?: string;
  patientMeta?: string;
  canReadInvoice: boolean;
  canReadSamples?: boolean;
  canLabelSamples?: boolean;
  onCollectPayment?: (invoiceId: string) => void;
  onCollectSample?: (orderId: string) => void;
  onNewBooking: () => void;
}) {
  const [printError, setPrintError] = useState('');
  const [printing, setPrinting] = useState(false);
  const [labelNotice, setLabelNotice] = useState('');
  const [labelError, setLabelError] = useState('');
  const [labelBusy, setLabelBusy] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const labelRetry = useRef<Map<string, string>>(new Map());

  const displayPatientName = patientName || patientLabel?.split(' · ')[0] || 'Confirmed patient';
  const displayPatientNo = patientLabel?.includes(' · ') ? patientLabel.split(' · ')[1] : undefined;

  const invoiceQuery = useQuery({
    queryKey: ['booking-success-invoice', revision, confirmed.invoice],
    enabled: canReadInvoice,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/v1/billing/synthetic/invoices/' + confirmed.invoice, {
        cache: 'no-store',
        redirect: 'error',
        headers: { 'X-Context-Revision': revision },
        signal,
      });
      if (!res.ok) throw new Error('Invoice summary unavailable');
      return invoiceSummarySchema.parse(await res.json());
    },
  });

  const bookingGroupQuery = useQuery({
    queryKey: ['booking-success-group', revision, confirmed.order],
    enabled: canReadSamples !== false,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await fetch(
        '/api/v1/reception/synthetic/specimens/bookings?order=' +
          encodeURIComponent(confirmed.order) +
          '&page=0',
        {
          cache: 'no-store',
          redirect: 'error',
          headers: { 'X-Context-Revision': revision },
          signal,
        },
      );
      if (!res.ok) return null;
      const groups = z.array(bookingGroupSchema).parse(await res.json());
      return groups.find(g => g.order === confirmed.order) ?? null;
    },
  });

  const bookingGroup = bookingGroupQuery.data;
  const specimens: BookingGroupSpecimen[] = bookingGroup?.specimens ?? [];
  const activeSpecimen = specimens[Math.min(previewIndex, Math.max(0, specimens.length - 1))];
  const orderItemsSummary = activeSpecimen?.tests.join(', ');
  const bookedTime = bookingGroup?.bookedAt
    ? new Date(bookingGroup.bookedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : undefined;

  async function fetchLabelPdf(sampleId: string) {
    const csrf = await fetch('/api/v1/auth/csrf', { cache: 'no-store', redirect: 'error' });
    if (!csrf.ok) throw new Error('Refresh your session before printing labels.');
    const token = z.object({ token: z.string() }).parse(await csrf.json()).token;
    let key = labelRetry.current.get(sampleId);
    if (!key) {
      key = crypto.randomUUID();
      labelRetry.current.set(sampleId, key);
    }
    const res = await fetch('/api/v1/reception/synthetic/specimens/' + sampleId + '/label', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-TOKEN': token,
        'X-Context-Revision': revision,
        'Idempotency-Key': key,
      },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      if (res.status === 409) {
        throw new Error('Label was already issued or needs an authorized reprint in Specimen tracking.');
      }
      throw new Error('Unable to generate specimen label. Verify your label permission or MFA.');
    }
    return await res.blob();
  }

  async function printSingleLabel(sample: BookingGroupSpecimen) {
    if (labelBusy) return;
    setLabelBusy(sample.id);
    setLabelError('');
    setLabelNotice('');
    try {
      const blob = await fetchLabelPdf(sample.id);
      const url = URL.createObjectURL(blob);
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Specimen label ' + sample.sampleNumber;
      frame.onload = () => frame.contentWindow?.print();
      frame.src = url;
      document.body.append(frame);
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
      setLabelNotice(
        `Print dialog opened for ${sample.sampleNumber}. Confirm physical printing on your printer.`,
      );
      void bookingGroupQuery.refetch();
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : 'Unable to print specimen label.');
    } finally {
      setLabelBusy(null);
    }
  }

  async function printSelectedLabels() {
    const targets = specimens.filter(s => selectedIds.has(s.id) && s.state !== 'REJECTED');
    if (!targets.length || labelBusy) return;
    setLabelBusy('batch');
    setLabelError('');
    setLabelNotice('');
    try {
      const csrf = await fetch('/api/v1/auth/csrf', { cache: 'no-store', redirect: 'error' });
      if (!csrf.ok) throw new Error('Refresh your session before printing labels.');
      const token = z.object({ token: z.string() }).parse(await csrf.json()).token;
      const bodyObj = { order: confirmed.order, specimens: targets.map(t => t.id) };
      const sig = 'batch:' + JSON.stringify(bodyObj);
      let key = labelRetry.current.get(sig);
      if (!key) {
        key = crypto.randomUUID();
        labelRetry.current.set(sig, key);
      }
      const res = await fetch('/api/v1/reception/synthetic/specimens/labels', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-TOKEN': token,
          'X-Context-Revision': revision,
          'Idempotency-Key': key,
        },
        body: JSON.stringify(bodyObj),
      });
      if (!res.ok) {
        if (res.status === 409) {
          throw new Error(
            'One or more selected labels were already issued. Use Specimen tracking to reprint with MFA and a reason.',
          );
        }
        throw new Error('Unable to generate batch label PDF. Verify your label permission.');
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `labels-${targets.length}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setLabelNotice(
        `Downloaded 1 merged PDF containing ${targets.length} label${targets.length === 1 ? '' : 's'}. Confirm physical printing on your label printer.`,
      );
      void bookingGroupQuery.refetch();
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : 'Batch label download failed.');
    } finally {
      setLabelBusy(null);
    }
  }

  async function previewActiveLabel() {
    if (!activeSpecimen || previewLoading) return;
    setPreviewLoading(true);
    setLabelError('');
    try {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const blob = await fetchLabelPdf(activeSpecimen.id);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : 'Label preview unavailable.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function printInvoice() {
    if (printing) return;
    setPrinting(true);
    setPrintError('');
    try {
      const response = await fetch('/api/v1/billing/synthetic/files/' + confirmed.invoice, {
        cache: 'no-store',
        redirect: 'error',
        headers: { 'X-Context-Revision': revision },
      });
      if (!response.ok) throw new Error('Invoice document is not available right now.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download =
        response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
        `${invoiceQuery.data?.document.number ?? 'invoice'}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setPrintError(err instanceof Error ? err.message : 'Unable to download invoice PDF.');
    } finally {
      setPrinting(false);
    }
  }

  const inv = invoiceQuery.data;
  const isPaid = inv?.balance.state === 'PAID';
  const canPrintLabels = canLabelSamples !== false;
  const eligibleSpecimens = specimens.filter(s => s.state !== 'REJECTED');
  const selectedCount = eligibleSpecimens.filter(s => selectedIds.has(s.id)).length;

  return (
    <section aria-label="Booking successful" className="space-y-4">
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">
          Reception / {inv ? `Invoice ${inv.document.number}` : 'Booking confirmed'}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-[#000000]">
            <CheckCircleIcon size={20} />
          </div>
          <h3 className="text-2xl font-bold tracking-[-0.025em] text-foreground">
            Booking confirmed
          </h3>
        </div>
      </div>

      {/* Patient & booking summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-border bg-card px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mint-soft text-sm font-bold text-foreground ring-1 ring-mint-border">
            {patientInitials(displayPatientName)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{displayPatientName}</p>
            <p className="lb-mono truncate text-xs text-muted-foreground">
              {[displayPatientNo, patientMeta].filter(Boolean).join(' · ') || 'Confirmed patient'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-sm">
          {inv && (
            <span className="lb-mono font-semibold text-foreground">
              Invoice {inv.document.number}
            </span>
          )}
          {bookedTime && (
            <span className="lb-tabular text-xs font-medium text-muted-foreground">
              {bookedTime}
            </span>
          )}
        </div>
      </div>

      {/* Two-column labels + preview layout */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.95fr)]">
        <div className="flex flex-col justify-between gap-4 rounded-[12px] border border-border bg-card p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-base font-semibold text-foreground">Specimen labels</h4>
                {specimens.length > 0 && (
                  <Badge tone="mint">
                    {specimens.length} required
                  </Badge>
                )}
              </div>
              {eligibleSpecimens.length > 1 && canPrintLabels && (
                <button
                  type="button"
                  data-lb-control="true"
                  className="cursor-pointer text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  onClick={() => {
                    if (selectedCount === eligibleSpecimens.length) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(eligibleSpecimens.map(s => s.id)));
                    }
                  }}
                >
                  {selectedCount === eligibleSpecimens.length
                    ? 'Clear selection'
                    : 'Select all'}
                </button>
              )}
            </div>

            {bookingGroupQuery.isPending && (
              <p role="status" className="text-xs text-muted-foreground">
                Loading specimen requirements…
              </p>
            )}

            {!bookingGroupQuery.isPending && specimens.length === 0 && (
              <div className="rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] px-4 py-3 text-xs text-muted-foreground">
                {canReadSamples === false
                  ? 'Specimen label list requires specimen read permission. Continue to Payment or Specimen tracking.'
                  : 'No specimens were returned for this booking yet. Open Specimen tracking to check collection status.'}
              </div>
            )}

            {specimens.length > 0 && (
              <div className="overflow-hidden rounded-[10px] border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    <tr>
                      <th scope="col" className="w-10 px-3 py-2">
                        <span className="sr-only">Select</span>
                      </th>
                      <th scope="col" className="px-3 py-2">Specimen</th>
                      <th scope="col" className="px-3 py-2">Booked tests</th>
                      <th scope="col" className="px-3 py-2 text-right">Label</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {specimens.map((sample, idx) => {
                      const isChecked = selectedIds.has(sample.id);
                      const isActive = activeSpecimen?.id === sample.id;
                      const isRejected = sample.state === 'REJECTED';
                      return (
                        <tr
                          key={sample.id}
                          onClick={() => {
                            setPreviewIndex(idx);
                            if (previewUrl) {
                              URL.revokeObjectURL(previewUrl);
                              setPreviewUrl(null);
                            }
                          }}
                          className={
                            isActive
                              ? 'cursor-pointer bg-mint-soft/70 dark:bg-mint-soft'
                              : 'cursor-pointer hover:bg-[var(--lb-hover-bg)]'
                          }
                        >
                          <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                            <Checkbox
                              aria-label={`Select label ${sample.sampleNumber}`}
                              checked={isChecked}
                              disabled={isRejected || !canPrintLabels}
                              onChange={e => {
                                setSelectedIds(prev => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(sample.id);
                                  else next.delete(sample.id);
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="lb-mono text-xs font-semibold text-foreground">
                              {sample.sampleNumber}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {[sample.material, sample.container].filter(Boolean).join(' · ') ||
                                sample.state.replaceAll('_', ' ')}
                            </p>
                            {sample.labelIssued === true && (
                              <span className="text-[10px] font-medium text-success">Label issued</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-foreground">
                            {sample.tests.length > 0 ? sample.tests.join(', ') : 'Booked service'}
                          </td>
                          <td className="px-3 py-2.5 text-right" onClick={e => e.stopPropagation()}>
                            {canPrintLabels && !isRejected ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                loading={labelBusy === sample.id}
                                disabled={Boolean(labelBusy && labelBusy !== sample.id)}
                                onClick={() => void printSingleLabel(sample)}
                              >
                                <BarcodeIcon size={13} />
                                {sample.labelIssued ? 'View' : 'Print'}
                              </Button>
                            ) : (
                              <Badge tone="neutral">—</Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {labelNotice && (
              <Alert tone="success" role="status">
                {labelNotice}
              </Alert>
            )}
            {labelError && (
              <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
                {labelError}
              </Alert>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {canPrintLabels && specimens.length > 0 && (
              <Button
                variant="primary"
                size="md"
                loading={labelBusy === 'batch'}
                disabled={selectedCount === 0 || Boolean(labelBusy && labelBusy !== 'batch')}
                onClick={() => void printSelectedLabels()}
              >
                <BarcodeIcon size={14} />
                {selectedCount > 0
                  ? `Download ${selectedCount} selected label${selectedCount === 1 ? '' : 's'}`
                  : 'Select labels to print'}
              </Button>
            )}
            {onCollectSample && (
              <Button
                variant={canPrintLabels && specimens.length > 0 ? 'secondary' : 'primary'}
                size="md"
                onClick={() => onCollectSample(confirmed.order)}
              >
                Go to collection →
              </Button>
            )}
          </div>
        </div>

        {/* Right card: Label preview */}
        <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-border bg-card p-5">
          <div className="space-y-3">
            <h4 className="text-base font-semibold text-foreground">Label preview</h4>
            <div className="rounded-[10px] border border-dashed border-border bg-[var(--lb-surface-subtle)] p-4 text-center">
              {previewUrl ? (
                <iframe
                  title="Specimen label PDF preview"
                  src={previewUrl}
                  className="h-44 w-full rounded bg-white"
                />
              ) : activeSpecimen ? (
                <div className="space-y-2 py-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    LabBuddy · Demo Label
                  </p>
                  <p className="text-xs text-foreground">
                    {displayPatientName}
                    {displayPatientNo ? ` · ${displayPatientNo}` : ''}
                  </p>
                  <p className="lb-mono rounded bg-white px-3 py-2 text-lg font-bold tracking-wider text-[#111111] ring-1 ring-[#e6e6e6]">
                    {activeSpecimen.sampleNumber}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {orderItemsSummary || 'Load PDF preview to inspect the official barcode'}
                  </p>
                  {canPrintLabels && (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={previewLoading}
                      onClick={() => void previewActiveLabel()}
                    >
                      Load official PDF barcode
                    </Button>
                  )}
                </div>
              ) : (
                <p className="py-8 text-xs text-muted-foreground">
                  Open Specimen tracking to view or reprint labels.
                </p>
              )}
            </div>
          </div>

          {specimens.length > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
              <Button
                variant="secondary"
                size="sm"
                disabled={previewIndex === 0}
                onClick={() => {
                  setPreviewIndex(v => Math.max(0, v - 1));
                  if (previewUrl) {
                    URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                  }
                }}
                aria-label="Previous label"
              >
                ‹
              </Button>
              <span className="lb-tabular">
                {previewIndex + 1} of {specimens.length}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={previewIndex >= specimens.length - 1}
                onClick={() => {
                  setPreviewIndex(v => Math.min(specimens.length - 1, v + 1));
                  if (previewUrl) {
                    URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                  }
                }}
                aria-label="Next label"
              >
                ›
              </Button>
            </div>
          )}
        </div>
      </div>

      {printError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {printError}
        </Alert>
      )}

      {/* Bottom Payment & Next-Step Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          {inv ? (
            <>
              <div
                className={
                  isPaid
                    ? 'flex size-7 items-center justify-center rounded-full bg-mint-soft text-success'
                    : 'flex size-7 items-center justify-center rounded-full bg-[var(--lb-amber-bg)] text-[var(--lb-amber-text)]'
                }
              >
                {isPaid ? <CheckCircleIcon size={15} /> : <ReceiptIcon size={15} />}
              </div>
              <span className="text-sm font-semibold text-foreground">
                {isPaid ? 'Payment received' : 'Payment due'}
              </span>
              <Badge tone={isPaid ? 'mint' : 'warning'}>
                {isPaid
                  ? `${formatMoney(inv.balance.paid, inv.document.currency)} paid`
                  : `${formatMoney(inv.balance.due, inv.document.currency)} due`}
              </Badge>
            </>
          ) : canReadInvoice ? (
            <span className="text-xs text-muted-foreground">
              {invoiceQuery.isError
                ? 'Invoice summary unavailable. Open Billing to review.'
                : 'Loading payment status…'}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Booking confirmed in this branch</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onCollectPayment && !isPaid && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => onCollectPayment(confirmed.invoice)}
            >
              <ReceiptIcon size={14} />
              Collect payment
            </Button>
          )}
          {canReadInvoice && (
            <Button
              variant="secondary"
              size="sm"
              loading={printing}
              onClick={() => void printInvoice()}
            >
              <FileTextIcon size={14} />
              {isPaid ? 'View receipt' : 'Print invoice'}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onNewBooking}>
            <PlusIcon size={14} />
            New booking
          </Button>
        </div>
      </div>

      <details className="text-[11px] text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">
          Technical booking references
        </summary>
        <div className="lb-mono mt-1.5 space-y-0.5 border-l-2 border-border pl-2.5">
          <p>Visit {confirmed.visit}</p>
          <p>Order {confirmed.order}</p>
          <p>Invoice {confirmed.invoice}</p>
        </div>
      </details>
    </section>
  );
}

/**
 * Full inline Booking Review & Confirmation view (shown when employee clicks "Review booking").
 */
export function BookingReviewView({
  review,
  input,
  patientName,
  patientMeta,
  doctorName,
  urgent,
  request,
  onBack,
  onConfirmed,
  onStale,
}: {
  review: BookingTerms;
  input: BookingInput;
  patientName: string;
  patientMeta: string;
  doctorName?: string;
  urgent: boolean;
  request: (path: string, body: object, key: string) => Promise<unknown>;
  onBack: () => void;
  onConfirmed: (confirmed: BookingReceipt) => void;
  onStale: () => void;
}) {
  const [expiry, setExpiry] = useState(false);
  const [changes, setChanges] = useState(false);
  const [agreement, setAgreement] = useState(false);
  const retry = useRef<string>(undefined);
  const working = useRef(false);

  const confirmMutation = useMutation({
    mutationFn: async () =>
      receipt.parse(
        await request(
          'synthetic/bookings',
          {
            booking: input,
            digest: review.digest,
            agreement,
            acceptedExpiry: expiry,
            acceptedChangedTerms: changes,
          },
          (retry.current ??= crypto.randomUUID()),
        ),
      ),
    onSuccess: result => onConfirmed(result),
    onError: error => {
      if (error instanceof AccessError && [401, 403, 409, 423].includes(error.status)) {
        retry.current = undefined;
        if (error.status === 409) onStale();
      }
    },
    onSettled: () => {
      working.current = false;
    },
  });

  const needsConfirmChecks = Boolean(
    review.estimate &&
      (!agreement ||
        (review.estimate.changed && !changes) ||
        (review.estimate.state === 'EXPIRED' && !expiry)),
  );

  function handleConfirm() {
    if (working.current || needsConfirmChecks) return;
    working.current = true;
    confirmMutation.mutate();
  }

  return (
    <section
      aria-label="Review booking"
      className="mx-auto max-w-3xl space-y-3.5 rounded-[14px] border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-foreground">
            Review booking
          </h3>
          <p className="text-xs text-muted-foreground">
            Check patient, tests and final server-calculated amount before confirming.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="mint">Demo</Badge>
          {urgent && <Badge tone="warning">Urgent</Badge>}
        </div>
      </div>

      {/* Patient & Referral Summary */}
      <div className="grid gap-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] px-4 py-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            Patient
          </p>
          <p className="mt-0.5 text-sm font-semibold text-foreground">{patientName}</p>
          <p className="text-xs text-muted-foreground">{patientMeta}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            Referring doctor
          </p>
          <p className="mt-0.5 text-sm font-medium text-foreground">
            {doctorName || 'Not specified'}
          </p>
          <p className="text-xs text-muted-foreground">
            Priority: {urgent ? 'Urgent' : 'Routine'}
          </p>
        </div>
      </div>

      {review.estimate?.rootTerms && (
        <BookingQuotationBreakdown
          label={`Original issued estimate ${review.estimate.rootNumber}`}
          quote={review.estimate.rootTerms}
        />
      )}
      {review.estimate && (
        <BookingQuotationBreakdown
          label={review.estimate.rootTerms ? 'Issued replacement estimate' : 'Original issued estimate'}
          quote={review.estimate.original}
        />
      )}
      <BookingQuotationBreakdown label="Final booking amount" quote={review.financial} highlight />

      <details className="rounded-[8px] border border-border bg-[var(--lb-surface-subtle)] px-3.5 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">
          {review.requirements.length} specimen requirement{review.requirements.length === 1 ? '' : 's'}
        </summary>
        <ul className="lb-mono mt-2 space-y-1 border-t border-border pt-2 text-[11px]">
          {review.requirements.map(req => (
            <li key={req.id}>
              {req.quantity} {req.unit} · {req.group ? 'Shared tube group' : 'Dedicated container'}
            </li>
          ))}
        </ul>
      </details>

      {review.estimate && (
        <div className="space-y-2.5 rounded-[10px] border border-[var(--lb-amber-border)] bg-[var(--lb-amber-bg)] p-4 text-sm text-[var(--lb-amber-text)]">
          <p className="text-xs font-semibold">
            Converting estimate {review.estimate.number} · Original{' '}
            <span className="lb-mono">
              {formatMoney(review.estimate.original.total, review.estimate.original.currency)}
            </span>
          </p>
          {review.estimate.changed && (
            <Checkbox
              label="Accept changed terms"
              checked={changes}
              onChange={event => setChanges(event.target.checked)}
            />
          )}
          {review.estimate.state === 'EXPIRED' && (
            <Checkbox
              label="Acknowledge estimate expiry"
              checked={expiry}
              onChange={event => setExpiry(event.target.checked)}
            />
          )}
          <Checkbox
            label="Record patient agreement"
            checked={agreement}
            onChange={event => setAgreement(event.target.checked)}
          />
        </div>
      )}

      {confirmMutation.isError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {confirmMutation.error instanceof AccessError && confirmMutation.error.status === 409
            ? 'Prices or availability changed. Go back to review the updated amount.'
            : 'Booking could not be confirmed. Check your connection or try confirming again.'}
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <Button variant="secondary" size="md" disabled={confirmMutation.isPending} onClick={onBack}>
          <ArrowLeftIcon size={15} />
          Back to edit
        </Button>
        <Button
          variant="primary"
          size="md"
          className="min-w-[190px] font-semibold"
          loading={confirmMutation.isPending}
          disabled={confirmMutation.isPending || needsConfirmChecks}
          onClick={handleConfirm}
        >
          Confirm booking
        </Button>
      </div>
    </section>
  );
}
