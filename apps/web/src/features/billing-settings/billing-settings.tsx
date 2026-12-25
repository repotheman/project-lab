'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import { AccessReauthPrompt } from '@/features/organization/access-reauth';
import type { Session } from '@/lib/api/session';
import {
  compareBillingSettings,
  fetchBillingSettings,
  restoreBillingSettingsInheritance,
  saveBillingSettingsBranch,
  saveBillingSettingsOrg,
  simulateBillingSettings,
  type BillingSettingsPayload,
  type BillingSimulationResult,
} from './api';

const INPUT_CLASS = 'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground';
const BTN_CLASS = 'cursor-pointer rounded border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';
const BTN_PRIMARY = 'cursor-pointer rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-50';

const emptySettings = (): BillingSettingsPayload => ({
  currencyCode: 'INR',
  currencyDisplayLabel: null,
  paymentMethods: [],
  paymentWorkflow: { allowSplitPaymentDraft: false, requireReferenceForNonCash: true, allowPartialPaymentDraft: false },
  taxCategories: [],
  billingWorkflow: { estimateNote: null, receiptPrefixLabel: null, allowDraftDiscountReference: false },
  linkedRateCategoryIds: [],
  linkedDiscountDefinitionIds: [],
});

type EstimateMetadata = NonNullable<BillingSettingsPayload['billingWorkflow']['estimateMetadata']>;
const estimateTextFields = [
  ['label','Estimate label',80],
  ['prefix','Estimate prefix proposal',24],
  ['numberingNote','Estimate numbering note',160],
  ['terms','Proposed terms and conditions',1000],
  ['footer','Proposed estimate footer',500],
  ['printNote','Estimate print configuration note',500],
] as const;

