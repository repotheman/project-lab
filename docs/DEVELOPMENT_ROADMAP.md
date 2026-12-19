# LabBuddy — Development Roadmap

Version: 0.2.0
Status: Development baseline, delivery durations provisional
Architecture: Modular Monolith
Development Model: Incremental, Test-Driven
Target: Functional MVP and Controlled Laboratory Pilot

---

**Handover after Phase 4 — 19 December 2026.** Phases 0–4 including 3.5 are complete locally. Phase 5 is NOT_STARTED. See the [development handover](DEVELOPMENT_HANDOVER.md) for the source inventory, verification evidence, unresolved decisions and restart instructions. No production or pilot sign-off is implied.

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

Next task — create laboratory departments. Start with the organization-scoped department schema and permission tests for GET and POST /api/v1/catalog/departments. The API requires catalog.read and catalog.manage. V1–V9 do not seed these codes. Resolve initial assignment under the existing delegation limits before granting access. No catalog implementation has started.

Decision gates — consult [open questions](OPEN_QUESTIONS.md). Q05 covers clinical publication and evaluation, Q15b covers specimen and turnaround rules, and Q08–Q09 cover pricing and package decisions. Do not infer approval from the completed patient phase.

Priority: P0
Dependencies: Phase 3

### Tasks

- [ ] Create laboratory departments.
- [ ] Create test definitions.
- [ ] Create test definition versions.
- [ ] Create test parameters.
- [ ] Configure result data types.
- [ ] Configure measurement units.
- [ ] Configure reference ranges.
- [ ] Support age-specific reference ranges.
- [ ] Support sex-specific reference ranges.
- [ ] Configure critical thresholds.
- [ ] Configure specimen requirements.
- [ ] Configure turnaround times.
- [ ] Implement test packages.
- [ ] Implement branch-specific pricing.
- [ ] Implement test activation and deactivation.
- [ ] Implement test catalog management screens.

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
| 5 — Test Catalog | NOT_STARTED |
| 6 — Reception | NOT_STARTED |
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
