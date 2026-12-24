# ADR-32 — Employee access, delegation and laboratory policies

**Approved by the product owner on 19 December 2026.** Advanced governance is frozen at V28. Preserve private staging without activation. See [the approved MVP decision](ADR-34.md). V10-style grant verification still governs live access. The new audit attribution and reception guard apply after upgrade. See [Phase 5A.1-B contracts](AUTHORIZATION_CONTRACTS.md). Approval creates no live authority or domain policy values. Both deployment models use the same application.

## Decision

Let a lab decide who can do work, who can assign that work and which operating rules apply. Use a centrally defined permission vocabulary, lab-owned roles, scoped employee exceptions and independent delegation mandates. Keep qualifications and hard safety checks outside this grant system.

Example: An administrator with employee management access and a mandate for payment.collect at North can assign that permission to an eligible North employee. The administrator cannot collect a payment, assign refunds, change the payment policy, give themselves access or grant anything at South. The employee can collect only against a valid invoice using an allowed payment method. A cashier title conveys nothing by itself.

## Existing behavior and approved changes

Reviewed [decisions](ARCHITECTURE_DECISIONS.md), [security](SECURITY_ARCHITECTURE.md), [tenancy](MULTI_TENANCY.md), [API](API_SPECIFICATION.md), [migrations](../backend/src/main/resources/db/migration/) and the Java and web paths below. These are the consequential dependencies.

| Current boundary | Approved target |
| --- | --- |
| V1–V5, ADR-22/23/25. Ticket, branch selection, version checks, resolver locks, replay and ticket-bound RLS | Preserve authenticated membership, context revision, scoped connection and transaction, CSRF, session and replay protections. Resolve restrictions before returning a replay. |
| V6–V8, ADR-24/26. Branch role union, covers_sites, delegable_codes, require_admin and change_administration couple administration to exercise. V7 directory reads also inspect grants. | Amend ADR-24 to allow employee exceptions. Replace the exercise-based delegation checks in ADR-26, including role edits and indirect changes. Preserve all-active-branch requirements for existing wide administration actions, last-admin protection, self-change prohibition and fresh authentication. |
| ADR-27/28/30. Verified identity binding, module ownership and reception bootstrap. V9 uses selected-branch grants over organization-owned patient data. | Keep binding separate from access assignment. Preserve patient scope and independent notes checks. Retain the existing private tools only for controlled bootstrap and recovery. |
| ADR-31 and V10. Separate organization_role_grants, available_organization_grants, verify_organization_scope and organization replay. | Keep explicit organization authority. catalog.manage requires an organization grant. catalog.read accepts branch or organization grants. Keep inactive test enforcement. Replace routine module-specific provisioning with one administration workflow. |
| ADR-12/13/16/21. Versioned clinical data, ledger integrity, authorized revision versus released artifact and estimates | Preserve every invariant, including explicit booking, approval and release. No policy can weaken these. |

Implementation touchpoints under [Java sources](../backend/src/main/java/com/labbuddy/): identity/repository/IdentityRepository, identity/dto/response/ScopeResponse, identity/operator/{Provisioning,ReceptionGrant,CatalogGrant}, shared/tenancy/TenantTransactions, organization/service/AdministrationService, audit and replay services, patient and catalog consumers. The current [administration UI](../apps/web/src/features/organization/) and [session contract](../apps/web/src/lib/api/session.ts) must use server decisions consistently. Changing only TenantTransactions would leave alternate SQL and session paths.

## Four separate decisions

| Question | Source | Example |
| --- | --- | --- |
| May the employee exercise the action here? | Active membership, branch access, applicable roles and individual grants minus restrictions | result.verify |
| May an administrator change another employee's access? | Management entry permission plus a separate scoped mandate for each change | Assign result.verify at North |
| How may the operation proceed? | Validated, effective-dated business policy and applicable transaction state | Required verification steps |
| Is this person qualified for this exact work? | Independently verified, current credentials, approved assignment and separation of duties | Authorized signer for this discipline, site and revision |

