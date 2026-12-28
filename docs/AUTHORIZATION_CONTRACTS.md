# Phase 5A.1-B — Authorization implementation contracts

19 December 2026 · Design baseline for [approved ADR-32](ADR-32.md). This is a specification. V10 is the comparison baseline. V11–V14 stage the registry, snapshot, rules and self-only comparison projection. V15 pins a second snapshot of legacy role assignments. V16–V17 stage a private, single-branch grant review. V18 adds private preverified sole-owner proposal intake. V12 enforces typed audit attribution. The candidate engine has no live authorization or public endpoint. Any implementation naming below is a design choice, not an additional product approval.

## 1. Ownership and interfaces

Identity owns the registry, grant resolution, delegation checks, versioning and authentication assurance. Organization owns role and employee administration through identity services. Shared tenancy owns transaction scope. Audit owns event attribution. Each domain validates its own business operations and policy types. The workstation consumes decisions. No second authorization framework, online dependency, arbitrary expression evaluator or cross-module repository access.

Treat [the inventory](AUTHORIZATION_INVENTORY.md) and [matrix](PERMISSION_MATRIX.csv) as historical evidence, never executable seeds. V10 has 29 seeded codes (14 fully enforced, template.manage for logos only, 14 without operational enforcement). The other 27 documented codes include offline organization.provision. Never enable a permission from a CSV row. Unimplemented operations remain unavailable. Preserve every stored binding even when dormant. Require impact review before any previously dormant code gains an effect.

**System registry.** Each released operation maps to an exact permission code or an explicit conjunction, action class, resource scope, allowed grant sources, limit schema, risk tier, freshness, approval class and qualification check. Version by release. A system migration is the only writer. Organizations can compose roles from supported codes but cannot define executable rights. Default new operations to disabled. Classify by operation as well as code, since branch edits and branch closure have different rules.

| Operation example | Required exercise path | Additional minimum |
| --- | --- | --- |
| Patient registration | Selected branch patient.create | Authenticated staff. Review requires read access. Notes need separate rights. |
| Catalog read | catalog.read from selected branch or explicit organization | Apply both relevant restrictions before choosing a source |
| Ordinary catalog edit | Explicit organization catalog.manage only | Authenticated session. No clinical publication or activation. |
| Branch assignment | Target branch employee.manage and assignment mandate | Fresh MFA. Role lookup returns only assignable projections. |
| Shared role change | role.manage in every active branch plus mandates for affected changes | Fresh MFA, protected changes need independent approval |
| Mandate or governance change | Explicit governance authority, never a role grant | Fresh MFA and ADR-32 approval quorum |
| Clinical publication or report authorization | Separately enabled scoped operation | Fresh MFA for publication, current verified qualifications and applicable independent clinical gates. Never infer authorization from verification. |
| Refund or financial override | Domain right with amount, currency and target checks | Risk-based assurance and approval per validated finance rules. Block undefined rules. |

## 2. Logical schema and migration sequence

Names below describe additive storage after V10. Reserve actual Flyway numbers only after checking the head. Do not edit V1–V10. Reuse permissions, roles, memberships, branch_memberships, role_grants, organization_role_grants, auth_tickets, audit_events and the two distinct replay stores.

| Relation | Keys and content |
| --- | --- |
| permission_operations | Unique registry revision + operation + code. Foreign key to permissions, accepted source mask, assurance and constraint type. No client writes. |
| role_templates / role_revisions / role_revision_entries | Immutable template versions. Unique organization + role + revision. Entry unique within revision by code and scope. Copy template contents, never follow future template edits. Bind existing assignments to an explicit approved revision. |
| employee_permission_rules | Membership, code, ALLOW or DENY or LIMIT, scope, branch when applicable, typed bounds, validity, source change and revocation. Independent rows retain provenance. |
| delegation_mandates / mandate_branches / mandate_targets | One administrator membership, code and permitted change kind per mandate. Exact scope, target eligibility, typed ceilings, maximum assignment duration and validity. Child branch and eligible membership keys are explicit. No recursive mandates. |
| governance_config / governance_reviewers | One current version per organization, STANDARD or SOLE_ADMIN, verified custodians and independent reviewers with review class, code, scope, validity and approval evidence. No implicit operational rights. |
| access_changes / access_approvals | Requester, beneficiary set, canonical diff, expected versions, expiry, reason, status and approval class. Unique decision per change and verified natural person. Bind evidence to exact diff and revisions. |
| policy_revisions / policy_overrides | Domain, field set, organization, revision, validity, review state and typed values. Branch override references exact approved parent. Single published value per field, scope and instant. |
| audit_events extension | Actor kind, optional employee user, external operator reference or system principal, subject membership, branch context, target scope, change ID, evidence reference and correlation ID. Existing event payloads remain immutable. |

