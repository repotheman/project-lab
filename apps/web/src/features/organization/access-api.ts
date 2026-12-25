import { z } from 'zod';

export class AccessApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(code ?? 'Access management request failed');
  }
}

async function readProblemCode(response: Response): Promise<string | undefined> {
  try {
    const data = (await response.json()) as { code?: unknown };
    return typeof data.code === 'string' ? data.code : undefined;
  } catch {
    return undefined;
  }
}

async function fetchCsrf(): Promise<string> {
  const res = await fetch('/api/v1/auth/csrf', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new AccessApiError(res.status, await readProblemCode(res));
  const data = (await res.json()) as { token?: unknown };
  if (typeof data.token !== 'string' || !data.token) throw new AccessApiError(403, 'CSRF_MISSING');
  return data.token;
}

async function getJson(path: string, revision: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch('/api/v1/access/' + path, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'X-Context-Revision': revision },
    signal: signal ?? AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new AccessApiError(res.status, await readProblemCode(res));
  return res.json() as Promise<unknown>;
}

async function mutateJson(
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  revision: string,
  body: unknown,
  key: string,
): Promise<{ id: string; command: string }> {
  const csrf = await fetchCsrf();
  const res = await fetch('/api/v1/access/' + path, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Context-Revision': revision,
      'X-CSRF-TOKEN': csrf,
      'Idempotency-Key': key,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new AccessApiError(res.status, await readProblemCode(res));
  return actionReceiptSchema.parse(await res.json());
}

export const actionReceiptSchema = z.object({ id: z.uuid(), command: z.string() });

export const permissionCatalogSchema = z.object({
  code: z.string(),
  module: z.string(),
  displayName: z.string(),
  description: z.string(),
  classification: z.enum(['ORDINARY', 'PROTECTED', 'RESERVED']),
  scope: z.enum(['BRANCH', 'EITHER', 'ORGANIZATION']),
  assignable: z.boolean(),
  requiresMfa: z.boolean(),
  actorOrgActions: z.array(z.string()),
  actorBranchActions: z.array(z.string()),
});

export const accessOverviewSchema = z.object({
  boundedAssignment: z.boolean(),
  permissions: z.array(permissionCatalogSchema),
});

export const assignmentScopeSchema = z.object({
  id: z.uuid(),
  administratorId: z.uuid(),
  branchId: z.uuid().nullable(),
  branchName: z.string().nullable(),
  code: z.string(),
  displayName: z.string(),
  classification: z.string(),
  action: z.enum(['GRANT', 'REVOKE', 'RESTRICT', 'RELAX']),
  enabled: z.boolean(),
  reason: z.string(),
  createdAt: z.string(),
});

export const roleSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullish(),
  active: z.boolean(),
  isTemplate: z.boolean(),
  privileged: z.boolean(),
  version: z.number(),
  assignmentCount: z.number(),
  permissionCodes: z.array(z.string()),
});

export const roleImpactSchema = z.object({
  membershipId: z.uuid(),
  displayName: z.string(),
  login: z.string(),
  memberActive: z.boolean(),
  scope: z.enum(['BRANCH', 'ORGANIZATION']),
  branchId: z.uuid().nullable(),
  branchName: z.string().nullable(),
  branchActive: z.boolean(),
});

export const effectiveAccessSchema = z.object({
  membershipId: z.uuid(),
  login: z.string(),
  displayName: z.string(),
  membershipActive: z.boolean(),
  membershipVersion: z.number(),
  branchId: z.uuid(),
  branchName: z.string(),
  branchActive: z.boolean(),
  branchMember: z.boolean(),
  authorizationVersion: z.number(),
  boundedAssignment: z.boolean(),
  isSelf: z.boolean(),
  assignedBranches: z.array(z.object({
    id: z.uuid(),
    name: z.string(),
    active: z.boolean(),
    member: z.boolean(),
  })),
  organizationRoles: z.array(roleSummarySchema),
  branchRoles: z.array(roleSummarySchema),
  individualGrants: z.array(z.object({
    id: z.uuid(),
    branchId: z.uuid().nullable(),
    branchName: z.string().nullable(),
    code: z.string(),
    active: z.boolean(),
    version: z.number(),
    reason: z.string(),
    createdAt: z.string(),
    revokedAt: z.string().nullable(),
    revokeReason: z.string().nullable(),
  })),
  restrictions: z.array(z.object({
    id: z.uuid(),
    branchId: z.uuid().nullable(),
    branchName: z.string().nullable(),
    code: z.string(),
    active: z.boolean(),
    version: z.number(),
    reason: z.string(),
    createdAt: z.string(),
    removedAt: z.string().nullable(),
    removeReason: z.string().nullable(),
  })),
  permissions: z.array(z.object({
    code: z.string(),
    module: z.string(),
    displayName: z.string(),
    description: z.string(),
    classification: z.enum(['ORDINARY', 'PROTECTED', 'RESERVED']),
    scope: z.enum(['BRANCH', 'EITHER', 'ORGANIZATION']),
    assignable: z.boolean(),
    requiresMfa: z.boolean(),
    effectiveAllowed: z.boolean(),
    effectiveDenied: z.boolean(),
    sources: z.array(z.string()),
    deniedBy: z.array(z.string()),
    explanation: z.string(),
    actorAssignableActions: z.array(z.string()),
  })),
  targetAssignmentScopes: z.array(assignmentScopeSchema),
});