The backend requires every applicable check. Permission inspection can show an entitlement without claiming a particular transaction will succeed. Neither titles, platform administrators, owner status, templates nor offline credentials bypass checks.

## Scope and conflict rules

Maintain a versioned registry for each stable code and operation. Record allowed grant scopes, target resource scope, accepted sources, supported limits, risk, MFA/freshness and qualification requirements. Deny unknown codes, invalid combinations and missing required context. No wildcards or automatic grants for new permissions.

- Predefined templates are versioned starting points. Copy into an organization-owned role or create a custom role. Template changes never silently alter existing roles. Role assignments reference a reviewed published role revision. No nested roles. A role must be valid for the assigned scope. Preserve legacy mixed roles with per-code filtering until explicitly replaced.
- Bind employee rules to organization membership, never the global user. Branch grants require active branch membership. An organization grant supplies branch exercise only for an operation explicitly registered to accept it, and never creates branch access. Branch grants never combine into an organization grant. A legacy all-sites check evaluates the required grant at each active site separately.
- Distinguish data ownership from exercise. Patient records are organization-wide but patient.read still requires the selected branch's authority. Catalog writes are organization-only even when invoked from a branch. For a multi-branch read check every requested branch, reject unauthorized targets and never broaden the request.

**Evaluate in this order for every action, read, retry and job.**

1. Validate session, current authorization version, tenant, selected context, active employee and required branch memberships. Derive target scope from trusted records. Reject foreign IDs before returning details. Never use the client's permissions array as proof.
2. Gather live role and direct grants only from sources accepted by that operation. Use database time and half-open validity intervals. Ignore expired, revoked and future grants. No matching grant means deny.
3. Apply explicit restrictions. Organization denial of a code blocks all exercises within the lab, including branch and direct grants. Branch denial blocks that branch's operations even through an organization fallback. It never blocks a different branch. Reject a branch restriction on an indivisible organization-only operation with an explanation. Changing selected branch cannot re-scope such an operation. Organization-only restrictions must be organization-wide.
4. For constrained grants, one complete applicable grant must cover the requested action, resource and amount. Never combine partial limits. Intersect that grant with every applicable restriction and policy ceiling. For comparable limits take the lowest ceiling, for allowed sets take the intersection. Incompatible units or empty intersections fail closed. An individual grant cannot undo a denial. To reduce a broad role grant use an explicit restriction.
5. Enforce policy, qualifications, separation of duties, approved clinical versions and domain invariants. Validate under the same transaction before committing effects. Record the decision sources and versions. No fallback to a second resolver after an explicit denial.

| Inputs | Result |
| --- | --- |
| Role allows, direct grant allows, organization denies | Denied everywhere |
| Organization catalog.read plus North read restriction | Denied at North, allowed at South only with South access |
| Branch catalog.manage at every branch | No organization mutation |
| Role permits a discount and employee restriction is tighter than lab policy | Employee ceiling applies, financial rules still apply |
| report.authorize with expired qualification | Entitlement visible, authorization refused |
| Delegation mandate only | No authority to exercise the delegated code |

## Delegation without privilege escalation

Introduce separate mandates, never inferred from role.manage, employee.manage, a title, exercise rights or the ability to edit a template. An organization administrator may assign operational rights without holding them. Require the existing administrative entry checks plus the mandate. Make a distinct branch administration operation available only to explicitly authorized branch administrators. It cannot edit shared definitions or other branches.

Each mandate specifies issuer, recipient administrator, organization, exact permission, permitted assignment scope, explicit branch set, eligible target population, allowed actions, maximum validity, resource/amount/percentage bounds where meaningful, approval requirements and expiry. Distinguish grant, revoke, impose restriction, relax restriction, bind role, edit role and manage branch access. Absence of a mandatory bound denies the change. A single live mandate must cover each entire change. A mandate to assign branch rights cannot issue an organization grant. Never add future branches automatically.