Tenant rows use UUID identifiers, organization_id, composite tenant foreign keys, timestamptz and version columns on mutable state. Branch scope requires a valid branch_id and matching branch membership. Organization scope requires no target branch. Constrain validity to [start,end), end greater than start. Separate indexes for organization and branch rows avoid nullable uniqueness gaps. Index live lookups by organization, membership, code and branch, reverse role assignments by organization and role, pending decisions by organization and state. Serialize overlapping policy interval checks under a stable parent lock. Use NUMERIC and BigDecimal with explicit currency and unit. Disallow free-form executable policy data.

Force verified ticket-bound RLS and least-privilege grants. Use restricted resolver functions with fixed search path and no PUBLIC execution. Do not grant ordinary runtime DML on authority tables. Verify scope on every read, including grant search and impact previews. Privileged bootstrap must validate lab, operator and evidence independently of runtime tickets.

**Attribution migration.** V2 requires a membership-backed actor. Add typed attribution and subject fields first. Preserve historical IDs as LEGACY and distinguish known historical operator actions in a read projection only where journal evidence matches unambiguously. Never infer the employee performed the grant. Require exactly one verified EMPLOYEE, OPERATOR or SYSTEM principal for new events. Preserve the membership FK for employees. Replace the unconditional actor requirement with guarded typed constraints only after compatibility testing and a backup/restore rehearsal. Block operator cutover until the constraint transition is safe. Keep journal and security events linked. No destructive cleanup.

**Deployment order.** Expand schema and registry → backfill pinned role revisions without enabling new rights → install candidate resolver and locked writes → compare against V10 → verify governance coverage and explicit mandates per lab → atomically switch all consumers for that lab. Preserve explicit organization catalog grants and branch-only patient access. Never infer a mandate from existing exercise. Block old administration writes at cutover. Rehearse populated upgrade, replay and rollback before enabling. A failed shadow comparison leaves V10 active. After activation freeze affected writes and forward-fix, never disable a committed deny.

## 3. Decision algorithm and concurrency

Inputs are authenticated ticket and revision, trusted target resource, operation, business instant and typed request attributes. Derive actor, membership, organization and branch server-side. The operation determines data scope and accepted grant sources independently. Inspecting another employee uses an authorized projection, never impersonation.

1. Capture database time once per decision. Validate ticket, current epoch, authorization_version, actor, active membership, branch and context revision. Reject expired or locked sessions. Lock organization authority before dependent records. On conflict re-read under lock or abort.
2. For each required code select live grants from permitted scopes. Intersect with branch membership and registry support. For a wide operation evaluate all active branches separately, require a nonempty set and reject any failed branch. Never promote these grants into explicit organization rights.
3. Apply organization DENY globally. Apply branch DENY to that branch, including a read using an organization fallback. Reject branch rules on organization-only operations at write time. A deny wins over every direct or role allow. LIMIT alone never grants. For each candidate separately intersect its limits with all applicable restrictions and policy limits. Accept only if a single candidate covers the entire requested tuple. Never combine the amount of one grant with the resources of another.
4. For administration evaluate the actor's management entry right and the before/after diff across all affected bindings. Include both assignment tables, direct rules, inherited access, branch reopening, role revision publication, restriction relaxation and dormant effects. Each atomic change needs one complete live mandate covering target, code, action, branch, limits and duration. A grant mandate neither exercises the code nor permits issuing mandates. A relaxation requires both relaxation and restored-grant authority. Reject the batch on any missing check. Preserve the last effective administrator and governance custodian through scheduled changes. Never count catalog managers as administrators.
5. Reject direct and indirect self-application. The sole-admin request exception permits proposing an ordinary self-change only. A different authorized reviewer decides it. Recheck identities, independence, quorum, evidence, authority and exact diff on execution. No reviewer selected by the beneficiary. A decline, expiry, changed version or changed eligibility prevents application.
6. Resolve policy and qualifications in the owning domain, check hard invariants and persist audit and idempotency outcomes with the effect. A retry first rechecks live authorization and information visibility. Return the original authorized receipt without reapplying effects. Use organization replay for shared mutations, branch replay for branch mutations. Preserve original branch context as audit metadata.
7. Serialize mutations by organization, then sorted membership, branch, role, rule and target IDs using a common order. Invalidate authority in the same commit. Coordinate existing triggers and explicit bumps. Treat versions as monotonic, never require a delta of exactly one. Recheck scheduled bounds at effect time. Old tickets, jobs and downloads must re-resolve after commit. Clear cached UI state on context/version changes. No cache alone authorizes.

