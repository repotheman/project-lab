# LabBuddy — Development Roadmap

Version: 0.2.0
Status: Development baseline, delivery durations provisional
Architecture: Modular Monolith
Development Model: Incremental, Test-Driven
Target: Functional MVP and Controlled Laboratory Pilot

---

**Historical handover during Phase 5A.1-C — 19 December 2026.** Phases 0–4 including 3.5 are complete locally. **Phase 5A (departments, inactive test definitions, explicit org-scoped catalog authority and org-scoped idempotency)** is implemented and verified end-to-end: Testcontainers PostgreSQL 18 `mvn verify` (32/32), isolated Compose stack (`labbuddy-p5a-browser` on `127.0.0.1:18087`), `nginx -t`, proxied health, and Playwright in both Chromium (9/9) and Edge (9/9). Phase 5 remains `IN_PROGRESS` while 5B and 5C draft infrastructure proceeds separately from qualified rule implementation and activation. See the [development handover](DEVELOPMENT_HANDOVER.md) for details. No production or pilot sign-off is implied.

## Delivery order

**Self-service comes first.** Close routine tasks only when a trained employee can perform them through the workstation without a developer. Demonstrate creation, correction, reopening and recovery against a real backend. Measure progress by completed tasks. Keep approval and activation gates explicit. Finish the Test Master workflow before further authorization expansion or Phase 6.

**Current direction.** Deliver one secure laboratory workflow. The numbered phases below remain the detailed backlog and verification history. This delivery order takes precedence over earlier sequencing. Advanced ADR-32 work is frozen at V28 and excluded from MVP completion. The [simplified access model](ADR-34.md) is approved for implementation. Keep current live authorization until verification and separate switch approval. Continue approved core development now.

| Step | Demonstration with synthetic data | Current scope |
| --- | --- | --- |
| 1. Configure laboratory | Set up a lab and branch, confirm isolation from a second lab. | Existing organization management |
| 2. Create employees and assign permissions | Give reception and technical staff distinct branch access. Show that each can perform only their assigned work. | Existing administration. V29 isolated assignment and inspection. Live integration pending |
| 3. Configure Test Master | Find, create, configure, duplicate and revise an inactive test. Reopen both tests and compare saved revisions. | Workstation configuration available. See the [staff guide](TEST_MASTER.md). Clinical publication and activation remain closed. |
| 4. Configure prices and billing | Define a dated tariff, package and branch override. Verify exact amounts and reject ambiguous prices. | Private drafts and simulations. No live price use |
| 5. Register patients | Register or find a patient and review duplicates. Allow an estimate before registration. | Patient workflows implemented. Estimate issue and conversion pending |
| 6. Create laboratory orders | Book selected tests once. Pin exact configuration revisions and recheck accepted estimates atomically. | Phase 6 |
| 7. Invoice and collect | Issue an immutable invoice, collect split or partial payments and print a receipt. Reconcile retries and corrections. | Phase 7 |
| 8. Track specimens | Label, collect, receive and track the right specimen for every ordered test. Exercise rejection and recollection. | Phase 8 |
| 9. Enter results | Validate manual values, units and revision-bound formulas. Preserve corrections and provenance. | Phase 9 |
| 10. Verify and authorize | Require eligible qualified staff for the exact revision. Reject unauthorized release. | Phase 10 |
| 11. Generate and print reports | Generate a private report for the authorized revision. Print it and preserve the original through amendment. | Phase 11 |

**Synthetic workflow checkpoint.** A disposable test uses the actual patient registration and lookup API. Steps 6 through 11 then run in memory for one test, two payments and one specimen with supplied synthetic permissions and qualification evidence. The resulting test-only HTML was printed to a one-page A4 PDF with Chromium. No live price resolution, persistent downstream records, qualified sign-off, production print service or downstream workstation screens are implied.

**Acceptance.** Demonstrate this complete journey in isolation and repeat the critical failures across tenants, branches and concurrent retries. Verify audit linkage, session invalidation, financial reconciliation, immutable release, backup and restore. Validate the shared codebase in cloud and local deployments before pilot. An isolated demonstration never authorizes production use.

