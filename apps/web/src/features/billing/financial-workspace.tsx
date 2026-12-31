'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';
import { option } from '../reception/reception-selection';
import { subtractDecimals, sumDecimals } from '@/lib/decimal';
import type { Session } from '@/lib/api/session';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DataTableFooter,
  EmptyState,
  Input,
  LoadingState,
  Select,
  Tabs,
} from '@/components/ui';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  FileTextIcon,
  PlusIcon,
  SearchIcon,
} from '@/components/pilot/icons';

const root = 'billing/synthetic/';
const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const uuid = z.uuid();
const documentSchema = z.object({ id: uuid, number: z.string(), currency: z.string(), amount: money });
const invoiceSchema = z.object({
  document: documentSchema,
  version: z.number().int(),
  cancelled: z.boolean(),
  balance: z.object({
    original: money,
    adjustment: money,
    billed: money,
    paid: money,
    refunded: money,
    net: money,
    due: money,
    state: z.string(),
  }),
});
const eventSchema = z.object({ id: uuid, kind: z.string(), amount: money, method: z.string().nullish() });
const quoteSchema = z.object({
  currency: z.string(),
  total: money,
  digest: z.string(),
  lines: z.array(z.object({ configuration: uuid, label: z.string(), total: money })),
});
const draftSchema = z.object({ estimateId: uuid, revision: z.number().int() });
const issuedSchema = z.object({ document: documentSchema, state: z.string(), expiresAt: z.string() });
const summarySchema = z.array(
  z.object({
    currency: z.string(),
    originalBilled: money,
    discounts: money,
    adjustments: money,
    collected: money,
    refunded: money,
    net: money,
    opening: money,
    outstanding: money,
    cancellations: z.number(),
    netByMethod: z.record(z.string(), money),
    balanceScope: z.enum(['BRANCH', 'BRANCH_UNFILTERED']),
  }),
);

type Quote = z.infer<typeof quoteSchema>;
type Tender = { tenderId: string; method: string; amount: string; reference: string };
type BillingTab = 'invoices' | 'estimates' | 'issue' | 'reconciliation';
type PendingCorrection = {
  path: string;
  body: Record<string, unknown>;
  modeLabel: string;
  summary: string;
};

const newTender = (): Tender => ({ tenderId: crypto.randomUUID(), method: '', amount: '', reference: '' });