**Resolution examples.** North and South branch catalog.manage still cannot edit the shared catalog. A North catalog.read denial blocks an organization read fallback at North. A mandate to assign payment.collect without exercise permits assignment with the management entry right, never payment collection. Expiring that mandate stops new assignments but preserves valid grants. Explicit revocation uses a separately authorized impact preview and batch change.

## 4. API and approval contract

Proposed paths below are relative to /api/v1. Preserve current HTTP contracts until coordinated cutover. Require context revision, authenticated scope, CSRF for unsafe methods, no-store responses and allowlisted DTOs. Reject ownership fields. Use zero-based paging, default 25, maximum 100 and deterministic sorting. Sensitive searches and previews use POST bodies with no durable effect.

| Method and path | Input → output | Authority |
| --- | --- | --- |
| GET /access/templates and GET /access/roles | page, size → filtered summaries and revisions | Authorized role administration |
| POST /access/assignable-roles | targetMembershipId, branchId, page, size → minimal role choices with applicability | Branch employee administration plus scoped mandate inspection. No dependency on wide GET /roles. |
| POST /access/effective | membershipId, branchId where relevant, operation, optional typed attributes → Decision | Self or explicitly authorized scoped inspector. No grant to inspect from assignment alone. |
| POST /access/preview | Change → diff, impacted counts, required approvals, blockers and version token | Relevant manager and mandate or governance request eligibility |
| POST /access/changes | Change, preview token → 201 applied receipt or 202 pending change | Same checks repeated under lock |
| GET /access/changes/{id} | ID → redacted status, versions, approval progress | Authorized requester, reviewer or auditor within scope |
| POST /access/changes/{id}/decisions | APPROVE or REJECT, reason, expectedVersion, diff reference → 200 receipt | Independent registered reviewer with appropriate assurance |
| POST /access/history | target filters, page, size → authorized event summaries | Scoped audit access, separate from operational read |
| POST /policies/effective and POST /policies/preview | domain, branch, effective time, proposed fields for preview → approved parent, overrides, final values and validation | Scoped policy inspection or configuration respectively |
| POST /policies/changes | Typed policy change, expected parent revision and preview token → 201 or 202 | Domain configuration authority and applicable reviewer process |

Change is a discriminated union of ROLE_REVISION, ROLE_BINDING, BRANCH_ACCESS, EMPLOYEE_RULE, MANDATE, GOVERNANCE and POLICY. Require target IDs, scope, expected resource versions, reason, validity where applicable and an allowlisted action-specific payload. New records use expectedVersion zero. Server derives grantor, reviewer, tenant, risk and approval requirements. Never trust client-supplied calculated rights. All durable POST requests require Idempotency-Key. A preview token binds requester, intended targets, normalized payload, authority and policy versions and expiry. Re-preview after a conflict.

Decision fields: operation, targetScope, exercise, assignment, reasonCodes, sourceRefs, effectiveBounds, requiredChecks, authorityVersion, policyRevision and validUntil. Exercise and assignment independently return ALLOW, DENY or NEEDS_CONTEXT. Missing transaction data cannot produce a usable approval. Reason codes include NO_GRANT, EXPLICIT_DENY, INVALID_SCOPE, LIMIT_EXCEEDED, MANDATE_REQUIRED, FRESH_MFA_REQUIRED, INDEPENDENT_REVIEW_REQUIRED, QUALIFICATION_REQUIRED and POLICY_UNAVAILABLE. Redact inaccessible source references and credential evidence. Never expose raw tickets, MFA material or clinical records.

