# ADR-32 approved addendum — Configurable laboratory access and operating rules

**Status — Approved for employee-level restrictions.** This document preserves [accepted ADR-32](ADR-32.md) and its four clarifications. It reconciles the design with the V18 repository and defines the approved employee-level boundary below. It authorizes no migration, role, mandate, clinical rule, pricing policy or production cutover.

## Decision

Keep a single authorization model across Cloud and Local. Retain the approved separation of exercise, assignment, business rules and clinical qualifications. Apply employee-specific operational constraints only where the owning domain explicitly supports them. They may narrow effective options or add checks, never relax the organization or branch policy. Do not create an unrestricted third policy editor for individuals. The [risk and owner eligibility table](PHASE_5_APPROVALS.md) was separately approved for candidate checks only.

## What the repository does today

| Evidence reviewed | Consequence for the design |
| --- | --- |
| [ADR-24, ADR-26, ADR-30 and ADR-31](ARCHITECTURE_DECISIONS.md), [V8](../backend/src/main/resources/db/migration/V8__administration.sql) | Existing administration uses covers_sites for broad authority and delegation. An owner can lack the rights needed to staff reception. Replace the assignment check at coordinated cutover while preserving management entry checks. |
| [V2](../backend/src/main/resources/db/migration/V2__identity_and_scope.sql), [V4](../backend/src/main/resources/db/migration/V4__resolver_row_locks.sql), [V5](../backend/src/main/resources/db/migration/V5__bind_rls_to_ticket.sql) | Keep ticket-bound RLS, row locks, security epochs, active membership and organization authority versions. Apply these guards equally to new access paths. |
| [V10](../backend/src/main/resources/db/migration/V10__catalog.sql), [IdentityRepository](../backend/src/main/java/com/labbuddy/identity/repository/IdentityRepository.java), [CatalogService](../backend/src/main/java/com/labbuddy/catalog/service/CatalogService.java) | Preserve explicit organization grants and selected-branch reads. Organization-wide catalog edits require explicit catalog.manage. That code does not imply catalog.read. |
| V11–V15, [AuthorityDecision](../backend/src/main/java/com/labbuddy/identity/domain/AuthorityDecision.java), [Delegation](../backend/src/main/java/com/labbuddy/identity/domain/Delegation.java) | Baselines, typed audit, staged rules and mandates, three shadow probes and legacy revision pins exist. Staged grants and denials do not control live access. |
| V16–V18, [AccessReviewRepository](../backend/src/main/java/com/labbuddy/identity/repository/AccessReviewRepository.java) | The private rehearsal uses preverified facts for bounded branch grants. It cannot authenticate an administrator, issue a trusted preview, or manage arbitrary roles through HTTP. Never expose migration credentials to the application. |
| [OperationalPolicy](../backend/src/main/java/com/labbuddy/shared/domain/OperationalPolicy.java) and [contracts](AUTHORIZATION_CONTRACTS.md) | Shared resolution exists. Domain-approved values, publishing workflows, clinical validation and live enforcement remain separate work. |

## What an administrator can configure

- Start from versioned role templates, copy into a laboratory-owned role, then edit and publish an immutable revision. Template updates never change current employees. A job title is descriptive only.
- Assign a role revision to an organization membership or an eligible branch. Manage branch membership independently. Add time-limited individual ALLOW, DENY or LIMIT rules with reasons. Show every affected employee before changing a shared role.
- Manage delegation separately. A mandate identifies the administrator, organization, allowed branches or exact organization scope, target employees or approved eligibility criteria, code, permitted changes, resource bounds, maximum duration and validity. It grants no exercise right and cannot be passed on.
- Keep qualifications in a separately verified record scoped to the person, discipline, site, procedure and validity. A role editor cannot issue a clinical credential. No title, platform role, owner role, emergency account or support session bypasses safeguards.

## Deterministic decisions