- Compute the full before/after effect on every affected employee and branch, including dormant rights restored by branch access, role changes, removal of restrictions and expiry extensions. Check raw changes even if a current denial masks them. Role edits require authority over every changed code and impacted assignment. Reject the whole batch on failure. Offer a scoped role copy instead of silently editing other branches.
- Restriction removal or shortening requires explicit relaxation authority plus grant authority for restored rights. Temporary restrictions show the scheduled restoration at approval. Re-adding branch access never silently restores previously revoked bindings. Require review for retained assignments. Keep delegation restrictions separate from exercise restrictions. A suspension blocks both.
- No self-grant, self-approval, indirect self-change via shared roles, assignment of mandates through roles, grant of a stronger mandate or transitive delegation. Protect the last effective administrator and last governance custodian under lock, including scheduled expiries. An administrator cannot change their own approval chain.
- Standard governance: two distinct verified lab custodians approve mandate issuance, expansion, governance changes and registry-designated high-risk access. Neither may be the requester or beneficiary. One authorized administrator can make routine changes within an existing mandate. The rules below define the only small-lab exception.
- Initially establish named custodians and bounded mandates through one independently verified organization bootstrap or recovery process with recorded lab approval, not automatically through the owner role. No module-specific command for future permissions. Custodians have no implicit operational access. Recovery restores governance only and cannot process business records.
- Revoking or expiring a mandate immediately removes future assignment power. Existing approved assignments retain their own validity. Expose a provenance report and an explicit, separately authorized bulk revoke for prior grants. For suspected compromise suspend the administrator, freeze affected changes and review issued grants. Preserve audit history.

**Example limits, not production defaults.** A North mandate may allow assignment of discount.apply up to 5% for 30 days to active North reception staff. It cannot give 6%, unlimited duration, any refund right, the ability to grant discounts onward or permission to modify the price list. A lower applicable business ceiling still wins.

### Sole administrator option

Use one model with an explicitly approved governance configuration. Never infer it from headcount, title, a missing approver or a disabled account. During verified bootstrap record the lab authorization, sole administrator, exact initial delegation limits and governance configuration. No new exercise rights are implicit. For an existing lab require the same independent verification before enrollment. Never let a standard lab downgrade itself by removing a custodian.

| Request | Required decision in sole administrator mode |
| --- | --- |
| Assign or revoke ordinary access for another eligible employee within an existing mandate | Administrator acts directly with fresh MFA, reason, impact preview and audit. No second administrator needed. |
| Owner also works reception | At independently verified bootstrap, record separately approved ordinary exercise grants. Later changes require independent approval under the rule below. No self-edit through roles, branches or policy changes. |
| Change an ordinary owner grant or issue or expand a bounded ordinary mandate | The administrator may request an exact change, including for themselves. One independently verified lab reviewer with explicit authority over that code and scope must approve. The reviewer cannot be the requester or beneficiary. Only the system applies the approved diff after revalidation. |
| High-risk grants, governance or reviewer changes, relaxation of mandatory controls | Keep standard approval requirements for protected changes. Mandatory controls can never be relaxed. Recovery may restore verified existing access only. |

A reviewer may be an independently verified lab representative without staff administration powers. Bind that identity to this lab and review category only. No implicit patient access, role management, platform support override or ability to select one's own reviewer. Record the reviewer at bootstrap or under existing governance. Require distinct people, independent credentials, fresh MFA, exact version-bound decisions, expiry, single use and append-only evidence. Reject replay or changes after review. No email link, second login by the same person, waiting period or reason alone substitutes for independence.

If no independent reviewer exists, existing routine operations continue. Block protected changes, show the missing authority and never auto-approve. Clinical sign-off, financial approvals and conflicts of duty remain separate from access governance. Test sole-owner bootstrap, ordinary staff assignments, self-change by indirect paths, reviewer unavailability, reviewer replacement, stale approvals, lockout recovery and attempted automatic downgrade.

## Approved employee-level restrictions

The owner approved the [employee restriction addendum](ADR-32_REVIEW_PROPOSAL.md). Resolve the organization default and eligible branch override first. Then intersect every applicable restriction for the exact organization membership, operation, policy subject and selected branch. A null branch applies throughout the organization. Use the domain event for policy revisions and database time for current employee constraints. Require an explicit domain allowlist for every field and restriction kind. An allowlist cannot authorize a less restrictive result.

