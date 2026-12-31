'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';
import { option } from '../reception/reception-selection';
import { subtractDecimals, sumDecimals } from '@/lib/decimal';
import { formatMoney } from '@/lib/money';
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
const documentSchema = z.object({
  id: uuid,
  number: z.string(),
  currency: z.string(),
  amount: money,
  businessDate: z.string().optional(),
  snapshot: z.object({ order: uuid.nullish() }).nullish(),
});
const linkedOrderSchema = z.object({ order: z.object({ id: uuid, patient: uuid }), invoice: uuid.nullish() });
const patientIdentitySchema = z.object({ id: uuid, fullName: z.string(), patientNo: z.string() });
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
const draftSchema = z.object({
  estimateId: uuid,
  revision: z.number().int(),
  state: z.string(),
  note: z.string().nullish(),
  recordedAt: z.string(),
  items: z.array(z.object({ name: z.string(), compositionName: z.string().nullish() })),
});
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
type EstimateDraft = z.infer<typeof draftSchema>;
type Tender = { tenderId: string; method: string; amount: string; reference: string };
type BillingTab = 'invoices' | 'estimates' | 'issue' | 'reconciliation';
type PendingCorrection = {
  path: string;
  body: Record<string, unknown>;
  modeLabel: string;
  summary: string;
};

const newTender = (): Tender => ({ tenderId: crypto.randomUUID(), method: '', amount: '', reference: '' });
const estimateServices = (draft: EstimateDraft) =>
  [...new Set(draft.items.map(item => item.compositionName ?? item.name))];
