'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@/lib/api/session';
import {
  AccessApiError,
  copyAccessRole,
  createAccessRole,
  fetchAccessHistory,
  fetchAccessOverview,
  fetchAccessRoles,
  fetchAssignmentScopes,
  fetchRoleImpact,
  formatAccessError,
  formatModuleLabel,
  groupByModule,
  setAccessRoleActive,
  updateAccessRole,
  type AccessRoleSummaryDto,
} from './access-api';
import { AccessReauthPrompt } from './access-reauth';

const INPUT_CLASS =
  'w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const BTN_PRIMARY =
  'cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-90 disabled:opacity-60';
const BTN_SECONDARY =
  'cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-card disabled:opacity-50';

type Tab = 'roles' | 'impact' | 'scopes' | 'history';

export function RolesPermissions({
  revision,
  onSessionUpdate,
  onDirtyChange,
}: {
  revision: string;
  onSessionUpdate?: (next: Session) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('roles');
  const [mode, setMode] = useState<'list' | 'create' | 'edit' | 'copy'>('list');
  const [activeRole, setActiveRole] = useState<AccessRoleSummaryDto | null>(null);
  const [impactRoleId, setImpactRoleId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [protectedMode, setProtectedMode] = useState(false);
  const [reason, setReason] = useState('');
  const [statusRoleId, setStatusRoleId] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [search, setSearch] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const pendingKey = useRef<{ fp: string; key: string } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['access', revision, 'overview'],
    queryFn: ({ signal }) => fetchAccessOverview(revision, signal),
    gcTime: 0,
  });
  const rolesQuery = useQuery({
    queryKey: ['access', revision, 'roles'],
    queryFn: ({ signal }) => fetchAccessRoles(revision, signal),
    gcTime: 0,
  });
  const scopesQuery = useQuery({
    queryKey: ['access', revision, 'scopes'],
    enabled: tab === 'scopes',
    queryFn: ({ signal }) => fetchAssignmentScopes(revision, undefined, signal),
    gcTime: 0,
  });
  const impactQuery = useQuery({
    queryKey: ['access', revision, 'impact', impactRoleId],
    enabled: tab === 'impact' && impactRoleId != null,
    queryFn: ({ signal }) => fetchRoleImpact(revision, impactRoleId!, signal),
    gcTime: 0,
  });
  const historyQuery = useQuery({
    queryKey: ['access', revision, 'history'],
    enabled: tab === 'history',
    queryFn: ({ signal }) => fetchAccessHistory(revision, { limit: 50 }, signal),
    gcTime: 0,
  });

  const overview = overviewQuery.data;
  const roles = rolesQuery.data ?? [];
  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (overview?.permissions ?? []).filter(
      p => !q || p.code.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q) || p.module.toLowerCase().includes(q),
    );
  }, [overview?.permissions, search]);
  const groupedCatalog = useMemo(() => groupByModule(filteredCatalog), [filteredCatalog]);

  const templates = roles.filter(r => r.isTemplate);
  const customRoles = roles.filter(r => !r.isTemplate);

  const startCreate = () => {
    setMode('create');
    setActiveRole(null);
    setName('');
    setDescription('');
    setSelectedCodes(['workspace.read']);
    setProtectedMode(false);
    setReason('');
    setNotice(null);
    onDirtyChange?.(false);
  };
  const startEdit = (r: AccessRoleSummaryDto) => {
    setMode('edit');
    setActiveRole(r);
    setName(r.name);
    setDescription(r.description ?? '');
    setSelectedCodes([...r.permissionCodes]);
    setProtectedMode(false);
    setReason('');
    setNotice(null);
    onDirtyChange?.(false);
  };
  const startCopy = (r: AccessRoleSummaryDto) => {
    setMode('copy');
    setActiveRole(r);
    setName(r.name + ' (Custom)');
    setDescription(r.description ?? '');
    setSelectedCodes([...r.permissionCodes]);
    setProtectedMode(false);
    setReason('');
    setNotice(null);
    onDirtyChange?.(false);
  };

  const runMutation = async (fp: string, fn: (key: string) => Promise<unknown>, successText: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    if (pendingKey.current?.fp !== fp) pendingKey.current = { fp, key: crypto.randomUUID() };
    try {
      await fn(pendingKey.current.key);
      pendingKey.current = null;
      setMode('list');
      setActiveRole(null);
      setReason('');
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

  const added = activeRole && mode === 'edit' ? selectedCodes.filter(c => !activeRole.permissionCodes.includes(c)) : selectedCodes;
  const removed = activeRole && mode === 'edit' ? activeRole.permissionCodes.filter(c => !selectedCodes.includes(c)) : [];

  return (
    <section aria-label="Roles & Permissions" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-2" aria-label="Roles & Permissions tabs">
          {([
            ['roles', 'Roles'],
            ['impact', 'Role assignments'],
            ['scopes', 'Assignment authority'],
            ['history', 'Access change history'],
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
                setMode('list');
                setNotice(null);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        {tab === 'roles' && mode === 'list' && overview?.boundedAssignment && (
          <div className="flex gap-2">
            <button type="button" className={BTN_SECONDARY} onClick={() => setNeedsReauth(v => !v)}>
              {needsReauth ? 'Hide MFA prompt' : 'Re-verify MFA'}
            </button>
            <button type="button" className={BTN_PRIMARY} onClick={startCreate}>Create role</button>
          </div>
        )}
      </div>

      {overview && !overview.boundedAssignment && (
        <p role="note" className="rounded border border-amber-700/40 bg-amber-50 px-3 py-2 text-xs text-[#92400E]">
          Bounded assignment (D-7) is not enabled for this laboratory yet. Use verified setup (<code>ACCESS_SCOPE</code>) to enable D-7 bounded role management.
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

      {needsReauth && (
        <AccessReauthPrompt
          revision={revision}
          onVerified={next => {
            setNeedsReauth(false);
            onSessionUpdate?.(next);
            setNotice({ kind: 'success', text: 'Authenticator verified for 5 minutes. Retry your change.' });
          }}
        />
      )}

      {tab === 'roles' && mode === 'list' && (
        <div className="space-y-4">
          {rolesQuery.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">Loading roles…</p>
          ) : (
            <>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Custom laboratory roles ({customRoles.length})</h3>
                {customRoles.length === 0 ? (
                  <p className="rounded border border-border bg-card p-3 text-xs text-muted-foreground">
                    No custom roles created yet. Create a role or copy a predefined template.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-border bg-card">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-background">
                        <tr className="border-b border-border">
                          <th className="px-3 py-2">Role</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Assignments</th>
                          <th className="px-3 py-2">Permissions</th>
                          <th className="px-3 py-2">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customRoles.map(r => (
                          <tr key={r.id} className="border-b border-border last:border-b-0">
                            <td className="px-3 py-2">
                              <div className="font-semibold">{r.name}</div>
                              {r.description && <div className="text-muted-foreground">{r.description}</div>}
                            </td>
                            <td className="px-3 py-2">{r.active ? 'Active' : 'Inactive'}</td>
                            <td className="px-3 py-2 tabular-nums">{r.assignmentCount}</td>
                            <td className="px-3 py-2 font-mono">{r.permissionCodes.join(', ')}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-2">
                                {overview?.boundedAssignment && (
                                  <button type="button" className={BTN_SECONDARY} onClick={() => startEdit(r)}>Edit</button>
                                )}
                                <button type="button" className={BTN_SECONDARY} onClick={() => { setImpactRoleId(r.id); setTab('impact'); }}>
                                  Assignments
                                </button>
                                {overview?.boundedAssignment && (
                                  <button type="button" className={BTN_SECONDARY} onClick={() => startCopy(r)}>Copy</button>
                                )}
                                {overview?.boundedAssignment && (
                                  statusRoleId === r.id ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      <input
                                        aria-label="Status change reason"
                                        className="rounded border border-border bg-background px-2 py-1 text-xs"
                                        placeholder="Reason"
                                        value={statusReason}
                                        onChange={e => setStatusReason(e.target.value)}
                                      />
                                      <button
                                        type="button"
                                        disabled={busy || !statusReason.trim()}
                                        className={BTN_PRIMARY}
                                        onClick={() => {
                                          const body = { expectedVersion: r.version, active: !r.active, protectedMode, reason: statusReason.trim() };
                                          void runMutation(
                                            JSON.stringify({ op: 'role-active', id: r.id, body }),
                                            key => setAccessRoleActive(revision, key, r.id, body),
                                            `Role ${r.name} ${r.active ? 'deactivated' : 'reactivated'}.`,
                                          );
                                          setStatusRoleId(null);
                                          setStatusReason('');
                                        }}
                                      >
                                        Confirm
                                      </button>
                                      <button type="button" className={BTN_SECONDARY} onClick={() => { setStatusRoleId(null); setStatusReason(''); }}>
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      className={BTN_SECONDARY}
                                      onClick={() => { setStatusRoleId(r.id); setStatusReason(''); }}
                                    >
                                      {r.active ? 'Deactivate' : 'Reactivate'}
                                    </button>
                                  )
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Predefined role templates ({templates.length})</h3>
                <div className="overflow-x-auto rounded border border-border bg-card">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-background">
                      <tr className="border-b border-border">
                        <th className="px-3 py-2">Template</th>
                        <th className="px-3 py-2">Assignments</th>
                        <th className="px-3 py-2">Permissions</th>
                        <th className="px-3 py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {templates.map(r => (
                        <tr key={r.id} className="border-b border-border last:border-b-0">
                          <td className="px-3 py-2 font-semibold">{r.name}</td>
                          <td className="px-3 py-2 tabular-nums">{r.assignmentCount}</td>
                          <td className="px-3 py-2 font-mono">{r.permissionCodes.join(', ')}</td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-2">
                              <button type="button" className={BTN_SECONDARY} onClick={() => { setImpactRoleId(r.id); setTab('impact'); }}>
                                Assignments
                              </button>
                              {overview?.boundedAssignment && r.name !== 'Organization owner' && (
                                <button type="button" className={BTN_SECONDARY} onClick={() => startCopy(r)}>
                                  Copy to custom role
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'roles' && mode !== 'list' && (
        <form
          className="space-y-4 rounded border border-border bg-card p-4"
          onSubmit={e => {
            e.preventDefault();
            if (!name.trim() || !reason.trim()) return;
            if (mode === 'copy' && activeRole) {
              const body = { sourceRoleId: activeRole.id, name: name.trim(), description: description.trim() || undefined, protectedMode, reason: reason.trim() };
              void runMutation(
                JSON.stringify({ op: 'copy', body }),
                key => copyAccessRole(revision, key, body),
                `Created custom role ${body.name} copied from ${activeRole.name}.`,
              );
              return;
            }
            if (mode === 'edit' && activeRole) {
              if (!confirm(`Update shared role ${activeRole.name} (${activeRole.assignmentCount} assignment(s))? Affected sessions will be invalidated immediately.`)) return;
              const body = {
                expectedVersion: activeRole.version,
                name: name.trim(),
                description: description.trim() || undefined,
                permissionCodes: selectedCodes,
                protectedMode,
                reason: reason.trim(),
              };
              void runMutation(
                JSON.stringify({ op: 'update-role', id: activeRole.id, body }),
                key => updateAccessRole(revision, key, activeRole.id, body),
                `Updated role ${body.name}. Affected employee sessions revoked.`,
              );
              return;
            }
            const body = { name: name.trim(), description: description.trim() || undefined, permissionCodes: selectedCodes, protectedMode, reason: reason.trim() };
            void runMutation(
              JSON.stringify({ op: 'create-role', body }),
              key => createAccessRole(revision, key, body),
              `Created custom role ${body.name}.`,
            );
          }}
        >
          <fieldset disabled={busy} className="space-y-4">
            <legend className="text-base font-semibold">
              {mode === 'create' ? 'Create custom role' : mode === 'copy' ? `Copy template: ${activeRole?.name}` : `Edit role: ${activeRole?.name}`}
            </legend>
            {mode === 'edit' && activeRole && (
              <p className="text-xs text-muted-foreground">
                This role currently has <strong>{activeRole.assignmentCount}</strong> assignment(s). All affected employees (including inactive/dormant) are validated atomically before any update is committed.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold">
                Role name
                <input className={INPUT_CLASS} required maxLength={80} value={name} onChange={e => { onDirtyChange?.(true); setName(e.target.value); }} />
              </label>
              <label className="space-y-1 text-xs font-semibold">
                Description (optional)
                <input className={INPUT_CLASS} maxLength={320} value={description} onChange={e => { onDirtyChange?.(true); setDescription(e.target.value); }} />
              </label>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <input type="checkbox" checked={protectedMode} onChange={e => setProtectedMode(e.target.checked)} />
              Protected assignment mode (allows selecting protected codes if you hold explicit protected authority + fresh MFA)
            </label>

            {mode !== 'copy' && (
              <div className="space-y-3">
                <input
                  type="search"
                  aria-label="Search permissions"
                  className="max-w-sm rounded border border-border bg-background px-3 py-1.5 text-sm"
                  placeholder="Filter permissions…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
                {groupedCatalog.map(([mod, items]) => (
                  <div key={mod} className="rounded border border-border bg-background p-3">
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{formatModuleLabel(mod)}</h4>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {items.map(p => {
                        const disabled = !p.assignable || (p.classification === 'PROTECTED' && !protectedMode);
                        return (
                          <label key={p.code} className={`rounded border border-border p-2 text-xs ${disabled ? 'opacity-60' : 'bg-card'}`}>
                            <input
                              type="checkbox"
                              disabled={disabled}
                              checked={selectedCodes.includes(p.code)}
                              onChange={e => {
                                onDirtyChange?.(true);
                                setSelectedCodes(prev => e.target.checked ? [...prev, p.code] : prev.filter(c => c !== p.code));
                              }}
                            />{' '}
                            <strong>{p.displayName}</strong> <span className="font-mono text-[11px]">({p.code})</span> · {p.classification} · {p.scope}
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {!p.assignable ? 'Reserved / unimplemented — never assignable.' : p.description}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="rounded border border-border bg-background p-2.5 text-xs">
                  <strong>Preview diff:</strong> Added: {added.join(', ') || 'None'} · Removed: {removed.join(', ') || 'None'}
                </div>
              </div>
            )}

            <label className="block space-y-1 text-xs font-semibold">
              Change reason
              <input className={INPUT_CLASS} required maxLength={500} value={reason} onChange={e => { onDirtyChange?.(true); setReason(e.target.value); }} />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || !name.trim() || !reason.trim() || (mode !== 'copy' && selectedCodes.length === 0)} className={BTN_PRIMARY}>
                {busy ? 'Saving…' : mode === 'create' ? 'Save role' : mode === 'copy' ? 'Create copied role' : 'Save changes'}
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => { setMode('list'); onDirtyChange?.(false); }}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {tab === 'impact' && (
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <label className="block max-w-sm space-y-1 text-xs font-semibold">
            Select role to inspect assignments
            <select className={INPUT_CLASS} value={impactRoleId ?? ''} onChange={e => setImpactRoleId(e.target.value || null)}>
              <option value="">Choose a role…</option>
              {roles.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.assignmentCount} binding{r.assignmentCount === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          </label>
          {impactRoleId && (impactQuery.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">Loading assignments…</p>
          ) : (impactQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">This role is not currently assigned to any employee.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-3 py-2">Employee</th>
                  <th className="px-3 py-2">Membership</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Branch status</th>
                </tr>
              </thead>
              <tbody>
                {(impactQuery.data ?? []).map((b, idx) => (
                  <tr key={`${b.membershipId}-${b.branchId ?? 'org'}-${idx}`} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-semibold">{b.displayName} ({b.login})</td>
                    <td className="px-3 py-2">{b.memberActive ? 'Active' : 'Inactive / dormant'}</td>
                    <td className="px-3 py-2">{b.scope === 'ORGANIZATION' ? 'Organization' : `Branch: ${b.branchName}`}</td>
                    <td className="px-3 py-2">{b.scope === 'ORGANIZATION' ? '—' : b.branchActive ? 'Active' : 'Closed'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      )}

      {tab === 'scopes' && (
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Your explicit bounded assignment scopes are listed below. Assignment authority never grants operational access, never covers newly created branches automatically, and can only be modified through the independently verified setup/recovery procedure (<code>ACCESS_SCOPE</code>).
          </p>
          {scopesQuery.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">Loading assignment authority…</p>
          ) : (scopesQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No explicit bounded assignment scopes are configured for your account.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-3 py-2">Permission</th>
                    <th className="px-3 py-2">Class</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Scope</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {(scopesQuery.data ?? []).map(s => (
                    <tr key={s.id} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2"><strong>{s.displayName}</strong> <span className="font-mono text-[11px]">({s.code})</span></td>
                      <td className="px-3 py-2">{s.classification}</td>
                      <td className="px-3 py-2 font-semibold">{s.action}</td>
                      <td className="px-3 py-2">{s.branchName ?? 'Organization'}</td>
                      <td className="px-3 py-2">{s.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="overflow-x-auto rounded border border-border bg-card">
          {historyQuery.isPending ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">Loading access change history…</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-background">
                <tr className="border-b border-border">
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Entity</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {(historyQuery.data ?? []).map(h => (
                  <tr key={h.id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 tabular-nums">{h.createdAt}</td>
                    <td className="px-3 py-2 font-semibold">{h.action}</td>
                    <td className="px-3 py-2">{h.actorKind}</td>
                    <td className="px-3 py-2">{h.targetScope}</td>
                    <td className="px-3 py-2">{h.entityType}</td>
                    <td className="px-3 py-2 font-mono break-all">{h.changesJson}</td>
                  </tr>
                ))}
                {(historyQuery.data ?? []).length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-3 text-muted-foreground">No access change events recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