For comparable ceilings take the minimum. For allowed choices take the intersection. For mandatory checks take the union. Preserve the underlying approved policy values and record restriction IDs, approval references and the effective result. Block empty choices, inconsistent units, unsupported controls and conflicts. No employee override can substitute an unapproved workflow, change a clinical threshold, waive verification, change signed reports or recalculate financial rules. Revalidate on policy change. Relaxation and revocation require independent change authorization, audit and immediate invalidation. No standalone employee policy editor may grant access.

The [15-code risk table](PHASE_5_APPROVALS.md) is approved for candidate checks only. The four eligible operations support proposed changes, never automatic grants. Production migration, qualified clinical evidence and finance rules remain separate gates.

## Operational policy inheritance

Each domain owns typed policy fields and validation. An organization publishes a versioned default and sets each field to locked, tighten-only, or replace within explicit bounds. Default to locked. Branch overrides require a separate configuration permission, eligible branch, expected version and a reason. Never infer policy-edit rights from operational or delegation rights. Only qualified reviewers can approve clinically significant changes. Keep draft, approval, effective period, supersession and rollback history. A rollback publishes a new revision.

Select the unique approved organization version at the operation's defined event time. Apply only an approved branch override for that organization, branch, base revision and time. Missing override inherits. Revalidate overrides before a new default takes effect. Reject publication with incompatible active overrides until explicitly resolved. Reject overlapping versions, unknown fields and unauthorized overrides. If a required policy is missing, ambiguous or invalid at runtime, block the affected operation and alert administrators. Never silently fall back to less restrictive rules.

| Domain | Organization default and permitted branch variation | Non-negotiable controls |
| --- | --- | --- |
| Test pricing | Approved price list, currency and precedence. Permit dated branch price entries for eligible tests/packages. | Resolve one approved price, validate tax and rounding, snapshot invoice values, recheck estimates at booking. Q08/Q09 remain open. |
| Discount limits | Eligible items, amount/percentage bounds and approval levels. Branch may tighten limits or require more review. | Require discount.apply, employee limits and all required approvals. Never combine caps or infer financial rules. |
| Payment methods | Approved methods, split/partial options and reference requirements. Branch may enable a subset. | Transaction locks, replay, positive amounts, outstanding balance, separate payments/refunds, refund caps and ledger history. |
| Billing workflows | Approved collection stages, credit and correction routes. Branch selects an allowed workflow and stricter checks. | Atomic booking, balanced postings, immutable issued invoices, auditable corrections and approved cancellation rules. |
| Report templates | Approved versioned layouts, letterheads, print modes and margins. Branch chooses compatible approved variants. | Private access, exact authorized result revisions, signer validation, immutable released artifacts and preserved amendments. |
| Turnaround times | Approved timing event, calendar and target by test. Permit bounded site targets and calendars. | Preserve timestamps, pinned definition and event semantics. No invented clinical deadline or automatic release. |
| Specimen workflows | Approved requirements, collection, routing, acceptance and rejection rules. Site selects validated routes or adds checks. | Patient/order/specimen identity, approved compatibility and sharing, custody, rejection history and recollection linkage. |
| Clinical verification and authorization | Versioned approved stage sequence, eligible assignments, independence and escalation. Branch may add controls within validated variants. | Live qualifications, approved ranges and formulas, separation of duties, critical communication, revision-bound human authorization and explicit release. No skip or auto-approval. |

Pin applied policy, price, template and clinical definition revisions to the relevant business records. Recheck current access and qualifications for every new action. Replaying an accepted command cannot recalculate an invoice or alter released evidence. Policy changes govern future decisions according to approved transition rules. Stop ambiguous in-flight transitions for review. Q04–09, Q15b and Q22 remain independent gates.

## Administration experience

Add **Administration → Access & policies** in the existing workstation. Keep the lab and branch selector visible. Separate organization-wide changes from selected-branch changes. An administrator sees only employees, assignments and policy fields they can inspect. Use keyboard-accessible tables, clear disabled reasons and explicit empty/error states.