Change state: initial validation → APPLIED for eligible routine writes or PENDING for review. PENDING → REJECTED, EXPIRED, STALE or APPLIED. Final approval and application share a transaction and revalidate all inputs. Enforce unique reviewer and one terminal outcome. Standard governance requires two independent custodians for protected changes. Sole-admin ordinary owner grants and bounded ordinary mandate changes require one independent authorized reviewer. Protected changes retain the standard quorum. No quorum means no effect. Existing legitimate work continues. No automatic fallback to sole-admin mode.

Use existing RFC 9457 envelopes with correlationId and stable code. 400 bad contract, 401 invalid session, 403 denied, 404 absent or concealed target, 409 stale version, replay mismatch or conflicting state, 422 invalid scope combination or bounds. Dashboard visibility never substitutes for server authorization.

## 5. Workstation and policy contracts

Within Administration expose Roles & templates, Employees & branches, Delegation, Effective access, Policies and Review history. Use the existing Next.js stack. Show lab and branch persistently. Separate Can perform and Can assign. Use scoped projections for visible actions, including assignment and branch deactivation. Show source, inherited bounds, expiry and restrictions, without disclosing hidden subjects. Display missing evidence as unavailable, never as approval. Require explicit confirmation of reviewed changes, keyboard navigation, focus on validation errors, dirty-form protection, empty/loading/error/conflict states and duplicate-submit prevention. Key queries by membership, target, branch, authority and context revisions. Discard stale results and clear sensitive state on lock, logout and context change.

Policy lookup returns source revision per field, resolved typed value, applicable bounds and permitted override mode. Use one approved organization default at the domain event time, then only an approved exact-parent branch revision. Missing override inherits the default. LOCKED rejects overrides. TIGHTEN_ONLY permits subset methods, smaller caps or additional checks. BOUNDED_REPLACE requires an explicit allowed set or typed bounds. Reject unsupported comparisons and conflicting intervals. Changed defaults require validation of all affected sites before publication. Missing mandatory policy blocks the action. Employee limits can tighten the final result only. No arbitrary formulas or generic JSON execution.

Apply the eight domain contracts in [ADR-32](ADR-32.md) for test pricing, discounts, payment methods, billing, templates, turnaround, specimen workflows and clinical verification/authorization. Store applicable policy and clinical revisions with historical transactions. No approved tax, workflow, reference range, credential or specimen values are implied by this design.

## 6. Acceptance and ownership

| ID | Required proof before activation |
| --- | --- |
| AC01 | No grant, expired rights, inactive membership, foreign targets and absent context fail closed. Titles and platform status confer nothing. |
| AC02 | Direct allow plus role allow loses to deny. Organization denial blocks all sites. Local denial blocks fallback at one site only. A limit alone gives no grant. |
| AC03 | Assignment-only admin can grant within mandate but cannot execute. Exercise-only staff cannot assign. Test ceilings, duration, disjoint grants, branch sets, target eligibility, non-transitivity and prior grants after mandate expiry. |
| AC04 | Shared role edits, branch reassignment, hidden organization bindings, indirect self-change and last-admin removal are rejected atomically when unsafe. |
| AC05 | Sole-owner bootstrap, independent ordinary self-request, no reviewer, duplicate reviewer, stale diff, protected quorum, MFA freshness, recovery and downgrade attempts. |
| AC06 | Forced RLS with pool size one, clean and populated V10 upgrades, no unauthorized privilege widening, legacy grants and replay equivalence. |
| AC07 | Race revocation against writes, retries, approvals, delayed jobs and downloads. No stale effect after commit. Audit failure rolls back effects. Distinguish operator, beneficiary and system actor. |
| AC08 | All eight domains reject invalid overrides and missing mandatory evidence. Validate ledger invariants, clinical credentials, immutable artifacts and historical policy pins. |
| AC09 | Chromium and Edge cover assignment without wide role listing, hidden actions, restricted explanations, approval conflict, two tabs, keyboard navigation and stale state invalidation. |