**Current milestone.** Finish the [Phase 5 acceptance work](#phase-5-completion-review) before starting Phase 6. The existing downstream rehearsal is historical evidence only. Keep qualified engine validation, each laboratory's configuration approval and production activation independent.

## 1. Development Objective

Build a reliable laboratory management platform supporting
the complete pathology laboratory workflow:

Optional estimate before registration
→ Patient registration or lookup
→ Test Booking
→ Billing
→ Sample Collection
→ Result Entry
→ Clinical Authorization
→ Report Generation

The MVP will support manual result entry.

Machine interfacing is explicitly excluded.

---

## 2. Development Principles

- Follow AGENTS.md throughout development.
- Complete one development phase before advancing. Phase order governs delivery. PRD sprints are indicative.
- Implement features in independently testable tasks.
- Maintain working builds throughout development.
- Include authorization and tenant isolation from day one.
- Do not postpone security until the final phase.
- Do not implement features outside the approved MVP.
- Update documentation whenever approved requirements change.
- Never use real patient information during development.
- Do not mark a phase complete without verification.

---

## 3. Roadmap Overview

| Phase | Module | Estimated Duration |
|-------|--------|--------------------|
| 0 | Documentation and Architecture | 3–5 days |
| 1 | Project Foundation | 3–5 days |
| 2 | Authentication and Multi-Tenancy | 7–10 days |
| 3 | Organization and Employees | 4–6 days |
| 3.5 | Backend Architecture Standardization | Checkpoint |
| 4 | Patient Management | 4–6 days |
| 5 | Test Catalog | 5–7 days |
| 6 | Reception and Orders | 5–7 days |
| 7 | Billing and Payments | 7–10 days |
| 8 | Sample Management | 4–6 days |
| 9 | Laboratory Worklist and Results | 7–10 days |
| 10 | Clinical Authorization | 4–6 days |
| 11 | Reporting Engine | 7–12 days |
| 12 | Dashboard and Administration | 4–6 days |
| 13 | Security and Reliability Testing | 7–10 days |
| 14 | Deployment | 4–7 days |
| 15 | Controlled Pilot | 30 days |

Estimates are provisional and assume consistent development
availability. They are not delivery commitments.

---

## Phase 0 — Documentation and Architecture

Priority: P0

### Tasks

- [x] Finalize PRD.md.
- [x] Finalize SYSTEM_DESIGN.md.
- [x] Create [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- [x] Create [MULTI_TENANCY.md](MULTI_TENANCY.md).
- [x] Create [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md).
- [x] Create [API_SPECIFICATION.md](API_SPECIFICATION.md).
- [x] Create [BILLING_ENGINE.md](BILLING_ENGINE.md).
- [x] Create [REPORT_ENGINE.md](REPORT_ENGINE.md).
- [x] Create [UI_UX_GUIDELINES.md](UI_UX_GUIDELINES.md).
- [x] Create [TESTING_STRATEGY.md](TESTING_STRATEGY.md).
- [x] Create [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).
- [x] Finalize AGENTS.md.
- [x] Record [major architecture decisions](ARCHITECTURE_DECISIONS.md).
- [x] Identify [unverified clinical requirements and open decisions](OPEN_QUESTIONS.md).
- [x] Map [MVP requirements to proposed implementation and tests](REQUIREMENTS_TRACEABILITY.md).

- [x] Reconcile Q16, Q20, ADR-16 and P0 estimates with the [review](PHASE_0_REVIEW.md).

Baseline finalized for development on 2026-12-18. Completion covers documentation only. Track [open decisions](OPEN_QUESTIONS.md) at their owning gates. Runtime acceptance remains pending.

### Acceptance Criteria

- Architecture decisions are documented.
- MVP scope is clearly defined.
- Database relationships are documented.
- Tenant isolation strategy is defined.
- Unverified requirements are explicitly identified.
- No conflicting architectural instructions remain.

---

## Phase 1 — Project Foundation

Priority: P0
Dependencies: Phase 0

### Backend

- [x] Configure secret and build exclusions before generation. Separate runtime and migration credentials.
- [x] Initialize Spring Boot application.
- [x] Configure Java 21.
- [x] Configure Maven Wrapper.
- [x] Configure Spring Security.
- [x] Configure Spring Data JPA.
- [x] Configure PostgreSQL.
- [x] Configure Flyway.
- [x] Configure OpenAPI.
- [x] Establish domain module structure.
- [x] Configure centralized exception handling.
- [x] Configure request correlation IDs.
- [x] Configure structured application logging.
- [x] Configure application health endpoints.
- [x] Configure JUnit and Testcontainers.

### Frontend

- [x] Initialize Next.js application.
- [x] Enable TypeScript strict mode.
- [x] Configure Tailwind CSS.
- [x] Configure shadcn/ui.
- [x] Configure TanStack Query.
- [x] Configure React Hook Form.
- [x] Configure Zod.
- [x] Establish frontend directory structure.
- [x] Configure API client.
- [x] Configure global error handling.
- [x] Establish design tokens.
- [x] Configure Playwright.

### Infrastructure

- [x] Create Dockerfiles.
- [x] Create development Docker Compose configuration.
- [x] Configure PostgreSQL container.
- [x] Configure Nginx.
- [x] Create environment configuration templates.
- [x] Configure GitHub Actions.
- [x] Configure dependency lockfiles.
- [x] Document local development commands.

### Acceptance Criteria

- Frontend starts successfully.
- Backend starts successfully.
- PostgreSQL connection works.
- Flyway migrations execute successfully.
- Health endpoints respond.
- Frontend communicates with backend.
- Automated tests execute successfully.
- Development setup is reproducible.

### Verification — 2026-12-18

- Maven wrapper verify passed on Java 21 with five tests, zero failures and zero skipped, against both an isolated native PostgreSQL 18 cluster and a fresh PostgreSQL Testcontainer in Ubuntu WSL.
- Flyway V1 created only a readiness view. Repeated migration applied zero additional changes. Verified restricted runtime grants, security denial, CSRF, correlation IDs, sanitized errors, database outage behavior and local OpenAPI generation.
- Frozen pnpm installation, strict TypeScript check and production Next.js build passed. The development UI is a status page only. The shadcn/ui configuration and typed form adapter are in place for later workflows.
- Docker Engine 29.1.3, Compose 2.40.3 and Buildx 0.30.1 built and ran the stack. Nginx configuration passed. Only 127.0.0.1:8080 was published. The one-shot migrator exited 0, all four services became healthy and restart retained migration version 1.
- Playwright passed four scenarios each on Chromium and Edge against native services and against Compose. The first Compose browser run lost the WSL session. Reopening Ubuntu and keeping it active resolved the failure without weakening tests. See [local commands](../README.md).
- [GitHub Actions](../.github/workflows/foundation.yml) configured. Hosted execution remains unverified. The evidence above is local and does not establish production readiness or tenant isolation.

Phase 2 decisions Q01, Q02, Q03 and Q21 approved. See [ADRs](ARCHITECTURE_DECISIONS.md).

---

## Phase 2 — Authentication and Multi-Tenancy

Priority: P0
Dependencies: Phase 1

### Database

- [x] Create users table.
- [x] Create organizations table.
- [x] Create branches table.
- [x] Create memberships table.
- [x] Create roles table.
- [x] Create permissions table.
- [x] Create role-permission relationships.
- [x] Create branch membership relationships.
- [x] Configure PostgreSQL session storage.
- [x] Establish restricted runtime database role.
- [x] Establish tenant-safe foreign key conventions.
- [x] Implement PostgreSQL RLS policies.

### Backend

- [x] Implement hostname aliases, privileged TOTP, automatic selection and workstation locking.
- [x] Implement secure password hashing.
- [x] Implement login.
- [x] Implement logout.
- [x] Implement session expiration.
- [x] Implement CSRF protection.
- [x] Implement login rate limiting.
- [x] Implement organization context resolution.
- [x] Implement branch context resolution.
- [x] Implement permission evaluation.
- [x] Implement tenant-aware transaction handling.
- [x] Implement current-user endpoint.
- [x] Implement secure account recovery workflow.
- [x] Establish scoped replay controls under Q21.
- [x] Implement foundational audit event recording.

### Frontend

- [x] Create login screen.
- [x] Create authentication state management.
- [x] Create protected application routes.
- [x] Create organization selector.
- [x] Create branch selector.
- [x] Create application navigation shell.
- [x] Create unauthorized-access screen.
- [x] Handle expired sessions.

### Acceptance Criteria

- Authorized users can authenticate.
- Unauthorized users cannot access protected endpoints.
- Organization A cannot access Organization B data.
- Branch restrictions are enforced.
- Database RLS blocks unauthorized tenant access.
- Connection pooling does not leak tenant context.
- Session and CSRF security tests pass.

### Verification — 2026-12-18

- Q01, Q02, Q03 and Q21 are resolved in [ADR-22 through ADR-25](ARCHITECTURE_DECISIONS.md). The Phase 2 isolation gate passed for the implemented tables and operations.
- Java 21 Maven verify passed 15 tests with zero failures or skips on both native PostgreSQL 18 and a fresh PostgreSQL 18 Testcontainer. Tests cover host aliases, password upgrades, privileged TOTP replay, recovery, lock and expiry, CSRF, grant revocation, branch denial and stale context. Repeated native runs exposed persistent throttling across test runs. Per-run test keys now isolate fixtures without changing application thresholds.
- Verified forced RLS, substitution of another tenant and branch within a valid transaction, cross-tenant foreign keys, pooled connection reuse, rollback, audit effects and concurrent replay. Two connections racing the same key produced one effect. Changed payloads and expired retries were denied.
- Existing development volume upgraded from V1 through V5 with zero users. Both stacks passed Nginx configuration and health checks. Verified all nine restrictive ticket policies. No production deployment or patient data.
- Strict type checking and Next.js production build passed. Six Playwright scenarios passed in Chromium and six in Edge through the isolated Compose proxy, including branch changes, lock, resume, logout and browser storage checks. See [reproduction steps](../README.md).
- Hosted CI, production TLS, operator identity verification drills and deployment-specific load calibration remain unverified. Phase 3 owns initial provisioning, branch management and employee and role administration. Each future tenant module needs its own isolation and business uniqueness tests.

### Release Gate

Do not implement tenant-owned business modules until
tenant isolation has been verified.

---

## Phase 3 — Organization and Employee Management

Priority: P0
Dependencies: Phase 2

### Tasks

- [x] Implement organization provisioning.
- [x] Implement laboratory profile settings.
- [x] Implement branch management.
- [x] Implement employee creation.
- [x] Implement employee activation and deactivation.
- [x] Implement role management.
- [x] Implement permission assignment.
- [x] Implement branch assignment.
- [x] Implement organization settings screens.
- [x] Implement employee directory.
- [x] Implement role configuration screens.
- [x] Establish private file metadata. Defer template references until Phase 11.
- [x] Implement secure laboratory logo uploads.
- [x] Record administrative audit events.

### Acceptance Criteria

- Owners can configure their laboratories.
- Owners can create branches.
- Employees can be assigned appropriate permissions.
- Deactivated memberships cannot access that lab. Keep access through other active memberships unless the global account is disabled.
- Administrative changes are audited.
- Tenant and branch isolation tests pass.

### Verification — 2026-12-18

- [ADR-26 and ADR-27](ARCHITECTURE_DECISIONS.md) record the approved administrative grant model and offline verification process. See [operator setup](DEPLOYMENT_GUIDE.md#provisioning-a-laboratory-and-enrolling-employees).
- Java 21 Maven verify passed 20 tests with zero failures or skips on the upgraded native PostgreSQL 18 cluster and on a fresh PostgreSQL 18 Testcontainer. The first container startup timed out during concurrent builds. A repeat with the same assertions and startup timeout passed.
- Verified provisioning replay, owner MFA, wrong-login, other-lab and reused proof denial, profile version conflicts, employee status and assignment, role delegation, self-grant denial, branch creation, last-branch protection, selected-site visibility and denied cross-tenant edits. Verified audit records, PNG re-encoding, size and dimension limits, checksum and rollback checks, authenticated upload replay and sibling-branch logo denial.
- TypeScript, production Next.js build, Compose startup, Nginx and readiness passed. Development upgraded from V5 to V8 with zero users and 13 forced-RLS tables. Browser tests used an isolated synthetic lab.
- Playwright passed seven scenarios each in Chromium and Edge. A permission refresh used to leave the Roles section. The test now waits for renewed authorization, confirms the saved role and reopens the employee assignment to verify persistence.
- Local verification only. Hosted CI, real-world operator checks and deployment validation are outstanding. Current templates grant only workspace access until explicitly configured, except the administrative owner. Review clinical and financial permissions separately. Future modules must guard dependent work before branch closure and protect existing series before changing numbering. Report template links remain Phase 11. Cloud storage configuration remains Phase 14.

---

## Phase 3.5 — Backend Architecture Standardization

Priority: P0
Dependencies: Phase 3

- [x] Document module-local layers, ownership and persistence conventions.
- [x] Separate resource controllers, services, request and response DTOs and repositories.
- [x] Verify JPA and JDBC within a single tenant transaction.
- [x] Review database responsibilities and preserve existing migrations and contracts.
- [x] Enforce boundaries and run backend, Compose and browser regressions.

### Verification — 2026-12-19

- [ADR-28](ARCHITECTURE_DECISIONS.md) and the [backend guide](BACKEND_ARCHITECTURE.md) cover module ownership, request handling, persistence and the V1–V8 function review. No migration or runtime dependency change.
- Java 21 Maven verify passed 23 tests with zero failures and skips on native PostgreSQL 18 and fresh PostgreSQL 18 Testcontainers. The final container run also checked all eleven administration OpenAPI paths and absence of storageKey in the specification.
- Compiled dependency checks enforce package boundaries and reject module cycles. A transaction test verifies matching PostgreSQL connections, JDBC visibility of a flushed JPA insert and rollback. Retained authorization, replay, concurrency and tenant isolation coverage.
- Isolated Compose build and readiness, migration exit, Nginx configuration and proxied health passed. Playwright passed seven scenarios each in Chromium and Edge with synthetic accounts. An initial Edge reload collided with the session broadcast navigation. The test now waits for that navigation before its independent reload and retains all logout assertions. Frontend type checking passed.
- Generated OpenAPI type and operation names may affect code generation. Review regenerated clients before adoption. Hosted CI and production deployment remain unverified. Phase 4 is a separate implementation step.

---

## Phase 4 — Patient Management

Priority: P0
Dependencies: Phase 3.5

Development gate — [Q15a](OPEN_QUESTIONS.md) and ADR-29 record approval of registration fields, observed age units, duplicate review and doctor contact data. Specimen decisions remain with the later workflow.

History scope — establish patient identity and independent history sections here. Connect branch visits in Phase 8 and released reports in Phase 11. Until connected, distinguish unavailable history from an empty search.

### Tasks

- [x] Create patient database schema.
- [x] Create patient identifier generation.
- [x] Implement patient registration.
- [x] Implement patient profile updates.
- [x] Implement patient search.
- [x] Implement duplicate detection.
- [x] Implement patient contact information.
- [x] Implement patient directory.
- [x] Implement patient profile screen.
- [x] Implement patient history foundation.
- [x] Implement referring doctor directory.
- [x] Record patient modification audit events.

### Acceptance Criteria

- Patients receive unique organization-level identifiers.
- Returning patients can be located quickly.
- Potential duplicates are identified.
- Patient records are tenant-isolated.
- Unauthorized users cannot access clinical information.
- Patient updates preserve appropriate audit history.

### Verification — 2026-12-19

- ADR-29 and ADR-30 record registration, duplicate review and the offline reception grant. V9 adds organization-scoped patients, contacts, counters, doctors and private revisions with forced RLS.
- Java 21 Maven verify passed 28 tests with no failures or skips on PostgreSQL 18 Testcontainers. Includes concurrent numbering, rollback of duplicate submissions, shared mobile and observed age matches, authorization, cross-organization isolation, replay, stale edits, private notes and the offline grant. The first test reused a matching name and age after removing a shared mobile. It now checks both conflicts and then tests a distinct edit.
- Type checking, production web build, isolated Compose startup, migrations, Nginx configuration and proxy health passed. Chromium and Edge each passed eight scenarios including registration, lookup, correction, referral entry and duplicate review. An initial preview timeout passed unchanged on rerun. The duplicate warning assertion now excludes the Next.js route announcer.
- Local synthetic verification only. Pilot workflow validation, retention decisions, hosted CI, production load and an interactive operator drill remain outstanding. History sections await the integrations listed in Phases 8 and 11. Phase 5 has not started.

---

## Phase 5 — Test Catalog

Status — **Phase 5A complete and verified. Phase 5 remains IN_PROGRESS.** The clinical draft editor and private pricing preview are verified. Authorization and operational policy integration remain in progress.

Development continues without customer values. Review [ADR-33](ADR-33.md) for the approved Masters architecture and [open questions](OPEN_QUESTIONS.md) for separate engine, laboratory and release evidence. Keep ADR-32 and deployment restrictions in force.

Priority: P0
Dependencies: Phase 3

### Tasks

- [x] Create laboratory departments. (Phase 5A: V10 `departments`, org-scoped CRUD/search/active filter/deactivation, immutable code, optimistic concurrency, audit and org-scoped replay.)
- [x] Create test definitions. (Phase 5A: V10 `tests` inactive stubs, creation/listing/filtering/editing, department association, immutable code, `CHECK (NOT active)` and `409 CLINICAL_APPROVAL_REQUIRED` activation guard.)
- [x] Create immutable test definition draft versions. Published version selection remains gated.
- [x] Create test parameters in private drafts.
- [x] Configure draft result data types (numeric, qualitative and descriptive).
- [x] Configure draft measurement units.
- [x] Configure proposed reference ranges with explicit boundary inclusion.
- [x] Record age-specific range criteria in drafts.
- [x] Record sex-specific range criteria in drafts.
- [x] Configure proposed critical thresholds.
- [ ] Validate and apply clinical range selection and critical handling under Q05.
- [ ] Complete specimen requirements beyond material, container and handling metadata.
- [ ] Complete turnaround calendars and clock semantics beyond proposed events and minutes.
- [ ] Complete package administration and version selection beyond V30 private composition history.
- [ ] Complete branch-specific pricing beyond private versioned proposals and window comparison.
- [ ] Implement test activation and deactivation.
- [x] Implement test catalog management screens. (Phase 5A departments and inactive test workspace; Playwright verified in Chromium and Edge. Clinical/pricing tabs remain Phase 5B/5C.)

### Phase 5B and 5C development and activation gates

The product owner permits policy-independent work before ADR-32 cutover. Keep all drafts isolated. Clinical draft reads and edits require both explicit organization grants. Branch grants cannot substitute. No formal review request, return, withdrawal, approval or publication route is available. Pricing has no live API, operational reader, navigation entry or catalog permission fallback.

| Decision point | 5B clinical definitions and specimens | 5C rates, billing and packages |
| --- | --- | --- |
| Proceed now within existing approvals | Extend structural validation, version history, synthetic interval and dependency checks, tenant and replay tests, specimen metadata and traceability. | Extend private dated-list validation, conflict detection, synthetic category and package scenarios, precision, history and rollback tests. |
| Approved architecture for isolated development | Masters navigation, reusable parameters, structured applicability, typed expression grammar, profile and specimen workflow models. | Rate Master, customer and corporate category model, package composition and supported billing option contracts. Keep simulations isolated. |
| Qualified validation of engine behavior | Q05 reviewers verify age event, sex criteria, boundaries, critical handling, units, typed arithmetic and failure modes. Q15b reviewers verify custody, sharing, routing, rejection and clock semantics. | Q08 reviewers verify inclusive and exclusive tax handling, precision, rounding and exemptions. Q09 reviewers verify precedence, overlap, allocation, discounts, tender uniqueness, credit and corrections. |
| Per-laboratory onboarding | Authorized personnel enter and approve actual definitions, units, formulas, limits, specimen requirements and calendars. | Authorized personnel configure actual tariffs, effective dates, categories, packages, classifications, discounts and tenders. |
| Operational activation | Require verified scoped access enforcement, dedicated qualified review authority, approved revision evidence and separate release approval. | Require explicit pricing permissions, validated financial methods, tenant approvals, immutable snapshots and release authorization. No operational pricing route yet. |

**Implementation sequence.** Prioritize the delivery order. Synthetic development does not require a real laboratory tariff or clinical data.

1. [ ] Complete the Test Master and billing configuration needed for the delivery order. Reuse the existing authorization boundary until verified ADR-34 cutover.
   - [x] Compare saved Test Master snapshots with the preceding revision when loaded. Include formula, applicability, container and timing changes. Component tests exercise comparison. Browser tests cover the draft workflow with a mocked API.
2. [ ] Expand isolated synthetic tests for two laboratories, colliding codes, branch variants, gaps, conflicts, invalid dependencies and unchanged historical snapshots. Keep fixtures out of onboarding defaults.
3. [ ] Under approved ADR-33, verify browser transitions before integrating the [Masters shell](MASTERS_UI_HANDOFF.md) and domain contracts. Reuse the verified draft editor and pricing preview. Do not expose pricing through runtime navigation.
   - [x] Isolated shell delivered. Chromium smoke check covered area search, selection and hiding choices on stale authority. Live shell integration remains open.
4. [ ] Complete generic typed validators and simulation paths for supported options. Link each option to independent expected cases. See [the simulation contract](CATALOG_SIMULATION.md).
   - [x] Compile restricted, revision-bound arithmetic and evaluate synthetic values with exact decimal operations. Reject unsupported inputs, syntax, complexity, cycles, units and invalid arithmetic.
   - [x] Detect overlap witnesses and internal gaps within one explicit numeric applicability group. Keep age, sex and clinical interpretation out of this check.
   - [x] Inspect isolated rate windows for test or package revision, category, scope, overlap, parent validity, branch eligibility and missing organization coverage at an event.
   - [ ] Build trusted revision projections and structured draft adapters with evidence and audit, subject to existing gates. Do not infer expressions or structured applicability from free text.
   - [x] Inspect isolated package and profile revisions, duplicates, commercial overlaps and tenant collisions. No price or clinical interpretation.
   - [ ] Complete trusted profile integration, specimen and timing validation, billing simulations and independently verified semantics.
5. [ ] Record qualified engine evidence, customer revision approval and operational release readiness independently. Attach the existing tenancy, replay, concurrency, audit and browser regression evidence to each release candidate.

- [x] 5B infrastructure — isolated draft API, immutable version history, parameter and unit metadata, proposed reference bands and specimen notes. No executable calculations.
- [x] 5C infrastructure — private price list repository, organization and branch lists, effective periods and append-only revision history.
- [x] Verify the private clinical draft editor. Conflict reload and retry safeguards passed in both supported browsers. The live synthetic draft round trip reproduced exact decimals and immutable history on V24. Qualified clinical workflows remain gated separately.
- [x] Implement isolated, props-only pricing comparison with synthetic presentation tests.
- [ ] Qualified domain validation, formal governance, published configuration, operational compatibility and activation safeguards. See [approval inputs](PHASE_5_APPROVALS.md).

### Phase 5A.1 — Authorization and operational policy foundation

**Enterprise governance frozen.** [ADR-32](ADR-32.md) remains a historical design and security reference. Schema head V31. Live permissions still use V10 grant semantics. The historical 32 backend and 9-per-browser results cover 5A only.

- [x] A — Review the [authorization inventory](AUTHORIZATION_INVENTORY.md) and [permission matrix](PERMISSION_MATRIX.csv).
- [x] B — Finalize architecture, governance, storage, API, UI, policy and [acceptance contracts](AUTHORIZATION_CONTRACTS.md).
- C — Frozen at V28. Preserve completed staging checks.
  - [x] Capture the V10 access baseline, verify a synthetic dump/restore and preserve discovery results through upgrade.
  - [x] Stage permission classifications without activating dormant or reserved codes. Add typed audit attribution and harden the reception operator checks.
  - [x] Add candidate employee rules and mandates, authority invalidation and isolated decision, quorum and lifecycle checks.
  - [x] Stage immutable legacy role pins and a single-operation review evaluator. No production decision uses these records.
  - [x] Implement private single-branch grant review from preverified evidence with immutable proposals, unique votes, terminal outcomes and atomic audit. Candidate branch eligibility defaults to false.
  - [x] Stage V18 immutable sole-owner previews, exact-context submission and idempotent pending receipts under the organization lock. No verifier or live route.
  - [x] Require exact restored grant authority for candidate relaxation checks and a concrete branch for ordinary owner grant review.
  - [ ] Complete trusted request intake, verified identity and MFA integration, final role bindings, mandate and policy revalidation, other change types, replay handling and suspension/restore commands.
  - [x] Approve the [membership-based verifier boundary](AUTHORIZATION_CONTRACTS.md#trusted-verifier-boundary) for private staging.
  - [x] Add positive TOTP verification time bound to the ticket's context revision (V22).
  - [x] Add private person enrollment and revocation with operator journal attribution, audit and authority invalidation (V23).
  - [x] Bind active enrollment and a separate scoped reviewer appointment to TOTP-backed proof for one bounded sole-owner branch grant. Derive intake and effect under lock in private staging (V24).
  - [x] Add private preview and locked apply for one ordinary branch grant under an exact existing mandate, with typed audit and a mandate-linked receipt (V25).
  - [x] Add private R3 single-branch grant review under an exact mandate with two independent custodians (V26, synthetic eligibility only).
  - [x] Compare legacy shared-role code changes and both assignment tables in one tenant-filtered snapshot, including inactive memberships and unbound roles. This is read-only source inventory.
  - [x] Verify V27 private shared-role staging with EDIT_ROLE plus GRANT or REVOKE for each changed code and affected scope. No live publication.
  - [x] Verify private V28 administrator and custodian coverage, future gaps, emergency withdrawal and isolated unbound role revisions.
  - Remaining enterprise work is deferred. Keep authorization parity, restricted database checks and explicit release approval for any MVP replacement.
- D/E — ADR-34 approved. Live V10 inspection and role previews are integrated. Individual assignment, restriction and restoration controls remain private until shared enforcement is verified and the switch approved.
- [ ] F — IN_PROGRESS. Shared operational policy resolution and timeline validation are implemented. Domain-specific validation, persistence, publication, concurrent changes, audit and live consumers remain open.
  - [x] Implement employee restriction intersection and typed private storage with append-only revocation and authority invalidation. Domain field allowlists, approved writers and operational integration remain open.
  - [x] Test synthetic inheritance in all eight families, exact parent binding, event boundaries, branch isolation, locked fields, tightening and bounded replacement.
  - [ ] Track [engine and customer evidence](PHASE_5_APPROVALS.md) independently. No customer values are required to develop generic capabilities. The V20 risk table remains candidate-only.
- [ ] G — Expose only settings required by the workflow in the relevant Master.
- [ ] H — Verify MVP authorization, migration, concurrency, isolation, revocation and browser workflows before switching.

### Stage C checkpoint — 19 December 2026

- [x] Verify the read-only V14 shadow projection for catalog.read, catalog.manage and patient.read under a real selected membership. Compare denial, branch scope, foreign context and live-path isolation. These three probes are not full parity.
- Java 21 offline Maven verify in Ubuntu WSL with PostgreSQL 18 Testcontainers passed **71 tests, zero failures, errors or skips**. Includes 24 FoundationTest cases, a populated V10 restore and upgrade rehearsal, 11 candidate authorization tests, 11 shared policy tests, 10 employee policy tests, 3 catalog draft tests, 2 architecture tests and 9 other unit tests. Repeated Flyway migration applied zero changes. V17 populated upgrade and review scenarios also passed a second isolated run. V18 also verifies concurrent duplicate submissions, changed keys, expired MFA, foreign contexts and stale retries inside the upgrade test.
- [x] Rehearse V10 → V14 → V21 including a late empty role, both assignment scopes, immutable pins, and unchanged live projections. Verify a competing organization reader blocks on a staged rule write and rollback restores the rule and authority version. The upgrade fixture also verifies V16–V18 through [ReviewScenarios](../backend/src/test/java/com/labbuddy/identity/repository/ReviewScenarios.java). Concurrent final approval and rejection produce exactly one terminal decision. Separate cases cover both outcomes, disabled branch eligibility, self-review, duplicate votes, changed reviewer appointments, revoked authority, audit rollback and retry. Synthetic data only. No live governance or UI claims.
- The initial upgrade test incorrectly called organization discovery with the migration role. Switching that assertion to the existing identity role resolved the failure without changing privileges. A synthetic duplicate department check exercises an expected unique constraint.
- Inspector corrections passed the isolated Node presentation suite (7/7) and TypeScript compilation with no emit. Routing, live data and browser scenarios remain open.
- V21 full verification passed twice after separating draft transport records from domain records. Final run in .local/phase5dual.log also removed each explicit organization grant in turn while preserving branch grants. Both draft history and replay were denied. The suite covers inactive tests, cross-tenant targets, stale revisions, audit scope, private list history, exact amounts, rollback, and lack of runtime pricing privileges.
- No Stage C browser or Compose certification. No live mandate, personal-rule, suspension or governance cutover. Use V10-style permissions for operational access. The other agent's acceptance-case corrections remain separate from these executable results. Phase 5B and 5C remain gated.

### Senior review checkpoint — 21 December 2026

- Candidate relaxation checks now evaluate each restored grant using its own branch, bounds and validity. The evaluator requires a complete server-derived projection from its future locked caller. An ordinary sole-owner grant review now requires a concrete branch, including for dual-scope permissions.
- Private clinical draft history reads page entries and the revision baseline in a single PostgreSQL statement. The same contract applies to empty and out-of-range pages. The existing ticket-bound checks protect the history and replay paths.
- Frontend TypeScript and the production build passed. Isolated inspector, clinical draft and pricing suites passed 17 tests. The draft editor Playwright suite passed five each in Chromium and Edge against the production frontend build with mocked APIs. Clinical editor sign-off remains open pending the conflict corrections and a real-stack browser run.
- The governance staging repository remains isolated. V22 records verified TOTP separately from general authentication, against the current ticket revision. V23 adds audited offline account-to-person enrollment and revocation for the approved membership-based path. See the [verifier boundary](AUTHORIZATION_CONTRACTS.md#trusted-verifier-boundary).
- Java 21 offline Maven verify against disposable native PostgreSQL 18.6 passed 74 tests with zero failures, errors or skips, excluding the Docker-specific upgrade test. A temporary native harness ran that test's populated V10 to V14 to V23 migration, dump/restore, repeat migration and governance assertions successfully. The original Testcontainers startup remains unverified in this session because the Ubuntu Docker socket requires interactive authorization.
- The enrollment test passed again in a fresh PostgreSQL database after adding a cross-organization denial and verifying that the rejected request leaves no operator journal receipt.

### V24 private governance checkpoint

- Locked membership-based intake builds one immutable sole-owner branch grant proposal from the current ticket, active person enrollment and eligible candidate code. Scoped review uses the exact branch and code appointment and excludes the requester's natural person across accounts. Proof, vote, terminal outcome, candidate grant and audit share one transaction. V24 persists enrollment provenance and isolates the preverified fixture path.
- Verified intake covers the bounded sole-owner ALLOW slice. Protected quorum and general mandate-backed actions still require verified before/after projections and exact affected-scope checks. The effective-access and policy administration routes remain future work.
- The populated V10 → V14 → V24 migration, dump/restore and existing governance rehearsal passed using a temporary native PostgreSQL 18.6 harness for the Testcontainers fixture. A repeated Flyway migration applied zero changes.
- Offline Java 21 Maven verify passed 75 tests against disposable native PostgreSQL 18.6 and produced the Spring Boot JAR. The Docker-only upgrade test ran separately through the native harness. The authenticated staging test exercises exact retry, branch and code scope, same-person exclusion, missing and expired TOTP, stale authority, rejection, concurrent decision, audit rollback and isolation from operational grants.
- The targeted governance case passed again after adding a forged-branch denial using an otherwise valid reviewer ticket.
- Independently reviewed the junior's clinical draft changes. TypeScript, the production build and 17 isolated tests passed. The updated mocked draft suite passed seven cases each in Chromium and Edge, including failed conflict reload, stale-context clearing and delayed duplicate submission.
- The live clinical draft Playwright case passed in Chromium and Edge on a disposable native V24 stack. It independently confirmed the junior's exact-decimal save and history round trip. Older Playwright specs remain outside this run.

### ADR-33 backend verification

The owner approved ADR-33 for generic development. Java 21 offline Maven verify in Ubuntu WSL with PostgreSQL 18 Testcontainers passed **107 tests, zero failures, errors or skips** and packaged the backend. Local log in .local/adr33-complete.log. This run includes 23 formula cases, seven band and rate timeline cases, architecture checks, the populated upgrade and FoundationTest. No new migration, HTTP endpoint or live permission. No new browser verification in this slice.

The [private simulations](CATALOG_SIMULATION.md) cover parts of M01, M03, M04 and M06 only. Pending work includes verified input and dependency projections, historical pinning through business transactions, reviewer and policy integration, qualified validation and operational release gates. The [parallel UI assignment](MASTERS_UI_HANDOFF.md) has been delivered for review. Controlled selection correction passed presentation tests. Browser checks remain open.

### V26 private governance checkpoint

- Final Java 21 Maven `verify` in Ubuntu WSL passed **108 tests with zero failures, errors or skips** against PostgreSQL 18 Testcontainers and packaged the backend. Local log in `.local/v26roles.log`. Includes architecture tests, populated upgrade and repeat migration, runtime privilege checks, shared-role comparison, stale reviewer epoch, rejection, audit rollback and concurrent final approval. No browser rerun or authorization cutover.

- The approved registry enables zero protected branch grants. The [private comparison and review contract](AUTHORIZATION_CONTRACTS.md) adds no runtime authority. The private path binds one R3 proposal to a verified issuer, a different beneficiary, an exact versioned mandate and two independent custodians. Prior votes are rechecked at decision time.
- The [Masters shell](MASTERS_UI_HANDOFF.md) passed 16 presentation tests, TypeScript and production build after correction. Controlled selection now checks the current scope synchronously. See the V30 review for later browser evidence.

### V27 private shared-role candidates

Java 21 offline Maven verify passed 111 tests with zero failures, errors or skips on PostgreSQL 18 Testcontainers and packaged the backend. Final log in `.local/v27locks.log`. Includes the populated upgrade, denied runtime privileges, two branches and organization scope, dormant and active assignees, missing edit and direction mandates, alternate accounts, rejected protected changes, audit rollback, grant and removal evidence and stale membership race. The concurrency assertion observes a real lock wait through pg_locks and pg_blocking_pids. No browser run or production cutover.

ADR-32 requires role.manage plus separate edit and direction mandates. Read all legacy assignment sources including dormant targets. The server records a complete comparison against one live version and invalidates contexts on success. This checkpoint excludes unbound changes, protected changes and changes to workspace access. Integrated administration and custodian succession checks, role publication, complete parity and cutover are still open.

### V28 private governance checkpoint

Java 21 offline Maven verify passed 117 tests with zero failures, errors or skips and packaged the backend. PostgreSQL 18 Testcontainers covered the populated upgrade through V28, private-table privileges, role revision races, administrator loss, future restrictions, appointment expiry, competing withdrawals and emergency recovery. All 33 frontend feature tests passed. Logs in `.local/v28final.log` and `.local/phase5-check-ui.log`. No browser rerun, live permission switch or operational release.

### V29 MVP access and workflow

V29 verification passed Java 21 offline Maven verify with PostgreSQL 18 Testcontainers (119 tests, zero failures, errors or skips). Includes a populated upgrade, restricted database privileges, branch scope opt-in and withdrawal, stale context rejection, exact retry, role snapshot removal, denial precedence and audit rollback. The synthetic patient registration and print rehearsal produced one A4 PDF via offline Chromium. Local evidence in `.local/mvp29third.log` and `.local/synthetic-report.pdf`. No manual operator-console drill, full workstation E2E rerun, physical printer test or production cutover.

The private ADR-34 adapter exercises assignment without exercise rights on explicit scopes, employee restrictions, effective inspection, custom-role code snapshots and context invalidation. No existing role gained permissions. Reuse the existing employee screens and scoped runtime infrastructure for the eventual integration. Keep V1–V28 intact and enterprise staging disabled. Ordinary module development proceeds under the approved classification without waiting for cutover.

### Phase 5 completion review

#### V32 private commercial draft masters · 24 December 2026

**Phase 5 remains in progress. Phase 6 is on hold.** Live pricing, discount and package HTTP routes, `lab_runtime` grants and workstation navigation remain closed pending [consolidated owner decisions D-1 through D-6](PHASE_5_COMMERCIAL_MASTERS_REVIEW.md) and financial validation (Q08/Q09).

- **Price Master (private staging + isolated UI):** Added V32 `price_draft_categories`, `price_draft_list_meta` and `commercial_staging_receipts`, `PriceMasterRules`, `PriceMasterStagingRepository` (org defaults, eligible branch overrides, overlap rejection across distinct lists, atomic bulk revision with dry-run diff, exact retry replay, rollback on single invalid row and inherited vs overridden projection) and isolated `PriceMasterWorkspace`.
- **Discount Master (private staging + isolated UI):** Added V32 `discount_draft_definitions`, `discount_draft_revisions`, `discount_draft_eligible_branches`, `discount_draft_restrictions` and `discount_draft_restriction_revocations`, `DiscountPolicy` (reusing `OperationalPolicy` & `EmployeePolicy` for `LOCKED`, `TIGHTEN_ONLY`, `BOUNDED_REPLACEMENT`, unit discipline, employee narrowing and revocation without inventing tax/stacking rules), `DiscountMasterStagingRepository` (with audit history) and isolated `DiscountMasterWorkspace`.
- **Package & Profile Master (private staging + isolated UI):** Added V32 `composition_draft_identities` and `guard_composition_unique_test()` DB trigger (forbidding duplicate test identities across different clinical revisions), `PackageMasterRules`, `PackageMasterStagingRepository` (create, revise, search, diff, structural overlap preview and read-only linked proposed draft prices) and isolated `PackageMasterWorkspace`.
- **Verification (24 December 2026, Windows JDK 21 + native PostgreSQL 18.6 + Chromium):**
  - Backend: Initial Maven verify (`-Dtest=!AuthorityUpgradeTest`) passed **126/126** tests (0 failures/errors/skips), including `ArchitectureTest` 2/2, `FoundationTest` 33/33 (Flyway V1→V32, negative `401`/`403` checks confirming `/api/v1/catalog/prices`, `/discounts`, `/packages` remain unexposed) and new unit tests. After fixing auto-generated UUID replay hashing, 5 text-block `where` spacing bugs and one assertion type caught by the integration suite, final Maven repackage + `ArchitectureTest` + unit tests passed **93/93** and rebuilt `labbuddy.jar`.
  - Upgrade & staging integration: Native PostgreSQL 18.6 `V10 → V14 → V32` populated upgrade (repeat migrate = 0 changes), zero-privilege verification (9 V32 tables × 3 restricted roles × 4 privileges denied), `ReviewScenarios`, `CommercialMastersScenarios` (cross-tenant isolation, colliding codes, replay, atomic bulk rollback, overlap rejection, `TIGHTEN_ONLY` / `LOCKED`, employee ceiling & revocation, duplicate test trigger, linked draft price preview, audit, and real `pg_blocking_pids` concurrency lock-wait), and `pg_dump`/`pg_restore` round trip all passed.
  - Frontend: **42/42** Node unit/SSR tests passed across 7 suites; `pnpm --dir apps/web typecheck` and `pnpm --dir apps/web build` exited 0 (routes remain `/`, `/_not-found`, `/login`, `/workspace` only).
  - Browser: `catalog-drafts.spec.ts` passed **11/11** in Chromium against `next start` (mocked API), confirming live Masters allowlist exposes Departments & Test Master only without pricing/package leaks. Separate isolated Chromium verification passed interactive save/reopen/conflict-recovery/duplicate-prevention flows across all three new draft workspaces against an in-memory synthetic harness (zero page errors; NOT live HTTP endpoints).
  - Not executed: Docker Testcontainers `AuthorityUpgradeTest` (WSL Docker socket required interactive sudo; equivalent upgrade ran on native PostgreSQL 18.6), live workstation E2E for new Masters (blocked on D-1..D-6 approvals), and Q08/Q09 qualified financial validation.

#### Self-service Test Master · 23 December 2026

Verification passed with 120 backend tests including PostgreSQL Testcontainers, 35 frontend tests, TypeScript, the production web build and 13 Chromium scenarios. Two browser scenarios used the real API and disposable synthetic PostgreSQL data through a local proxy. Eleven used mocked responses, including department 101 and sorting. The first browser run exposed an incorrect unsaved-changes prompt after saving. The corrected workflow passed on rerun. This verifies configuration, not deployment or operational release.

- [x] Work from the laboratory's test list. Search, sort, filter by department and create an inactive test. Reopen its latest configuration with the current name and department. Preserve all earlier versions.
- [x] Save short names, report labels, ordered parameters, result types, proposed reference criteria, restricted formulas, specimen containers and exact quantity/unit pairs, and turnaround metadata. Configuration is separate from clinical interpretation.
- [x] Duplicate an inactive test with a new code. Check both organization grants and the exact latest revision. Copy configuration only. Audit and replay the atomic operation. Reject stale, foreign and unauthorized copies.
- [x] Demonstrate creating and revising a duplicate through a real browser, backend and disposable PostgreSQL lab. Confirm the original remains unchanged.
- [ ] Qualified interpretation, formal review, publication, activation and consumption. Pricing, discounts and package administration are separate workflows. No live prices or booking were enabled.

#### V31 employee inspection, Masters navigation and categorized proposals

**Phase 5 remains in progress. Phase 6 is on hold.**

- Administration now separates organization grants from the selected branch's role sources and shows proposed code additions and removals. Existing role templates can be copied into independent, unbound roles using the current role creation path. This does not activate private direct grants, denials or assignment scopes.
- Masters routes catalog readers to Departments and Test Master. Existing organization checks still protect draft access. No synthetic area summaries, private price editor or package records are connected to live navigation.
- V31 adds private customer and corporate category references, sealed branch eligibility, exact parent binding and package prices. Unclassified legacy test proposals remain separate. Only synthetic staging can write categorized rates. No production tariff selection or allocation.
- The private employee change preview distinguishes current access, proposed access, role and individual sources, restrictions and assignment actions. It clears selections when the subject, scope, revision or action changes. No request is sent. The live application has no operator database access.

Frontend verification passed 35 feature tests, TypeScript, the Next.js production build and 10 Chromium scenarios with mocked APIs. Separate isolated Chromium checks exercised stale context handling, package-only decimal preview and permission selection reset. The first browser run exposed an ambiguous alert selector. The final test checks the branch mismatch message explicitly. A full live workstation rerun and production cutover remain outstanding.

Backend verification passed Java 21 Maven verify and PostgreSQL 18 Testcontainers through V31 on 22 December 2026. All 120 tests passed with zero failures, errors or skips. An initial 403 on the new employee endpoint was fixed by adding its exact authenticated GET matcher. Tests cover inspection under both management checks, foreign employee rejection, inactive memberships, selected branch isolation, package-only prices, invalid profile pricing, parent windows and denied runtime access to private tables. The tested source tree and Maven configuration matched the repository.

The synthetic parity check compared V10 directory sources and the ADR-34 projection for the same employee on a new branch. An organization-wide staged restriction correctly produced a STAGED_RESTRICTION difference. The live catalog continued to honor its V10 organization grant and rejected both the previous and a newly issued ticket after grant removal. This deliberate difference prevents treating a successful test as runtime cutover evidence.

#### Historical V30 verification

- [x] Evict affected lab login tickets on employee changes and assignment scope changes in the private ADR-34 adapter. An exact retry preserves a subsequent login. Audit failure rolls back ticket removal and authority changes.
- [x] Extend private Test Master revisions with range purpose, sex and age criteria, container, proposed turnaround events and duration. Compile numeric formulas against the exact organization and revision during save. Reject cyclic and missing dependencies without consuming the retry key. Preserve older draft shapes.
- [x] Add V30 private package and profile revision history, ordered membership, archived test identity checks, stale revision rejection, forced RLS and atomic audit. No runtime grants.
- [x] Compare exact organization and branch price revisions using explicit eligibility, currency, definition and time window. Add an isolated synthetic editor with exact decimal text, UTC periods, duplicate checks and preview only.

- [x] Compare the four enabled ordinary pilot codes for a branch and the eligible organization code under the same lock. Verify an unchanged baseline, scoped rejection and a staged individual grant. This checks permission sources only.

Final verification used Java 21 offline Maven verify and PostgreSQL 18 Testcontainers through V30. All 120 tests passed with zero skips, errors or failures. The first comparison run failed because staging cannot execute available_organization_grants. The corrected projection uses V10 joins without adding privileges. The final source copy matched the repository. Frontend feature tests passed 34/34, TypeScript and the production build passed. Chromium passed 8/8 catalog draft scenarios with mocked APIs. A separate local Chromium smoke check exercised the isolated Masters shell and price editor. No full live workstation E2E, operator drill, production cutover or qualified validation was performed.

Next product priority is self-service price, discount and package configuration within the approved limits. Keep live pricing closed pending financial validation and dedicated permissions. Track remaining ADR-34 comparisons for SQL guards, jobs and files separately. Prove that each difference has an explicit source before any switch. Keep private staging adapters outside the runtime.

#### What still blocks completion

| Decision or evidence | Responsible party | Work that can proceed now |
| --- | --- | --- |
| Bounded assignment, restrictions and inspection | Engineering under approved ADR-34 | Preserve live checks and prepare workflow cases. Enterprise staging is frozen. |
| Formal clinical review, publication and activation require distinct authorization and evidence. | Product owner and qualified clinical reviewers | Continue isolated revision, dependency, profile, specimen and turnaround validation. Keep tests inactive. |
| Price administration needs its own approved permissions. | Product owner and finance reviewers | Continue private price histories, package conflict checks and synthetic simulations. No live pricing routes. |
| Q05 and Q15b require clinical and laboratory workflow validation. Q08 and Q09 require tax and finance validation. | Qualified reviewers identified in [open questions](OPEN_QUESTIONS.md) | Collect independent expected cases per supported option. [Approval records](PHASE_5_APPROVALS.md) distinguish engine validation from lab onboarding. |
| Authorization cutover and operational release | Product owner after verification | Prepare evidence, migration rehearsal and rollback. No staged result can authorize live work. |

Missing customer data does not block engineering. Actual laboratory configurations need separate approval before use. No phase completion follows from passing a private test suite alone.

| Workstream | Verified scope and remaining acceptance work |
| --- | --- |
| 5A catalog | Departments and inactive catalog stubs are complete. |
| 5A.1 access | The workstation shows V10 grant sources. V29 isolated implementation includes ticket eviction. Shared ADR-34 enforcement, runtime direct changes, complete migration parity, end-to-end session tests and release evidence remain open. |
| 5B clinical | Private revision storage and editor are verified. Isolated arithmetic and interval checks are available for synthetic simulations. Q05 and Q15b require qualified validation before relying on clinical interpretation, specimen or turnaround results. Formal review, publication and activation each require the approved enforcement and evidence path. |
| 5C pricing | Private price drafts and isolated comparison are verified. Structural timeline and component overlap checks are available without billable price selection. Q08 and Q09 remain unresolved for validated tax, rounding, package and price resolution behavior. Generic modeling and synthetic checks can proceed. Operational pricing and permission activation require separate approval. |

Track generic capability completion independently of each lab’s onboarding. The [approval record](PHASE_5_APPROVALS.md) governs validated use. Phase 5 is in progress because platform capabilities, validation and security verification remain incomplete. The synthetic Phase 6–11 rehearsal is separate from production module completion.

- V25 Maven verify passed 76 tests and packaged the backend on disposable native PostgreSQL 18.6. The mandate test covers missing and insufficient mandates, natural-person independence, rollback, exact retry, stale or revoked authority, and the absence of any live exercise grant from staging.
- The targeted mandate regression passed again after adding a case where an otherwise valid mandate cannot overcome a denied branch management entry.
- The native upgrade rehearsal passed from populated V10 through V14 to V25, including dump and restore, repeated migration, restricted database privileges and the existing governance cases.
- All seven Playwright specs passed on the packaged V25 backend with disposable PostgreSQL and the repository's Nginx configuration adapted to loopback ports. Chromium passed 17/17 and Edge passed 17/17. The suite includes the internal and operator route denial, existing patient and administration workflows, and the live exact-decimal draft round trip.

### Phase 5A Verification — 2026-12-19

- Recovered WSL Ubuntu and Docker Engine `29.1.3` safely after clearing an orphaned `docker0` bridge conflict (`local-kv.db` backed up; all existing volumes preserved).
- Java 21 Maven `verify` against fresh PostgreSQL 18 Testcontainers on WSL ext4 (`maximum-pool-size=1`, Hibernate `ddl-auto=validate`): **32 passed, 0 failed, 0 skipped** (including `ArchitectureTest`, unit tests, `FoundationTest`, and spring-boot repackaged jar). Flyway V1→V10 applied cleanly and repeated migration applied zero changes.
- Rebuilt isolated Compose stack `labbuddy-p5a-browser` on `127.0.0.1:18087`: `migrate` exited `0` (schema v10), `postgres`, `backend`, `web`, and `nginx` reached `healthy`, `nginx -t` succeeded, and `/api/v1/health` returned `{"status":"UP"}`. Stack stopped afterward with volumes retained.
- Frontend `pnpm --dir apps/web typecheck` and `pnpm --dir apps/web build`: **exit code 0**.
- Playwright E2E against `http://127.0.0.1:18087` (seeded fresh disposable database with synthetic `browser-catalog` org-scoped `Catalog manager`): **Chromium 9/9 passed (`40.7s`)** and **Microsoft Edge 9/9 passed (`33.1s`)** including `catalog.spec.ts`.
- Interactive console prompts for `CATALOG` mode were not manually drilled (`CatalogGrant.grant(...)` is integration-tested). `DEPARTMENT_HAS_ACTIVE_TESTS` cannot trigger on real rows until Phase 5B relaxes `CHECK (NOT active)` on `tests`.
- ADR-31 review against `AGENTS.md` and ADR-22–30 found no security bypasses. Minor non-blocking observations are recorded in `ARCHITECTURE_DECISIONS.md`.

### Acceptance Criteria

- Laboratories can configure their own tests.
- Tests support multiple parameters.
- Numeric and qualitative results are supported.
- Reference ranges are versioned.
- Historical test configurations remain accessible.
- Clinical configurations are not invented by developers.

---

## Phase 6 — Reception and Orders

Priority: P0
Dependencies: Phases 4 and 5

### Tasks

- [ ] Test all Phase 6 order operations internally using rollback fixtures. No public partial booking.
- [ ] Prepare estimates without registration, draft storage, history and cancellation. Use catalog fixtures until Phase 7.
- [ ] Create patient visits.
- [ ] Create laboratory orders.
- [ ] Create order items.
- [ ] Implement walk-in registration workflow.
- [ ] Implement returning-patient workflow.
- [ ] Implement test search and selection.
- [ ] Implement package selection.
- [ ] Implement referring doctor assignment.
- [ ] Implement urgent order designation.
- [ ] Implement order lifecycle.
- [ ] Define order cancellation guards for integration in Phase 8.
- [ ] Implement order history.
- [ ] Create reception workspace.
- [ ] Implement keyboard navigation.
- [ ] Implement order status tracking.

### Acceptance Criteria

- Receptionists can register patients and create visits.
- Multiple tests can be booked in one order.
- Orders reference appropriate test versions.
- Orders belong to the correct organization and branch.
- Unauthorized order modifications are prevented.
- Order creation is transactional in rollback fixtures. Enquiries create no patient or debt.

---

## Phase 7 — Billing and Payments

Priority: P0
Dependencies: Phase 6

### Tasks

- [ ] Use synthetic orders until integrated booking. Implement shared pricing, discounts, tax, estimate validity, numbering, issue and private branded PDFs with no ledger impact.
- [ ] Create invoice schema.
- [ ] Create invoice items.
- [ ] Create payment records.
- [ ] Create refund records.
- [ ] Implement branch-specific invoice numbering.
- [ ] Implement pricing snapshots.
- [ ] Implement package pricing.
- [ ] Implement discount permissions.
- [ ] Implement invoice generation.
- [ ] Implement partial payments.
- [ ] Implement split payments.
- [ ] Implement outstanding balance calculations.
- [ ] Implement payment receipts.
- [ ] Implement authorized refunds.
- [ ] Implement invoice correction workflows.
- [ ] Implement configurable tax treatment.
- [ ] Implement daily collection summary.
- [ ] Implement invoice printing.
- [ ] Implement financial audit events.
- [ ] Implement idempotent payment recording.
- [ ] Implement concurrent payment protection.

### Acceptance Criteria

- Invoice totals are calculated accurately.
- Monetary calculations use BigDecimal.
- Historical prices are preserved.
- Duplicate payments are prevented.
- Outstanding balances remain consistent.
- Refunds cannot exceed eligible amounts.
- Unauthorized discounts and refunds are rejected.
- Financial concurrency tests pass.

---

## Phase 8 — Sample Management

Priority: P0
Dependencies: Phases 6 and 7

### Tasks

- [ ] Expose POST /bookings for direct and estimate booking. Integrate cross-module cancellation and history.
- [ ] Connect the patient profile to selected-branch visit history with visit.read.
- [ ] Create specimen records.
- [ ] Create specimen-to-order-item relationships.
- [ ] Create specimen event history.
- [ ] Implement specimen identifier generation.
- [ ] Implement barcode generation.
- [ ] Implement label printing.
- [ ] Implement sample collection queue.
- [ ] Implement collection recording.
- [ ] Implement laboratory receipt.
- [ ] Implement sample rejection.
- [ ] Implement rejection reasons.
- [ ] Implement recollection workflow.
- [ ] Implement specimen tracking screens.

### Acceptance Criteria

- Visit, order, lines, invoice, planned specimens, audit, replay and any estimate conversion commit together. Collect payment separately.
- Expiry and changed terms require confirmation. Race conversion and inject late failure to prove rollback and a single booking.
- Specimens have unique identifiers.
- One specimen can support multiple eligible tests.
- Specimens are associated with the correct patient.
- Rejected specimens cannot proceed normally.
- Recollection preserves original specimen history.
- Sample events are auditable.

---

## Phase 9 — Laboratory Worklist and Results

Priority: P0
Dependencies: Phases 5, 6 and 8

### Tasks

- [ ] Implement department-specific worklists.
- [ ] Implement pending test queues.
- [ ] Implement sample barcode search.
- [ ] Implement urgent test prioritization.
- [ ] Implement turnaround deadline tracking.
- [ ] Create result records.
- [ ] Create result versions.
- [ ] Implement numeric result entry.
- [ ] Implement qualitative result entry.
- [ ] Implement descriptive result entry.
- [ ] Implement draft result saving.
- [ ] Implement unit validation.
- [ ] Implement reference range resolution.
- [ ] Implement abnormal result flags.
- [ ] Implement critical result flags.
- [ ] Implement critical-result acknowledgment.
- [ ] Implement validated calculated parameters.
- [ ] Implement clinical observations.
- [ ] Implement result submission.
- [ ] Implement result correction history.
- [ ] Implement result source field.

### Result Sources

Enabled:

- MANUAL

Reserved for future integration:

- ANALYZER
- EXTERNAL_LAB
- API

### Acceptance Criteria

- Technicians can enter results manually.
- Results reference the correct specimen and test version.
- Invalid result values are rejected.
- Abnormal and critical flags use validated configuration.
- Result revisions are preserved.
- Unauthorized users cannot modify results.
- No machine integration code is introduced.

---

## Phase 10 — Clinical Authorization

Priority: P0
Dependencies: Phase 9

### Tasks

- [ ] Implement verification queue.
- [ ] Implement clinical authorization permissions.
- [ ] Implement result review screen.
- [ ] Implement correction requests.
- [ ] Implement verification workflow.
- [ ] Implement authorization workflow.
- [ ] Record responsible clinical personnel.
- [ ] Record authorization timestamps.
- [ ] Implement release eligibility rules.
- [ ] Implement amendment intent and reauthorization. Test retained bytes in Phase 11.
- [ ] Prevent unauthorized result modification.
- [ ] Implement clinical audit events.

### Acceptance Criteria

- Only appropriately authorized personnel can approve results.
- Unapproved results cannot be released.
- Critical-result handling follows validated laboratory policy.
- Released clinical data cannot be silently modified.
- Amendments preserve historical versions. AUTHORIZED belongs to exact revisions, RELEASED to persisted reports.
- Concurrent authorization conflicts are handled safely.

---

## Phase 11 — Reporting Engine

Priority: P0
Dependencies: Phases 7 and 10

### Tasks

- [ ] Extend trusted estimate rendering to clinical reports and verify first complete patient-to-PDF slice.
- [ ] Connect the patient profile to selected-branch released reports with report.read.
- [ ] Integrate JasperReports.
- [ ] Integrate Apache PDFBox.
- [ ] Create report template schema.
- [ ] Create template version schema.
- [ ] Implement digital letterheads.
- [ ] Implement uploaded PDF letterheads.
- [ ] Implement preprinted letterhead mode.
- [ ] Implement configurable margins.
- [ ] Implement laboratory logo placement.
- [ ] Implement patient information section.
- [ ] Implement test result tables.
- [ ] Implement reference range display.
- [ ] Implement abnormal result highlighting.
- [ ] Implement authorized signatory information.
- [ ] Implement multipage reports.
- [ ] Implement report preview.
- [ ] Implement PDF downloads.
- [ ] Implement printing workflow.
- [ ] Implement private report storage.
- [ ] Implement report artifact versioning.
- [ ] Implement amended reports.
- [ ] Implement durable report generation jobs.
- [ ] Implement failed-job recovery.

### Acceptance Criteria

- Reports contain authorized clinical data only.
- Reports render correctly across multiple pages.
- Letterhead modes produce acceptable output.
- Released PDFs remain immutable.
- Historical reports preserve their original template.
- Unauthorized report downloads are prevented.
- Report generation survives recoverable job failures.
- Printing is tested on representative laboratory hardware.

---

## Phase 12 — Dashboard and Administration

Priority: P0
Dependencies: Phases 7–11

### Tasks

- [ ] Implement daily patient visit counts.
- [ ] Implement daily billing totals.
- [ ] Implement daily collection totals.
- [ ] Implement outstanding balances.
- [ ] Implement pending sample counts.
- [ ] Implement pending test counts.
- [ ] Implement pending authorization counts.
- [ ] Implement completed report counts.
- [ ] Implement overdue test counts.
- [ ] Implement branch filtering.
- [ ] Implement date filtering.
- [ ] Implement audit log viewer.
- [ ] Build operator recovery tooling before Phase 13 drills and Phase 14 site setup.
- [ ] Implement backup status interface.
- [ ] Implement background job monitoring.
- [ ] Implement role-specific dashboard visibility.

### Acceptance Criteria

- Dashboard metrics match source records.
- Billed amounts and collections are distinguished.
- Branch restrictions are enforced.
- Sensitive information is visible only to authorized users.
- Failed background jobs can be identified.

---

## Phase 13 — Security and Reliability Testing

Priority: P0
Dependencies: All functional modules

### Security

- [ ] Test cross-tenant data isolation.
- [ ] Test unauthorized branch access.
- [ ] Test permission escalation.
- [ ] Test direct object reference vulnerabilities.
- [ ] Test SQL injection protection.
- [ ] Test XSS protection.
- [ ] Test CSRF protection.
- [ ] Test session expiration.
- [ ] Test authentication rate limiting.
- [ ] Test malicious file uploads.
- [ ] Review sensitive-data logging.
- [ ] Review dependency vulnerabilities.

### Data Integrity

- [ ] Test concurrent invoice numbering.
- [ ] Test concurrent payment recording.
- [ ] Test duplicate request handling.
- [ ] Test specimen-result associations.
- [ ] Test historical test version preservation.
- [ ] Test report immutability.
- [ ] Test report amendments.
- [ ] Test transaction rollback behavior.

### Reliability

- [ ] Test application restart.
- [ ] Test database connection interruption.
- [ ] Test background job recovery.
- [ ] Test backup creation.
- [ ] Test complete backup restoration.
- [ ] Test local operation without internet.
- [ ] Test multiple concurrent workstations.
- [ ] Benchmark representative laboratory workloads.

### End-to-End Testing

- [ ] Anonymous estimate to booking with expired, repriced, cancelled and concurrent cases.
- [ ] New patient to released report.
- [ ] Returning patient to released report.
- [ ] Multiple tests in one order.
- [ ] Partial payment workflow.
- [ ] Refund workflow.
- [ ] Rejected specimen and recollection.
- [ ] Critical result workflow.
- [ ] Report amendment workflow.
- [ ] Multi-branch access workflow.

### Release Gate

- No unresolved critical security vulnerabilities.
- No known cross-tenant data exposure.
- No known clinical data corruption.
- No known financial integrity defects.
- Successful backup restoration.
- All critical end-to-end scenarios pass.

---

## Phase 14 — Deployment

Priority: P0
Dependencies: Phase 13

### LabBuddy Cloud

- [ ] Configure production Docker images.
- [ ] Configure production environment variables.
- [ ] Configure HTTPS.
- [ ] Configure reverse proxy.
- [ ] Configure private object storage.
- [ ] Configure PostgreSQL backups.
- [ ] Configure monitoring.
- [ ] Configure application updates.
- [ ] Configure deployment rollback procedure.

### LabBuddy Local

- [ ] Configure local server installation.
- [ ] Configure LAN accessibility.
- [ ] Configure private filesystem storage.
- [ ] Configure automatic service startup.
- [ ] Configure local HTTPS and certificate trust.
- [ ] Configure scheduled backups.
- [ ] Configure restoration procedure.
- [ ] Configure offline operation.
- [ ] Configure update procedure.
- [ ] Document workstation setup.
- [ ] Document printer configuration.

### Acceptance Criteria

- Cloud deployment is reproducible.
- Local deployment works without internet.
- Multiple authorized workstations can connect.
- Backups and restoration are verified.
- Deployment documentation is complete.
- No production secrets are committed.

---

## Phase 15 — Controlled Laboratory Pilot

Priority: P0
Dependencies: Phase 14

Duration: Approximately 30 days.

### Pilot Preparation

- [ ] Identify suitable pathology laboratory.
- [ ] Confirm manual result entry is acceptable.
- [ ] Obtain appropriate deployment authorization.
- [ ] Validate laboratory workflow.
- [ ] Configure approved test catalog.
- [ ] Configure approved reference ranges.
- [ ] Configure approved branch estimate validity and branding.
- [ ] Configure pricing.
- [ ] Configure employees and permissions.
- [ ] Configure laboratory letterheads.
- [ ] Validate printer compatibility.
- [ ] Train laboratory employees.
- [ ] Establish incident reporting process.
- [ ] Establish backup and rollback procedures.
- [ ] Obtain appropriate clinical and regulatory review.

### Pilot Monitoring

- [ ] Monitor registration efficiency.
- [ ] Monitor billing accuracy.
- [ ] Monitor sample tracking.
- [ ] Monitor result entry accuracy.
- [ ] Monitor report generation.
- [ ] Monitor employee feedback.
- [ ] Monitor application errors.
- [ ] Monitor backup completion.
- [ ] Record missing workflow requirements.
- [ ] Prioritize confirmed usability problems.

### Pilot Exit Criteria

- Laboratory workflows operate reliably.
- Clinical reports are validated by qualified personnel.
- Financial records reconcile correctly.
- No unresolved critical defects remain.
- Backup restoration has been demonstrated.
- Laboratory feedback has been documented.
- Commercial readiness has been independently assessed.

---

## 4. Post-MVP Roadmap

### Enterprise governance milestone — deferred

Preserve existing code and migrations. Resume advanced delegation mandates, reviewer appointments, custodian coverage, multi-person governance quorums, advanced role approvals and complex permission self-requests only under a new explicit priority. No private staging activation. Required clinical and financial safeguards remain in the MVP.

### Version 0.2 — Pilot Improvements

- Workflow improvements.
- Performance optimization.
- Report customization improvements.
- Additional validated laboratory requirements.
- Legacy data migration utilities.

### Version 0.3 — LabBuddy Connect

- LAN/TCP communication.
- RS-232 serial communication.
- HL7 protocol support.
- ASTM support, subject to protocol confirmation.
- Machine-specific drivers.
- Unidirectional interfacing.
- Bidirectional interfacing.
- Offline result queue.
- Machine simulator.
- Technician configuration utility.
- Physical analyzer validation.

### Version 0.4 — Commercial Features

- Commercial licensing.
- Feature-based plans.
- Workstation entitlements.
- Analyzer entitlements.
- AMC management.
- Subscription management.
- Customer onboarding.
- Partner and sales console.

### Version 0.5 — Operational Expansion

- Inventory management.
- Reagent tracking.
- Quality control management.
- Outsourced laboratory workflows.
- Advanced financial reporting.
- Patient portal.
- Doctor portal.
- Communication integrations.

### Version 1.0 — Commercial Release

- Validated laboratory workflows.
- Validated initial analyzer integrations.
- Reliable deployment procedures.
- Commercial licensing.
- Customer support processes.
- Security and regulatory review.
- Documented recovery procedures.

---

## 5. Development Task Status

Use the following statuses:

- NOT_STARTED
- IN_PROGRESS
- BLOCKED
- IN_REVIEW
- COMPLETED

A task may only be marked COMPLETED after its relevant
acceptance criteria and verification steps have passed.

---

## 6. Progress Tracking

| Phase | Status |
|-------|--------|
| 0 — Documentation | COMPLETED |
| 1 — Foundation | COMPLETED |
| 2 — Authentication and Tenancy | COMPLETED |
| 3 — Organization | COMPLETED |
| 3.5 — Backend Architecture Standardization | COMPLETED |
| 4 — Patients | COMPLETED |
| 5 — Test Catalog | IN_PROGRESS. Test Master and billing configuration first. Advanced governance deferred. |
| 6 — Reception | Synthetic booking rehearsal only. Durable booking and estimates pending. |
| 7 — Billing | NOT_STARTED |
| 8 — Samples | NOT_STARTED |
| 9 — Results | NOT_STARTED |
| 10 — Authorization | NOT_STARTED |
| 11 — Reports | NOT_STARTED |
| 12 — Dashboard | NOT_STARTED |
| 13 — Testing | NOT_STARTED |
| 14 — Deployment | NOT_STARTED |
| 15 — Pilot | NOT_STARTED |

---

## 7. Codex Execution Rules

For each implementation task:

1. Read AGENTS.md.
2. Read relevant product and architecture documents.
3. Identify the current roadmap phase.
4. Inspect the existing implementation.
5. Identify dependencies and blockers.
6. Define acceptance criteria.
7. Implement the assigned task.
8. Write or update tests.
9. Execute verification commands.
10. Review security and tenant isolation.
11. Update documentation where required.
12. Update roadmap progress accurately.

Do not implement multiple unrelated phases in one task.

Do not stop after planning when implementation has
been explicitly requested.

Do not advance past a failed release gate.

Do not mark unverified functionality as completed.

---

## 8. Known Risks and Dependencies

- Clinical reference ranges require qualified validation.
- Clinical authorization policies require validation.
- Laboratory report formats require real examples.
- Printer compatibility requires physical testing.
- Regulatory requirements require professional review.
- Pilot customer availability is not confirmed.
- Customer acceptance without machine interfacing
  is not confirmed.
- Future analyzer compatibility requires documentation
  and physical machine access.
- Development estimates may change after implementation.

---

## 9. Definition of MVP Success

LabBuddy MVP is successful when a suitable laboratory can
complete its routine daily workflow using the software,
from patient registration through authorized report delivery,
without compromising clinical correctness, financial integrity,
tenant isolation, or data recoverability.
