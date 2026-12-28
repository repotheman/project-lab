'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AccessReauthPrompt } from '../organization/access-reauth';
import { CommercialApiError, getJson, mutateJson } from '../price-draft-preview/api';

const reviewSchema = z.object({
  version: z.number(), currency: z.string(), amount: z.string(), outstandingAfter: z.string(),
});
const balanceSchema = z.object({ document: z.object({ currency: z.string() }), balance: z.object({ due: z.string() }) });
const eventSchema = z.array(z.object({
  id: z.uuid(), kind: z.string(), amount: z.string(), reason: z.string().nullish(), line: z.number().nullish(),
}));

function cancellationError(error: unknown) {
  if (!(error instanceof CommercialApiError)) return 'The request could not be confirmed. Retry the same submission.';
  switch (error.code) {
    case 'BOOKING_SPECIMEN_DEPENDENCIES': return 'Specimen work has started. Review the specimen history before requesting any correction.';
    case 'BOOKING_FINANCIAL_DEPENDENCIES': return 'The invoice has financial activity. Review the invoice history before requesting any correction.';
    case 'BOOKING_CANCELLATION_ALREADY_RECORDED': return 'A cancellation already exists. Reopen the order to review its history.';
    case 'FINANCE_INVOICE_CHANGED': return 'The invoice changed. Review current eligibility and request new approval evidence.';
    case 'FRESH_MFA_REQUIRED': return 'Verify MFA and retry the cancellation.';
    case 'FINANCE_APPROVAL_REQUIRED': return 'Supply current independent approval evidence for this invoice, operation and amount.';
    case 'BOOKING_APPROVAL_AUTHORITY_REVOKED': return 'The approver has lost approval authority. Ask an authorized employee for a new approval.';
    case 'BOOKING_APPROVAL_WRONG_SUBMITTER': return 'This approval belongs to another employee or another cancellation scope.';
    default: return `Cancellation could not proceed (HTTP ${error.status}). Review current eligibility and approval evidence.`;
  }
}

type Props = {
  revision: string;
  order: string;
  invoice: string;
  items: { id: string; name: string; group?: string | null }[];
  recorded: boolean;
  permissions: string[];
  onSessionUpdate: ComponentProps<typeof AccessReauthPrompt>['onVerified'];
};

