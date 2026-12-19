# Phase 0 architecture review — 18 December 2026

## Phase 2 follow-up

The product owner approved Q01, Q02, Q03 and Q21 on 18 December 2026. [ADR-22 through ADR-25](ARCHITECTURE_DECISIONS.md) supersede the corresponding open decisions below. See the [roadmap](DEVELOPMENT_ROADMAP.md) for implementation evidence. Domain-specific uniqueness and clinical release decisions still require their own checks.

## Baseline revision 0.2.0 — 18 December 2026

The product owner approved Q16, Q20, ADR-16 and P0 estimates. This update supersedes the original hold recommendation and historical counts below. The original findings remain available for downstream verification. [Roadmap](DEVELOPMENT_ROADMAP.md) governs sequence, [PRD](PRD.md) governs scope and [traceability](REQUIREMENTS_TRACEABILITY.md) records acceptance keys. ADR-17 and ADR-20 capture the resolutions. ADR-21 records estimates.

The development baseline includes a private pre-registration estimate, explicit repricing and confirmation and single atomic conversion. Q22 gates commercial validity and wording. The release contract now names authorizationId for D6. S1–S5, D1–D8 and E1–E4 remain verification obligations at their stated phases. No implementation evidence is implied.

### Phase 0 exit verification

**Passed for documentation.** The 133 original numbers, 23 IAM/DSH/AUD additions and 10 EST numbers give 166 distinct IDs. All 166 expand from the primary matrix and are represented in the test plan. All 92 method/path pairs have primary or supporting trace references across 35 planned scenarios. Relative file links and JSON examples resolved. No unchecked Phase 0 task remains.

The source baseline, terminology and phase dependencies now agree. Phase 1 is eligible to begin. First establish version-control exclusions, restricted development configuration and reproducible builds. Phase 2 still requires Q01, Q02 and relevant Q21 review. No application, migration, security test, financial policy, clinical procedure or deployment has been validated by this documentation check.

## Historical review of 0.1.0

**Recommendation: hold Phase 1 pending baseline approval.** Keep Phase 0 IN_PROGRESS. The proposed stack and modular monolith support the required workflow. No additional service or framework is justified. The blockers are contradictory sequencing, incomplete requirements attribution and unapproved interpretations of lifecycle and scope. The later design issues below block their named decisions, not every foundation task.

Reviewed [AGENTS](../AGENTS.md), [PRD](PRD.md), [system design](SYSTEM_DESIGN.md), [roadmap](DEVELOPMENT_ROADMAP.md) and all 12 companion drafts. README and .gitignore were empty. Repository files were untracked. This review is advisory. No document has gained approved status through this review.

## Q16 — adopt staged delivery under one booking transaction

**Recommend ADR-17 with an explicit roadmap amendment.** Keep the roadmap as the delivery sequence. Use the PRD sprint table for indicative scope only. Preserve system design §7 as the production transaction boundary. “Early vertical slice” should mean the smallest integrated scenario assembled in phase order. Bringing full billing and specimen planning into Phase 6 would pull unapproved responsibilities forward. Committing an order now and filling in invoices later would leave recoverable partial states without an approved recovery workflow.

Phase | Deliverable and evidence required to exit
---|---
0 | Product and architecture leads approve this sequencing, Q20 baseline and lifecycle interpretation below. Reconcile source text and review the three unchecked finalization tasks. Record owners and due phases for remaining decisions.
1 | Reproducible builds, locked dependencies, local private PostgreSQL, migration separation, configuration, health, redacted logging, security defaults and test harness. No business writes. Add secret and build exclusions before generating files. Establish restricted runtime access before any tenant data is created.
2 | Prove tenant bootstrap, branch denial, pool reuse, revocation, CSRF and role separation with synthetic fixtures. Include audit and replay foundations before first sensitive command. Gate Phase 3 on ISO evidence.
3–5 | Provision organization and employees, independent patient registration and approved catalog. Move minimal secure file metadata and logo validation to Phase 3 or explicitly defer its logo criterion to 11. Do not require report template FKs before their target exists.
6 | Test visit, order, item, priority and history operations inside an application transaction using rollback fixtures. Define the booking input and orchestration contract. Defer public confirmation, full cancellation and final status assertions. No standalone order commit route or production stub.
7 | Test invoice issuance against synthetic order fixtures, counter races, immutable lines, adjustments, replay, receipts and independent payments. Do not expose a partial booking. Gate calculations on finance decisions.
8 | Require both 6 and 7. Commit visit, order, expanded items, invoice, planned specimens, audit and replay together. Expose POST /bookings only after integration passes. Complete cancellation across affected modules and label printing. Prove late failure leaves no partial rows and same-key retry creates exactly one set. Failed payment leaves the booking intact.
9–11 | Complete worklist, manual revisions, explicit verification and authorization, then human release request and durable rendering. Phase 10 tests eligibility and amendment intent. Phase 11 proves retained bytes and history, including the first full patient-to-PDF slice and deferred patient history.
12–15 | Reconcile dashboards and operational views, run adversarial and recovery tests, rehearse both deployments, then conduct an authorized pilot. Build testable backup/restore tooling before Phase 13 drills. Phase 14 installs and validates it on target infrastructure.