**Candidate review boundary.** AccessReview evaluates one operation for one beneficiary. The locked caller must derive category, verified natural persons, request eligibility, canonical diff, valid reviewer authority and MFA evidence. READY only permits proceeding to final revalidation in that same transaction. Never combine separate READY results to authorize a batch. For a new, time-limited branch ALLOW only, the private staging command binds a preverified evidence reference to an immutable proposal, rejects reuse, records one vote per person, and appends one terminal result. It derives the review class from self versus other, using protected quorum for all other-person proposals in this rehearsal. It never processes routine assignments. Invalid or replayed inputs produce no effect. General request intake, verifier integration, mandate checks, client replay responses and live application remain pending.

The candidate mandate evaluator requires explicit restored grant tuples on a restriction relaxation. A relaxation mandate covers the restriction itself. Grant mandates cover each restored right at its own branch, resource set, ceiling and validity, including dormant effects. The caller must enumerate those effects from the locked before/after state. The evaluator cannot prove completeness of a caller's projection. The ordinary sole-owner grant evaluator requires a concrete branch even when the permission also supports organization scope.

### Trusted verifier boundary

CredentialService accepts password-only authentication for eligible accounts without TOTP. The general authentication timestamp alone therefore cannot establish positive MFA evidence. V22 adds a separate database-time TOTP verification timestamp and its exact ticket context revision. Scoped login, unlock and reauthentication record evidence only after successful TOTP validation. Context selection and lock clear it. Existing and unscoped tickets have no positive context evidence. A future consumer must match the evidence revision to the current unlocked ticket and recheck host, expiry, current credential epoch, authorization version and freshness at database time.

On 21 December 2026, the product owner approved membership-based staging using existing sessions and TOTP, independently verified account-to-person enrollment through offline bootstrap/recovery, and a separate scoped reviewer appointment. V23 records and revokes the binding through the existing offline operator entry point. The enrollment must use the independently established person identifier even if that person has multiple accounts. Each change binds the operator, subject and independent evidence to the operator journal and its typed audit event. An appointment alone cannot establish the identity link. A reviewer-only principal and production cutover remain separate decisions.

V24 connects the ticket and enrollment to one private flow for an eligible sole owner requesting a new, time-limited branch ALLOW for themselves. Intake locks the selected ticket and organization, checks the current credential epoch, authority version, membership, branch and fresh context-bound TOTP, and derives the immutable preview and pending proposal from server records. The requested code, reason and finite deadlines are inputs. An identical in-window retry can return the pending receipt after rechecking the same identity, scope, versions and intent.

Review reloads the pending proposal and derives proof from the reviewer's current ticket, active enrollment and exactly one active appointment for the proposal's branch, code and reviewer capacity. The natural-person identifier enforces independence even across separate accounts. The proof, vote, typed employee and system audit events, terminal outcome and candidate grant commit in one transaction. An eligible reviewer can close an expired or stale proposal without casting a vote. The older V16/V18 rehearsal remains confined to preverified fixture inputs. Authenticated proposals and fixture proposals use separate paths.

V25 stages a single ordinary, time-limited direct branch ALLOW for another verified person. The private preview pins the acting enrollment, selected branch, beneficiary enrollment, code, reason, expiry, exact mandate and organization authority version. The locked command rechecks those facts, branch employee management authority and fresh ticket evidence. A qualifying mandate must cover the exact beneficiary, branch, code, action and entire requested duration. This slice uses the already eligible R1/R2 branch codes with a time bound. It rejects restricted mandates, overlapping unbounded-in-resource direct grants and self-assignment through another account. This command does not add roles, memberships, mandates or new registry eligibility.

V25 commits the candidate rule, mandate-linked receipt and typed audit together. An in-process retry of the same preview and request key rechecks current access and the mandate before returning the still-active receipt. A restored or reissued mandate cannot replace the one bound to the preview. A restart requires a new preview and never causes automatic application of an earlier preview. Revocation stops future effects and receipt disclosure while the rule retains its original validity.

General governance intake still needs a canonical before/after projection across all affected grants and protected review for other change types. Recheck expiry, revocation, current eligibility and earlier votes before effect on future multi-review paths. Any future HTTP contract must make identity, tenant, verifier facts, database time and enforced versions server-derived.

### Implementation ownership