export function SyntheticOrderCancellation({revision, order, invoice, items, recorded, permissions,
  onSessionUpdate}: Props) {
  const cache = useQueryClient();
  const [target, setTarget] = useState<string>();
  const [approval, setApproval] = useState('');
  const [approvalLookup, setApprovalLookup] = useState(false);
  const [reason, setReason] = useState('');
  const [verify, setVerify] = useState(false);
  const [submitter, setSubmitter] = useState('');
  const retry = useRef<{ signature: string; key: string }>(undefined);
  const approvalRetry = useRef<{ signature: string; key: string }>(undefined);
  const path = `reception/synthetic/orders/${order}/cancel`;
  const finance = `billing/synthetic/invoices/${invoice}`;
  const review = useQuery({
    queryKey: ['synthetic-cancellation-review', revision, order, target],
    enabled: target !== undefined && !recorded, retry: false,
    queryFn: async ({signal}) => reviewSchema.parse(await getJson(
      target ? `${path}?item=${encodeURIComponent(target)}` : path, revision, signal)),
  });
  const history = useQuery({
    queryKey: ['synthetic-finance', revision, 'booking-cancellation', invoice],
    enabled: recorded, retry: false,
    queryFn: async ({signal}) => {
      const [balance, events] = await Promise.all([getJson(finance, revision, signal),
        getJson(`${finance}/events?page=0`, revision, signal)]);
      return { balance: balanceSchema.parse(balance), events: eventSchema.parse(events) };
    },
  });
  const cancellation = useMutation({
    mutationFn: async (version: number) => {
      const body = { item: target || null, expectedInvoiceVersion: version, approval: approval.trim(), reason: reason.trim() };
      const signature = JSON.stringify(body);
      if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
      return mutateJson('POST', path, revision, body, retry.current.key);
    },
    onSuccess: async () => {
      setTarget(undefined);
      setApproval('');
      setReason('');
      setSubmitter('');
      setVerify(false);
      await Promise.all(['synthetic-order', 'synthetic-orders', 'synthetic-readiness', 'synthetic-finance',
        'synthetic-specimens', 'synthetic-cancellation-review'].map(
        key => cache.invalidateQueries({queryKey: [key, revision]})));
    },
  });
  const issuance = useMutation({
    mutationFn: async (terms: z.infer<typeof reviewSchema>) => {
      const body = { item: target || null, expectedInvoiceVersion: terms.version, reviewedAmount: terms.amount,
        submitterLogin: submitter.trim() };
      const signature = JSON.stringify(body);
      if (approvalRetry.current?.signature !== signature)
        approvalRetry.current = { signature, key: crypto.randomUUID() };
      return z.object({approval:z.uuid()}).parse(
        await mutateJson('POST', path+'/approval', revision, body, approvalRetry.current.key));
    },
    onSuccess: () => setSubmitter(''),
  });
  const lookup = useMutation({
    mutationFn: async () => z.object({approval:z.uuid().nullable()}).parse(await getJson(
      path+'/approval'+(target ? '?item='+encodeURIComponent(target) : ''),revision)),
    onSuccess: result => {
      setApproval(result.approval ?? '');
      setApprovalLookup(true);
    },
  });
  const canCancel = permissions.includes('order.cancel') && permissions.includes('invoice.cancel');
  const canCorrect = permissions.includes('order.cancel') && permissions.includes('invoice.correct');
  const canApprove = permissions.includes('invoice.cancel.approve');
  const canExecute = target ? canCorrect : canCancel;
  const dirty = Boolean(reason || approval || submitter);
  const pending = cancellation.isPending || issuance.isPending || lookup.isPending;
  useEffect(() => {
    const guard = (event: Event) => {
      if (pending || (dirty && !window.confirm('Discard the current cancellation reason and approval reference?')))
        event.preventDefault();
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

  if (recorded) return <section aria-label="Cancellation history">
    <h4>Cancellation history</h4>
    <p>This order already has a cancellation. Further cancellation requires review of the existing correction.</p>
    {history.isError && <p role="alert">Cancellation postings are unavailable. Open Billing to retry.</p>}
    {history.data && <>
      <p>Outstanding balance {history.data.balance.document.currency} {history.data.balance.balance.due}</p>
      <ul>{history.data.events.filter(event => event.kind === 'CANCELLATION' || event.kind === 'ADJUSTMENT')
        .map(event => <li key={event.id}>{event.kind} {event.amount}{event.line && ` · Line ${event.line}`}
          {event.reason && ` · ${event.reason}`}</li>)}</ul>
    </>}
  </section>;

  if (!canCancel && !canCorrect && !canApprove) return null;
  return <section aria-label="Synthetic cancellation">
    <h4>Synthetic cancellation</h4>
    <label>Cancellation scope <select value={target ?? 'none'} disabled={pending}
      onChange={event => {
        if (dirty && !window.confirm('Discard the current cancellation and approval inputs?')) return;
        setTarget(event.target.value === 'none' ? undefined : event.target.value);
        setApproval('');
        setReason('');
        setSubmitter('');
        cancellation.reset();
        issuance.reset();
        lookup.reset();
        setApprovalLookup(false);
        approvalRetry.current=undefined;
      }}>
      <option value="none">Select scope</option>
      {(canCancel || canApprove) && <option value="">Entire order</option>}
      {(canCorrect || canApprove) && items.filter(item => !item.group).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {canCorrect && items.some(item => item.group) && <p>Package and profile components require an approved allocation
      policy before individual cancellation. Review whole-order eligibility if you need to cancel all services.</p>}
    {review.isFetching && <p role="status">Checking cancellation eligibility…</p>}
    {review.isError && <p role="alert">{cancellationError(review.error)}</p>}
    {review.data && !review.isError && <div>
      <p>Affected services</p>
      <ul>{items.filter(item => !target || item.id === target).map(item => <li key={item.id}>{item.name}</li>)}</ul>
      <p>Invoice correction {review.data.currency} {review.data.amount}</p>
      <p>Outstanding after correction {review.data.currency} {review.data.outstandingAfter}</p>
      <button type="button" disabled={pending} onClick={() => void review.refetch()}>Refresh eligibility</button>
      <button type="button" disabled={pending} onClick={() => setVerify(true)}>Verify MFA</button>
    </div>}
    {canExecute && review.data && !review.isError && <form onSubmit={event => {
      event.preventDefault();
      if (review.data && !cancellation.isPending && z.uuid().safeParse(approval.trim()).success && reason.trim()
        && window.confirm('Record this cancellation and its financial correction?')) cancellation.mutate(review.data.version);
    }}>
      <p>Obtain independent approval for this invoice version and correction.</p>
      <button type="button" disabled={pending} onClick={()=>lookup.mutate()}>Find my approval</button>
      {lookup.isError && <p role="alert">{cancellationError(lookup.error)}</p>}
      {approvalLookup && !approval && !lookup.isError && <p role="status">No current approval found. Ask the approver to review this cancellation again.</p>}
      <label>Independent approval reference <input required value={approval} maxLength={36}
        disabled={cancellation.isPending} onChange={event => setApproval(event.target.value)} /></label>
      <label>Cancellation reason <textarea required maxLength={500} value={reason} disabled={cancellation.isPending}
        onChange={event => setReason(event.target.value)} /></label>
      <button disabled={pending || review.isFetching || !reason.trim()
        || !z.uuid().safeParse(approval.trim()).success}>Record cancellation</button>
    </form>}
    {canApprove && target !== undefined && <details>
      <summary>Issue approval for another employee</summary>
      {review.data && !review.isError && <form onSubmit={event => {
        event.preventDefault();
        if (review.data && !pending && submitter.trim()
          && window.confirm('Issue independent approval for this correction and employee?')) issuance.mutate(review.data);
      }}>
        <label>Submitting employee login <input required maxLength={120} value={submitter}
          disabled={pending} onChange={event => setSubmitter(event.target.value)}/></label>
        <button disabled={pending || review.isFetching || !submitter.trim()}>Issue cancellation approval</button>
      </form>}
      {issuance.isError && <p role="alert">{issuance.error instanceof CommercialApiError &&
        issuance.error.status===403 && issuance.error.code!=='FRESH_MFA_REQUIRED'
        ? 'Approval requires an eligible, independently verified employee in this branch.'
        : cancellationError(issuance.error)}</p>}
      {issuance.data && <p role="status">Approval reference <code>{issuance.data.approval}</code>.
        Give it to the named employee for this correction. Use within five minutes.</p>}
    </details>}
    {cancellation.isError && <p role="alert">{cancellationError(cancellation.error)}</p>}
    {verify && <AccessReauthPrompt revision={revision} onVerified={session => {
      onSessionUpdate(session);
      setVerify(false);
    }} />}
  </section>;
}