const estimateTitle = (draft: EstimateDraft) => draft.note?.trim() || estimateServices(draft)[0] || 'Walk-in enquiry';
const estimateDate = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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
  const [invoiceFilter, setInvoiceFilter] = useState('');
  const [page, setPage] = useState(0);
  const [eventsPage, setEventsPage] = useState(0);
  const [estimate, setEstimate] = useState(initialEstimate ?? '');
  const [estimatePage, setEstimatePage] = useState(0);
  const [estimateFilter, setEstimateFilter] = useState('');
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
  const canShowPatient = tab === 'invoices' && has('invoice.read') && has('order.read') && has('patient.read');
  const invoiceDocuments = list.data ?? [];
  const identityDocuments = new Map(invoiceDocuments.map(document => [document.id, document]));
  if (detail.data) identityDocuments.set(detail.data.document.id, detail.data.document);
  const orderIds = [...new Set([...identityDocuments.values()].flatMap(document =>
    document.snapshot?.order ? [document.snapshot.order] : [],
  ))];
  const linkedOrders = useQueries({
    queries: canShowPatient ? orderIds.map(orderId => ({
      queryKey: ['billing-linked-order', revision, orderId],
      gcTime: 0,
      staleTime: 30_000,
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        linkedOrderSchema.parse(await getJson('reception/synthetic/orders/' + orderId, revision, signal)),
    })) : [],
  });
  const ordersById = new Map(linkedOrders.flatMap(query => query.data ? [[query.data.order.id, query.data] as const] : []));
  const patientIds = [...new Set([...ordersById.values()].flatMap(record =>
    record.invoice && identityDocuments.get(record.invoice)?.snapshot?.order === record.order.id ? [record.order.patient] : [],
  ))];
  const patientIdentities = useQueries({
    queries: patientIds.map(patientId => ({
      queryKey: ['billing-patient-identity', revision, patientId],
      gcTime: 0,
      staleTime: 30_000,
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        patientIdentitySchema.parse(await getJson('patients/' + patientId + '?receptionSelection=true', revision, signal)),
    })),
  });
  const patientsById = new Map(patientIdentities.flatMap(query => query.data ? [[query.data.id, query.data] as const] : []));
  function patientFor(document: z.infer<typeof documentSchema>) {
    const orderId = document.snapshot?.order;
    const linked = orderId ? ordersById.get(orderId) : undefined;
    return linked?.invoice === document.id ? patientsById.get(linked.order.patient) : undefined;
  }
  const loadingIdentities = linkedOrders.some(query => query.isPending) || patientIdentities.some(query => query.isPending);
  const invoiceTerm = invoiceFilter.trim().toLocaleLowerCase();
  const filteredInvoices = invoiceTerm ? invoiceDocuments.filter(item => {
    const patient = patientFor(item);
    return [patient?.fullName, patient?.patientNo, item.number].some(value => value?.toLocaleLowerCase().includes(invoiceTerm));
  }) : invoiceDocuments;
  const history = useQuery({
    queryKey: [...base, 'events', invoice, eventsPage],
    enabled: !!invoice && has('invoice.read'),
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(eventSchema).parse(await getJson(root + 'invoices/' + invoice + '/events?page=' + eventsPage, revision, signal)),
  });
  const drafts = useQuery({
    queryKey: [...base, 'drafts', estimatePage],
    enabled: tab === 'estimates' && has('estimate.read'),
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(draftSchema).parse(await getJson('reception/estimates?page=' + estimatePage, revision, signal)),
  });
  const selectedDraft = useQuery({
    queryKey: [...base, 'estimate-draft', estimate],
    enabled: tab === 'estimates' && has('estimate.read') && !!estimate,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      z.array(draftSchema).parse(await getJson('reception/estimates?id=' + estimate, revision, signal))
        .find(draft => draft.estimateId === estimate) ?? null,
  });
  const estimateDocument = useQuery({
    queryKey: [...base, 'estimate-document', estimate],
    enabled: tab === 'estimates' && has('estimate.read') && !!estimate,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return issuedSchema.parse(await getJson(root + 'estimates/' + estimate, revision, signal));
      } catch (failure) {
        if (failure instanceof CommercialApiError && failure.status === 404) return null;
        throw failure;
      }
    },
  });
  const draft = selectedDraft.data === undefined
    ? drafts.data?.find(item => item.estimateId === estimate) : selectedDraft.data;
  const issuedEstimate = estimateDocument.data;
  const term = estimateFilter.trim().toLocaleLowerCase();
  const visibleEstimates = (drafts.data ?? []).filter(item =>
    [item.note, ...estimateServices(item), ...(item.estimateId === estimate ? [issuedEstimate?.document.number] : [])]
      .some(value => value?.toLocaleLowerCase().includes(term)) || !term,
  );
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

  async function download(id: string, isEstimate = false, filename = 'financial-document.pdf') {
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
      link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? filename;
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
        cache.setQueryData([...base, 'estimate-document', review.target], issued);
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
  const selectedPatient = details ? patientFor(details.document) : undefined;
  const quotationReview = review && (
    <section aria-label="Quotation review" className="space-y-3 rounded-lg border border-mint-border bg-mint-soft p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Quotation review</h4>
        <p className="lb-mono text-sm font-semibold">Total {review.quotation.currency} {review.quotation.total}</p>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {review.quotation.lines.map(line => (
          <li key={line.configuration} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span>{line.label}</span>
            <span className="lb-mono whitespace-nowrap">{formatMoney(line.total, review.quotation.currency)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => setReview(undefined)}>Dismiss</Button>
        <Button variant="mint" size="sm" loading={pending} onClick={() => void issue()}>
          Confirm {review.estimate ? 'estimate' : 'invoice'} issuance
        </Button>
      </div>
    </section>
  );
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
        {tab === 'issue' && review && !review.estimate && quotationReview}

        {/* TAB 1: ESTIMATES */}
        {tab === 'estimates' && has('estimate.read') && (
          <div className="grid gap-4 xl:grid-cols-[minmax(330px,0.95fr)_minmax(440px,1.4fr)] xl:items-start">
            <section aria-label="Saved estimates" className="space-y-3 rounded-xl border border-border bg-card p-4">
              <h3 className="text-base font-semibold">Saved estimates</h3>
              <label className="block">
                <span className="text-xs text-muted-foreground">Filter this page</span>
                <Input type="search" value={estimateFilter} onChange={event => setEstimateFilter(event.target.value)}
                  placeholder="Enquiry note or service" />
              </label>
              {drafts.isPending ? <LoadingState label="Loading estimates…" /> : drafts.isError ?
                <Alert tone="danger" role="alert">Unable to load saved estimates.</Alert> :
                !drafts.data?.length && estimatePage === 0 ?
                  <EmptyState title="No saved estimates" description="Start a price enquiry in Reception to create an estimate." /> :
                  <div className="overflow-hidden rounded-lg border border-border">
                    <ul className="divide-y divide-border">
                      {visibleEstimates.map(item => {
                        const active = item.estimateId === estimate;
                        const services = estimateServices(item);
                        return <li key={item.estimateId}>
                          <button type="button" data-lb-control="true" aria-current={active || undefined}
                            className={'block w-full cursor-pointer space-y-1 px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring '+
                              (active ? 'bg-mint-soft' : 'hover:bg-[var(--lb-hover-bg)]')}
                            onClick={() => { setEstimate(item.estimateId); setReview(undefined); setError(''); setNotice(''); }}>
                            <span className="flex items-start justify-between gap-2">
                              <span className="line-clamp-2 break-words text-sm font-semibold">{estimateTitle(item)}</span>
                              {item.state === 'CANCELLED' && <Badge tone="danger">Cancelled</Badge>}
                              {active && issuedEstimate && issuedEstimate.state !== 'CANCELLED' &&
                                <Badge tone="mint">{issuedEstimate.document.number}</Badge>}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">{services.join(' · ')}</span>
                            <span className="block text-xs text-muted-foreground">{estimateDate(item.recordedAt)}</span>
                          </button>
                        </li>;
                      })}
                      {!visibleEstimates.length && <li className="p-3 text-sm text-muted-foreground">No matches on this page.</li>}
                    </ul>
                    <DataTableFooter page={estimatePage} hasNext={drafts.data?.length === 25}
                      onPrev={() => setEstimatePage(value => value - 1)} onNext={() => setEstimatePage(value => value + 1)} />
                  </div>}
            </section>
            {!estimate ? <EmptyState title="Select an estimate"
              description="Choose an enquiry to see its services, review prices or download the issued PDF." /> :
              selectedDraft.isError || estimateDocument.isError ? <Alert tone="danger" role="alert">
                Unable to open this estimate. Check your access or choose another enquiry.
              </Alert> : !draft && selectedDraft.isPending ? <LoadingState label="Opening estimate…" /> :
              !draft && !issuedEstimate ? <EmptyState title="Estimate unavailable" /> :
              <section aria-label="Estimate details" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="break-words text-lg font-semibold">{draft ? estimateTitle(draft) : issuedEstimate?.document.number}</h3>
                    <p className="text-xs text-muted-foreground">{issuedEstimate ? issuedEstimate.document.number :
                      draft ? 'Saved '+estimateDate(draft.recordedAt) : ''}</p>
                  </div>
                  {!estimateDocument.isPending && <Badge tone={issuedEstimate?.state === 'ISSUED' ? 'mint' :
                    draft?.state === 'CANCELLED' || issuedEstimate?.state === 'CANCELLED' ? 'danger' : 'neutral'}>
                    {issuedEstimate ? ({ ISSUED: 'Issued', CANCELLED: 'Cancelled', EXPIRED: 'Expired', CONVERTED: 'Booked' } as Record<string,string>)[issuedEstimate.state] ?? issuedEstimate.state :
                      draft?.state === 'CANCELLED' ? 'Cancelled' : 'Draft'}
                  </Badge>}
                </header>
                {draft && estimateServices(draft).length > 0 && <section aria-label="Requested services">
                  <h4 className="mb-1 text-xs font-semibold text-muted-foreground">Requested services</h4>
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {estimateServices(draft).map(service => <li key={service} className="px-3 py-2 text-sm">{service}</li>)}
                  </ul>
                </section>}
                {estimateDocument.isPending ? <p role="status" className="text-sm text-muted-foreground">Checking estimate status…</p> :
                  issuedEstimate ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--lb-surface-subtle)] p-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Estimate total</p>
                      <p className="lb-mono font-semibold">{formatMoney(issuedEstimate.document.amount, issuedEstimate.document.currency)}</p>
                      <p className="mt-1 text-xs text-muted-foreground">Valid through {estimateDate(issuedEstimate.expiresAt)}</p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => void download(
                      issuedEstimate.document.id, true, issuedEstimate.document.number+'.pdf',
                    )}><FileTextIcon size={14} />Download estimate PDF</Button>
                  </div> : draft?.state === 'DRAFT' && has('estimate.create') && !(review?.estimate && review.target === estimate) &&
                    <Button variant="mint" onClick={() => void reviewQuote(true)}>Review estimate quote</Button>}
                {review?.estimate && review.target === estimate && !issuedEstimate && quotationReview}
              </section>}
          </div>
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
          <div className="grid gap-4 xl:grid-cols-[minmax(330px,0.95fr)_minmax(440px,1.4fr)] xl:items-start">
            {/* Left: Invoice List */}
            <section className="space-y-3 rounded-[12px] border border-border bg-card p-4">
              <h3 className="text-base font-semibold text-foreground">{number ? 'Invoice search' : 'Recent invoices'}</h3>
              <label className="block">
                <span className="text-xs text-muted-foreground">Filter this page</span>
                <Input type="search" value={invoiceFilter}
                  onChange={event => setInvoiceFilter(event.target.value)}
                  placeholder={canShowPatient ? 'Patient name, patient number or invoice' : 'Invoice number'} />
              </label>
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Find an exact invoice number</summary>
                <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => {
                  event.preventDefault();
                  setPage(0);
                  setInvoiceFilter('');
                  setNumber(String(new FormData(event.currentTarget).get('number')).trim());
                }}>
                  <Input name="number" aria-label="Invoice number" maxLength={100} placeholder="Invoice number" className="min-w-36 flex-1" />
                  <Button type="submit" variant="secondary" size="sm">
                    <SearchIcon size={14} />
                    Search invoices
                  </Button>
                </form>
              </details>
              {number && <Button size="sm" variant="ghost" onClick={() => { setNumber(''); setPage(0); }}>
                Show recent invoices
              </Button>}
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
                        <th scope="col" className="px-3 py-2">{canShowPatient ? 'Patient and invoice' : 'Invoice'}</th>
                        <th scope="col" className="px-3 py-2 text-right">Invoice total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredInvoices.map(item => {
                        const active = item.id === invoice;
                        const patient = patientFor(item);
                        return (
                          <tr key={item.id} className={active ? 'bg-mint-soft/50 dark:bg-mint-soft' : 'hover:bg-[var(--lb-hover-bg)]'}>
                            <td className="px-3 py-2">
                              <button type="button" data-lb-control="true"
                                aria-label={'Open '+item.number+(patient ? ' for '+patient.fullName : '')}
                                aria-current={active || undefined}
                                className="block w-full cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                onClick={() => {
                                  if (active) return;
                                  setInvoice(item.id);
                                  setEventsPage(0);
                                  setTenders([]);
                                  setRefundPayment('');
                                }}
                              >
                                <span className="block break-words font-semibold text-foreground">{patient?.fullName ?? item.number}</span>
                                {patient && <span className="block text-xs text-muted-foreground">{patient.patientNo}</span>}
                                <span className="lb-mono block text-xs text-muted-foreground">
                                  {[patient ? item.number : undefined, item.businessDate].filter(Boolean).join(' · ')}
                                </span>
                              </button>
                            </td>
                            <td className="lb-mono whitespace-nowrap px-3 py-2 text-right text-xs text-muted-foreground">
                              {formatMoney(item.amount, item.currency)}
                            </td>
                          </tr>
                        );
                      })}
                      {!filteredInvoices.length && <tr><td colSpan={2} className="px-3 py-4 text-sm text-muted-foreground">
                        {loadingIdentities ? 'Loading patient names…' : 'No matches on this page.'}
                      </td></tr>}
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
                  description="Open a patient’s invoice to check the balance, collect payment or download a receipt."
                />
              )}
              {invoice && detail.isPending && <LoadingState label="Opening invoice…" />}
              {invoice && detail.isError && <Alert tone="danger" role="alert">
                This invoice could not be opened. Check your branch access and try again.
              </Alert>}
              {details && (
                <div className="space-y-5 rounded-[12px] border border-border bg-card p-5">
                  {/* Invoice header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-foreground">
                          {selectedPatient?.fullName ?? 'Invoice '+details.document.number}
                        </h3>
                        <Badge tone={details.cancelled ? 'danger' : details.balance.state === 'PAID' ? 'mint' : 'warning'}>
                          {details.cancelled ? 'Cancelled' : details.balance.state}
                        </Badge>
                      </div>
                      {selectedPatient && <p className="text-sm text-muted-foreground">
                        {selectedPatient.patientNo} · <span className="lb-mono">{details.document.number}</span>
                      </p>}
                      {details.document.businessDate && <p className="text-xs text-muted-foreground">
                        Issued {details.document.businessDate}
                      </p>}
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