export const accessAuditSchema = z.object({
  id: z.uuid(),
  branchId: z.uuid().nullable(),
  actorKind: z.string(),
  actorId: z.uuid().nullable(),
  targetScope: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.uuid(),
  changesJson: z.string(),
  createdAt: z.string(),
});

export type PermissionCatalogDto = z.infer<typeof permissionCatalogSchema>;
export type AccessOverviewDto = z.infer<typeof accessOverviewSchema>;
export type AssignmentScopeDto = z.infer<typeof assignmentScopeSchema>;
export type AccessRoleSummaryDto = z.infer<typeof roleSummarySchema>;
export type AccessRoleImpactDto = z.infer<typeof roleImpactSchema>;
export type EffectiveAccessDto = z.infer<typeof effectiveAccessSchema>;
export type AccessAuditDto = z.infer<typeof accessAuditSchema>;

export function formatAccessError(err: unknown): string {
  if (!(err instanceof AccessApiError)) return 'Network error. Your entered values are preserved; retry unchanged.';
  switch (err.code) {
    case 'FRESH_MFA_REQUIRED': return 'Fresh authenticator verification (TOTP) is required. Re-verify below and retry.';
    case 'MFA_REQUIRED': return 'Target employee must have an active account and enrolled MFA for this permission.';
    case 'SELF_TARGET_FORBIDDEN': return 'Self-escalation and self-modification (including linked accounts) are forbidden.';
    case 'VERIFIED_PERSON_REQUIRED': return 'An authorized operator must verify the person identity before access can be managed.';
    case 'ASSIGNMENT_SCOPE_REQUIRED': return 'You lack explicit bounded assignment authority for that permission, action, and scope.';
    case 'PROTECTED_WORKFLOW_REQUIRED': return 'This permission is protected. Enable Protected assignment mode with fresh MFA and explicit authority.';
    case 'PERMISSION_NOT_ASSIGNABLE': return 'Reserved or unimplemented permissions can never be assigned.';
    case 'INVALID_PERMISSION_SCOPE': return 'Selected scope (organization vs branch) is incompatible with this permission.';
    case 'TEMPLATE_IMMUTABLE': return 'Predefined role templates cannot be edited or deactivated. Copy to a custom role first.';
    case 'LAST_EFFECTIVE_ADMIN': return 'Cannot remove or restrict the last effective administrator.';
    case 'BOUNDED_ASSIGNMENT_NOT_ENABLED': return 'Bounded assignment (D-7) is not enabled for this laboratory yet. Use verified setup (ACCESS_SCOPE) to enable.';
    case 'DUPLICATE_ACCESS_ENTRY': return 'That role name, grant, or restriction already exists.';
  }
  switch (err.status) {
    case 401: return 'Session expired or revoked. Sign in again.';
    case 403: return 'Access denied. Check your assignment authority, scope, and MFA status.';
    case 404: return 'Employee, role, branch, or grant not found in this organization.';
    case 409: return 'Conflict: concurrent update or duplicate entry. Reload before retrying.';
    case 422: return 'Check required fields, change reason, and selected permissions.';
    case 423: return 'Workstation is locked.';
    default: return 'Access request failed. Try again.';
  }
}