**Required source edits after approval.** Update PRD §9, system design §§7 and 16, roadmap §§2–3 and Phases 3, 6–8, 10–14, ADR-17 and REC/BIL/SMP trace rows together. Keep module test gates distinct from end-to-end acceptance. Audit, access control and recovery tests start with the first relevant write. Estimates need re-evaluation after integration planning.

**Lifecycle alignment.** Adopt ADR-16 as a vocabulary decision subject to owner approval. AUTHORIZED belongs to an exact immutable result revision. RELEASED belongs to a report with verified persisted bytes and can be displayed against included revisions only. A queue worker cannot approve clinical content. Show an older released revision separately from a newer draft. Clinical eligibility, partial reports, same-person decisions and financial holds remain Q04–Q06. Do not infer policy from this state model.

## Q20 — preserve source IDs and make acceptance measurable

The [traceability matrix](REQUIREMENTS_TRACEABILITY.md) has 50 rows. The 133 unique numeric IDs are obtained by expanding ranges, including WRK and AUT. Matching all numbers does not establish 133 separate test oracles. For example ORG-001–007 lists more configuration concepts than numbers. Assigning numbers in sentence order would invent meanings.

**Recommend a versioned group baseline.** Freeze the exact PRD v0.1.0 groups as parent identifiers. Add individually testable child keys, retaining parent, source clause, scenario, expected outcome, owner, phase, status and evidence reference. Never renumber existing IDs. If individual original meanings are later supplied, record aliases and retain historical mappings. For example REC-010–011.invoice and REC-010–011.label distinguish atomic invoice creation from correct label identity without guessing which legacy number means which. Use stable section aliases for metrics and pilot acceptance. Product owner should explicitly accept group-level traceability or provide the missing individual mapping before finalization.

Proposed new ID range | Ordered meaning of each new ID | Verification
---|---|---
IAM-001–008 | 001 login, 002 recovery, 003 employee lifecycle, 004 multiple roles, 005 permission enforcement, 006 branch scope, 007 context switch, 008 platform clinical denial | IAM and ISO, including revocation across two organizations
DSH-001–009 | 001 visits, 002 collections, 003 outstanding, 004 pending samples, 005 pending tests, 006 pending approvals, 007 released reports, 008 overdue tests, 009 visibility and filters | DASH and CLOSE against seeded source rows
AUD-001–006 | 001 patient changes, 002 ledger activity, 003 clinical decisions, 004 permission changes, 005 file/export access, 006 event integrity and restricted reads | AUD and ISO with rollback and log inspection

These aliases are proposals only. Track dashboard billing totals as a roadmap Phase 12 addition pending explicit PRD attribution. Treat reset, job monitoring, printer checks, migration rehearsal and offline operation as traceable capabilities even where the PRD uses prose.

### Proposed measurement sheet for sign-off

- **Workload:** record release digest, hardware, mode, dataset, concurrency, request mix, network and cold/warm results separately. Use the system design assumptions of 10 staff, 200 visits/day and 100,000 historical patients as an initial fixture. Record sample sizes, errors, retries and timeouts alongside timings. Agree workload proportions and run duration before accepting results.
- **Routine API:** propose p95 below 500 ms per operation from proxy ingress to completed response for patient lookup, catalog search, worklist and ordinary booking. Separate file transfers, asynchronous work and errors. Do not mask a slow operation with an aggregate.
- **Report:** propose p95 below 5 seconds from accepted release request through queue, render, storage verification and committed availability. Record failures separately. Agree routine report page count and template mix. A 202 response alone cannot satisfy this target.
- **Reception:** PRD §3.4 says within 60 seconds and §10 says under 60. Propose strict under 60 for the timed scenario. Start at first search input for an authenticated returning-patient visit, stop on confirmed booking and billing with a recorded routine payment. Measure label printing and external payment wait separately. Report individual times, median, p95 and proportion under target. Product must select the pass statistic and operator/task mix.
- **Dashboard:** propose branch-local date for visits, issued amounts, tender/refund flows and successful releases. Count visits by visit ID and releases by release ID, distinguish amendments. Show outstanding and queues as timestamped snapshots, separate submitted from verified and count overdue only for pending items with a known expired deadline. Define historical-date behavior, exact pending state sets and amendment counting with lab leads. Never combine incompatible currencies or expose a hidden queue via totals.
- **Pilot:** retain zero tolerated cross-tenant exposure, wrong patient-result association or silent changes to released PDFs. Require every scheduled acceptance restore to pass. Record dates and owner for 30 days of feedback. No performance result overrides a safety failure.