**Work split.** Senior owns 5A.1-C schema, resolver, governance, migration, audit and concurrency tests, and 5A.1-F policy resolution. Implementation agent prepares review fixtures first, then 5A.1-D DTOs/controllers and 5A.1-E administration UI against reviewed service contracts, followed by 5A.1-G policy UI. Both review 5A.1-H regression evidence. No phase is complete on design or mocked data alone except the explicitly documentation-only A and B stages.

**Next parallel task.** Produce docs/AUTHORIZATION_ACCEPTANCE_CASES.md only, mapping AC01–09 to synthetic test cases. Record prerequisites, inputs, expected outcomes, denial reasons, evidence and future test location. Distinguish current V10 behavior from future expectations. Flag gaps without choosing new policy. No runtime implementation or edits to this baseline.

## Stage C clarifications

[ADR-32 approved clarifications](ADR-32.md) govern AC01–09. Classify operations R1–R4 with an explicit allowlist and disabled unknowns. Treat suspension, deactivation and reactivation as separate branch-independent lab lifecycle decisions. An emergency suspension cannot assign rights. Re-evaluate restored effects under lock. Organization audits may lack an initiating branch. A branch action always requires one. Require monotonic invalidation, never an exact increment count. A sole owner may submit, never approve or directly execute, an eligible personal request.

### Shared policy evaluation checkpoint

[OperationalPolicy](../backend/src/main/java/com/labbuddy/shared/domain/OperationalPolicy.java) accepts only approved histories supplied by the owning domain. Resolve one exact organization, family, resource and branch at the business event instant. Intervals include the start and exclude the end. Validate the entire proposed publication timeline before committing it. The owning domain supplies its exact field set, allowed replacements, tightening comparison and combination constraints. Missing or ambiguous policy raises Unavailable. Callers must block the operation, alert administrators and persist the resolved values and revision IDs with the business event. No production clinical or financial values are supplied.

### Employee policy and draft boundaries