1. **Roles and templates.** Browse predefined templates, copy into a custom role, edit code by code, inspect assigned employees and branches, preview a revision diff and publish only after review. Show inherited versus direct access and inactive legacy grants.
2. **Employees.** Select an employee and configure branch memberships, role assignments, direct permissions, restrictions, limits, reasons and expiration. Preview exactly what would be added, removed or restored. Confirm high-impact changes, prevent duplicate submission and warn on unsaved edits.
3. **Delegation.** Show separate columns for “Can perform” and “Can assign”. Display scope, target population, permitted changes, ceilings, expiry, issuer and approval state. Include review queues, revocation and affected-grant inspection.
4. **Effective access.** Select employee, branch, permission and optional operation context. Return allow/deny, winning sources, restrictions, bounds, policy revision, qualification status and missing checks. Distinguish “requires transaction details” from approval. Show a concise explanation such as “North role permits payment collection. North policy excludes this payment method.” Never expose patient data or unrelated credential details.
5. **Policies and history.** Compare organization defaults, branch overrides and final values side by side. Show locked fields, pending approvals, effective dates, affected workflows and audit history. A preview never grants authority.

## Implementation boundaries

- Identity owns a single effective decision contract used by discovery, transaction verification, session refresh, inspection, administration and work execution. PostgreSQL resolves scoped grants, denies and mandates through restricted functions. Java services check domain policy, qualifications and workflow invariants. Do not duplicate permission arithmetic in React. Keep administrative writes behind narrow operations. No unrestricted runtime DML or client-selected tenant.
- Retain permissions, roles, role_permissions, existing role grants, memberships and tickets. Add versioned template and role revisions, scoped employee rules, delegation mandates, approval records and change lineage. Use distinct organization and branch targets with tenant-consistent composite keys, validated scope, unique active bindings, time bounds, version checks, actor, reason and evidence references. Model policy revisions and branch overrides in owning modules with typed values and exact parent revision references. Qualifications stay independently maintained and scoped.
- Force tenant RLS with verified ticket context on new tenant tables. Limit cross-branch inspection to specifically authorized projections. Keep restricted resolver ownership, safe search paths, least privilege and transaction-local context on one connection. Apply the same controls to background jobs, exports, private files and cache reads.
- Target versioned API under `/api/v1/access`: roles, assignments, employee rules, mandates, approval decisions and effective-access inspection. Use POST for sensitive inspection criteria. Under `/api/v1/policies` expose versioned defaults, allowed branch overrides, previews and approvals. Paginate lists. Use allowlisted DTOs, CSRF, context revision, expected versions, idempotency keys, appropriate branch/organization replay scope and sanitized Problem Details. Authorize the target and every change again on submit. Submitted approval binds the exact diff and versions. Reject a stale preview with 409 and require a fresh review.
- Audit successful changes atomically with operator identity, beneficiary, branch or organization scope, role/mandate source, before/after diff, expiry, approvers, evidence, timestamp and correlation ID. Record denied attempts separately in security events without sensitive payloads. Never attribute an offline operator's action to the employee. Restrict inspection and audit access independently.

### Immediate invalidation

Serialize authority changes on the organization before locking dependent records in stable order. Revalidate the editor, mandate, approval, target and last-admin conditions under lock. Bump the existing organization authorization_version in the same commit for every role, permission, restriction, assignment, scope, mandate or membership change, including removals. Invalidate affected policy and qualification decisions transactionally too. Do not depend on a frontend refresh, cache TTL or asynchronous event.

Every protected transaction checks the live version while holding a compatible lock through the effect. A revocation waits for an already serialized effect or wins first and denies it. After commit no stale ticket may authorize another effect. Reject stale context and require fresh scope resolution, rotating context revision. Recheck immediately before delayed or external effects. Evaluate expiry using database time on every decision even without an update trigger. Cache only version-bound projections until their earliest expiry. Clear client queries and notify tabs on context change. UI notifications never enforce access.

## Compatibility and rollout