export async function fetchAccessOverview(rev: string, signal?: AbortSignal) {
  return accessOverviewSchema.parse(await getJson('permissions', rev, signal));
}
export async function fetchAssignmentScopes(rev: string, administratorId?: string, signal?: AbortSignal) {
  const qs = administratorId ? '?administratorId=' + encodeURIComponent(administratorId) : '';
  return z.array(assignmentScopeSchema).parse(await getJson('assignment-scopes' + qs, rev, signal));
}
export async function fetchAccessRoles(rev: string, signal?: AbortSignal) {
  return z.array(roleSummarySchema).parse(await getJson('roles', rev, signal));
}
export async function fetchRoleImpact(rev: string, roleId: string, signal?: AbortSignal) {
  return z.array(roleImpactSchema).parse(await getJson(`roles/${encodeURIComponent(roleId)}/impact`, rev, signal));
}
export async function fetchEffectiveAccess(rev: string, employeeId: string, branchId?: string, signal?: AbortSignal) {
  const qs = branchId ? '?branchId=' + encodeURIComponent(branchId) : '';
  return effectiveAccessSchema.parse(await getJson(`employees/${encodeURIComponent(employeeId)}/effective${qs}`, rev, signal));
}
export async function fetchAccessHistory(rev: string, filter: { membershipId?: string; roleId?: string; limit?: number }, signal?: AbortSignal) {
  const qs = new URLSearchParams({ limit: String(filter.limit ?? 50) });
  if (filter.membershipId) qs.set('membershipId', filter.membershipId);
  if (filter.roleId) qs.set('roleId', filter.roleId);
  return z.array(accessAuditSchema).parse(await getJson('history?' + qs.toString(), rev, signal));
}

export function createAccessRole(rev: string, key: string, body: {
  name: string; description?: string; permissionCodes: string[]; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', 'roles', rev, body, key);
}
export function updateAccessRole(rev: string, key: string, roleId: string, body: {
  expectedVersion: number; name: string; description?: string; permissionCodes: string[]; protectedMode: boolean; reason: string;
}) {
  return mutateJson('PUT', `roles/${encodeURIComponent(roleId)}`, rev, body, key);
}
export function copyAccessRole(rev: string, key: string, body: {
  sourceRoleId: string; name: string; description?: string; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', 'roles/copy', rev, body, key);
}
export function setAccessRoleActive(rev: string, key: string, roleId: string, body: {
  expectedVersion: number; active: boolean; protectedMode: boolean; reason: string;
}) {
  return mutateJson('PATCH', `roles/${encodeURIComponent(roleId)}/active`, rev, body, key);
}
export function setEmployeeBranchAccess(rev: string, key: string, employeeId: string, body: {
  branchId: string; enabled: boolean; reason: string;
}) {
  return mutateJson('POST', `employees/${encodeURIComponent(employeeId)}/branches`, rev, body, key);
}
export function replaceEmployeeBranchRoles(rev: string, key: string, employeeId: string, body: {
  expectedVersion: number; branchId: string; roleIds: string[]; protectedMode: boolean; reason: string;
}) {
  return mutateJson('PUT', `employees/${encodeURIComponent(employeeId)}/branch-roles`, rev, body, key);
}
export function replaceEmployeeOrgRoles(rev: string, key: string, employeeId: string, body: {
  expectedVersion: number; roleIds: string[]; protectedMode: boolean; reason: string;
}) {
  return mutateJson('PUT', `employees/${encodeURIComponent(employeeId)}/org-roles`, rev, body, key);
}
export function grantEmployeePermission(rev: string, key: string, employeeId: string, body: {
  branchId: string | null; code: string; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', `employees/${encodeURIComponent(employeeId)}/grants`, rev, body, key);
}
export function revokeEmployeePermission(rev: string, key: string, grantId: string, body: {
  expectedVersion: number; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', `grants/${encodeURIComponent(grantId)}/revoke`, rev, body, key);
}
export function addPermissionRestriction(rev: string, key: string, employeeId: string, body: {
  branchId: string | null; code: string; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', `employees/${encodeURIComponent(employeeId)}/restrictions`, rev, body, key);
}
export function removePermissionRestriction(rev: string, key: string, restrictionId: string, body: {
  expectedVersion: number; protectedMode: boolean; reason: string;
}) {
  return mutateJson('POST', `restrictions/${encodeURIComponent(restrictionId)}/remove`, rev, body, key);
}

export function groupByModule<T extends { module: string }>(items: ReadonlyArray<T>): Array<[string, T[]]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const bucket = map.get(item.module);
    if (bucket) bucket.push(item);
    else map.set(item.module, [item]);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
}

export function formatModuleLabel(mod: string): string {
  switch (mod) {
    case 'identity': return 'Identity & Workspace';
    case 'organization': return 'Administration & Organization';
    case 'patient': return 'Patients & Referring Doctors';
    case 'catalog': return 'Catalog, Packages & Pricing';
    case 'billing': return 'Billing & Discounts';
    case 'specimen': return 'Specimens (Reserved)';
    case 'laboratory': return 'Orders & Laboratory (Reserved)';
    case 'reporting': return 'Reports & Logos';
    case 'audit': return 'Audit (Reserved)';
    default: return mod;
  }
}