[EmployeePolicy](../backend/src/main/java/com/labbuddy/shared/domain/EmployeePolicy.java) requires an owning-domain validator and the exact membership, subject and operation. Query the scoped restriction history including future starts. Apply organization-wide and selected-branch constraints together using database time. The next restriction transition is only one cache bound. Check the authority version, policy revision and all other expiries independently. The result carries source and change references and cannot grant authority. The candidate risk matrix is approved for evaluation only. See [private clinical drafts](API_SPECIFICATION.md#private-clinical-drafts) for the sole new live API boundary.

## Masters integration

Apply existing exercise, delegation, independent governance, employee narrowing and clinical qualification checks to every approved [Masters](ADR-33.md) action. Configuration ownership never grants operational authority. The V20 matrix remains candidate-only. No formal clinical review, publication, pricing or activation action is introduced by the decision. Missing customer values do not block unrelated administration or synthetic engineering tests.

## V26 private protected branch grant

Only a BASELINE R3 non-owner code explicitly enabled for candidate branch grants can enter this path. The approved registry has no such code. Synthetic classification exists only in a disposable integration test. No runtime endpoint, appointment or authority is added.

The requester needs verified identity, fresh session MFA, branch management entry and an exact current GRANT mandate for another person. Bind the preview to its mandate version, recipient enrollment, absolute grant end and earlier review deadline. Retry with the same key and preview only after revalidation. A new proposal requires a fresh preview.

Serialize on the organization and proposal. Require two distinct verified custodians independent of requester and beneficiary with current branch and code appointments. Recheck prior vote identity, epoch, appointment and MFA alongside issuer, recipient, mandate and versions. One approval leaves the proposal pending. Rejection ends it. Stale or expired proposals grant nothing. Commit the final vote, staged rule, outcome and audit together. Existing runtime grants remain authoritative.

### Shared role source comparison

`RoleImpactRepository.compare` is private and read-only. In a single PostgreSQL snapshot, read the tenant role, authority version, current codes and every binding from both assignment tables. Include inactive targets and retain null branch exclusively for organization assignments. Return sorted before, proposed, added and removed code sets with all affected bindings. An unknown tenant-role pair returns no comparison. Unbound roles retain their code delta. Proposed codes are untrusted and may include unsupported entries. This inventory does not establish code eligibility, effective permissions, authority to edit, or approval. Rebuild from trusted sources under lock before any future mutation.

### Shared role dual mandates

Apply the [approved shared-role clarification](ADR-32.md#approved-clarification-for-shared-roles). The private V27 write records a candidate against an exact live source version. Current supported deltas are catalog.read in either scope and patient.read or patient.create at branch scope, conditional on their ordinary candidate registry classification. A legacy role conveys indefinite unrestricted sources, so finite-duration or resource/amount-limited mandates cannot cover them. The mandate itself must be current. Protected deltas and workspace changes remain blocked. Replaying a stale context or colliding request ID never writes another candidate. The private record is evidence only and cannot be promoted automatically.

### V28 private continuity and draft contract

A verified staging session additionally requires continuous organization coverage. Evaluate administrator rights on one membership, not the union of accounts for a person. The same natural person can hold both capacities but can never be counted twice for independent approvals. No active branch means no verified all-branch coverage. Current and scheduled blanket denials or restrictions disqualify the affected right. Only unrestricted eligible grants count. For current V8 rights check exact branch sources, including branch membership. A future gap blocks ordinary writes. Re-evaluate under lock before effects and after tentative coverage changes. Report the first gap separately from upcoming appointment expiries. Emergency withdrawal is an offline private evidence operation and does not require retaining compromised authority. Recovery remains restricted until coverage is restored.

A role draft requires a current verified administrator membership, fresh ticket MFA and role.manage at every active site. The server generates a new series ID on expected revision zero. Subsequent writes reference that exact tenant series and latest revision. Reject unsupported registry entries and changed retries. No draft may be resolved as a live role. Assignments remain separately gated.

## D-7 Option C — Implemented MVP Bounded Assignment Contract (V36)

For organizations explicitly opted into D-7 (`access_org_config.bounded_assignment = true`), V36 implements centralized bounded assignment without activating frozen V28 governance quorums or silent global cutover:

- **Authority separation:** Assignment actions (`GRANT`, `REVOKE`, `RESTRICT`, `RELAX`) are authorized strictly by latest append-only `access_assignment_scopes` entries matching `(organization_id, administrator_id, branch_id, code, action)` (`branch_id IS NULL` matches org scope only; never wildcard; never transitive; never inherited by newly created branches).
- **Evaluation order (shared by enforcement and inspection):** Authenticated identity/ticket/context/revision → branch membership → assignable catalog check (reject `RESERVED` / unimplemented) → union of active role grants + active individual `ALLOW` grants → subtract org-wide `DENY` (global) and matching branch `DENY` (local; `DENY` beats `ALLOW`) → permission-specific MFA/safeguards → domain invariants.
- **Shared-role safety:** `UPDATE_ROLE` and `SET_ROLE_ACTIVE` lock the organization (`hashtextextended(org, 310)`), enumerate every binding across `role_grants` and `organization_role_grants` (including inactive, suspended, and dormant memberships), reject direct/indirect self-targets (`access_same_person()`), validate authority over every added/removed code and exact scope, and reject atomically on any missing check.
- **Replay safety:** `check_access_replay_scope()` revalidates current bounded scope, fresh TOTP (`<= 300s`), and same-person rules before `replay.onceOrganization()` serves any cached receipt.
- **Legacy path alignment:** `delegable_codes()` and `change_administration()` enforce D-7 bounded scopes and fresh TOTP whenever `bounded_assignment_active(org)` is true. Un-enrolled labs retain V8 compatibility.
- **Cutover gate:** Global production authorization cutover remains separately gated pending parity review, operator drill, and Docker Testcontainers `AuthorityUpgradeTest` execution.

## Synthetic order and item cancellation

V68 registers `invoice.cancel.approve` as PROTECTED at BRANCH scope in D-7. It creates no grants or assignment scopes. Explicit bounded assignment, effective access inspection, restrictions, revocation and authorization invalidation use the existing administration workflow.

Issuance requires the new permission, both scoped reads, an active verified person and fresh MFA. Execution requires `order.cancel`, the applicable `invoice.cancel` or `invoice.correct`, scoped reads and fresh MFA. Evidence binds the exact cancellation terms and intended executor, expires in five minutes and is consumed atomically. Consumption of workstation evidence rechecks the issuer’s current effective approval authority. The issuer and executor must resolve to different verified people. [Security architecture](SECURITY_ARCHITECTURE.md)