### Traceability findings

55 of 85 unique method/path pairs appear directly in the matrix. The other 30 may support broader scenarios. Direct route coverage is a diagnostic, not a PRD requirement. Add explicit positive, denied and failure tests for material commands and link supporting reads to scenario fixtures. The [test plan](TESTING_STRATEGY.md) contains **29** named scenarios, correcting the earlier summary of 28.

Unreferenced routes by area (base /api/v1 omitted)

- auth — GET /auth/csrf, POST /auth/logout, POST /auth/recovery
- organizations — POST /organizations
- organization — GET /organization
- branches — GET /branches
- employees — GET /employees, POST /employees, PATCH /employees/{id}
- permissions — GET /permissions
- roles — GET /roles, POST /roles
- patients — GET /patients/{id}
- doctors — POST /doctors
- catalog — GET /catalog/departments, PATCH /catalog/tests/{id}
- orders — GET /orders
- invoices — GET /invoices, GET /invoices/{id}, POST /invoices/{id}/adjustments, POST /invoices/{id}/cancel
- payments — GET /payments/{id}/receipt
- specimens — GET /specimens, POST /specimens/{id}/events
- order-items — POST /order-items/{id}/reopen
- templates — GET /templates
- reports — GET /reports, GET /reports/{id}
- admin — GET /admin/jobs, POST /admin/jobs/{id}/retry

## Architecture findings and closure tests

“Gate” means the latest safe decision point. The proposed remedies do not authorize changing financial, clinical or security rules.

### Identity, security and isolation

