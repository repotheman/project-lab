# Tenant and branch isolation

V43 and V44 enforce tenant and selected-branch ownership through composite foreign keys and forced ticket-bound RLS. Preview writes use the same connection as authorization. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

Organization is the security boundary. Cloud shares one schema. Local uses the same checks even with a single laboratory. Branches share patient identity, doctors and catalog. Visits through artifacts remain branch-owned. No interbranch specimen transfer. See [ownership dictionary](DATABASE_SCHEMA.md) and [permission evaluation](SECURITY_ARCHITECTURE.md).

## Approved bootstrap (Q01)

1. Separate deployment operator provisions organization, first active branch, verified owner identity, membership and scoped grants in a single audited transaction using a provisioning-only command. Establish tenant context for inserts. Require unique provisioning request and verified identity binding. Local installer follows the same process. No standing operator clinical membership.
2. Spring Security authenticates against global users through an identity-only connection and loads a server session. Store immutable principal ID and epoch. The global session role cannot query clinical tables. Reject inactive users and obsolete epochs.
3. Before tenant selection use a dedicated read-only identity resolver. Restricted SECURITY DEFINER function takes authenticated principal from trusted server context, returns only active membership IDs, organization labels and allowed branch IDs/labels. A dedicated NOLOGIN function owner reads the identity graph, selected user columns and tickets. V4 permits resolver row locks on organizations while denying updated values. The resolver has no clinical grants. Join active user → memberships → branch_memberships → active branches in same organization. Filter by principal inside function. Fix search_path to trusted schemas, fully qualify relations, forbid dynamic SQL, revoke PUBLIC execute and schema creation, grant execute only to identity resolver. No web-supplied user parameter. Alternative is separate maintained discovery projection with transactional revocation. Review spoofing risk of compromised backend before adoption.
4. Context selection takes membership and branch as hints. Resolve again, rotate session, store selection and opaque context revision. Reject stale browser tabs by matching revision on each business request. Never infer organization from object UUID. A multi-organization employee switches explicitly. No union across memberships.
5. Discover allowed pairs on login, explicit selection and GET /me. Select the sole pair automatically. Other calls resolve the current opaque server ticket and validate only its selected scope. Do not cache permissions until measured. In a new transaction verify the ticket, active membership, branch, grants and requested operation before installing transaction-local context. Lock affected grant roots against concurrent revocation for sensitive writes, including account epoch changes. Fail closed on disagreement. Clear request state even after failure.

~~~text
principal = identity.requireActiveSession()
scope = resolver.requireAllowed(principal, session.selection, request.contextRevision)
transaction.requiredOnFreshConnection {
  verified = verify_scope(serverTicket, request.contextRevision, action)
  requireMatch(verified, principal, scope)
  installTransactionLocal(verified.org, verified.branch, verified.actor, serverTicket, request.contextRevision)
  return module.executeScoped(scope, validatedCommand)
}
~~~

Keep the ticket server-side and exclude it from log fields. V5 compares all five settings with the active ticket on each statement. Application services still check the required permission for each operation. Use bound UUID strings and same physical connection for JDBC and Hibernate. Disable lazy SQL after transaction, tenant switching inside a transaction and unscoped entity caches. Reinstall for every independent transaction including retries and jobs. Never SET session scope. Roll back failed transactions, reset connection state on pool return, discard connections on reset failure. Test pool size one across success, exception, cancellation and timeout.

## Policy pattern

~~~sql
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
CREATE POLICY payments_scope ON payments FOR ALL TO lab_runtime
 USING (organization_id = nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id = nullif(current_setting('lab.branch',true),'')::uuid)
 WITH CHECK (organization_id = nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id = nullif(current_setting('lab.branch',true),'')::uuid);
CREATE POLICY payments_guard ON payments AS RESTRICTIVE TO lab_runtime
 USING ((SELECT public.valid_runtime_scope()))
 WITH CHECK ((SELECT public.valid_runtime_scope()));
GRANT SELECT, INSERT ON payments TO lab_runtime;
~~~

Missing or reset settings yield no matches, malformed UUID aborts. Apply organization predicate alone to O, id for organizations. Branch directory returns granted branches only through services. For S permit tenant defaults or selected branch on reads, separately restrict default writes to organization management and branch writes to that branch. Gate organization audit rows separately. Avoid permissive policy overlap. For consolidated reads authorize each requested branch, execute separately under its scope and merge allowed projections only. Reject unauthorized subsets. Show per-branch snapshot times. Branch grant administration operates in target context, initial branch assignment via audited narrow provisioning command.

