'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@/lib/api/session';
import type { Row } from './api';
import {
  AccessApiError,
  addPermissionRestriction,
  fetchAccessRoles,
  fetchEffectiveAccess,
  formatAccessError,
  formatModuleLabel,
  grantEmployeePermission,
  groupByModule,
  removePermissionRestriction,
  replaceEmployeeBranchRoles,
  replaceEmployeeOrgRoles,
  revokeEmployeePermission,
  setEmployeeBranchAccess,
} from './access-api';
import { AccessReauthPrompt } from './access-reauth';

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';
const BTN_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';

type Tab = 'roles' | 'branches' | 'grants' | 'restrictions' | 'effective';

export function ManageAccess({
  row,
  revision,
  branchId,
  branchName,
  onSessionUpdate,
  onDirtyChange,
}: {
  row: Row;
  revision: string;
  branchId: string;
  branchName: string;
  onSessionUpdate?: (next: Session) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('effective');
  const [inspectBranchId, setInspectBranchId] = useState(branchId);
  const [protectedMode, setProtectedMode] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');

  // Role assignment state
  const [selectedBranchRoleIds, setSelectedBranchRoleIds] = useState<string[] | null>(null);
  const [selectedOrgRoleIds, setSelectedOrgRoleIds] = useState<string[] | null>(null);

  // Grant / Restriction forms
  const [grantScope, setGrantScope] = useState<'BRANCH' | 'ORG'>('BRANCH');
  const [grantCode, setGrantCode] = useState('');
  const [restrictScope, setRestrictScope] = useState<'BRANCH' | 'ORG'>('BRANCH');
  const [restrictCode, setRestrictCode] = useState('');
  const [actionTargetId, setActionTargetId] = useState<string | null>(null);
  const [actionReason, setActionReason] = useState('');

  const pendingKey = useRef<{ fp: string; key: string } | null>(null);

  const detailQuery = useQuery({
    queryKey: ['access', revision, 'effective', row.id, inspectBranchId],
    queryFn: ({ signal }) => fetchEffectiveAccess(revision, row.id, inspectBranchId, signal),
    gcTime: 0,
  });
  const rolesQuery = useQuery({
    queryKey: ['access', revision, 'roles'],
    queryFn: ({ signal }) => fetchAccessRoles(revision, signal),
    gcTime: 0,
  });

  const detail = detailQuery.data;
  const activeRoles = useMemo(() => (rolesQuery.data ?? []).filter(r => r.active), [rolesQuery.data]);
  const currentBranchRoleIds = selectedBranchRoleIds ?? (detail?.branchRoles.map(r => r.id) ?? []);
  const currentOrgRoleIds = selectedOrgRoleIds ?? (detail?.organizationRoles.map(r => r.id) ?? []);

  const filteredPermissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (detail?.permissions ?? []).filter(
      p => !q || p.code.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q) || p.module.toLowerCase().includes(q),
    );
  }, [detail?.permissions, search]);

  const groupedPermissions = useMemo(() => groupByModule(filteredPermissions), [filteredPermissions]);

  const runMutation = async (fp: string, fn: (key: string) => Promise<unknown>, successText: string, onSuccess?: () => void) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    if (pendingKey.current?.fp !== fp) pendingKey.current = { fp, key: crypto.randomUUID() };
    try {
      await fn(pendingKey.current.key);
      pendingKey.current = null;
      onSuccess?.();
      onDirtyChange?.(false);
      await client.invalidateQueries({ queryKey: ['access'] });
      await client.invalidateQueries({ queryKey: ['admin'] });
      setNotice({ kind: 'success', text: successText });
    } catch (err) {
      if (err instanceof AccessApiError && err.status === 409) pendingKey.current = null;
      if (err instanceof AccessApiError && err.code === 'FRESH_MFA_REQUIRED') setNeedsReauth(true);
      setNotice({ kind: 'error', text: formatAccessError(err) });
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading employee access…</p>;
  if (detailQuery.error || !detail) {
    return <p role="alert" className="rounded border border-destructive/40 bg-red-50 p-3 text-sm text-destructive">{formatAccessError(detailQuery.error)}</p>;
  }

  const branchCodeSet = (ids: string[]) =>
    [...new Set(activeRoles.filter(r => ids.includes(r.id)).flatMap(r => r.permissionCodes))].sort();
  const baseBranchCodes = branchCodeSet(detail.branchRoles.map(r => r.id));
  const nextBranchCodes = branchCodeSet(currentBranchRoleIds);
  const addedBranchCodes = nextBranchCodes.filter(c => !baseBranchCodes.includes(c));
  const removedBranchCodes = baseBranchCodes.filter(c => !nextBranchCodes.includes(c));

  const baseOrgCodes = branchCodeSet(detail.organizationRoles.map(r => r.id));
  const nextOrgCodes = branchCodeSet(currentOrgRoleIds);
  const addedOrgCodes = nextOrgCodes.filter(c => !baseOrgCodes.includes(c));
  const removedOrgCodes = baseOrgCodes.filter(c => !nextOrgCodes.includes(c));

  const assignableForGrant = detail.permissions.filter(p =>
    p.assignable && (protectedMode || p.classification === 'ORDINARY') &&
    (grantScope === 'ORG' ? p.scope !== 'BRANCH' : p.scope !== 'ORGANIZATION'),
  );
  const assignableForRestrict = detail.permissions.filter(p =>
    p.assignable && (protectedMode || p.classification === 'ORDINARY') &&
    (restrictScope === 'ORG' || p.scope !== 'ORGANIZATION'),
  );

  return (
    <section aria-label="Manage Access" className="space-y-4 rounded-md border border-border bg-background p-4">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Manage Access · {detail.displayName}</h3>
          <p className="text-xs text-muted-foreground">
            Login: <code>{detail.login}</code> · {detail.membershipActive ? 'Active membership' : 'Inactive membership'} · Authority v{detail.authorizationVersion} · Mode: {detail.boundedAssignment ? 'Bounded assignment (D-7)' : 'Legacy V8 (D-7 not enabled)'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-semibold">
            Branch view{' '}
            <select
              aria-label="Branch view"
              className="rounded border border-border bg-card px-2 py-1 text-xs"
              value={inspectBranchId}
              onChange={e => {
                setInspectBranchId(e.target.value);
                setSelectedBranchRoleIds(null);
              }}
            >
              {detail.assignedBranches.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.member ? '' : ' (not assigned)'}{b.active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          {!detail.isSelf && (
            <button type="button" className={BTN_SECONDARY} onClick={() => setNeedsReauth(v => !v)}>
              {needsReauth ? 'Hide MFA prompt' : 'Re-verify MFA'}
            </button>
          )}
          <button type="button" className={BTN_SECONDARY} onClick={() => void detailQuery.refetch()}>
            Refresh
          </button>
        </div>
      </header>

      {!detail.boundedAssignment && (
        <p role="note" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs text-[#92400E]">
          Bounded assignment (D-7) is not enabled for this laboratory yet. Inspection is active; access mutations require enabling bounded assignment via verified setup (<code>ACCESS_SCOPE</code>).
        </p>
      )}
      {detail.isSelf && (
        <p role="note" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E]">
          Viewing your own access (read-only). Self-escalation, self-grant, and self-restriction are forbidden.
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

      {needsReauth && !detail.isSelf && (
        <AccessReauthPrompt
          revision={revision}
          onVerified={next => {
            setNeedsReauth(false);
            onSessionUpdate?.(next);
            setNotice({ kind: 'success', text: 'Authenticator verified for 5 minutes. Retry your change.' });
          }}
        />
      )}

      <nav className="flex flex-wrap gap-2" aria-label="Manage Access tabs">
        {([
          ['effective', 'Effective permissions'],
          ['roles', 'Assigned roles'],
          ['branches', 'Branch access'],
          ['grants', 'Additional permissions'],
          ['restrictions', 'Permission restrictions'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            className={`cursor-pointer rounded-md border px-3 py-1.5 text-xs font-semibold ${
              tab === id ? 'border-primary bg-sky-50' : 'border-border bg-card'
            }`}
            onClick={() => {
              setTab(id);
              setNotice(null);
              setActionTargetId(null);
              setActionReason('');
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {!detail.isSelf && detail.boundedAssignment && tab !== 'effective' && (
        <div className="flex flex-wrap items-center gap-4 rounded border border-border bg-card px-3 py-2 text-xs">
          <label className="inline-flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={protectedMode}
              onChange={e => setProtectedMode(e.target.checked)}
            />
            Protected assignment mode (requires explicit protected scope, fresh TOTP, and target MFA)
          </label>
        </div>
      )}

      {tab === 'effective' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="search"
              aria-label="Search effective permissions"
              className="max-w-sm rounded border border-border bg-card px-3 py-1.5 text-sm"
              placeholder="Search permission code, name, or module…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              Showing effective access for <strong>{detail.branchName}</strong> (org roles + branch roles + individual grants − restrictions)
            </span>
          </div>
          {groupedPermissions.map(([mod, items]) => (
            <div key={mod} className="overflow-x-auto rounded border border-border bg-card">
              <h4 className="border-b border-border bg-background px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {formatModuleLabel(mod)}
              </h4>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-3 py-2">Permission</th>
                    <th className="px-3 py-2">Class</th>
                    <th className="px-3 py-2">Scope</th>
                    <th className="px-3 py-2">Effective</th>
                    <th className="px-3 py-2">Source / Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(p => (
                    <tr key={p.code} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2">
                        <div className="font-semibold">{p.displayName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{p.code}</div>
                      </td>
                      <td className="px-3 py-2">{p.classification}</td>
                      <td className="px-3 py-2">{p.scope}</td>
                      <td className="px-3 py-2 font-semibold">
                        {p.effectiveDenied ? (
                          <span className="text-destructive">Denied</span>
                        ) : p.effectiveAllowed ? (
                          <span className="text-success">Allowed</span>
                        ) : (
                          <span className="text-muted-foreground">Not granted</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{p.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <div className="rounded border border-border bg-card p-3 text-xs">
            <h4 className="font-semibold">Assignment authority (separate from operational access)</h4>
            <p className="mt-1 text-muted-foreground">
              Assignment authority never grants permission to perform clinical or financial operations.
            </p>
            {detail.targetAssignmentScopes.length === 0 ? (
              <p className="mt-2 text-muted-foreground">No explicit assignment scopes recorded or visible for this employee.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {detail.targetAssignmentScopes.map(s => (
                  <li key={s.id}>
                    <code>{s.code}</code> · <strong>{s.action}</strong> · {s.branchName ? `Branch: ${s.branchName}` : 'Organization'} ({s.classification})
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="space-y-4">
          <fieldset disabled={busy || detail.isSelf || !detail.boundedAssignment} className="space-y-4 rounded border border-border bg-card p-4">
            <legend className="px-1 text-xs font-semibold">Branch roles · {detail.branchName}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {activeRoles.map(r => (
                <label key={r.id} className="rounded border border-border bg-background p-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={currentBranchRoleIds.includes(r.id)}
                    onChange={e => {
                      onDirtyChange?.(true);
                      setSelectedBranchRoleIds(
                        e.target.checked
                          ? [...currentBranchRoleIds, r.id]
                          : currentBranchRoleIds.filter(id => id !== r.id),
                      );
                    }}
                  />{' '}
                  <strong>{r.name}</strong> {r.isTemplate ? '(template)' : '(custom)'}
                  <div className="mt-1 font-mono text-[11px] text-muted-foreground">{r.permissionCodes.join(', ')}</div>
                </label>
              ))}
            </div>
            <div className="text-xs text-muted-foreground">
              Added: {addedBranchCodes.join(', ') || 'None'} · Removed: {removedBranchCodes.join(', ') || 'None'}
            </div>
            <label className="block space-y-1 text-xs font-semibold">
              Change reason
              <input className={INPUT_CLASS} maxLength={500} value={reason} onChange={e => { onDirtyChange?.(true); setReason(e.target.value); }} placeholder="Explain this branch role change" />
            </label>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              className={BTN_PRIMARY}
              onClick={() => {
                if (!confirm(`Replace branch roles at ${detail.branchName}? The employee's active session will be invalidated immediately.`)) return;
                const body = { expectedVersion: detail.membershipVersion, branchId: inspectBranchId, roleIds: currentBranchRoleIds, protectedMode, reason: reason.trim() };
                void runMutation(
                  JSON.stringify({ op: 'branch-roles', id: detail.membershipId, body }),
                  key => replaceEmployeeBranchRoles(revision, key, detail.membershipId, body),
                  `Branch roles updated for ${detail.displayName} at ${detail.branchName}. Active sessions revoked.`,
                  () => { setSelectedBranchRoleIds(null); setReason(''); },
                );
              }}
            >
              {busy ? 'Saving…' : 'Save branch roles'}
            </button>
          </fieldset>

          <fieldset disabled={busy || detail.isSelf || !detail.boundedAssignment} className="space-y-4 rounded border border-border bg-card p-4">
            <legend className="px-1 text-xs font-semibold">Organization-scoped roles (explicit org authority)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {activeRoles.map(r => (
                <label key={r.id} className="rounded border border-border bg-background p-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={currentOrgRoleIds.includes(r.id)}
                    onChange={e => {
                      onDirtyChange?.(true);
                      setSelectedOrgRoleIds(
                        e.target.checked
                          ? [...currentOrgRoleIds, r.id]
                          : currentOrgRoleIds.filter(id => id !== r.id),
                      );
                    }}
                  />{' '}
                  <strong>{r.name}</strong> {r.isTemplate ? '(template)' : '(custom)'}
                  <div className="mt-1 font-mono text-[11px] text-muted-foreground">{r.permissionCodes.join(', ')}</div>
                </label>
              ))}
            </div>
            <div className="text-xs text-muted-foreground">
              Added: {addedOrgCodes.join(', ') || 'None'} · Removed: {removedOrgCodes.join(', ') || 'None'}
            </div>
            <label className="block space-y-1 text-xs font-semibold">
              Change reason
              <input className={INPUT_CLASS} maxLength={500} value={reason} onChange={e => { onDirtyChange?.(true); setReason(e.target.value); }} placeholder="Explain this organization role change" />
            </label>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              className={BTN_PRIMARY}
              onClick={() => {
                if (!confirm('Replace organization-scoped roles? The employee\'s active session will be invalidated immediately.')) return;
                const body = { expectedVersion: detail.membershipVersion, branchId: null, roleIds: currentOrgRoleIds, protectedMode, reason: reason.trim() };
                void runMutation(
                  JSON.stringify({ op: 'org-roles', id: detail.membershipId, body }),
                  key => replaceEmployeeOrgRoles(revision, key, detail.membershipId, body),
                  `Organization roles updated for ${detail.displayName}. Active sessions revoked.`,
                  () => { setSelectedOrgRoleIds(null); setReason(''); },
                );
              }}
            >
              {busy ? 'Saving…' : 'Save organization roles'}
            </button>
          </fieldset>
        </div>
      )}

      {tab === 'branches' && (
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Removing branch access revokes all branch role bindings and individual branch grants at that site (requires explicit <code>REVOKE</code> scope).
          </p>
          <label className="block max-w-md space-y-1 text-xs font-semibold">
            Change reason
            <input className={INPUT_CLASS} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for branch access change" />
          </label>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="px-3 py-2">Branch</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Employee access</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {detail.assignedBranches.map(b => (
                <tr key={b.id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2 font-semibold">{b.name}</td>
                  <td className="px-3 py-2">{b.active ? 'Active' : 'Inactive'}</td>
                  <td className="px-3 py-2">{b.member ? 'Assigned' : 'Not assigned'}</td>
                  <td className="px-3 py-2">
                    {!detail.isSelf && detail.boundedAssignment && b.active && (
                      <button
                        type="button"
                        disabled={busy || !reason.trim()}
                        className={BTN_SECONDARY}
                        onClick={() => {
                          if (!confirm(`${b.member ? 'Remove' : 'Grant'} access to ${b.name} for ${detail.displayName}?`)) return;
                          const body = { branchId: b.id, enabled: !b.member, reason: reason.trim() };
                          void runMutation(
                            JSON.stringify({ op: 'branch-access', id: detail.membershipId, body }),
                            key => setEmployeeBranchAccess(revision, key, detail.membershipId, body),
                            `Branch access ${b.member ? 'removed' : 'granted'} for ${b.name}.`,
                            () => setReason(''),
                          );
                        }}
                      >
                        {b.member ? 'Remove branch' : 'Assign branch'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'grants' && (
        <div className="space-y-4">
          {!detail.isSelf && detail.boundedAssignment && (
            <form
              className="grid gap-3 rounded border border-border bg-card p-4 sm:grid-cols-3"
              onSubmit={e => {
                e.preventDefault();
                if (!grantCode || !reason.trim()) return;
                const body = {
                  branchId: grantScope === 'ORG' ? null : inspectBranchId,
                  code: grantCode,
                  protectedMode,
                  reason: reason.trim(),
                };
                void runMutation(
                  JSON.stringify({ op: 'grant', id: detail.membershipId, body }),
                  key => grantEmployeePermission(revision, key, detail.membershipId, body),
                  `Granted ${grantCode} to ${detail.displayName}.`,
                  () => { setGrantCode(''); setReason(''); },
                );
              }}
            >
              <fieldset disabled={busy} className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
                <legend className="sr-only">Grant individual permission</legend>
                <label className="space-y-1 text-xs font-semibold">
                  Scope
                  <select className={INPUT_CLASS} value={grantScope} onChange={e => { setGrantScope(e.target.value as 'BRANCH' | 'ORG'); setGrantCode(''); }}>
                    <option value="BRANCH">Branch ({detail.branchName})</option>
                    <option value="ORG">Organization</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">
                  Permission ({protectedMode ? 'ordinary + protected' : 'ordinary only'})
                  <select className={INPUT_CLASS} required value={grantCode} onChange={e => setGrantCode(e.target.value)}>
                    <option value="">Select permission…</option>
                    {assignableForGrant.map(p => (
                      <option key={p.code} value={p.code}>
                        {p.displayName} ({p.code} · {p.classification})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold sm:col-span-3">
                  Reason
                  <input className={INPUT_CLASS} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
                </label>
                <div className="sm:col-span-3">
                  <button type="submit" disabled={busy || !grantCode || !reason.trim()} className={BTN_PRIMARY}>
                    {busy ? 'Saving…' : 'Add individual grant'}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
          <div className="overflow-x-auto rounded border border-border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-background">
                <tr className="border-b border-border">
                  <th className="px-3 py-2">Permission</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {detail.individualGrants.map(g => (
                  <tr key={g.id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono">{g.code}</td>
                    <td className="px-3 py-2">{g.branchName ?? 'Organization'}</td>
                    <td className="px-3 py-2">{g.active ? 'Active' : 'Revoked'}</td>
                    <td className="px-3 py-2">{g.reason}{g.revokeReason ? ` (Revoked: ${g.revokeReason})` : ''}</td>
                    <td className="px-3 py-2">
                      {g.active && !detail.isSelf && detail.boundedAssignment && (
                        actionTargetId === g.id ? (
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              aria-label="Revocation reason"
                              className="rounded border border-border bg-background px-2 py-1 text-xs"
                              value={actionReason}
                              onChange={e => setActionReason(e.target.value)}
                              placeholder="Reason"
                            />
                            <button
                              type="button"
                              disabled={busy || !actionReason.trim()}
                              className={BTN_PRIMARY}
                              onClick={() => {
                                const body = { expectedVersion: g.version, protectedMode, reason: actionReason.trim() };
                                void runMutation(
                                  JSON.stringify({ op: 'revoke-grant', id: g.id, body }),
                                  key => revokeEmployeePermission(revision, key, g.id, body),
                                  `Revoked individual grant ${g.code}. Active sessions revoked.`,
                                  () => { setActionTargetId(null); setActionReason(''); },
                                );
                              }}
                            >
                              Confirm
                            </button>
                            <button type="button" className={BTN_SECONDARY} onClick={() => setActionTargetId(null)}>Cancel</button>
                          </div>
                        ) : (
                          <button type="button" className={BTN_SECONDARY} onClick={() => { setActionTargetId(g.id); setActionReason(''); }}>
                            Revoke
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
                {detail.individualGrants.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-3 text-muted-foreground">No individual permission grants recorded.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'restrictions' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            An explicit <strong>DENY</strong> always overrides role and individual grants. Organization DENY applies across all branches; branch DENY applies only at the selected branch. Removing a DENY requires both <code>RELAX</code> and <code>GRANT</code> authority.
          </p>
          {!detail.isSelf && detail.boundedAssignment && (
            <form
              className="grid gap-3 rounded border border-border bg-card p-4 sm:grid-cols-3"
              onSubmit={e => {
                e.preventDefault();
                if (!restrictCode || !reason.trim()) return;
                const body = {
                  branchId: restrictScope === 'ORG' ? null : inspectBranchId,
                  code: restrictCode,
                  protectedMode,
                  reason: reason.trim(),
                };
                void runMutation(
                  JSON.stringify({ op: 'add-restriction', id: detail.membershipId, body }),
                  key => addPermissionRestriction(revision, key, detail.membershipId, body),
                  `Added explicit DENY on ${restrictCode} (${restrictScope === 'ORG' ? 'organization-wide' : detail.branchName}). Active sessions revoked.`,
                  () => { setRestrictCode(''); setReason(''); },
                );
              }}
            >
              <fieldset disabled={busy} className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
                <legend className="sr-only">Add permission restriction</legend>
                <label className="space-y-1 text-xs font-semibold">
                  Scope
                  <select className={INPUT_CLASS} value={restrictScope} onChange={e => { setRestrictScope(e.target.value as 'BRANCH' | 'ORG'); setRestrictCode(''); }}>
                    <option value="BRANCH">Branch ({detail.branchName})</option>
                    <option value="ORG">Organization-wide</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">
                  Permission to DENY
                  <select className={INPUT_CLASS} required value={restrictCode} onChange={e => setRestrictCode(e.target.value)}>
                    <option value="">Select permission…</option>
                    {assignableForRestrict.map(p => (
                      <option key={p.code} value={p.code}>
                        {p.displayName} ({p.code} · {p.classification})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold sm:col-span-3">
                  Reason
                  <input className={INPUT_CLASS} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
                </label>
                <div className="sm:col-span-3">
                  <button type="submit" disabled={busy || !restrictCode || !reason.trim()} className={BTN_PRIMARY}>
                    {busy ? 'Saving…' : 'Add DENY restriction'}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
          <div className="overflow-x-auto rounded border border-border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-background">
                <tr className="border-b border-border">
                  <th className="px-3 py-2">Permission</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {detail.restrictions.map(r => (
                  <tr key={r.id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono">{r.code}</td>
                    <td className="px-3 py-2">{r.branchName ?? 'Organization-wide'}</td>
                    <td className="px-3 py-2">{r.active ? 'Active DENY' : 'Removed'}</td>
                    <td className="px-3 py-2">{r.reason}{r.removeReason ? ` (Removed: ${r.removeReason})` : ''}</td>
                    <td className="px-3 py-2">
                      {r.active && !detail.isSelf && detail.boundedAssignment && (
                        actionTargetId === r.id ? (
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              aria-label="Removal reason"
                              className="rounded border border-border bg-background px-2 py-1 text-xs"
                              value={actionReason}
                              onChange={e => setActionReason(e.target.value)}
                              placeholder="Reason"
                            />
                            <button
                              type="button"
                              disabled={busy || !actionReason.trim()}
                              className={BTN_PRIMARY}
                              onClick={() => {
                                const body = { expectedVersion: r.version, protectedMode, reason: actionReason.trim() };
                                void runMutation(
                                  JSON.stringify({ op: 'remove-restriction', id: r.id, body }),
                                  key => removePermissionRestriction(revision, key, r.id, body),
                                  `Removed restriction on ${r.code}. Active sessions revoked.`,
                                  () => { setActionTargetId(null); setActionReason(''); },
                                );
                              }}
                            >
                              Confirm
                            </button>
                            <button type="button" className={BTN_SECONDARY} onClick={() => setActionTargetId(null)}>Cancel</button>
                          </div>
                        ) : (
                          <button type="button" className={BTN_SECONDARY} onClick={() => { setActionTargetId(r.id); setActionReason(''); }}>
                            Remove restriction
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
                {detail.restrictions.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-3 text-muted-foreground">No explicit permission restrictions recorded.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
