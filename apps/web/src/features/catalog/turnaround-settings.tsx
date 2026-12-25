'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import {
  compareTurnaround,
  fetchTurnaroundWorkspace,
  restoreTurnaroundInheritance,
  saveTurnaroundBranch,
  saveTurnaroundOrg,
} from './turnaround-api';

const INPUT_CLASS = 'rounded border border-border bg-card px-2.5 py-1.5 text-sm text-foreground';
const BTN_CLASS = 'cursor-pointer rounded border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';
const BTN_PRIMARY = 'cursor-pointer rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-50';

function fmtDuration(minutes: number | null, hours: number | null) {
  if (minutes != null) return `${minutes} min`;
  if (hours != null) return `${hours} hr`;
  return 'Unresolved';
}

export function TurnaroundSettings({
  branchId,
  branchName,
  revision,
  canManageOrg,
  canManageBranch,
  onAccessLoss,
}: {
  branchId: string;
  branchName: string;
  revision: string;
  canManageOrg: boolean;
  canManageBranch: boolean;
  onAccessLoss?: () => void;
}) {
  const client = useQueryClient();
  const queryKey = ['turnaround-settings', revision, branchId];
  const [orgStart, setOrgStart] = useState('SPECIMEN_RECEIVED');
  const [orgEnd, setOrgEnd] = useState('REPORT_RELEASED');
  const [orgUnit, setOrgUnit] = useState<'minutes' | 'hours'>('hours');
  const [orgDuration, setOrgDuration] = useState('24');
  const [orgNote, setOrgNote] = useState('');
  const [orgAllowOverride, setOrgAllowOverride] = useState(true);
  const [orgReason, setOrgReason] = useState('');

  const [brStart, setBrStart] = useState('SPECIMEN_RECEIVED');
  const [brEnd, setBrEnd] = useState('REPORT_RELEASED');
  const [brUnit, setBrUnit] = useState<'minutes' | 'hours'>('hours');
  const [brDuration, setBrDuration] = useState('12');
  const [brNote, setBrNote] = useState('');
  const [brReason, setBrReason] = useState('');
  const [restoreReason, setRestoreReason] = useState('');
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [compareScope, setCompareScope] = useState<'org' | 'branch'>('org');
  const [showCompare, setShowCompare] = useState(false);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const retry = useRef<{ fp: string; key: string } | null>(null);

  const ws = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchTurnaroundWorkspace(revision, branchId, signal),
    gcTime: 0,
  });
  const cmp = useQuery({
    queryKey: [...queryKey, 'cmp', compareScope, compareFrom, compareTo],
    enabled: showCompare && compareFrom >= 1 && compareTo >= 1,
    queryFn: ({ signal }) => compareTurnaround(
      revision, compareScope === 'branch' ? branchId : undefined, compareFrom, compareTo, signal),
    gcTime: 0,
  });

  if (ws.error instanceof CommercialApiError && [401, 423].includes(ws.error.status)) {
    onAccessLoss?.();
  }

  function errMsg(err: unknown) {
    if (!(err instanceof CommercialApiError)) return 'Turnaround settings request failed.';
    if (err.code === 'TURNAROUND_OVERRIDE_NOT_ALLOWED') return 'Organization default currently locks branch overrides. Reload to review the latest policy.';
    if (err.code === 'TURNAROUND_PARENT_STALE') return 'The organization turnaround configuration changed while you were editing. Reload latest settings and review before saving.';
    if (err.code === 'TURNAROUND_PARENT_INVALID' || err.code === 'TURNAROUND_PARENT_NOT_FOUND') return 'Referenced organization turnaround revision is invalid or no longer available. Reload latest settings.';
    if (err.code === 'TURNAROUND_BRANCH_INACTIVE') return 'Branch overrides require an active branch.';
    if (err.code === 'TURNAROUND_STALE') return 'A newer turnaround revision was saved concurrently. Reload before retrying.';
    if (err.status === 403) return 'Access denied for this turnaround settings action.';
    if (err.status === 422) return 'Check events (must differ), positive whole duration, and reason.';
    return 'Turnaround settings request failed.';
  }

  const orgSave = useMutation({
    mutationFn: async () => {
      const val = Number(orgDuration);
      if (!Number.isInteger(val) || val < 1 || !orgReason.trim()) throw new CommercialApiError(422);
      const body = {
        expectedRevision: ws.data?.effective.organizationHead?.revision ?? 0,
        branchOverrideAllowed: orgAllowOverride,
        startEvent: orgStart,
        endEvent: orgEnd,
        minutes: orgUnit === 'minutes' ? val : null,
        hours: orgUnit === 'hours' ? val : null,
        note: orgNote.trim() || null,
        reason: orgReason.trim(),
      };
      const fp = 'org:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return saveTurnaroundOrg(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setOrgReason('');
      setNotice(`Saved organization turnaround default revision #${saved.revision}.`);
      setError('');
      await client.invalidateQueries({ queryKey });
    },
    onError: e => { setError(errMsg(e)); },
  });

  const brSave = useMutation({
    mutationFn: async () => {
      const parentId = ws.data?.effective.organizationHead?.id;
      const val = Number(brDuration);
      if (!parentId || !Number.isInteger(val) || val < 1 || !brReason.trim()) throw new CommercialApiError(422);
      const body = {
        branchId,
        expectedRevision: ws.data?.effective.branchHead?.revision ?? 0,
        parentRevisionId: parentId,
        startEvent: brStart,
        endEvent: brEnd,
        minutes: brUnit === 'minutes' ? val : null,
        hours: brUnit === 'hours' ? val : null,
        note: brNote.trim() || null,
        reason: brReason.trim(),
      };
      const fp = 'br:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return saveTurnaroundBranch(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setBrReason('');
      setNotice(`Saved ${branchName} turnaround override revision #${saved.revision}.`);
      setError('');
      await client.invalidateQueries({ queryKey });
    },
    onError: e => { setError(errMsg(e)); },
  });

  const restore = useMutation({
    mutationFn: async () => {
      if (!restoreReason.trim()) throw new CommercialApiError(422);
      const body = {
        branchId,
        expectedRevision: ws.data?.effective.branchHead?.revision ?? 0,
        reason: restoreReason.trim(),
      };
      const fp = 'restore:' + JSON.stringify(body);
      if (retry.current?.fp !== fp) retry.current = { fp, key: crypto.randomUUID() };
      return restoreTurnaroundInheritance(revision, retry.current.key, body);
    },
    onSuccess: async saved => {
      retry.current = null;
      setRestoreReason('');
      setNotice(`Restored organization turnaround inheritance for ${branchName} (revision #${saved.revision}).`);
      setError('');
      await client.invalidateQueries({ queryKey });
    },
    onError: e => { setError(errMsg(e)); },
  });

  const events = ws.data?.supportedEvents ?? ['SPECIMEN_RECEIVED', 'REPORT_RELEASED'];
  const eff = ws.data?.effective;

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Turnaround Settings (draft)</h2>
        <p className="text-xs text-muted-foreground">
          Configuration hierarchy: Test draft → Permitted branch override → Organization default → Unresolved. No working-day calendars, holidays, clinical urgency rules, or SLA calculations are active.
        </p>
      </div>

      {notice && <p role="status" className="rounded border border-success/40 bg-emerald-50 p-2 text-sm text-success">{notice}</p>}
      {(error || ws.error) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-red-50 p-2 text-sm text-destructive">
          <span>{error || errMsg(ws.error)}</span>
          <button type="button" className={BTN_CLASS} onClick={() => { setError(''); void ws.refetch(); }}>Reload latest</button>
        </div>
      )}
      {ws.isPending && <p role="status">Loading turnaround settings…</p>}

      {eff && (
        <div className="rounded-md border border-border bg-card p-4 text-sm">
          <h3 className="font-semibold">Effective draft configuration for {branchName}</h3>
          <p className="mt-1">
            Source: <strong>{eff.source}</strong> · Target: <strong>{eff.startEvent ? `${eff.startEvent} → ${eff.endEvent} (${fmtDuration(eff.minutes, eff.hours)})` : 'Unresolved'}</strong> · Branch overrides: <strong>{eff.overrideAllowed ? 'Permitted' : 'Locked'}</strong>
          </p>
          {eff.note && <p className="text-xs text-muted-foreground">Note: {eff.note}</p>}
        </div>
      )}

      {canManageOrg && (
        <form onSubmit={e => { e.preventDefault(); orgSave.mutate(); }} className="space-y-3 rounded-md border border-border bg-card p-4">
          <h3 className="text-base font-semibold">Organization default target</h3>
          <fieldset disabled={orgSave.isPending} className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold">
              Start event
              <select className={INPUT_CLASS} value={orgStart} onChange={e => setOrgStart(e.target.value)}>
                {events.map(ev => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Completion event
              <select className={INPUT_CLASS} value={orgEnd} onChange={e => setOrgEnd(e.target.value)}>
                {events.map(ev => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs font-semibold">
                Duration
                <input type="number" min={1} className={INPUT_CLASS} value={orgDuration} onChange={e => setOrgDuration(e.target.value)} required />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Unit
                <select className={INPUT_CLASS} value={orgUnit} onChange={e => setOrgUnit(e.target.value as 'minutes' | 'hours')}>
                  <option value="hours">Hours</option>
                  <option value="minutes">Minutes</option>
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold md:col-span-3">
              <input type="checkbox" checked={orgAllowOverride} onChange={e => setOrgAllowOverride(e.target.checked)} />
              Allow permitted branches to override organization default
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-3">
              Note (optional)
              <input className={INPUT_CLASS} maxLength={500} value={orgNote} onChange={e => setOrgNote(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-3">
              Change reason
              <input className={INPUT_CLASS} required maxLength={500} value={orgReason} onChange={e => setOrgReason(e.target.value)} />
            </label>
            <div>
              <button type="submit" className={BTN_PRIMARY} disabled={orgSave.isPending}>Save organization turnaround default</button>
            </div>
          </fieldset>
        </form>
      )}

      {canManageBranch && (
        <div className="space-y-3 rounded-md border border-border bg-card p-4">
          <h3 className="text-base font-semibold">Branch override for {branchName}</h3>
          <form onSubmit={e => { e.preventDefault(); brSave.mutate(); }} className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold">
              Branch start event
              <select className={INPUT_CLASS} value={brStart} onChange={e => setBrStart(e.target.value)}>
                {events.map(ev => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Branch completion event
              <select className={INPUT_CLASS} value={brEnd} onChange={e => setBrEnd(e.target.value)}>
                {events.map(ev => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs font-semibold">
                Branch duration
                <input type="number" min={1} className={INPUT_CLASS} value={brDuration} onChange={e => setBrDuration(e.target.value)} required />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Branch unit
                <select className={INPUT_CLASS} value={brUnit} onChange={e => setBrUnit(e.target.value as 'minutes' | 'hours')}>
                  <option value="hours">Hours</option>
                  <option value="minutes">Minutes</option>
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-xs font-semibold md:col-span-3">
              Branch note (optional)
              <input className={INPUT_CLASS} maxLength={500} value={brNote} onChange={e => setBrNote(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-semibold md:col-span-3">
              Override reason
              <input className={INPUT_CLASS} required maxLength={500} value={brReason} onChange={e => setBrReason(e.target.value)} />
            </label>
            <div>
              <button type="submit" className={BTN_PRIMARY} disabled={brSave.isPending || !eff?.overrideAllowed || !eff.organizationHead}>
                Save branch turnaround override
              </button>
            </div>
          </form>

          {eff?.branchHead && !eff.branchHead.inherited && (
            <form onSubmit={e => { e.preventDefault(); restore.mutate(); }} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <label className="grid flex-1 gap-1 text-xs font-semibold">
                Reason to restore inheritance
                <input className={INPUT_CLASS} required maxLength={500} value={restoreReason} onChange={e => setRestoreReason(e.target.value)} />
              </label>
              <button type="submit" className={BTN_CLASS} disabled={restore.isPending}>Restore organization inheritance</button>
            </form>
          )}
        </div>
      )}

      <section className="space-y-2 rounded-md border border-border bg-card p-4 text-xs">
        <h3 className="text-sm font-semibold">Test-specific turnaround targets ({ws.data?.testTargets.length ?? 0})</h3>
        <table className="w-full text-left">
          <thead><tr className="border-b border-border text-muted-foreground">
            <th className="py-1.5">Test</th><th>Department</th><th>Resolved source</th><th>Target</th>
          </tr></thead>
          <tbody>
            {ws.data?.testTargets.map(t => (
              <tr key={t.testId} className="border-b border-border/50">
                <td className="py-1.5">{t.testCode} · {t.testName} (draft #{t.draftRevision})</td>
                <td>{t.departmentName}</td>
                <td><strong>{t.resolvedSource}</strong></td>
                <td>{t.startEvent ? `${t.startEvent} → ${t.endEvent} (${fmtDuration(t.minutes, t.hours)})` : 'Unresolved'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-2 rounded-md border border-border bg-card p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Revision history & comparison</h3>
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
              <li key={r.id}>#{r.revision}: {r.startEvent} → {r.endEvent} ({fmtDuration(r.minutes, r.hours)}) · override {r.branchOverrideAllowed ? 'allowed' : 'locked'} · {r.reason}</li>
            ))}</ul>
          </div>
          <div>
            <p className="font-semibold">{branchName} history</p>
            <ul className="list-disc pl-5">{ws.data?.branchHistory.map(r => (
              <li key={r.id}>#{r.revision}: {r.inherited ? 'Inherited org default' : `${r.startEvent} → ${r.endEvent} (${fmtDuration(r.minutes, r.hours)})`} · {r.reason}</li>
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