Separate schema owner, Flyway migrator and protected backup operator from restricted non-owner runtime and worker. No superuser, BYPASSRLS, role escalation, TRUNCATE, DDL or untrusted function grants for application principals. FORCE subjects owners to policies but owners can change them. Superusers and BYPASSRLS bypass policies. Referential checks can leak existence through errors, so scope unique keys, enforce composite FKs and sanitize failures. Session settings are writable by SQL clients. RLS cannot compensate for arbitrary SQL execution. Review views for invoker rights. See [PostgreSQL policy limits](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

## Jobs and derived data

Use narrow worker-only claim function with dedicated NOLOGIN owner, jobs-only policies and fixed SQL as above. Select due or expired rows ordered by next_run,id with bounded FOR UPDATE SKIP LOCKED, assign new lease and return only job, tenant, branch, target and lease identifiers. Worker establishes fresh scope, validates target and initiating authority, then follows [release protocol](REPORT_ENGINE.md). No inherited request thread identity.

Resolve file metadata under scope before storage, bind key and checksum to owner and purpose. Reject caller paths. Include actor, organization, branch set, permission revision and filters in query keys. Abort old requests and discard late responses on context change. No shared PHI caches. Platform staff can see operational health only. No impersonation.

## Gate

For each O/B/S table and command exercise two tenants and sibling branches, missing scope, forged parent keys, denied native reads/writes, default rows, revoked actors, swapped file references, job reclaims and pagination counts. Assert no rows, writes, audit leakage or stale cached values escape. Inspect grants and policies as deployed. Block Phase 3 until [ISO tests](TESTING_STRATEGY.md) pass.

## Estimate isolation

Estimates, items and conversion links are B rows even before a patient exists. Resolve branch from active session membership. Scope history counts, expiry filters, downloads, review digests and replay to that branch. Organization patient access never grants estimate access. Reject foreign estimate IDs before repricing or registration linkage. Test two branches with identical numbers and swapped selection, invoice, PDF and order references.

## Organization administration

ADR-26 requires the relevant grant in every active branch for shared operations. Reads check current membership, permission, ticket and context. The branch directory returns only active sites where the actor has branch.read. A selected-site administrator cannot edit another branch by changing its URL. Choose that branch first. The narrow database operation locks administration per organization before acquiring share locks, validates authority again inside the command, and checks the surviving administrator before commit. Calls run with a fixed catalog search path. Runtime has no direct identity graph write grants. Operator provisioning is offline only. An issuing session retains the updated authority version after a successful administration write. Other selected sessions must authenticate again on version mismatch. Global identity and unrelated organizations remain intact.

## Mixed JDBC and JPA access

TenantTransactions establishes transaction-local scope on the connection used by Hibernate and Spring JDBC. Keep entity access inside that boundary. Opening a new connection or independent transaction loses the caller's scope. Map results before returning from the use case. Verify shared connection identity and rollback against PostgreSQL.

## Patient management

The active branch grant authorizes organization-scoped demographics and referring doctors. The selected branch is retained on the audit event. Never copy a patient to another branch for lookup. History remains independently branch-scoped. The V9 policies enforce the verified ticket and organization on counters, doctors, patients, contacts and revision snapshots.

## Phase 5A catalog isolation and explicit organization authority

Departments and test definitions are organization-owned resources with forced ticket-bound RLS (`organization_id = lab.org AND valid_runtime_scope()`). Read access (`GET /catalog/departments`, `GET /catalog/tests`) accepts either branch-scoped `catalog.read` or explicit organization-scoped `catalog.read`. Mutating operations (`POST`/`PATCH` on departments and tests) require **explicit** `organization_role_grants` membership holding `catalog.manage` verified via `verify_organization_scope`. Branch-scoped `catalog.manage` — even held across every active branch — never authorizes org-wide catalog writes.

`Session.scopes` exposes `organizationPermissions` separately from branch `permissions`. Organization-owned catalog mutations use `organization_idempotency_records` keyed by `(organization_id, actor_id, operation, request_key)` so retries from another authorized branch deduplicate safely without modifying branch-scoped `idempotency_records`. Audit records preserve `organization_id`, selected `branch_id`, and `changes.scope = "ORGANIZATION"`.

## Phase 5A.1 target — approved design, pending implementation

A membership belongs to one organization. Branch grants never aggregate into explicit organization rights. Check local restrictions even on organization fallback reads. Shared administration still requires wide management authority. Evaluate delegation independently for every affected branch and employee. Keep forced ticket-bound RLS and version checks. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

V14 restricts shadow comparisons to the current ticket's own active membership and selected branch. Branch-only grants cannot authorize an organization catalog edit. Staged rules invalidate existing authority versions, but do not change live permissions. Use existing access controls for any real suspension or revocation until coordinated cutover.

## Masters isolation

Each lab owns its codes, configuration values, schedules and revisions. A matching display code in another lab carries no identity or authority. Scope all reads, references, locks, history, previews, exports and cache keys by the verified tenant and applicable branch and revision. An allowed branch override may refer only to an exact parent in the same organization. Never copy another tenant's masters into onboarding defaults. See [ADR-33](ADR-33.md).

Under V41, standalone Reference Range and Container Masters, Parameter/Specimen/Test revision pins, and Profile presentation metadata are organization-owned (`catalog.read` + `catalog.manage` org; `package.read` SELECT-only on reusable parameters for clinical profiles). Turnaround Settings and Generic Billing Settings enforce tenant- and branch-scoped forced ticket-bound RLS where `branch_id IS NULL` denotes organization defaults and non-null `branch_id` binds overrides to an exact parent revision in the same organization (`turnaround_scope_guard`, `billing_settings_scope_guard`). Sibling branches retain inherited defaults independently.

## Phase 8 synthetic engineering

Synthetic booking requires a separately provisioned organization and branch record. Forced RLS checks live ticket scope. Composite foreign keys bind the booking, invoice, planned specimens and all requirements to the same order context. Barcode lookup resolves only within the employee’s active scope. [Phase 8 engineering](PHASE_8_ENGINEERING.md)