export function FinancialWorkspace({
  revision,
  permissions,
  close,
  onSessionUpdate,
  initialOrder,
  initialEstimate,
  initialInvoice,
  onHandoffConsumed,
}: {
  revision: string;
  permissions: string[];
  close: () => void;
  onSessionUpdate: (session: Session) => void;
  initialOrder?: string;
  initialEstimate?: string;
  initialInvoice?: string;
  onHandoffConsumed?: () => void;
}) {
  const has = (code: string) => permissions.includes(code);
  useEffect(() => {
    if (initialOrder || initialEstimate || initialInvoice) onHandoffConsumed?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cache = useQueryClient();

  const tabItems = [
    ...(has('invoice.read') ? [{ id: 'invoices' as const, label: 'Invoices' }] : []),
    ...(has('estimate.read') ? [{ id: 'estimates' as const, label: 'Estimates' }] : []),
    ...(has('invoice.create') ? [{ id: 'issue' as const, label: 'Issue invoice' }] : []),
    ...(has('collections.read') ? [{ id: 'reconciliation' as const, label: 'Daily collections' }] : []),
  ];

  const defaultTab: BillingTab =
    initialInvoice && has('invoice.read')
      ? 'invoices'
      : initialEstimate && has('estimate.read')
        ? 'estimates'
        : initialOrder && has('invoice.create')
          ? 'issue'
          : tabItems[0]?.id ?? 'invoices';

  const [tab, setTab] = useState<BillingTab>(defaultTab);
  const [invoice, setInvoice] = useState(initialInvoice ?? '');
  const [number, setNumber] = useState('');
  const [page, setPage] = useState(0);
  const [eventsPage, setEventsPage] = useState(0);
  const [estimate, setEstimate] = useState(initialEstimate ?? '');
  const [order, setOrder] = useState(initialOrder ?? '');
  const [selections, setSelections] = useState<string[]>([]);
  const [review, setReview] = useState<{ target: string; estimate: boolean; revision?: number; quotation: Quote }>();
  const [tenders, setTenders] = useState<Tender[]>([]);
  const [mode, setMode] = useState<'refund' | 'adjustments' | 'cancel'>('refund');
  const [refundPayment, setRefundPayment] = useState('');
  const [fresh, setFresh] = useState(false);
  const [report, setReport] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pendingCorrection, setPendingCorrection] = useState<PendingCorrection>();
  const inFlight = useRef(false);
  const retry = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const base = ['synthetic-finance', revision];

  const list = useQuery({
    queryKey: [...base, 'invoices', number, page],
    enabled: has('invoice.read'),
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(documentSchema).parse(
        await getJson(root + 'invoices?' + new URLSearchParams({ number, page: String(page) }), revision, signal),
      ),
  });
  const detail = useQuery({
    queryKey: [...base, 'invoice', invoice],
    enabled: !!invoice && has('invoice.read'),
    retry: false,
    queryFn: async ({ signal }) => invoiceSchema.parse(await getJson(root + 'invoices/' + invoice, revision, signal)),
  });
  const history = useQuery({
    queryKey: [...base, 'events', invoice, eventsPage],
    enabled: !!invoice && has('invoice.read'),
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(eventSchema).parse(await getJson(root + 'invoices/' + invoice + '/events?page=' + eventsPage, revision, signal)),
  });
  const drafts = useQuery({
    queryKey: [...base, 'drafts'],
    enabled: has('estimate.read'),
    retry: false,
    queryFn: async ({ signal }) => z.array(draftSchema).parse(await getJson('reception/estimates', revision, signal)),
  });
  const orders = useQuery({
    queryKey: [...base, 'orders'],
    enabled: has('invoice.create'),
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(z.object({ id: uuid, label: z.string() })).parse(await getJson(root + 'orders', revision, signal)),
  });
  const options = useQuery({
    queryKey: [...base, 'catalog'],
    enabled: has('invoice.create'),
    retry: false,
    queryFn: async ({ signal }) => z.array(option).parse(await getJson('reception/catalog', revision, signal)),
  });
  const methods = useQuery({
    queryKey: [...base, 'methods'],
    enabled: has('payment.collect'),
    retry: false,
    queryFn: async ({ signal }) => z.array(z.string()).parse(await getJson(root + 'methods', revision, signal)),
  });
  const collections = useQuery({
    queryKey: [...base, 'collections', report],
    enabled: !!report && has('collections.read'),
    retry: false,
    queryFn: async ({ signal }) => summarySchema.parse(await getJson(root + 'collections?' + report, revision, signal)),
  });

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (failure) {
      if (failure instanceof CommercialApiError) {
        setError(
          failure.code === 'FINANCE_QUOTE_CHANGED'
            ? 'The quote changed. Review a new quote before confirming.'
            : failure.code === 'FRESH_MFA_REQUIRED'
              ? 'Verify MFA before retrying this correction.'
              : `The request failed (${failure.status} ${failure.code}). Review your input or retry the same request.`,
        );
      } else {
        setError('The request could not be completed. Retry the same request if the outcome is uncertain.');
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function post(path: string, body: object) {
    const fingerprint = path + ' ' + JSON.stringify(body);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    const result = await mutateJson('POST', root + path, revision, body, retry.current.key);
    retry.current = undefined;
    return result;
  }

  async function download(id: string, isEstimate = false) {
    await run(async () => {
      const response = await fetch('/api/v1/' + root + 'files/' + id + (isEstimate ? '?estimate=true' : ''), {
        cache: 'no-store',
        redirect: 'error',
        headers: { 'X-Context-Revision': revision },
      });
      if (!response.ok) throw new CommercialApiError(response.status, 'DOCUMENT_UNAVAILABLE');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'financial-document.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  async function reviewQuote(isEstimate: boolean) {
    await run(async () => {
      setReview(undefined);
      const target = isEstimate ? uuid.parse(estimate) : uuid.parse(order);
      const draft = isEstimate
        ? z.array(draftSchema).parse(await getJson('reception/estimates?id=' + target, revision)).find(candidate => candidate.estimateId === target)
        : undefined;
      if (isEstimate && !draft) {
        setError('This estimate draft is unavailable. Reopen it in Reception and review the latest revision.');
        return;
      }
      const body = isEstimate ? {} : { selections };
      const path = isEstimate ? 'estimates/' + target + '/quote' : 'quote';
      const quotation = quoteSchema.parse(await mutateJson('POST', root + path, revision, body));
      setReview({ target, estimate: isEstimate, revision: draft?.revision, quotation });
    });
  }

  async function issue() {
    if (!review) return;
    await run(async () => {
      if (review.estimate) {
        const issued = issuedSchema.parse(
          await post('estimates/' + review.target + '/issue', {
            expectedRevision: review.revision,
            digest: review.quotation.digest,
          }),
        );
        setNotice('Issued ' + issued.document.number);
      } else {
        const issued = invoiceSchema.parse(
          await post('invoices', {
            syntheticOrder: review.target,
            digest: review.quotation.digest,
            selection: { selections: review.quotation.lines.map(line => line.configuration) },
          }),
        );
        setInvoice(issued.document.id);
        setRefundPayment('');
        setTab('invoices');
        setNotice('Issued ' + issued.document.number);
      }
      setReview(undefined);
      await cache.invalidateQueries({ queryKey: base });
    });
  }

  async function settle(event: FormEvent) {
    event.preventDefault();
    if (!detail.data || !tenders.length) return;
    await run(async () => {
      await post('invoices/' + invoice + '/payments', {
        expectedVersion: detail.data!.version,
        tenders: tenders.map(tender => ({
          ...tender,
          amount: money.parse(tender.amount),
          reference: tender.reference.trim() || null,
        })),
      });
      setTenders([]);
      setNotice('Payment recorded');
      await cache.invalidateQueries({ queryKey: base });
    });
  }

  function requestCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail.data) return;
    const data = new FormData(event.currentTarget);
    try {
      const baseBody = {
        expectedVersion: detail.data.version,
        reason: String(data.get('reason')).trim(),
        approval: uuid.parse(data.get('approval')),
      };
      const path = 'invoices/' + invoice + '/';
      if (mode === 'refund') {
        const amount = money.parse(data.get('amount'));
        setPendingCorrection({
          path: path + 'payments/' + uuid.parse(data.get('payment')) + '/refunds',
          body: { ...baseBody, amount },
          modeLabel: 'Confirm refund',
          summary: `Refund ${detail.data.document.currency} ${amount} on invoice ${detail.data.document.number}.`,
        });
      } else if (mode === 'adjustments') {
        const amount = money.parse(data.get('amount'));
        const line = z.coerce.number().int().min(1).max(50).parse(data.get('line'));
        setPendingCorrection({
          path: path + mode,
          body: { ...baseBody, amount, line },
          modeLabel: 'Confirm adjustment',
          summary: `Adjust line ${line} by ${detail.data.document.currency} ${amount} on invoice ${detail.data.document.number}.`,
        });
      } else {
        setPendingCorrection({
          path: path + mode,
          body: baseBody,
          modeLabel: 'Confirm cancellation',
          summary: `Cancel invoice ${detail.data.document.number}. This action is auditable and irreversible.`,
        });
      }
    } catch {
      setError('Review the approval reference, payment selection, line number, and exact amount before continuing.');
    }
  }

  async function confirmCorrection() {
    if (!pendingCorrection) return;
    const action = pendingCorrection;
    setPendingCorrection(undefined);
    await run(async () => {
      await post(action.path, action.body);
      setNotice('Correction recorded');
      await cache.invalidateQueries({ queryKey: base });
    });
  }

  const details = detail.data;
  const correctionModes = [
    { value: 'refund', label: 'Refund', code: 'refund.approve' },
    { value: 'adjustments', label: 'Adjustment', code: 'invoice.correct' },
    { value: 'cancel', label: 'Cancellation', code: 'invoice.cancel' },
  ] as const;

  const tenderTotal = tenders.length ? sumDecimals(tenders.map(t => t.amount)) : '0';
  const remainingAfterTenders =
    details && tenderTotal !== null ? subtractDecimals(details.balance.due, tenderTotal) : null;

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <Button variant="ghost" size="sm" onClick={close}>
            <ArrowLeftIcon size={14} />
            Back to workspace
          </Button>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
            Billing
          </h2>
          <p className="text-xs text-muted-foreground">
            Invoices, payments, split tenders, receipts, estimate issuance, protected corrections, and daily collections.
          </p>
        </div>
      </div>

      {error && (
        <Alert tone="danger" role="alert" icon={<AlertTriangleIcon size={15} />}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert tone="success" role="status" icon={<CheckCircleIcon size={15} />}>
          {notice}
        </Alert>
      )}

      {tabItems.length > 0 && (
        <Tabs
          ariaLabel="Billing work areas"
          items={tabItems}
          value={tab}
          onChange={next => {
            setTab(next);
            setError('');
          }}
        />
      )}

      <fieldset disabled={pending} className="space-y-5">
        {/* Shared Quotation Review Card */}
        {review && (
          <section
            aria-label="Quotation review"
            className="space-y-3 rounded-[12px] border border-mint-border bg-mint-soft/60 p-4 dark:bg-mint-soft"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Quotation review</h3>
                <p className="text-xs text-muted-foreground">
                  Server-verified pricing snapshot ready for explicit confirmation.
                </p>
              </div>
              <Badge tone="mint">
                Total {review.quotation.currency} <span className="lb-mono">{review.quotation.total}</span>
              </Badge>
            </div>
            <ul className="divide-y divide-border rounded-[8px] border border-border bg-card">
              {review.quotation.lines.map(line => (
                <li key={line.configuration} className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm">
                  <span className="text-foreground">{line.label}</span>
                  <span className="lb-mono font-medium text-foreground">{line.total}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="lb-mono text-sm font-semibold text-foreground">
                Total {review.quotation.currency} {review.quotation.total}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setReview(undefined)}>
                  Dismiss
                </Button>
                <Button variant="primary" size="sm" loading={pending} onClick={() => void issue()}>
                  Confirm {review.estimate ? 'estimate' : 'invoice'} issuance
                </Button>
              </div>
            </div>
          </section>
        )}

        {/* TAB 1: ESTIMATES */}
        {tab === 'estimates' && has('estimate.read') && (
          <section className="space-y-4 rounded-[12px] border border-border bg-card p-5">
            <div>
              <h3 className="text-base font-semibold text-foreground">Estimates</h3>
              <p className="text-xs text-muted-foreground">
                Review server-authoritative quotations, issue immutable estimates, or download private PDFs.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-[260px] flex-1 gap-1 text-xs font-medium text-muted-foreground">
                Saved estimate
                <Select
                  value={estimate}
                  onChange={event => {
                    setEstimate(event.target.value);
                    setReview(undefined);
                  }}
                >
                  <option value="">Choose estimate</option>
                  {drafts.data?.map(draft => (
                    <option key={draft.estimateId} value={draft.estimateId}>
                      {draft.estimateId} (Rev {draft.revision})
                    </option>
                  ))}
                </Select>
              </label>
              {has('estimate.create') && (
                <Button variant="primary" size="md" disabled={!estimate} onClick={() => void reviewQuote(true)}>
                  Review estimate quote
                </Button>
              )}
              <Button
                variant="secondary"
                size="md"
                disabled={!estimate}
                onClick={() =>
                  void run(async () => {
                    const issued = issuedSchema.parse(await getJson(root + 'estimates/' + estimate, revision));
                    setNotice(issued.state + ' ' + issued.document.number);
                    const response = await fetch('/api/v1/' + root + 'files/' + issued.document.id + '?estimate=true', {
                      headers: { 'X-Context-Revision': revision },
                      cache: 'no-store',
                    });
                    if (!response.ok) throw new CommercialApiError(response.status, 'DOCUMENT_UNAVAILABLE');
                    const url = URL.createObjectURL(await response.blob());
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = issued.document.number + '.pdf';
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  })
                }
              >
                <FileTextIcon size={14} />
                Download estimate PDF
              </Button>
            </div>
          </section>
        )}

        {/* TAB 2: ISSUE INVOICE */}
        {tab === 'issue' && has('invoice.create') && (
          <section className="space-y-4 rounded-[12px] border border-border bg-card p-5">
            <div>
              <h3 className="text-base font-semibold text-foreground">Issue a synthetic invoice</h3>
              <p className="text-xs text-muted-foreground">
                Select an order and explicitly priced services to generate a server-verified quotation before issuance.
              </p>
            </div>
            <label className="grid max-w-md gap-1 text-xs font-medium text-muted-foreground">
              Synthetic order
              <Select
                value={order}
                onChange={event => {
                  setOrder(event.target.value);
                  setReview(undefined);
                }}
              >
                <option value="">Choose order</option>
                {orders.data?.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Services to invoice</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {options.data?.map(item => {
                  const checked = selections.includes(item.configurationRevision);
                  return (
                    <label
                      key={item.configurationRevision}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-[8px] border px-3 py-2 text-sm transition-colors ${
                        checked
                          ? 'border-foreground bg-[var(--lb-hover-bg)] text-foreground'
                          : 'border-border bg-card text-[var(--lb-text)] hover:bg-[var(--lb-hover-bg)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={event => {
                          setSelections(previous =>
                            event.target.checked
                              ? [...previous, item.configurationRevision]
                              : previous.filter(id => id !== item.configurationRevision),
                          );
                          setReview(undefined);
                        }}
                      />
                      <span className="truncate">{item.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <Button variant="primary" size="md" disabled={!order || !selections.length} onClick={() => void reviewQuote(false)}>
                Review invoice quote
              </Button>
            </div>
          </section>
        )}

        {/* TAB 3: INVOICES + CASHIER VIEW */}
        {tab === 'invoices' && has('invoice.read') && (
          <div className="grid gap-5 lg:grid-cols-[minmax(320px,0.95fr)_minmax(420px,1.4fr)] lg:items-start">
            {/* Left: Invoice List */}
            <section className="space-y-3 rounded-[12px] border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">Invoices</h3>
              <form
                className="flex gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  setPage(0);
                  setNumber(String(new FormData(event.currentTarget).get('number')).trim());
                }}
              >
                <Input name="number" aria-label="Invoice number" placeholder="Search invoice number" className="flex-1" />
                <Button type="submit" variant="secondary" size="md">
                  <SearchIcon size={14} />
                  Search invoices
                </Button>
              </form>
              {list.isPending ? (
                <LoadingState label="Loading invoices…" />
              ) : list.isError ? (
                <Alert tone="danger" role="alert">Unable to load invoices.</Alert>
              ) : list.data?.length === 0 ? (
                <EmptyState title="No invoices found" description="Issue an invoice from a confirmed order or clear your search." />
              ) : (
                <div className="overflow-hidden rounded-[10px] border border-border">
                  <DataTable ariaLabel="Invoices" className="rounded-none border-0">
                    <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-3 py-2">Invoice</th>
                        <th scope="col" className="px-3 py-2 text-right">Amount</th>
                        <th scope="col" className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {list.data?.map(item => {
                        const active = item.id === invoice;
                        return (
                          <tr key={item.id} className={active ? 'bg-mint-soft/50 dark:bg-mint-soft' : 'hover:bg-[var(--lb-hover-bg)]'}>
                            <td className="lb-mono px-3 py-2 text-xs font-semibold text-foreground">{item.number}</td>
                            <td className="lb-mono px-3 py-2 text-right text-xs text-muted-foreground">
                              {item.currency} {item.amount}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <Button
                                variant={active ? 'primary' : 'secondary'}
                                size="sm"
                                onClick={() => {
                                  setInvoice(item.id);
                                  setEventsPage(0);
                                  setTenders([]);
                                  setRefundPayment('');
                                }}
                              >
                                Open {item.number}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </DataTable>
                  <DataTableFooter
                    page={page}
                    hasNext={(list.data?.length ?? 0) >= 25}
                    onPrev={() => setPage(value => Math.max(0, value - 1))}
                    onNext={() => setPage(value => value + 1)}
                  />
                </div>
              )}
            </section>

            {/* Right: Selected Invoice Cashier Panel */}
            <section className="space-y-4">
              {!invoice && (
                <EmptyState
                  title="Select an invoice"
                  description="Choose an invoice on the left to view balances, download receipts, collect split payments, or record authorized corrections."
                />
              )}
              {details && (
                <div className="space-y-5 rounded-[12px] border border-border bg-card p-5">
                  {/* Invoice header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="lb-mono text-lg font-semibold text-foreground">
                          Invoice {details.document.number}
                        </h3>
                        <Badge tone={details.cancelled ? 'danger' : details.balance.state === 'PAID' ? 'mint' : 'warning'}>
                          {details.cancelled ? 'Cancelled' : details.balance.state}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Version {details.version} · {details.document.currency}
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => void download(details.document.id)}>
                      <FileTextIcon size={14} />
                      Download invoice PDF
                    </Button>
                  </div>

                  {/* Financial Breakdown Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      { label: 'Original', value: details.balance.original },
                      { label: 'Adjustments', value: details.balance.adjustment },
                      { label: 'Paid', value: details.balance.paid },
                      { label: 'Refunded', value: details.balance.refunded },
                    ].map(stat => (
                      <div key={stat.label} className="rounded-[8px] border border-border bg-[var(--lb-surface-subtle)] p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                          {stat.label}
                        </p>
                        <p className="lb-mono mt-0.5 text-sm font-semibold text-foreground">{stat.value}</p>
                      </div>
                    ))}
                    <div className="col-span-2 rounded-[8px] border border-mint-border bg-mint-soft/70 p-2.5 sm:col-span-1 dark:bg-mint-soft">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-success">
                        Outstanding
                      </p>
                      <p className="lb-mono mt-0.5 text-sm font-bold text-foreground">
                        {details.document.currency} {details.balance.due}
                      </p>
                    </div>
                  </div>

                  {/* Transactions */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                      Transactions & receipts
                    </h4>
                    {history.data && history.data.length > 0 ? (
                      <div className="overflow-hidden rounded-[10px] border border-border">
                        <DataTable ariaLabel="Invoice transactions" className="rounded-none border-0">
                          <thead className="border-b border-border bg-[var(--lb-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                            <tr>
                              <th scope="col" className="px-3 py-2">Type</th>
                              <th scope="col" className="px-3 py-2">Method</th>
                              <th scope="col" className="px-3 py-2 text-right">Amount</th>
                              <th scope="col" className="px-3 py-2 text-right">Document</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {history.data.map(entry => (
                              <tr key={entry.id}>
                                <td className="px-3 py-2">
                                  <Badge tone={entry.kind === 'REFUND' ? 'danger' : 'forest'}>{entry.kind}</Badge>
                                </td>
                                <td className="px-3 py-2 text-xs text-muted-foreground">{entry.method ?? '—'}</td>
                                <td className="lb-mono px-3 py-2 text-right text-xs font-medium text-foreground">{entry.amount}</td>
                                <td className="px-3 py-2 text-right">
                                  <Button variant="ghost" size="sm" onClick={() => void download(entry.id)}>
                                    Download {entry.kind.toLowerCase()} PDF
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </DataTable>
                        <DataTableFooter
                          page={eventsPage}
                          hasNext={(history.data.length ?? 0) >= 50}
                          onPrev={() => setEventsPage(value => Math.max(0, value - 1))}
                          onNext={() => setEventsPage(value => value + 1)}
                        />
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No payments or adjustments posted yet.</p>
                    )}
                  </div>

                  {/* Payment Collection */}
                  {!details.cancelled && has('payment.collect') && (
                    <form
                      onSubmit={event => void settle(event)}
                      className="space-y-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-foreground">Record payment</h4>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={tenders.length >= 20}
                          onClick={() => setTenders(previous => [...previous, newTender()])}
                        >
                          <PlusIcon size={13} />
                          Add tender
                        </Button>
                      </div>

                      {tenders.map((tender, index) => (
                        <div
                          key={tender.tenderId}
                          className="grid gap-2.5 rounded-[8px] border border-border bg-card p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
                        >
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Method {index + 1}
                            <Select
                              required
                              value={tender.method}
                              onChange={event => {
                                const method = event.target.value;
                                setTenders(previous =>
                                  previous.map(item => (item.tenderId === tender.tenderId ? { ...item, method } : item)),
                                );
                              }}
                            >
                              <option value="">Choose method</option>
                              {methods.data?.map(method => (
                                <option key={method}>{method}</option>
                              ))}
                            </Select>
                          </label>
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Amount {index + 1}
                            <Input
                              required
                              inputMode="decimal"
                              className="lb-mono"
                              value={tender.amount}
                              onChange={event => {
                                const amount = event.target.value;
                                setTenders(previous =>
                                  previous.map(item => (item.tenderId === tender.tenderId ? { ...item, amount } : item)),
                                );
                              }}
                            />
                          </label>
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Reference {index + 1}
                            <Input
                              value={tender.reference}
                              placeholder="Optional"
                              onChange={event => {
                                const reference = event.target.value;
                                setTenders(previous =>
                                  previous.map(item => (item.tenderId === tender.tenderId ? { ...item, reference } : item)),
                                );
                              }}
                            />
                          </label>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => setTenders(previous => previous.filter(item => item.tenderId !== tender.tenderId))}
                          >
                            Remove tender {index + 1}
                          </Button>
                        </div>
                      ))}

                      {tenders.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                          <div className="flex flex-wrap gap-4 text-muted-foreground">
                            <span>
                              Entered total:{' '}
                              <strong className="lb-mono text-foreground">
                                {tenderTotal === null ? 'Check amount' : `${details.document.currency} ${tenderTotal}`}
                              </strong>
                            </span>
                            {remainingAfterTenders !== null && (
                              <span>
                                Remaining balance:{' '}
                                <strong className="lb-mono text-foreground">
                                  {details.document.currency} {remainingAfterTenders}
                                </strong>
                              </span>
                            )}
                          </div>
                          <Button type="submit" variant="primary" size="md" loading={pending} disabled={!tenders.length}>
                            Record payment
                          </Button>
                        </div>
                      )}
                    </form>
                  )}

                  {/* Financial Corrections */}
                  {!details.cancelled && correctionModes.some(item => has(item.code)) && (
                    <section className="space-y-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-foreground">Financial corrections</h4>
                        <Button variant="secondary" size="sm" onClick={() => setFresh(value => !value)}>
                          Re-verify MFA
                        </Button>
                      </div>
                      {fresh && (
                        <AccessReauthPrompt
                          revision={revision}
                          onVerified={session => {
                            onSessionUpdate(session);
                            setFresh(false);
                          }}
                        />
                      )}
                      <form onSubmit={requestCorrection} className="grid gap-3 sm:grid-cols-2">
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                          Correction type
                          <Select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
                            {correctionModes
                              .filter(item => has(item.code))
                              .map(item => (
                                <option value={item.value} key={item.value}>
                                  {item.label}
                                </option>
                              ))}
                          </Select>
                        </label>
                        {mode === 'refund' && (
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Original payment
                            <Select required name="payment" value={refundPayment} onChange={event => setRefundPayment(event.target.value)}>
                              <option value="">Choose payment</option>
                              {history.data
                                ?.filter(entry => entry.kind === 'RECEIPT')
                                .map(entry => (
                                  <option value={entry.id} key={entry.id}>
                                    {entry.method} {entry.amount}
                                  </option>
                                ))}
                            </Select>
                          </label>
                        )}
                        {mode === 'adjustments' && (
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Invoice line
                            <Input required name="line" type="number" min="1" max="50" />
                          </label>
                        )}
                        {mode !== 'cancel' && (
                          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                            Correction amount
                            <Input required name="amount" inputMode="decimal" className="lb-mono" />
                          </label>
                        )}
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                          Reason
                          <Input required name="reason" maxLength={500} />
                        </label>
                        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                          Approval reference
                          <Input required name="approval" className="lb-mono" />
                        </label>
                        <div className="sm:col-span-2">
                          <Button type="submit" variant="danger" size="md">
                            Record correction
                          </Button>
                        </div>
                      </form>
                    </section>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: RECONCILIATION / DAILY COLLECTIONS */}
        {tab === 'reconciliation' && has('collections.read') && (
          <section className="space-y-4 rounded-[12px] border border-border bg-card p-5">
            <div>
              <h3 className="text-base font-semibold text-foreground">Daily collections</h3>
              <p className="text-xs text-muted-foreground">
                Reconcile billed, collected, refunded, net, and outstanding balances by business date and tender method.
              </p>
            </div>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              onSubmit={event => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const params = new URLSearchParams();
                for (const [key, value] of data) if (value) params.set(key, String(value));
                setReport(params.toString());
              }}
            >
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Business date from
                <Input required name="from" type="date" />
              </label>
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Business date through
                <Input required name="through" type="date" />
              </label>
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Employee ID
                <Input name="employee" />
              </label>
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Tender method
                <Input name="method" />
              </label>
              <div className="flex items-end gap-2">
                <label className="grid w-20 gap-1 text-xs font-medium text-muted-foreground">
                  Currency
                  <Input name="currency" maxLength={3} />
                </label>
                <Button type="submit" variant="primary" size="md">
                  Run collections report
                </Button>
              </div>
            </form>

            {collections.isFetching && <LoadingState label="Loading collections…" />}
            {collections.isError && <Alert tone="danger" role="alert">Unable to load collections.</Alert>}
            {collections.data?.map(row => (
              <div key={row.currency} className="space-y-3 rounded-[10px] border border-border bg-[var(--lb-surface-subtle)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{row.currency} Summary</h4>
                  <Badge tone="neutral">{row.cancellations} cancellations</Badge>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    ['Billed', row.originalBilled],
                    ['Discounts', row.discounts],
                    ['Adjustments', row.adjustments],
                    ['Collected', row.collected],
                    ['Refunded', row.refunded],
                    ['Net', row.net],
                    ['Opening', row.opening],
                    ['Outstanding', row.outstanding],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="rounded-[8px] border border-border bg-card p-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">{lbl}</p>
                      <p className="lb-mono mt-0.5 text-sm font-semibold text-foreground">{val}</p>
                    </div>
                  ))}
                </div>
                {row.balanceScope === 'BRANCH_UNFILTERED' && (
                  <p className="text-xs text-muted-foreground">Opening and outstanding cover the entire branch.</p>
                )}
                <ul className="flex flex-wrap gap-2">
                  {Object.entries(row.netByMethod).map(([method, value]) => (
                    <li key={method} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs">
                      <span className="font-medium text-foreground">{method}</span>
                      <span className="lb-mono text-muted-foreground">{value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}
      </fieldset>

      <ConfirmDialog
        open={Boolean(pendingCorrection)}
        title={pendingCorrection?.modeLabel ?? 'Confirm financial correction'}
        description={pendingCorrection?.summary}
        confirmLabel={pendingCorrection?.modeLabel ?? 'Confirm'}
        tone="danger"
        busy={pending}
        onCancel={() => setPendingCorrection(undefined)}
        onConfirm={() => void confirmCorrection()}
      />
    </section>
  );
}
