'use client';

import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { command, type Session } from '@/lib/api/session';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import {
  addDiscountRestriction,
  fetchDiscountRestrictions,
  fetchDiscounts,
  formatDiscountError,
  revokeDiscountRestriction,
} from '@/features/discount-draft-preview/api';
import {
  compareNonNegativeDecimals,
  currentUtcIso,
  PLAIN_DECIMAL_REGEX,
  utcOrderKey,
  utcTimestampSchema,
} from '@/features/discount-draft-preview/logic';
import type { Row } from './api';

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';
const BTN_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';

export function EmployeeDiscountRestrictions({
  row,
  revision,
  selfMembershipId,
  branchId,
  branchName,
  canRestrictOrg,
  canRestrictBranch,
  onSessionUpdate,
}: {
  row: Row;
  revision: string;
  selfMembershipId: string;
  branchId: string;
  branchName: string;
  canRestrictOrg: boolean;
  canRestrictBranch: boolean;
  onSessionUpdate?: (next: Session) => void;
}) {
  const client = useQueryClient();
  const validFromId = useId();
  const isSelf = row.id === selfMembershipId;

  const [defId, setDefId] = useState('');
  const [scope, setScope] = useState<'ORG' | 'BRANCH'>(canRestrictOrg ? 'ORG' : 'BRANCH');
  const [ceiling, setCeiling] = useState('');
  const [validFrom, setValidFrom] = useState(() => currentUtcIso());
  const [validUntil, setValidUntil] = useState('');
  const [operationCode, setOperationCode] = useState('discount.apply');
  const [reason, setReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthOtp, setReauthOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const pendingKey = useRef<{ fp: string; key: string } | null>(null);

  const defsQuery = useQuery({
    queryKey: ['admin-discount-defs', revision],
    queryFn: ({ signal }) => fetchDiscounts(revision, signal),
    gcTime: 0,
  });
  const restrictionsQuery = useQuery({
    queryKey: ['admin-discount-restrictions', revision, row.id],
    queryFn: ({ signal }) => fetchDiscountRestrictions(revision, { membershipId: row.id }, signal),
    gcTime: 0,
  });

  const defs = defsQuery.data ?? [];
  const selectedDef = defs.find(d => d.definitionId === defId) ?? defs[0] ?? null;

  const handleReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await command('auth/reauth', { password: reauthPassword, otp: reauthOtp }, revision);
      setReauthPassword('');
      setReauthOtp('');
      setNeedsReauth(false);
      if (next) onSessionUpdate?.(next);
      setNotice({ kind: 'success', text: 'Authenticator verified. Retry your discount restriction change now.' });
    } catch {
      setNotice({ kind: 'error', text: 'Authenticator verification failed. Check your password and current TOTP code.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDef || isSelf || busy) return;
    const trimmedCeiling = ceiling.trim();
    const trimmedFrom = validFrom.trim();
    const trimmedUntil = validUntil.trim();
    if (!PLAIN_DECIMAL_REGEX.test(trimmedCeiling)) {
      setNotice({ kind: 'error', text: 'Enter a nonnegative plain decimal ceiling (no exponent or commas).' });
      return;
    }
    if (selectedDef.kind === 'PERCENTAGE' && compareNonNegativeDecimals(trimmedCeiling, '100') > 0) {
      setNotice({ kind: 'error', text: 'Percentage discount restriction ceiling cannot exceed 100.' });
      return;
    }
    const parsedFrom = utcTimestampSchema.safeParse(trimmedFrom);
    if (!parsedFrom.success) {
      setNotice({ kind: 'error', text: parsedFrom.error.issues[0]?.message ?? 'Enter a valid UTC ISO timestamp for Valid from.' });
      return;
    }
    if (trimmedUntil) {
      const parsedUntil = utcTimestampSchema.safeParse(trimmedUntil);
      if (!parsedUntil.success) {
        setNotice({ kind: 'error', text: parsedUntil.error.issues[0]?.message ?? 'Enter a valid UTC ISO timestamp for Valid until, or leave it blank.' });
        return;
      }
      if (utcOrderKey(parsedUntil.data) <= utcOrderKey(parsedFrom.data)) {
        setNotice({ kind: 'error', text: 'Valid until must be strictly after Valid from.' });
        return;
      }
    }
    setBusy(true);
    setNotice(null);
    const body = {
      membershipId: row.id,
      branchId: scope === 'BRANCH' ? branchId : null,
      operationCode: operationCode.trim(),
      fieldName: 'maxValue' as const,
      kind: 'CEILING' as const,
      ceiling: trimmedCeiling,
      unit: selectedDef.unit,
      items: null,
      validFrom: parsedFrom.data,
      validUntil: trimmedUntil || null,
      approvedChangeRef: crypto.randomUUID(),
      reason: reason.trim(),
    };
    const fp = JSON.stringify({ op: 'add', def: selectedDef.definitionId, membershipId: row.id, ceiling: body.ceiling, scope: body.branchId, validFrom: body.validFrom, validUntil: body.validUntil, reason: body.reason });
    if (pendingKey.current?.fp !== fp) pendingKey.current = { fp, key: crypto.randomUUID() };
    try {
      await addDiscountRestriction(revision, pendingKey.current.key, selectedDef.definitionId, body);
      pendingKey.current = null;
      setCeiling('');
      setValidUntil('');
      setReason('');
      await client.invalidateQueries({ queryKey: ['admin-discount-restrictions'] });
      setNotice({ kind: 'success', text: `Discount ceiling restriction added for ${row.displayName}.` });
    } catch (err) {
      if (err instanceof CommercialApiError && err.status === 409) {
        pendingKey.current = null;
      }
      if (err instanceof CommercialApiError && err.code === 'FRESH_MFA_REQUIRED') {
        setNeedsReauth(true);
      }
      setNotice({ kind: 'error', text: formatDiscountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (restrictionId: string) => {
    if (isSelf || !revokeReason.trim() || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await revokeDiscountRestriction(revision, crypto.randomUUID(), restrictionId, {
        approvedChangeRef: crypto.randomUUID(),
        reason: revokeReason.trim(),
      });
      setRevokingId(null);
      setRevokeReason('');
      await client.invalidateQueries({ queryKey: ['admin-discount-restrictions'] });
      setNotice({ kind: 'success', text: 'Discount restriction revoked.' });
    } catch (err) {
      if (err instanceof CommercialApiError && err.code === 'FRESH_MFA_REQUIRED') {
        setNeedsReauth(true);
      }
      setNotice({ kind: 'error', text: formatDiscountError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Employee discount restrictions" className="space-y-4 rounded-md border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold">Discount restrictions · {row.displayName}</h3>
          <p className="text-xs text-muted-foreground">
            Employee restrictions can only tighten applicable organization or branch discount limits. Fresh TOTP verification is required for every addition or revocation.
          </p>
        </div>
        {!isSelf && (
          <button type="button" className={BTN_SECONDARY} onClick={() => setNeedsReauth(v => !v)}>
            {needsReauth ? 'Hide MFA prompt' : 'Re-verify authenticator'}
          </button>
        )}
      </div>

      {isSelf && (
        <p role="note" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]">
          Self-restriction and self-relaxation are forbidden. Ask another authorized administrator to change restrictions on your account.
        </p>
      )}

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded border px-3 py-2 text-xs ${
            notice.kind === 'error' ? 'border-destructive/40 bg-red-50 text-destructive' : 'border-success/40 bg-emerald-50 text-success'
          }`}
        >
          {notice.text}
        </p>
      )}

      {needsReauth && !isSelf && (
        <form onSubmit={e => void handleReauth(e)} className="grid gap-3 rounded border border-amber-700/40 bg-amber-50 p-3 sm:grid-cols-3">
          <p className="text-xs font-semibold text-[#92400E] sm:col-span-3">
            Confirm your password and authenticator code (TOTP) to unlock restriction changes for 5 minutes.
          </p>
          <label className="space-y-1 text-xs font-semibold">
            Password
            <input type="password" required autoComplete="current-password" className={INPUT_CLASS} value={reauthPassword} onChange={e => setReauthPassword(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Authenticator code
            <input type="text" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={INPUT_CLASS} value={reauthOtp} onChange={e => setReauthOtp(e.target.value)} />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={busy} className={BTN_PRIMARY}>Verify MFA</button>
          </div>
        </form>
      )}

      {!isSelf && (canRestrictOrg || canRestrictBranch) && (
        <form onSubmit={e => void handleAdd(e)} className="grid gap-3 rounded border border-border bg-card p-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold">
            Discount definition
            <select className={INPUT_CLASS} value={selectedDef?.definitionId ?? ''} onChange={e => setDefId(e.target.value)}>
              {defs.length === 0 && <option value="">No discount definitions yet</option>}
              {defs.map(d => (
                <option key={d.definitionId} value={d.definitionId}>
                  {d.code} — {d.latestName} ({d.orgMaxValue} {d.unit})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Restriction scope
            <select className={INPUT_CLASS} value={scope} onChange={e => setScope(e.target.value as 'ORG' | 'BRANCH')}>
              {canRestrictOrg && <option value="ORG">Organization-wide</option>}
              {canRestrictBranch && <option value="BRANCH">Branch ({branchName})</option>}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Max ceiling {selectedDef ? `(${selectedDef.unit})` : ''}
            <input className={INPUT_CLASS} required value={ceiling} onChange={e => setCeiling(e.target.value)} placeholder="e.g. 5" />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Operation code
            <input className={INPUT_CLASS} required value={operationCode} onChange={e => setOperationCode(e.target.value)} />
          </label>
          <div className="space-y-1 text-xs font-semibold">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={validFromId}>Valid from (UTC ISO)</label>
              <button
                type="button"
                className="cursor-pointer font-normal text-primary underline"
                onClick={() => setValidFrom(currentUtcIso())}
              >
                Use now
              </button>
            </div>
            <input
              id={validFromId}
              className={INPUT_CLASS}
              required
              placeholder="YYYY-MM-DDTHH:MM:SSZ"
              value={validFrom}
              onChange={e => setValidFrom(e.target.value)}
            />
            <span className="block font-normal text-muted-foreground">
              Defaults to current UTC time when opened; edit explicitly if scheduling another time.
            </span>
          </div>
          <label className="space-y-1 text-xs font-semibold">
            Valid until (optional)
            <input className={INPUT_CLASS} value={validUntil} onChange={e => setValidUntil(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-semibold sm:col-span-3">
            Reason
            <input className={INPUT_CLASS} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
          </label>
          <div className="sm:col-span-3">
            <button type="submit" disabled={busy || !selectedDef} className={BTN_PRIMARY}>
              {busy ? 'Saving…' : 'Add restriction'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded border border-border bg-card">
        {restrictionsQuery.isPending ? (
          <p role="status" className="px-3 py-3 text-xs text-muted-foreground">Loading employee discount restrictions…</p>
        ) : (
        <table className="w-full text-left text-xs">
          <thead className="bg-background">
            <tr className="border-b border-border">
              <th className="px-3 py-2">Discount</th>
              <th className="px-3 py-2">Scope</th>
              <th className="px-3 py-2">Limit</th>
              <th className="px-3 py-2">Effective window (UTC)</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Reason</th>
              <th className="px-3 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(restrictionsQuery.data ?? []).map(r => (
              <tr key={r.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2 font-mono">{r.definitionCode}</td>
                <td className="px-3 py-2">{r.branchId ? 'Branch' : 'Organization'}</td>
                <td className="px-3 py-2 font-mono tabular-nums">
                  {r.kind === 'CEILING' ? `${r.ceiling} ${r.unit}` : (r.items ?? []).join(', ')}
                </td>
                <td className="px-3 py-2 font-mono tabular-nums text-muted-foreground">
                  {r.validFrom} → {r.validUntil ?? 'Open-ended'}
                </td>
                <td className="px-3 py-2">{r.revoked ? 'Revoked' : 'Active'}</td>
                <td className="px-3 py-2">{r.reason}</td>
                <td className="px-3 py-2">
                  {!r.revoked && !isSelf && (r.branchId === null ? canRestrictOrg : canRestrictBranch && r.branchId === branchId) && (
                    revokingId === r.id ? (
                      <div className="flex flex-wrap gap-1.5">
                        <input
                          aria-label="Revocation reason"
                          className="rounded border border-border bg-background px-2 py-1 text-xs"
                          placeholder="Reason to revoke"
                          value={revokeReason}
                          onChange={e => setRevokeReason(e.target.value)}
                        />
                        <button type="button" disabled={busy || !revokeReason.trim()} className={BTN_PRIMARY} onClick={() => void handleRevoke(r.id)}>
                          Confirm
                        </button>
                        <button type="button" className={BTN_SECONDARY} onClick={() => { setRevokingId(null); setRevokeReason(''); }}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button type="button" className={BTN_SECONDARY} onClick={() => { setRevokingId(r.id); setRevokeReason(''); }}>
                        Revoke
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
            {restrictionsQuery.data?.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-3 text-muted-foreground">No employee discount restrictions recorded.</td></tr>
            )}
          </tbody>
        </table>
        )}
      </div>
    </section>
  );
}