ID / gate | Finding and impact | Recommended resolution and evidence
---|---|---
S1 / 2 | [Tenancy](MULTI_TENANCY.md) trusts an authenticated principal before RLS, while [schema](DATABASE_SCHEMA.md) and [operations](DEPLOYMENT_GUIDE.md) leave identity resolver, session, worker, provisioning and runtime connection grants incomplete. A caller-set SQL setting alone cannot prove identity. | Q01 needs a role-by-table/function matrix, trusted principal source and connection lifecycle. Prove each role cannot invoke other privileged paths. Test missing and spoofed scope, role changes and pool reuse. Review function ownership, fixed search path and PUBLIC grants against [PostgreSQL guidance](https://www.postgresql.org/docs/current/sql-createfunction.html).
S2 / 2–3 | [Security](SECURITY_ARCHITECTURE.md) proposes all-branch checks for organization actions, but a selected branch cannot see all branch grants under branch RLS. First branch provisioning has no prior membership. | Define a narrow administrative decision operation, first-owner audit identity, locking and last-owner protection. Test concurrent branch creation, self-grants and changes in a sibling branch. Do not grant cross-branch clinical reads.
S3 / 2–3 | Roadmap Phase 3 says deactivated employees cannot authenticate. A global account may still work for another lab. Account reset also crosses membership boundaries. | Under Q02–Q03 distinguish global account suspension from membership revocation. Reject the disabled lab immediately, preserve independently authorized access elsewhere, define zero-membership login behavior. Test old cookies, context switching and offline recovery.
S4 / 2 | [API](API_SPECIFICATION.md) exposes operator-only I commands alongside public routes. Proxy guidance forwards the whole prefix. Session DTO omits selected membership and login setup lacks an explicit first credential handoff. | Specify operator-only ingress or restricted tooling, new-user activation and independent proof. Test ordinary ingress denial, fresh CSRF after rotation and stale tabs across organizations.
S5 / 2 | Audit and replay use optional branch ownership. A branch change could defeat organization-wide key reuse or expose a replay after field-level access loss. | Q21 must define canonical scope per command, payload digest, encryption and expiry. Reauthorize returned fields and mask restricted data. Race identical and conflicting keys across branches and after revocation.

### Data and workflow integrity

ID / gate | Finding and impact | Recommended resolution and evidence
---|---|---
D1 / 2 | Schema declares created_by on tenant business writes, while organizations, bootstrap, jobs and backup projections lack a clear initiating identity in every path. Identity and session changes can span different connections. | Specify system versus human attribution, correlation and transaction ownership. Inject audit failure and prove no unlogged critical membership or credential change survives.
D2 / 2–5 | Conceptual FK expansion omits concrete parent tuples and trigger timing. Nullable S scope requires special handling. File ownership alone cannot distinguish branch branding from a report file. | Enumerate exact composite targets, purpose and approved asset state, same-branch and default checks, late child insert prevention and deferred validation. Test direct invalid writes and concurrent changes under restricted roles. See [constraint rules](https://www.postgresql.org/docs/current/ddl-constraints.html) and [RLS limits](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
D3 / 5–8 | Specimen requirements lack cardinality and sharing criteria. Turnaround origin, rejection eligibility, processing transitions and item completion are unspecified. Booking cannot safely infer tube count or deadlines. | Q15 requires approved state and association tables. Test multiple materials per test, shared tubes, cancellation of one item, rejection after work starts, replacement and deadline boundary.
D4 / 6–8 | [Billing](BILLING_ENGINE.md) requires evidence for approvalRef and correction history. Refund persistence lacks explicit approval reference and adjustments lack a defined credit/reissue relationship. Quote allocation by line ID may change if IDs are regenerated. | Q08–Q10 require a durable approval link, stable allocation tie-breaker, exact replay and signed reversal examples. Reconcile a tied discount across quote and issue, paid cancellation and a next-day refund. Block unsupported combined corrections.
D5 / 7 | Tender uniqueness is branch-scoped. A new key and tender ID can duplicate an external transaction. Daily close uses business dates for payments but issue and adjustment flows depend on timezone history. | Approve reference uniqueness by provider scope and uncertain cash process. Freeze date/zone for all postings. Test duplicate capture with changed key and historical reports after timezone change.
D6 / 9–11 | [Report engine](REPORT_ENGINE.md) requires exact authorized versions. ReleaseInput requires authorizationIds but Result and Review do not explicitly expose these IDs. Without them the UI cannot construct a reliable combined request. | Define an authorized selection DTO with authorization ID, revision, order version, signer and eligibility. Test selection across two items and reject changed, wrong-patient or stale sets.
D7 / 10–11 | Report uniqueness by report number and job target does not prevent two release requests with different keys for the same intent. Amendment records permit competing successors. | Define release identity and allowed successor policy under Q06 and Q21. Serialize on order and predecessor, enforce the approved uniqueness rule and race two signers, retry and reopen. Preserve both the original bytes and decision history.
D8 / 11 | Template validation and approval are required but template DTO and file metadata omit explicit approval provenance. A pending job can outlive a renderer upgrade. | Define asset-purpose binding, approved template evidence, frozen renderer/font identity and recovery of prior render inputs. Rehearse upgrade between enqueue and render, checksum conflict and lease loss.

### API, workstation and operations

ID / gate | Finding and impact | Recommended resolution and evidence
---|---|---
E1 / 1–3 | API shared expectedVersion rules conflate mutable versions and immutable series revisions. Branch creation requires an authorized manager before the new branch can have grants. Generated clients need unambiguous inputs. | Define a per-command concurrency and parent lookup table before freezing OpenAPI. Model branch creation plus initial grant explicitly. Test first creation, missing/stale versions and branch rollback.
E2 / 4–10 | [Workstation guide](UI_UX_GUIDELINES.md) expects receipt, scan, review and amendment workflows spanning multiple grants. Scan requires patientId while label and scan evidence rules remain undecided. | Produce least-privilege task profiles and end-to-end DTO walkthroughs. Require approved identity confirmation independent of merely echoing the scanned record. Test keyboard-only flows and denied data fields.
E3 / 11–14 | Backup pause covers sessions and workers, yet restoration verification requires representative files, role recreation and encryption keys. A shared Cloud pause affects all tenants. | Q12–Q13 require approved downtime scope, encrypted manifest, key custody, separate recovery access and lease reconciliation. Demonstrate isolated full restore and offline restart before site deployment.
E4 / 12–15 | Dashboard snapshot semantics, audit event scope and test evidence ownership remain vague. Some checks require lab examples and pilot equipment. | Apply Q20 measurement sheet, assign evidence owners and record unavailable fixtures as blocked. Test historical filter labels, redacted audit access and physical reprints. Obtain Q07, Q11, Q14 and Q18 evidence before pilot.

## Decision record and next action

1. Product and architecture leads decide Q16 and Q20 against the proposals above. Obtain clinical owner confirmation of lifecycle terminology. Record reviewer, decision date, accepted changes and unresolved exceptions in [ADRs](ARCHITECTURE_DECISIONS.md) and [questions](OPEN_QUESTIONS.md).
2. Reconcile PRD, design, roadmap, traceability and tests in one documentation revision. Verify source finalization, phase dependencies, metrics and remaining gates. Only then mark Phase 0 complete and begin Phase 1.
3. Keep Q01–Q03 and Q21 as prerequisites for affected identity and command designs. Require qualified clinical, finance, security and operating evidence before the affected phases. Q17 is conditional on pilot migration needs. Q19 remains deferred. No machine integration work follows from this review.

Verification scope: static document comparison, ID expansion, route matching, schema and workflow inspection, link and JSON checks. No application, migration, RLS policy, printer, performance target or recovery procedure was executed.