1. Resolve the authenticated user, active organization membership, selected branch, ticket, security epoch and context revision on the server. Check branch eligibility for branch work. Resolve one registry operation at database time. Reject unknown, disabled, stale, ambiguous or wrongly scoped input. Use inclusive starts and exclusive ends.
2. Collect applicable pinned role grants and individual grants. Include organization grants only for operations that accept them. Branch grants never aggregate into organization grants. A legacy all-sites operation requires a nonempty set and independent success at each active branch.
3. Organization DENY blocks every applicable scope. Branch DENY blocks that branch, including any permitted organization fallback there. Reject branch rules for an organization-only action. No direct allowance, role priority or newer grant overrides DENY.
4. Require a complete grant covering the entire requested tuple. Intersect it with every applicable LIMIT and policy restriction. Comparable ceilings take the minimum, permitted sets intersect, and mandatory checks accumulate. Never splice independent grants. A LIMIT grants nothing. Empty intersections, incompatible units or conflicting workflows block the action. Missing transaction details yield NEEDS_CONTEXT for inspection only.
5. Evaluate assignment independently. Require the appropriate management entry permission, fresh MFA and one complete mandate for each atomic change. Recompute the entire before/after impact, including indirect self-changes, dormant bindings, branch reopening and shared roles. Removing a restriction needs relaxation and restored-grant authority. Reject the entire batch if any change is uncovered. Exercising a code never grants assignment authority. An exercise denial alone does not revoke a separate mandate.
6. Recheck business state, effective policy, qualification and required independent approvals before execution. Enforce tenant isolation, financial conservation and refund bounds, validated ranges and formulas, immutable released reports, exact result revisions and human clinical sign-off throughout. Do not auto-authorize or auto-release.

**Example.** An administrator has employee management access and a North-only mandate to assign patient.read. The administrator can assign that right to an eligible North employee without being able to open a patient record. The same mandate cannot assign patient.notes or grant access at South. If the employee has a North denial, adding another role does not restore access.

## Governance and small laboratories

Standard protected changes require two distinct verified custodians, independent of requester and beneficiary. Ordinary changes within a valid mandate require no extra administrator. Protect the last effective administrator and custodian, including scheduled expiry. A mandate expiry stops future assignment without silently cancelling already approved grants.

Use SOLE_ADMIN only after verified enrollment. An allowlisted ordinary owner change or bounded ordinary mandate may be requested by the owner and approved by one separately verified, explicitly scoped reviewer. Bind evidence to a natural person, exact proposal, revisions and expiry. A second account belonging to the owner cannot approve. Protected and reviewer changes retain standard quorum. With no eligible reviewer, leave existing valid operations available and block the change. Keep offline tooling restricted to independently verified bootstrap and recovery. Retire routine module-specific provisioning at cutover and add no new module commands.

## Policy inheritance and employee constraints

Select exactly one approved organization revision per subject at the domain event time. Missing branch override inherits. A present override must be approved, eligible for the branch and bound to that exact parent. Fields default to locked. The domain may permit tightening or replacement within explicit bounds. Reject conflicts before publication, including future overlaps. A stale or invalid override blocks the affected operation. Retain immutable history and publish rollback as a new revision.

**Approved extension.** Apply supported employee constraints last. Store them against the organization membership, exact operation, optional branch, typed field, period, reason and approved change reference. Intersect organization-wide and branch-specific restrictions. Revalidate after policy changes. Reject incompatible changes instead of dropping restrictions. Unsupported employee parameters are unavailable. Snapshot effective values and provenance with the transaction. A historical snapshot never confers present access.