1. Inventory all codes, role assignments, branch memberships, SQL checks, jobs and UI guards. Classify every operation and scope. Preserve existing codes including employee.manage, role.manage, catalog.read, catalog.manage, patient.read, patient.create, patient.update, patient.notes, doctor.manage, payment.collect, result.verify, report.authorize and report.release. Add only reviewed administration codes. Never reinterpret an existing operational code as delegation authority.
2. Use additive forward migrations after the actual Flyway head (V10 at design approval). Keep V1–V10 unchanged. Snapshot existing role contents as initial revisions. Preserve branch and organization bindings, existing reception and catalog grants, replay records and audits. Seed no individual grants, denies, mandates or permissive policies. Import validated existing configuration as locked defaults where equivalent. Flag ambiguous settings and legacy ineffective scope combinations for review. Never promote dormant grants.
3. Compare old and candidate effective decisions in shadow mode on synthetic and authorized staging fixtures. Require parity for unchanged exercise rights and explicit review of intended differences. Existing administrators lose inferred delegation at cutover. Provide a lab-approved mandate mapping before enabling writes. Do not silently preserve or expand old delegation. Inventory role changes, restricted readers, mixed scopes and any missing governance coverage.
4. Cut over resolvers, privileged SQL functions, direct grant readers, session DTOs, replay, administration and clients together per organization. Keep existing branch permissions and organizationPermissions fields as filtered effective projections. Add explanations via the inspection API. Revoke old mutation paths and refresh all affected sessions. Prevent legacy clients from ignoring denials. Existing offline enrollment, recovery, RECEPTION and CATALOG must respect the new guardrails and be restricted to bootstrap/recovery. Add no further module commands.
5. Test backup and restore before rollout. On mismatch freeze affected writes, retain evidence and use a forward correction. Never fall back to a resolver that ignores newly committed restrictions. Do not delete legacy structures or rewrite history during migration.

## Acceptance tests required before activation

- Unit decision matrix covering role unions, direct grants, deny precedence, mismatched scope, expiry boundaries, limit intersection, policy inheritance and qualification failure. Prove a title change has no effect.
- PostgreSQL Testcontainers upgrade from populated V10 and clean install. Verify RLS, foreign tenant and branch rejection, one-connection pooling, direct SQL denial, unchanged legitimate access and no inferred mandate.
- Race revocation against writes, approval, replay, job execution and downloads. Verify stale tickets fail after commit, expiry without a write, no cross-branch fallback through an explicit deny, and consistent audit rollback.
- Exercise assignment without exercise rights and the inverse. Reject self-escalation, role edits affecting unauthorized branches, mandate chaining, restriction removal, reactivation through branch changes, invalid approvals and removal of the last custodian.
- Verify all eight policy families, invalid overrides, concurrent publication, historical snapshots and mandatory clinical and financial controls. Browser-test administration, explanations, stale previews and two active tabs in Chromium and Edge. Verify both deployment modes using synthetic data.

## Final decisions and delivery status

- The system owns executable permission definitions and risk metadata. Each laboratory owns custom roles and reviewed template copies. Titles and owner status never create implicit rights.
- ADR-24 now permits scoped employee grants, restrictions and limits. ADR-26 retains wide administration and last-admin protection while assignment requires independent mandates. Preserve ADR-31 scope separation and ADR-27 verification. Limit existing offline grant paths to bootstrap and recovery at cutover.
- Both governance modes above are approved. Ordinary assignments require a valid mandate and fresh MFA. A sole owner may request ordinary self-changes, but a different authorized reviewer must approve. No quorum means no protected change. Revoking a mandate preserves previously approved assignments until separately revoked or expired.
- Ordinary catalog editing retains authenticated explicit organization access. Role and permission management require fresh MFA. Clinical publication requires fresh MFA and verified qualifications. Financial overrides, refunds and clinical authorization require domain-specific assurance and approvals.
- Extend existing audit events with distinct employee, operator and system actors, separate beneficiaries, reviewers and evidence. Preserve historical events and never invent attribution.
- The migration strategy, bounded policies and verification gates are approved. Phase 5A.1-C is in progress. Clinical, financial and specimen values require independent approval. Private draft configuration is permitted. Clinical approval and operational use require qualified validation of publication evidence.

