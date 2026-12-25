# ADR-34 — MVP access and laboratory delivery

**Approved for MVP implementation and isolated verification.** **D-7 Option C (Centralized, Bounded Permission Assignment) approved 24 December 2026** for implementation and isolated verification. Production cutover, qualified clinical and financial validation and local activation remain separate. The enterprise freeze at V28 is binding.

## Decisions A & B addendum — Billing Settings & Turnaround permissions (25 December 2026)

Product-owner approved both outstanding permission mappings under ADR-34 / D-7 Option C (zero automatic grants, zero auto-expansion of existing administrator assignment authority, default-deny):

| Decision | Permission code | Classification | Scope | Non-implied authority |
| --- | --- | --- | --- | --- |
| A | `billing.settings.read` | `ORDINARY` | Organization or permitted branch | Read-only generic draft Billing Settings & non-operational inheritance simulation |
| A | `billing.settings.manage` | `PROTECTED` (`requires_mfa = true`) | Organization or permitted branch | Draft Billing Settings only; fresh TOTP MFA & explicit protected assignment scope required; never grants invoice issuance, payment collection, refunds, corrections, tax activation, or discount approval |
| B | `turnaround.read` | `ORDINARY` | Organization or permitted branch | Read-only org/branch turnaround draft hierarchy & test target metadata inspection |
| B | `turnaround.manage` | `ORDINARY` | Organization or permitted branch | Org defaults & org-enabled branch overrides only; never grants test definition edits, result changes, verification/authorization, qualification overrides, or test activation |

Possessing `price.manage`, `discount.manage`, `catalog.manage`, or an administrative job title never grants Billing Settings or Turnaround authority. Assignment scopes for all four codes use existing independently verified `ACCESS_SCOPE` setup only. Implemented in `V41__phase5_settings_and_masters.sql` (`access_permission_catalog` = 40 codes; `mvp_permissions` stays `enabled = false`).

## D-7 Option C decision addendum (24 December 2026)

Product-owner approval of **D-7 Option C** establishes a centralized, bounded permission assignment workflow (`V36__centralized_bounded_access.sql`) built directly on the existing modular monolith, PostgreSQL sessions, tenant-scoped transactions, RLS, `audit_events`, and Administration workstation:

1. **Opt-in per organization without silent cutover:** Organizations without `access_org_config.bounded_assignment = true` preserve V8/V10 behavior intact (with any explicit `employee_permission_restrictions` `DENY` always enforced — zero fallback to a broader legacy resolver). Once `bounded_assignment = true` is established for an organization via verified setup/recovery, **every** access-changing route (`change_administration()` and `change_access()`) enforces explicit `access_assignment_scopes` with fresh TOTP MFA and never falls back to exercise-coupled delegation.
2. **Separation of assignment authority from exercise:** `access_assignment_scopes` grants explicit non-wildcard `(organization, administrator_membership, exact branch_or_null, code, action)` authority for `GRANT`, `REVOKE`, `RESTRICT`, and `RELAX` (removing a restriction requires both `RELAX` and `GRANT`). Assignment scopes never enter operational permission resolution, and possessing an operational permission never confers assignment authority.
3. **Commercial Masters support (superseding V33's deferred assignment note only; keeping V29 pilot tables isolated):** All 7 V33 permissions are registered in `access_permission_catalog` preserving ADR-34 classifications (`price.read`, `discount.read`, `package.read`, `package.manage` as `ORDINARY`; `price.manage`, `discount.manage`, `discount.restrict` as `PROTECTED`), default-denied, assignable only with explicit bounded assignment authority. Protected permissions require a dedicated protected assignment workflow, fresh TOTP MFA, distinct verified person, and target MFA enrollment.
4. **Unified resolver & immediate revocation:** `available_scopes()` and `available_organization_grants()` resolve active role grants UNION individual `employee_permission_grants` MINUS active `employee_permission_restrictions` (organization `DENY` wins everywhere; branch `DENY` wins locally; inactive roles confer zero access). Mutations bump `organizations.authorization_version` and delete active `auth_tickets` for affected target memberships in the same transaction.
5. **Preserved boundaries:** V1–V35 migrations, V28 frozen enterprise governance, V29 private `mvp_*` pilot tables, `catalog.read`/`catalog.manage` separation, Q08/Q09 financial gates, and production authorization cutover gates remain strictly preserved.

*(Historical sections below remain preserved; any statement restricting the commercial pilot to `workspace.read`/`patient.read`/`patient.create` only is superseded solely by the D-7 Option C addendum above for explicitly configured bounded-assignment labs.)*

## Scope

Keep ADR-24 role unions, ADR-26 all-active-branch administration, ADR-31 explicit organization scope and ADR-33 laboratory-owned configuration. Retain ADR-32 separation of assignment from exercise, explicit employee restrictions, effective inspection, assurance levels and revocation safety. Replace its enterprise administration prerequisites for the MVP only after approval and verification. Preserve V1–V28, their regression tests and existing safeguards. Do not register private governance repositories, enable staged rows, or promote draft or synthetic records.

Defer advanced mandates, reviewer appointments, custodian coverage management, protected governance quorums, advanced role approvals and permission self-requests. This freeze does not relax clinical review, segregation of duties or financial controls.

## Permission classification

| Class | Boundary | Examples |
| --- | --- | --- |
| Ordinary operational | Routine work with explicit person, site and action limits. Only an implemented, reviewed operation is assignable. | Reception registration and lookup, catalog reading |
| Protected | Administration, assignment authority, sensitive records, money movement, sign-off and publication require dedicated safeguards and may never be granted through the ordinary editor. | role.manage, patient.notes, payment.collect, report.authorize |
| Reserved system | Unsupported operations, operator-only capabilities and internal system actions are never assignable. Unknown codes fail closed. | Future placeholder permissions, bootstrap and recovery |

Module developers may add routine codes without individual owner decisions within these boundaries. Classify scope and risks, provide positive, negative and tenant tests, implement the operation and default to no exercise grant or assignment authority. No automatic admin expansion, wildcard or implied role inheritance. Preserve the existing R1–R4 classification. For example, patient.update remains protected despite being part of reception. Existing V10 rights are unchanged during rehearsal.

Use one independently verified setup or recovery process for explicit assignment scope changes across modules. Verify the lab authorization, independent operator, target person and branch. Append exact allowed actions or withdrawals and evidence. Require independent authorization again to change assignment authority. A new branch starts with no assignment scope. The operator selects that exact branch and an eligible administrator after branch access is established. No self-authorization or per-module provisioning. Re-evaluate on branch and employee changes.

Reception and catalog verify the boundaries. Continue synthetic orders, billing, specimens, manual results, qualified verification, authorization and report printing in parallel. Neither real customer values nor production cutover are prerequisites. Keep clinical and financial activation gated.

## Smallest change

Use the existing employee and role screens, scoped sessions, permission codes, both assignment tables, organization lock, version counter, replay and audit. Add a single restricted assignment check to every access-changing path and one effective-access projection shared by enforcement and inspection. No new service, session scheme, approval queue or global administrator flag.

- **Administrator.** Preserve the existing five administrative rights across every active branch, verified active membership and enrolled MFA. A sole administrator may configure employees without personally exercising operational permissions. Require fresh MFA for access changes. Never derive authority from a title. Preserve the last effective administrator across branch, membership and role changes. Keep verified emergency recovery available without granting operational access.
- **Assignment boundary.** Give a named administrator an explicit allowlist of organization, administrator membership, code, exact organization or branch scope and allowed actions (grant, revoke, restrict, remove restriction). No wildcard, transitive assignment, automatic coverage of new branches or authority to edit this allowlist. Seed only through the existing verified lab bootstrap or recovery process with recorded lab approval. Existing labs start with no inferred assignment rights. No new per-module commands. Pilot with workspace.read and patient.read/create at approved branches. Extend only to implemented, explicitly reviewed operational codes. Keep administration, restricted notes, approval, publication and other protected rights outside this ordinary path. A sole owner needing personal operational access uses independently verified initial setup or recovery, never an in-app self-grant.
- **Roles and exceptions.** Copy existing templates into tenant-owned custom roles. Grant through roles or directly to an employee. Support explicit DENY. Do not add a configurable rule language. Role editing needs role.manage across active branches. Employee changes need employee.manage at the applicable scope. Organization-wide changes require all-active-branch management and explicit organization assignment scope. Branch access is an explicit membership and never confers all operations. A role definition confers nothing until bound. Check every binding, including template copies.
- **Resolution.** Verify session, tenant, active account, employee, branch membership and supported code first. Match only sources allowed by that operation. Organization-only operations require an explicit organization grant. Branch grants never aggregate upward. For either-scope operations accept an organization or matching branch grant. Union matching role and individual grants. Applicable organization DENY wins everywhere and branch DENY wins locally. No narrower ALLOW overrides a denial. Missing, unsupported or contradictory evidence fails closed. Then enforce resource, policy, qualification and mandatory domain checks. Assignment rights never enter the exercise union.
- **Inspection.** Show branch access, role and individual sources, denials, effective result and assignment rights separately on the employee screen. Restrict inspection to authorized subjects and sites. Refresh immediately after edits. No patient data or MFA evidence in the projection.

## Write and migration safety

In the existing scoped transaction serialize on the organization, re-read the actor, session revision and expected target version, and enumerate the complete before/after change. Check every code and scope for every affected membership, including inactive bindings, organization grants, indirect role edits, branch reopening and reactivation. Removing DENY also requires authority to grant the restored rights. Reject the batch on any missing authority, self-change through any linked account, protected operation, unresolved identity, or loss of the last administrator. Never treat exercise rights as assignment authority. Preserve historical V10 restrictions until replacement is verified.

Commit mutation, actor, reason, affected memberships, scopes, code differences, assignment authority reference, correlation ID and authorization-version increment together. Require idempotency and tenant-consistent database constraints with restricted roles and RLS. Reject stale contexts on the next request and recheck queued work. Invalidate affected tickets on access changes and require fresh login after revocation. No stale replay, cached page or legacy route may bypass a denial.

Use additive Flyway changes. Keep new employee exceptions and allowlists isolated from pre-existing staged data. Reuse tested pure logic where compatible. Never bulk-enable V11–V28 rows. Compare legacy and proposed decisions read-only, including organization grants, direct SQL guards, directory reads, jobs and file access. Explain intended differences. Switch all enforcement points together only after separate approval. On mismatch stop writes and preserve denials during recovery. Never fall back to a broader resolver.

## Acceptance before switch

Prove assignment without exercise and the inverse, denied self-escalation, mixed-scope role edits, dormant bindings, cross-tenant rejection, same-person alternate accounts, last administrator, fresh MFA, revocation racing a write, stale sessions and retries, audit rollback and upgrade from populated V28. Demonstrate the existing reception and catalog flows still work. A synthetic laboratory must complete the [vertical workflow](DEVELOPMENT_ROADMAP.md#delivery-order) with authorized staff and reject unauthorized transitions. Keep corporate governance features outside this acceptance gate.

Clinical qualification, validated formulas and ranges, specimen identity, ledger invariants, report immutability, secure printing, encrypted backup and tested restoration remain mandatory. See [validation and release evidence](PHASE_5_APPROVALS.md).