| Domain | Organization and permitted branch variation | Approved employee boundary |
| --- | --- | --- |
| Test pricing | Approved price lists, dated branch entries, one unambiguous currency and tax basis | Restrict eligible price lists. No individual price edits through an access grant. |
| Discounts | Organization ceiling and review levels, stricter site limits | Lower cap or extra review only. Keep discount authority separate. |
| Payment methods | Approved methods and reference rules, site subset | Intersect allowed tender types. Ledger and duplicate-payment checks always run. |
| Billing workflows | Approved collection, credit and correction routes | Restrict permitted steps or require added review. No bypass of transaction locks or refund limits. |
| Report templates | Versioned approved layouts, permitted site branding | Restrict selectable templates. Preserve signer checks and released artifacts. |
| Turnaround times | Approved event, calendar and site targets | Limit work queues or add escalation duties. No change to the clinical clock. |
| Specimen workflows | Approved collection, routing, acceptance and rejection variants | Restrict handling steps or add checks. Preserve identity, custody and compatibility rules. |
| Clinical verification and authorization | Approved stage sequence, site-specific validated controls | Restrict assignments and add independent review. No qualification substitution, automatic sign-off or skipped stages. |

These are capability boundaries. Q05, Q15b, Q08 and Q09 still require qualified decisions. No clinical threshold, price, discount amount or tax treatment is proposed here.

## Central administration workstation

Keep the current lab and branch visible. Use a single Administration entry with these work areas.

| Area | Primary workflow |
| --- | --- |
| Roles and templates | Copy, edit, compare revisions, inspect impacted employees and publish after review. |
| Employees and branches | Select employee, set eligible branches, assign scoped roles, add or expire direct rules and preview effective changes. |
| Delegation | Show assignable operations, targets, actions, ceilings, duration and reviewer requirements. Disable uncovered changes with a safe explanation. |
| Effective access | Choose employee, branch, operation and optional transaction context. Display Can perform and Can assign separately, with ALLOW, DENY or NEEDS_CONTEXT, sources, bounds, expiry and missing checks. Redact unavailable subjects and credentials. |
| Policies | Compare approved organization defaults, branch values, allowed employee constraints and resulting values. Show locked fields and incompatible revisions. |
| Reviews and history | Show exact pending diff, reason, expiry and approval state. Allow independent approve or reject. Preserve append-only evidence. |

Use the [versioned API contracts](AUTHORIZATION_CONTRACTS.md) for previews, submissions and inspection. Separate inspection permission from assignment. Provide keyboard navigation, scoped search, explicit confirmations and conflict recovery. Hide stale results on lock, expiry, context change or version mismatch. The server rechecks every action even when the screen still displays an older state.

## Immediate invalidation and backward-compatible rollout

1. Retain existing codes and external contracts from the [matrix](PERMISSION_MATRIX.csv). Keep dormant, reserved and unknown operations disabled. Preserve legacy audit attribution and both binding scopes. Do not convert exercise rights into mandates.
2. Reconcile current assignments against V11 and V15 under lock. Backfill approved revisions and verify each lab's governance, last administrator, reviewer coverage and explicit mandates. Require a tested backup and restoration rehearsal.
3. Shadow-compare every operation and consumer, including background jobs, replays, downloads and direct database guards. Resolve mismatches before switching. A shadow decision cannot permit or revoke live work.
4. Serialize writes against authorization changes using the organization lock and consistent dependent lock order. In the same transaction persist effect, audit, replay receipt and authority version change. Reject stale sessions on the next protected operation. Re-evaluate time boundaries even without a write. Discard stale UI caches across tabs. A write that acquires its lock after revocation must fail.
5. Switch all consumers for a laboratory together. Block legacy administration writes and routine offline grants. Before activation a failed check leaves existing enforcement intact. After activation freeze affected writes and forward-fix. Never revert to a path that ignores a committed denial.

**Release gate.** Require the [acceptance cases](AUTHORIZATION_ACCEPTANCE_CASES.md) for tenant isolation, scope conflicts, delegation without exercise, self-escalation, reviewer independence, race conditions, audit failure, upgrades, policy publication and both supported browser workflows. Verify Cloud and Local. Documentation or isolated component tests cannot certify cutover.