## Approved clarifications for stage C · 19 December 2026

- CON-01/02. catalog.manage implies no read grant. A local catalog.read denial blocks fallback. Ordinary catalog edits use authenticated explicit organization authority. Assignments use fresh MFA. Publication also requires verified qualifications.
- CON-03. R1 routine, R2 sensitive, R3 high-risk operational, R4 governance. Only an explicitly allowlisted R1 or R2 operation may enter the independent sole-owner ordinary self-request route. No default allowlist. Final code classifications require review before activation. R3 and R4 are protected.
- CON-04. Separate emergency suspension, normal deactivation and reactivation. A verified emergency suspender with explicit scoped suspension authority may immediately block access without exercising the target's rights. Preserve last-admin and custodian protections. Require employee management and applicable governance checks for normal deactivation. Reactivation needs review of every restored role, organization grant, employee rule, mandate and dormant effect. Require current grant authority and independent approvals as applicable, including catalog.manage for a restored catalog manager. No implicit resumption.
- CON-05. Separate action scope, originating branch and beneficiary. Allow null branch only for organization-wide events without branch context. Preserve typed actor integrity and tenant keys. Never fabricate an initiating branch.
- CON-06. Retain approved_by, approved_at and approval_ref on future test versions. Qualified evidence lifecycle validation still gates publication.
- CON-07. Reserve refund.approve without activating or assigning it. Resolve privilege metadata centrally before cutover.

## Relationship to approved Masters workspace

[ADR-33](ADR-33.md) reuses these decisions. Master data administration is distinct from exercising a laboratory operation and from assigning its permission. Each action must use an approved scope and explicit authority. Qualified clinical review remains independent of catalog editing. No proposed page, template, customer role or policy grants access, activates V20 candidates or changes the V25 staging boundary.

## Approved clarification for shared roles

For each changed permission on each affected membership and exact assignment scope, require both EDIT_ROLE and GRANT for additions, or both EDIT_ROLE and REVOKE for removals. Require role.manage in every active branch and fresh MFA separately. Never aggregate branches into organization authority. Include suspended, inactive and dormant assignments. Reject indirect self-change including another login for the same person. Block direct permission edits on unbound assignable roles. The approved private draft lifecycle below uses separate storage.

Treat the complete change as one transaction. Serialize by organization, re-read current assignments, validate every scope and reject the entire change on any failure. Retain before and after codes, affected memberships, branch or organization scope, mandate IDs and versions and verified actor attribution. Invalidate authority contexts on success. R1–R4 classifications, protected approval requirements, last-administrator and custodian safeguards remain unchanged. Production cutover requires separate approval.

## Approved private governance continuity and role drafts

Count an administrator only with active account and membership, independently verified person identity, enrolled MFA and all five V8 rights effective in every active branch. These rights are workspace.read, branch.manage, employee.manage, organization.manage and role.manage. Require actual branch membership, exclude restricted rights and recheck scheduled grants, expirations and restrictions. Enrollment never replaces fresh MFA for protected operations.

Organization-wide custodians require an explicit verified appointment tied to a verified person. Never derive it from an administrator or a scoped reviewer appointment. Appointment status grants no exercise permissions. Expose future expiry dates for warnings. Suspension, revocation and expiry invalidate eligibility. A single person may hold both capacities but can contribute only one person to an independent quorum. Protected changes still require two independent eligible people outside the requester and beneficiaries.

Serialize changes on the organization and verify the entire proposed timeline before commit. Reject any gap during membership, MFA, role, branch, appointment or authority changes. Emergency revocation must still remove compromised authority. If coverage is missing, restrict governance to verified recovery. Recheck time even if no update invalidated the version.

An active verified administrator with role.manage in every active branch and fresh MFA may create a private draft and append immutable audited revisions. Only supported classified baseline codes are permitted. Drafts have no assignments, exercise rights or delegation effects. Require separate activation and assignment. Every binding needs exact GRANT mandates, eligible target, valid scope, risk and independent review. Template approval never authorizes future assignments. These decisions do not authorize live cutover.
