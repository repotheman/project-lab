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

export function BookingSuccessPanel({
  confirmed,
  revision,
  patientLabel,
  canReadInvoice,
  onCollectPayment,
  onCollectSample,
  onNewBooking,
}: {
  confirmed: BookingReceipt;
  revision: string;
  patientLabel?: string;
  canReadInvoice: boolean;
  onCollectPayment?: (invoiceId: string) => void;
  onCollectSample?: (orderId: string) => void;
  onNewBooking: () => void;
}) {
  const [printError, setPrintError] = useState('');
  const [printing, setPrinting] = useState(false);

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

  return (
    <section
      aria-label="Booking successful"
      className="mx-auto max-w-xl space-y-5 rounded-[14px] border border-mint-border bg-card p-6 sm:p-7"
    >
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mint-soft text-success ring-1 ring-mint-border">
          <CheckCircleIcon size={20} />
        </div>
        <div>
          <h3 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
            Booking successful
          </h3>
          <p className="text-xs text-muted-foreground">
            Demo environment · Confirmed in this branch
          </p>
        </div>
      </div>

      <div className="space-y-2 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4 text-sm">
        {patientLabel && (
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-muted-foreground">Patient</span>
            <span className="font-semibold text-foreground">{patientLabel}</span>
          </div>
        )}
        {inv && (
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-muted-foreground">Invoice</span>
            <span className="lb-mono font-semibold text-foreground">{inv.document.number}</span>
          </div>
        )}
      </div>

      {inv ? (
        <dl className="space-y-2 border-y border-border py-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Total payable</dt>
            <dd className="lb-mono text-base font-bold text-foreground">
              {formatMoney(inv.balance.billed, inv.document.currency)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Amount received</dt>
            <dd className="lb-mono font-medium text-foreground">
              {formatMoney(inv.balance.paid, inv.document.currency)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-medium text-foreground">Outstanding</dt>
            <dd className="lb-mono text-base font-bold text-foreground">
              {formatMoney(inv.balance.due, inv.document.currency)}
            </dd>
          </div>
        </dl>
      ) : (
        canReadInvoice && (
          <p role="status" className="text-xs text-muted-foreground">
            {invoiceQuery.isError
              ? 'Invoice balance summary could not be loaded. Use Collect payment to open Billing.'
              : 'Loading invoice summary…'}
          </p>
        )
      )}

      {printError && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {printError}
        </Alert>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2">
        {onCollectPayment && (
          <Button
            variant="primary"
            size="lg"
            className="w-full font-semibold"
            onClick={() => onCollectPayment(confirmed.invoice)}
          >
            <ReceiptIcon size={15} />
            Collect payment
          </Button>
        )}
        {canReadInvoice && (
          <Button
            variant="secondary"
            size="lg"
            className="w-full"
            loading={printing}
            onClick={() => void printInvoice()}
          >
            <FileTextIcon size={15} />
            Print invoice
          </Button>
        )}
        {onCollectSample && (
          <Button
            variant="secondary"
            size="md"
            className="w-full"
            onClick={() => onCollectSample(confirmed.order)}
          >
            <BarcodeIcon size={15} />
            Collect sample
          </Button>
        )}
        <Button
          variant="mint"
          size="md"
          className="w-full font-semibold"
          onClick={onNewBooking}
        >
          <PlusIcon size={15} />
          New booking
        </Button>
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