export function BillingSettings({
  branchId,
  branchName,
  revision,
  canManageOrg,
  canManageBranch,
  onSessionUpdate,
  onAccessLoss,
}: {
  branchId: string;
  branchName: string;
  revision: string;
  canManageOrg: boolean;
  canManageBranch: boolean;
  onSessionUpdate?: (next: Session) => void;
  onAccessLoss?: () => void;
}) {
  const client = useQueryClient();
  const queryKey = ['billing-settings', revision, branchId];
  const [draft, setDraft] = useState<BillingSettingsPayload>(emptySettings);
  const estimateMetadata = draft.billingWorkflow.estimateMetadata;
  function updateEstimate(patch:Partial<EstimateMetadata>) {
    setDraft(previous=>({...previous,billingWorkflow:{...previous.billingWorkflow,
      estimateMetadata:{optionalContact:false,...previous.billingWorkflow.estimateMetadata,...patch},
    }}));
  }
  const [hydrated, setHydrated] = useState(false);
  const [branchOverrideAllowed, setBranchOverrideAllowed] = useState(false);
  const [reason, setReason] = useState('');
  const [newMethodCode, setNewMethodCode] = useState('');
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [newMethodRef, setNewMethodRef] = useState(false);
  const [newTaxCode, setNewTaxCode] = useState('');
  const [newTaxLabel, setNewTaxLabel] = useState('');
  const [newTaxDesc, setNewTaxDesc] = useState('');
  const [simMethod, setSimMethod] = useState('');
  const [simTax, setSimTax] = useState('');
  const [simAmount, setSimAmount] = useState('');
  const [simResult, setSimResult] = useState<BillingSimulationResult>();
  const [showReauth, setShowReauth] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [compareScope, setCompareScope] = useState<'org' | 'branch'>('org');
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const retry = useRef<{ fp: string; key: string } | null>(null);

  const ws = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchBillingSettings(revision, branchId, signal),
    gcTime: 0,
  });
  const cmp = useQuery({
    queryKey: [...queryKey, 'cmp', compareScope, compareFrom, compareTo],
    enabled: showCompare && compareFrom >= 1 && compareTo >= 1,
    queryFn: ({ signal }) => compareBillingSettings(
      revision, compareScope === 'branch' ? branchId : undefined, compareFrom, compareTo, signal),
    gcTime: 0,
  });

  useEffect(() => {
    if (!hydrated && ws.data) {
      if (ws.data.effective.settings) setDraft(ws.data.effective.settings);
      setBranchOverrideAllowed(ws.data.effective.overrideAllowed);
      setHydrated(true);
    }
  }, [hydrated, ws.data]);

  if (ws.error instanceof CommercialApiError && [401, 423].includes(ws.error.status)) {
    onAccessLoss?.();
  }

  function errMsg(err: unknown) {
    if (!(err instanceof CommercialApiError)) return 'Billing settings request failed.';
    if (err.code === 'FRESH_MFA_REQUIRED' || (err.status === 403 && !canManageOrg && !canManageBranch)) {
      setShowReauth(true);
      return 'Fresh authenticator verification (TOTP) is required before saving billing settings.';
    }
    if (err.code === 'BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED') return 'Organization settings currently lock branch overrides. Reload to review the latest policy.';
    if (err.code === 'BILLING_SETTINGS_PARENT_STALE') return 'The organization billing configuration changed while you were editing. Reload latest settings and review before saving.';
    if (err.code === 'BILLING_SETTINGS_PARENT_INVALID' || err.code === 'BILLING_SETTINGS_PARENT_NOT_FOUND') return 'Referenced organization billing settings revision is invalid or no longer available. Reload latest settings.';
    if (err.code === 'BILLING_SETTINGS_BRANCH_INACTIVE') return 'Branch overrides require an active branch.';
    if (err.code === 'BILLING_SETTINGS_STALE') return 'A newer billing settings revision exists. Reload and retry.';
    if (err.status === 403) {
      setShowReauth(true);
      return 'Access denied or fresh MFA required for billing settings write.';
    }
    if (err.status === 422) return 'Check currency code, payment methods, tax categories, decimal input, and change reason.';
    return 'Billing settings request failed.';
  }

  const saveOrg = useMutation({
    mutationFn: async () => {
      if (!reason.trim()) throw new CommercialApiError(422);
      const body = {
        expectedRevision: ws.data?.effective.organizationHead?.revision ?? 0,
        branchOverrideAllowed,
        settings: draft,
        reason: reason.trim(),
      };
      const fp = 'org:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return saveBillingSettingsOrg(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setReason('');
      setShowReauth(false);
      setNotice(`Saved organization billing settings revision #${saved.revision}.`);
      setError('');
      await client.invalidateQueries({ queryKey });
    },
    onError: e => { setError(errMsg(e)); },
  });

  const saveBranch = useMutation({
    mutationFn: async () => {
      const parentId = ws.data?.effective.organizationHead?.id;
      if (!parentId || !reason.trim()) throw new CommercialApiError(422);
      const body = {
        branchId,
        expectedRevision: ws.data?.effective.branchHead?.revision ?? 0,
        parentRevisionId: parentId,
        settings: draft,
        reason: reason.trim(),
      };
      const fp = 'br:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return saveBillingSettingsBranch(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setReason('');
      setShowReauth(false);
      setNotice(`Saved ${branchName} billing settings override revision #${saved.revision}.`);
      setError('');
      await client.invalidateQueries({ queryKey });
    },
    onError: e => { setError(errMsg(e)); },
  });

  const restore = useMutation({
    mutationFn: async () => {
      if (!reason.trim()) throw new CommercialApiError(422);
      const body = {
        branchId,
        expectedRevision: ws.data?.effective.branchHead?.revision ?? 0,
        reason: reason.trim(),
      };
      const fp = 'restore:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return restoreBillingSettingsInheritance(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setReason('');
      setShowReauth(false);
      setNotice(`Restored organization billing settings inheritance for ${branchName} (rev #${saved.revision}).`);
      setError('');
      await client.invalidateQueries({ queryKey });
      setHydrated(false);
    },
    onError: e => { setError(errMsg(e)); },
  });

  const simulate = useMutation({
    mutationFn: () => simulateBillingSettings(revision, branchId, {
      paymentMethodCode: simMethod || null,
      taxCategoryCode: simTax || null,
      sampleAmount: simAmount || null,
    }),
    onSuccess: res => { setSimResult(res); setError(''); },
    onError: e => { setError(errMsg(e)); },
  });

  const rateOptions = ws.data?.referenceOptions.filter(o => o.kind === 'RATE_CATEGORY') ?? [];
  const discountOptions = ws.data?.referenceOptions.filter(o => o.kind === 'DISCOUNT_DEFINITION') ?? [];
  const canWriteAny = canManageOrg || canManageBranch;
  const eff = ws.data?.effective;

  return (
    <section className="space-y-4">
      <div className="rounded-md border border-amber-700/40 bg-amber-50 p-3 text-xs text-[#92400E]">
        <strong>Generic draft metadata only — operational billing disabled.</strong> Tax basis, inclusive/exclusive tax, currency minor-unit rounding, discount stacking, price winner precedence, allocation, invoicing, payments, refunds, and credits remain gated pending Q08/Q09 qualified validation.
      </div>

      <div>
        <h2 className="text-xl font-semibold">Billing Settings (draft)</h2>
        {eff && (
          <p className="text-xs text-muted-foreground">
            Effective scope for {branchName}: <strong>{eff.source}</strong> · Branch overrides: <strong>{eff.overrideAllowed ? 'Permitted' : 'Locked'}</strong>
          </p>
        )}
      </div>

      {notice && <p role="status" className="rounded border border-success/40 bg-emerald-50 p-2 text-sm text-success">{notice}</p>}
      {(error || ws.error) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">
          <span>{error || errMsg(ws.error)}</span>
          <button type="button" className={BTN_CLASS} onClick={() => { setError(''); void ws.refetch(); }}>Reload latest</button>
        </div>
      )}
      {canWriteAny && (showReauth || onSessionUpdate) && showReauth && (
        <AccessReauthPrompt revision={revision} onVerified={next => {
          setShowReauth(false);
          setNotice('Fresh MFA verified. You may now save billing settings.');
          onSessionUpdate?.(next);
        }} />
      )}

      {ws.isPending && <p role="status">Loading billing settings…</p>}

      {ws.data && (
        <div className="space-y-4 rounded-md border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Configuration metadata</h3>
            {canWriteAny && !showReauth && (
              <button type="button" className={BTN_CLASS} onClick={() => setShowReauth(true)}>Verify MFA for writes</button>
            )}
          </div>

          <fieldset disabled={!canWriteAny || saveOrg.isPending || saveBranch.isPending || restore.isPending} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                Currency code metadata
                <input className={`${INPUT_CLASS} font-mono uppercase`} maxLength={16} value={draft.currencyCode}
                  onChange={e => setDraft({ ...draft, currencyCode: e.target.value.toUpperCase() })} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Currency display label (optional)
                <input className={INPUT_CLASS} maxLength={64} value={draft.currencyDisplayLabel ?? ''}
                  onChange={e => setDraft({ ...draft, currencyDisplayLabel: e.target.value || null })} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Receipt prefix label (optional)
                <input className={INPUT_CLASS} maxLength={24} value={draft.billingWorkflow.receiptPrefixLabel ?? ''}
                  onChange={e => setDraft({ ...draft, billingWorkflow: { ...draft.billingWorkflow, receiptPrefixLabel: e.target.value || null } })} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Estimate note (optional)
                <input className={INPUT_CLASS} maxLength={500} value={draft.billingWorkflow.estimateNote ?? ''}
                  onChange={e => setDraft({ ...draft, billingWorkflow: { ...draft.billingWorkflow, estimateNote: e.target.value || null } })} />
              </label>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.paymentWorkflow.allowSplitPaymentDraft}
                onChange={e => setDraft({ ...draft, paymentWorkflow: { ...draft.paymentWorkflow, allowSplitPaymentDraft: e.target.checked } })} /> Split payment workflow draft</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.paymentWorkflow.requireReferenceForNonCash}
                onChange={e => setDraft({ ...draft, paymentWorkflow: { ...draft.paymentWorkflow, requireReferenceForNonCash: e.target.checked } })} /> Require reference for non-cash</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.paymentWorkflow.allowPartialPaymentDraft}
                onChange={e => setDraft({ ...draft, paymentWorkflow: { ...draft.paymentWorkflow, allowPartialPaymentDraft: e.target.checked } })} /> Partial payment workflow draft</label>
              <fieldset className="grid gap-2">
                <legend>Draft estimate settings</legend>
                {estimateTextFields.map(([field,label,limit])=><label key={field}>{label}
                  <input className={INPUT_CLASS} value={estimateMetadata?.[field] ?? ''} maxLength={limit}
                    onChange={event=>updateEstimate({[field]:event.target.value || null})}/>
                </label>)}
                <label>Proposed estimate validity duration
                  <input className={INPUT_CLASS} type="number" min={1} max={999999} step={1}
                    value={estimateMetadata?.validityDuration ?? ''}
                    onChange={event=>updateEstimate({validityDuration:event.target.value ? event.target.valueAsNumber : null})}/>
                </label>
                <label>Estimate validity unit
                  <select className={INPUT_CLASS} value={estimateMetadata?.validityUnit ?? ''} onChange={event=>{
                    const value=event.target.value;
                    updateEstimate({validityUnit:value==='HOURS' || value==='DAYS' ? value : null});
                  }}>
                    <option value="">Choose a unit</option><option value="HOURS">Hours</option><option value="DAYS">Days</option>
                  </select>
                </label>
                <label><input type="checkbox" checked={estimateMetadata?.optionalContact ?? false}
                  onChange={event=>updateEstimate({optionalContact:event.target.checked})}/> Propose optional contact collection</label>
              </fieldset>
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.billingWorkflow.allowDraftDiscountReference}
                onChange={e => setDraft({ ...draft, billingWorkflow: { ...draft.billingWorkflow, allowDraftDiscountReference: e.target.checked } })} /> Allow draft discount reference</label>
            </div>

            <div className="space-y-2 rounded border border-border bg-background p-3 text-xs">
              <h4 className="font-semibold">Payment methods ({draft.paymentMethods.length})</h4>
              <ul className="space-y-1">
                {draft.paymentMethods.map((m, idx) => (
                  <li key={m.code} className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold">{m.code}</span> · {m.label}
                    <label className="flex items-center gap-1"><input type="checkbox" checked={m.enabled}
                      onChange={e => setDraft({ ...draft, paymentMethods: draft.paymentMethods.map((x, i) => i === idx ? { ...x, enabled: e.target.checked } : x) })} /> Enabled</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={m.requiresReference}
                      onChange={e => setDraft({ ...draft, paymentMethods: draft.paymentMethods.map((x, i) => i === idx ? { ...x, requiresReference: e.target.checked } : x) })} /> Ref required</label>
                    <button type="button" className={BTN_CLASS} onClick={() => setDraft({ ...draft, paymentMethods: draft.paymentMethods.filter((_, i) => i !== idx) })}>Remove</button>
                  </li>
                ))}
              </ul>
              {canWriteAny && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1">Code <input className={`${INPUT_CLASS} w-28 font-mono uppercase`} value={newMethodCode} onChange={e => setNewMethodCode(e.target.value)} /></label>
                  <label className="grid gap-1">Label <input className={INPUT_CLASS} value={newMethodLabel} onChange={e => setNewMethodLabel(e.target.value)} /></label>
                  <label className="flex items-center gap-1 pb-2"><input type="checkbox" checked={newMethodRef} onChange={e => setNewMethodRef(e.target.checked)} /> Ref req</label>
                  <button type="button" className={BTN_CLASS} onClick={() => {
                    const c = newMethodCode.trim().toUpperCase();
                    if (!c || !newMethodLabel.trim()) return;
                    if (draft.paymentMethods.some(m => m.code === c)) return;
                    setDraft({ ...draft, paymentMethods: [...draft.paymentMethods, { code: c, label: newMethodLabel.trim(), enabled: true, requiresReference: newMethodRef }] });
                    setNewMethodCode(''); setNewMethodLabel(''); setNewMethodRef(false);
                  }}>Add payment method</button>
                </div>
              )}
            </div>

            <div className="space-y-2 rounded border border-border bg-background p-3 text-xs">
              <h4 className="font-semibold">Generic tax category metadata ({draft.taxCategories.length}) — zero tax rates</h4>
              <ul className="space-y-1">
                {draft.taxCategories.map((t, idx) => (
                  <li key={t.code} className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold">{t.code}</span> · {t.label}{t.description ? ` — ${t.description}` : ''}
                    <label className="flex items-center gap-1"><input type="checkbox" checked={t.active}
                      onChange={e => setDraft({ ...draft, taxCategories: draft.taxCategories.map((x, i) => i === idx ? { ...x, active: e.target.checked } : x) })} /> Active</label>
                    <button type="button" className={BTN_CLASS} onClick={() => setDraft({ ...draft, taxCategories: draft.taxCategories.filter((_, i) => i !== idx) })}>Remove</button>
                  </li>
                ))}
              </ul>
              {canWriteAny && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1">Tax code <input className={`${INPUT_CLASS} w-28 font-mono uppercase`} value={newTaxCode} onChange={e => setNewTaxCode(e.target.value)} /></label>
                  <label className="grid gap-1">Tax label <input className={INPUT_CLASS} value={newTaxLabel} onChange={e => setNewTaxLabel(e.target.value)} /></label>
                  <label className="grid gap-1">Description <input className={INPUT_CLASS} value={newTaxDesc} onChange={e => setNewTaxDesc(e.target.value)} /></label>
                  <button type="button" className={BTN_CLASS} onClick={() => {
                    const c = newTaxCode.trim().toUpperCase();
                    if (!c || !newTaxLabel.trim()) return;
                    if (draft.taxCategories.some(t => t.code === c)) return;
                    setDraft({ ...draft, taxCategories: [...draft.taxCategories, { code: c, label: newTaxLabel.trim(), active: true, description: newTaxDesc.trim() || null }] });
                    setNewTaxCode(''); setNewTaxLabel(''); setNewTaxDesc('');
                  }}>Add tax category</button>
                </div>
              )}
            </div>

            {(rateOptions.length > 0 || discountOptions.length > 0) && (
              <div className="grid gap-3 md:grid-cols-2 rounded border border-border bg-background p-3 text-xs">
                <div>
                  <h4 className="font-semibold">Linked rate category metadata</h4>
                  {rateOptions.map(o => (
                    <label key={o.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={draft.linkedRateCategoryIds.includes(o.id)}
                        onChange={e => setDraft({ ...draft, linkedRateCategoryIds: e.target.checked
                          ? [...draft.linkedRateCategoryIds, o.id]
                          : draft.linkedRateCategoryIds.filter(id => id !== o.id) })} />
                      {o.code} · {o.name}
                    </label>
                  ))}
                </div>
                <div>
                  <h4 className="font-semibold">Linked discount policy metadata</h4>
                  {discountOptions.map(o => (
                    <label key={o.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={draft.linkedDiscountDefinitionIds.includes(o.id)}
                        onChange={e => setDraft({ ...draft, linkedDiscountDefinitionIds: e.target.checked
                          ? [...draft.linkedDiscountDefinitionIds, o.id]
                          : draft.linkedDiscountDefinitionIds.filter(id => id !== o.id) })} />
                      {o.code} · {o.name}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {canManageOrg && (
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input type="checkbox" checked={branchOverrideAllowed} onChange={e => setBranchOverrideAllowed(e.target.checked)} />
                Permit branch-level billing settings overrides
              </label>
            )}

            {canWriteAny && (
              <>
                <label className="grid gap-1 text-xs font-semibold">
                  Change reason (required)
                  <input className={INPUT_CLASS} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
                </label>
                <div className="flex flex-wrap gap-2">
                  {canManageOrg && (
                    <button type="button" className={BTN_PRIMARY} disabled={saveOrg.isPending || !reason.trim()}
                      onClick={() => saveOrg.mutate()}>Save organization billing settings</button>
                  )}
                  {canManageBranch && (
                    <button type="button" className={BTN_PRIMARY}
                      disabled={saveBranch.isPending || !reason.trim() || !eff?.overrideAllowed || !eff.organizationHead}
                      onClick={() => saveBranch.mutate()}>Save {branchName} billing override</button>
                  )}
                  {canManageBranch && eff?.branchHead && !eff.branchHead.inherited && (
                    <button type="button" className={BTN_CLASS} disabled={restore.isPending || !reason.trim()}
                      onClick={() => restore.mutate()}>Restore organization inheritance</button>
                  )}
                </div>
              </>
            )}
          </fieldset>
        </div>
      )}

      <section className="space-y-3 rounded-md border border-border bg-card p-4 text-xs">
        <h3 className="text-sm font-semibold">Isolated non-operational simulation</h3>
        <p className="text-muted-foreground">Inspects draft inheritance and metadata flags only. Echoes plain decimal sample amounts verbatim without any tax, rounding, discount, allocation, invoice, payment, or refund calculation.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1">Payment method code
            <input className={`${INPUT_CLASS} w-32 font-mono uppercase`} value={simMethod} onChange={e => setSimMethod(e.target.value)} />
          </label>
          <label className="grid gap-1">Tax category code
            <input className={`${INPUT_CLASS} w-32 font-mono uppercase`} value={simTax} onChange={e => setSimTax(e.target.value)} />
          </label>
          <label className="grid gap-1">Sample decimal amount (echo only)
            <input className={`${INPUT_CLASS} w-36 font-mono`} inputMode="decimal" value={simAmount} onChange={e => setSimAmount(e.target.value)} />
          </label>
          <button type="button" className={BTN_CLASS} disabled={simulate.isPending} onClick={() => simulate.mutate()}>
            Run non-operational simulation
          </button>
        </div>
        {simResult && (
          <div role="status" className="space-y-1 rounded border border-border bg-background p-3">
            <p><strong>Non-operational</strong> · Source: <strong>{simResult.source}</strong> · Currency: {simResult.currencyCode ?? '—'} · Echoed sample: <code>{simResult.echoedSampleAmount ?? '—'}</code></p>
            <p>Payment method: {simResult.paymentMethodFound ? (simResult.paymentMethodEnabled ? 'enabled' : 'disabled') : 'not found'} · Reference flagged: {simResult.referenceRequired ? 'yes' : 'no'}</p>
            <p>Tax category metadata: {simResult.taxCategoryFound ? (simResult.taxCategoryActive ? 'active' : 'inactive') : 'not found'}</p>
            <ul className="list-disc pl-5">{simResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            <p className="font-semibold text-[#92400E]">Open gates: {simResult.unresolvedGates.join(', ')}</p>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-md border border-border bg-card p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Revision history, comparison & audit</h3>
          <button className={BTN_CLASS} onClick={() => setShowCompare(!showCompare)}>
            {showCompare ? 'Hide comparison' : 'Compare revisions'}
          </button>
        </div>
        {showCompare && (
          <div className="space-y-2 rounded border border-border bg-background p-3">
            <div className="flex flex-wrap gap-3">
              <label>Scope <select className={INPUT_CLASS} value={compareScope} onChange={e => setCompareScope(e.target.value as 'org' | 'branch')}>
                <option value="org">Organization</option>
                <option value="branch">{branchName}</option>
              </select></label>
              <label>From rev <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareFrom}
                onChange={e => setCompareFrom(Number(e.target.value) || 1)} /></label>
              <label>To rev <input type="number" min={1} className={`${INPUT_CLASS} w-20`} value={compareTo}
                onChange={e => setCompareTo(Number(e.target.value) || 1)} /></label>
            </div>
            {cmp.data?.changes.length === 0 ? <p>No differences.</p> : (
              <ul className="list-disc pl-5">{cmp.data?.changes.map((c, i) => (
                <li key={i}><strong>{c.field}</strong> ({c.change}): {c.previousValue ?? '—'} → {c.nextValue ?? '—'}</li>
              ))}</ul>
            )}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <p className="font-semibold">Organization history</p>
            <ul className="list-disc pl-5">{ws.data?.organizationHistory.map(r => (
              <li key={r.id}>#{r.revision}: {r.settings?.currencyCode} · {r.settings?.paymentMethods.length ?? 0} method(s) · override {r.branchOverrideAllowed ? 'allowed' : 'locked'} · {r.reason}</li>
            ))}</ul>
          </div>
          <div>
            <p className="font-semibold">{branchName} history</p>
            <ul className="list-disc pl-5">{ws.data?.branchHistory.map(r => (
              <li key={r.id}>#{r.revision}: {r.inherited ? 'Inherited org default' : `${r.settings?.currencyCode} override`} · {r.reason}</li>
            ))}</ul>
          </div>
        </div>
        <h4 className="pt-2 font-semibold">Audit history ({ws.data?.auditHistory.length ?? 0})</h4>
        <ul className="list-disc pl-5">{ws.data?.auditHistory.map(a => (
          <li key={a.id}>{a.action} ({a.targetScope}) · {a.createdAt}</li>
        ))}</ul>
      </section>
    </section>
  );
}
