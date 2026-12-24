# LabBuddy senior developer handover

**Self-service first.** Follow AGENTS.md §2.3. Verify routine tasks with the real backend. Start with the [staff workflow](TEST_MASTER.md) and [current roadmap](DEVELOPMENT_ROADMAP.md#phase-5-completion-review). The Test Master can be maintained independently in draft form. Preserve release restrictions. Later notes about downstream tasks are historical.

**V31 update** — See the [current Phase 5 review](DEVELOPMENT_ROADMAP.md#phase-5-completion-review). The employee grant view uses existing V10 role data. Masters opens the department and test editors only. Categorized rates, package amounts and branch eligibility remain private. Stay in Phase 5.

**Current priority through V30** — Finish Phase 5 before starting Phase 6. See the [current review](DEVELOPMENT_ROADMAP.md#phase-5-completion-review). The previous downstream rehearsal is historical. Keep V29 access and V30 compositions isolated. Preserve the V28 enterprise freeze.

**Resume Phase 5.** This handover includes the V28 private governance checkpoint. See [approved ADR-33](ADR-33.md) and [the corrected evidence gates](PHASE_5_APPROVALS.md). The application, working tree and other agent's work may have changed since this handover. Verify them before editing. Phase 5 remains in progress. A synthetic Phase 6–11 rehearsal exists. Production downstream modules remain open.

The [roadmap](DEVELOPMENT_ROADMAP.md#phase-5-completion-review) records V28 progress and historical V25 verification. Advanced governance is frozen at V28. Preserve it without activation. [ADR-34](ADR-34.md) is approved for implementation. Continue the synthetic patient-to-print workflow without waiting for customer data or access cutover. No live pricing, formal clinical review or authorization cutover is implied.

## First actions in a new chat

1. Read [AGENTS.md](../AGENTS.md). Run `git status --short`, inspect staged and unstaged diffs, and read relevant untracked files. Many prior changes, including migrations and documentation, are uncommitted. Preserve them. Never reset the workspace, edit applied migrations, commit or push without authorization.
2. Read the [development handover](DEVELOPMENT_HANDOVER.md), [roadmap](DEVELOPMENT_ROADMAP.md), [open questions](OPEN_QUESTIONS.md), [architecture decisions](ARCHITECTURE_DECISIONS.md), [ADR-32](ADR-32.md), [approved employee restriction addendum](ADR-32_REVIEW_PROPOSAL.md) and [authorization contracts](AUTHORIZATION_CONTRACTS.md).
3. Check the [other agent's assignment](PHASE_5_UI_HANDOFF.md) and inspect its files. Avoid overlapping edits. If work is ready, independently review the changes and run the applicable checks. Report specific findings, acceptance criteria and a correction prompt if needed.
4. Compare the current implementation with the [authorization inventory](AUTHORIZATION_INVENTORY.md), [permission matrix](PERMISSION_MATRIX.csv), [acceptance scenarios](AUTHORIZATION_ACCEPTANCE_CASES.md) and [Phase 5 approval record](PHASE_5_APPROVALS.md). Separate live behavior, private staging, missing integration, and decisions requiring approval. Scenarios in a document are not executed tests.
5. Follow [the workflow priority](DEVELOPMENT_ROADMAP.md#delivery-order). Continue the Test Master and pricing configuration under existing approvals with synthetic fixtures.

## Team responsibilities

The user wants the model reading this file to act as senior developer, software and database architect, security reviewer and technical lead. Own complex backend implementation, tenancy, concurrency, governance, clinical and financial integrity, migrations, integration review and phase sign-off.

The user coordinates a separate coding agent for routine frontend, forms, DTOs, simple controllers against approved contracts, straightforward tests and documentation. Give the user copyable prompts with exclusive file ownership, boundaries, required tests and reporting instructions. The user will relay the other agent's results. Check actual code, resolve technical doubts and review each phase before accepting it.

Verify browser transitions in the corrected [isolated Masters shell](MASTERS_UI_HANDOFF.md). Senior owns the [private catalog simulation contracts](CATALOG_SIMULATION.md) and Test Master integration. The earlier [UI assignment](PHASE_5_UI_HANDOFF.md) and conflict corrections are recorded as verified. Inspect current changes before assigning new work. Avoid duplicating the completed editor or private pricing preview.

## Project and environment

LabBuddy is a multi-tenant laboratory information management system for pathology laboratories and diagnostic centers. Cloud SaaS and on-premises LAN installations share one modular monolith. Core Local workflows must operate without internet access. The MVP uses manual result entry. Machine integration is out of scope.

- Repository on Windows at `E:\buisness\labbuddy`. PowerShell, Ubuntu WSL and Docker Engine inside Ubuntu were used. Ubuntu was moved to `E:\WSL\Ubuntu`. Inspect available tools and caches before installing anything.
- Backend uses Java 21, Spring Boot, Spring Security, Spring Data JPA, Hibernate, Bean Validation, Spring Modulith where appropriate, PostgreSQL, Flyway and PostgreSQL-backed sessions. Maven verification uses JUnit, Mockito and PostgreSQL 18 Testcontainers.
- Frontend uses Next.js, strict TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form and Zod. Use pnpm and Playwright with Chromium and Edge.
- Docker Compose, Nginx and GitHub Actions support delivery. Cloud storage is private S3-compatible storage. Local storage uses a private filesystem.
- Organize code by business domain, then controller, service, repository, entity, domain, DTO request/response, mapper and exception as needed. DTOs must remain independent of domain and persistence records. Prefer JPA for ordinary persistence and JDBC for specialized queries, locks and atomic commands. Scoped JPA and JDBC must share one transaction and connection.
- Preserve backend checks, active membership, branch eligibility, ticket-bound RLS, tenant-consistent foreign keys and restricted database roles. Never use migration credentials in the runtime application.

Before feature work, consult the relevant [PRD](PRD.md), [system design](SYSTEM_DESIGN.md), [backend architecture](BACKEND_ARCHITECTURE.md), [database schema](DATABASE_SCHEMA.md), [tenancy](MULTI_TENANCY.md), [security architecture](SECURITY_ARCHITECTURE.md), [API specification](API_SPECIFICATION.md), [billing](BILLING_ENGINE.md), [reporting](REPORT_ENGINE.md), [UI guidelines](UI_UX_GUIDELINES.md), [testing strategy](TESTING_STRATEGY.md), [deployment guide](DEPLOYMENT_GUIDE.md) and [requirements traceability](REQUIREMENTS_TRACEABILITY.md).

## Development state

| Phase | Historical status |
| --- | --- |
| 0–4, including 3.5 | Architecture, foundation, authentication, tenancy, organization, employees, backend standardization and patient management completed locally |
| 5A | Departments, inactive test stubs, explicit organization catalog grants and organization-scoped replay verified locally |
| 5A.1 | A and B complete. C authorization engine and F shared policy work in progress. Administration, integration, UI and full cutover checks remain open |
| 5B | Private clinical draft backend and editor verified. Qualified operational workflows remain open |
| 5C | Private pricing persistence and synthetic comparison verified. Operational pricing remains closed |
| 6 onward | Reception, orders, estimates, billing and later workflows have not started |

### Earlier product decisions

- Registration requires full name and DOB or observed age in years, months or days with observation date. Sex, email, address, restricted notes and referring doctor are optional. Mobile requirements are configurable by lab.
- Flag shared normalized mobile numbers or matching normalized name and DOB/observed age. Require authorized review and an audited reason to create a distinct patient. Never auto-merge. Create-only staff cannot inspect duplicate candidates.
- Estimates are P0. A patient may request a multi-test or package estimate before registration. Support private printing, history, cancellation and explicit acceptance. Keep enquiries outside the ledger and clinical workflow. A single atomic booking conversion must preserve the original, recheck prices and validity, and prevent duplicates. These are future requirements.

## ADR-32 decisions to preserve as historical context — enterprise development frozen

The user approved ADR-32 and its employee-level restriction addendum. The 15-code risk table was separately approved **for candidate checks only**. No production authorization cutover was approved.

- Use versioned role templates, lab-owned custom roles, scoped role bindings, personal grants and restrictions. Titles confer no authority. Branch access is independent. Branch grants never aggregate into explicit organization rights.
- Check exercise and assignment separately. An administrator with the appropriate management entry permission and explicit scoped mandate may assign a right they cannot exercise. Exercise alone never authorizes assignment. Check every affected target, branch, action, resource, ceiling and duration. Prevent indirect self-escalation, mandate chaining, uncovered changes and loss of the last effective administrator or custodian.
- Unknown operations, invalid scopes and stale context fail closed. Apply organization DENY globally and branch DENY locally, including organization fallbacks. LIMIT never grants. Require one complete grant per requested tuple. Missing transaction facts yield NEEDS_CONTEXT for inspection only.
- Standard protected changes require two distinct verified custodians independent of requester and beneficiary. SOLE_ADMIN requires verified enrollment. Eligible ordinary owner requests need one independent authorized reviewer. Protected changes retain standard quorum. Never infer sole-admin mode from headcount. No unrestricted super-admin or self-approval.
- Keep existing offline commands restricted to bootstrap and recovery as central administration replaces routine grants. Do not add module-specific provisioning commands.
- Recheck authority, version, evidence, expiry and scope inside locked transactions. Invalidate authority in the same commit as changes. Address delayed jobs, downloads, retries, stale tabs and scheduled expiries. Audit and replay records must commit consistently with their effects.

### Policies and qualifications

The eight families are test pricing, discounts, payment methods, billing workflows, report templates, turnaround times, specimen workflows and clinical verification/authorization. Select one approved organization revision at the business event time. Branch overrides must be approved, scoped and bound to the exact parent. Fields default to locked and can explicitly permit tightening or bounded replacement.

Employee restrictions apply last at database time. Only domain-allowlisted fields may be narrowed. Take the minimum comparable ceiling, intersect allowed sets and union required checks. Block incompatible units, unsupported changes, empty intersections and ambiguous configuration. Preserve baseline values and provenance. No permission bypasses clinical qualifications, validated ranges, financial invariants, immutable reports, tenant isolation or independent approvals.

## Implementation map and limits

Inspect [Flyway migrations](../backend/src/main/resources/db/migration/) before allocating another version.

| Versions | Purpose |
| --- | --- |
| V1–V9 | Foundation, identity, ticket security, organizations and patients |
| V10 | Catalog, explicit organization grants and organization replay |
| V11–V15 | Registry baseline, typed audit, candidate employee rules and mandates, three shadow probes and immutable legacy role pins |
| V16–V18 | Private governance, eligibility checks and preverified sole-owner previews |
| V19–V21 | Employee restrictions and revocations, candidate classifications and isolated catalog drafts |
| V22–V25 | Ticket TOTP evidence, person enrollment, verified governance intake and staged mandate receipts. No live cutover. |
| V26 | Read-only legacy role impact comparison, protected branch request provenance and reviewer epochs. Only synthetic eligibility exercises this path. |
| V27 | Private dual-mandate shared-role staging with audit and context invalidation. No live publication. |
| V28 | Organization custodian evidence, continuity projection, emergency withdrawal primitive and private unassignable drafts. No live activation. |
| V29 | Isolated ADR-34 classification, identity, scoped assignment and employee changes. No enterprise staging dependency or live cutover. |

**Live permissions still use V10-style enforcement.** The candidate engine cannot authorize live actions. A staged DENY cannot revoke a live grant. V18 consumes preverified records and does not establish verifier trust. Keep migration-role rehearsals isolated.

Inspect [identity domain](../backend/src/main/java/com/labbuddy/identity/domain/), [AccessReviewRepository](../backend/src/main/java/com/labbuddy/identity/repository/AccessReviewRepository.java), [ShadowAccessRepository](../backend/src/main/java/com/labbuddy/identity/repository/ShadowAccessRepository.java), [OperationalPolicy](../backend/src/main/java/com/labbuddy/shared/domain/OperationalPolicy.java), [EmployeePolicy](../backend/src/main/java/com/labbuddy/shared/domain/EmployeePolicy.java), [EmployeePolicyRepository](../backend/src/main/java/com/labbuddy/shared/repository/EmployeePolicyRepository.java), [TenantTransactions](../backend/src/main/java/com/labbuddy/shared/tenancy/TenantTransactions.java) and [catalog](../backend/src/main/java/com/labbuddy/catalog/).

Prioritize the laboratory journey from setup to printed report. Keep previous governance checkpoints as historical evidence. Verify security parity and recovery before any approved switch.

## Phase 5B and 5C boundaries

1. **Safe infrastructure** includes immutable draft storage, metadata editing, scoped history, validation, auditing, optimistic concurrency and idempotency.
2. **Synthetic development** includes proposed ranges, units, options, specimen metadata, turnaround notes and isolated pricing comparisons. Use clearly labeled artificial data only. Never use real patient information.
3. **Engine validation and customer onboarding are separate.** Develop generic software and synthetic simulations now within approved boundaries. Q05, Q15b, Q08 and Q09 require qualified validation of supported behavior. Each lab supplies and approves its own configuration before use. Never invent defaults or implement an unresolved clinical or financial decision as settled.
4. **Separate approval before activation** is required for clinical review requests and decisions, approval, publication, test activation, operational consumption, pricing permissions and live price resolution. Keep drafts isolated and tests inactive. The latest restriction on formal review takes precedence over earlier general approval for tracking.

Clinical drafts use GET and POST `/api/v1/catalog/tests/{testId}/drafts`. Require **both** explicit organization grants `catalog.read` and `catalog.manage` for reads, saves and retries. Branch grants cannot substitute. See the [draft API](API_SPECIFICATION.md#private-clinical-drafts). Catalog editing conveys no clinical authority.

Pricing uses private organization and branch draft lists with immutable dated revisions, precise numeric amounts and exact clinical draft references. No pricing endpoint, navigation, operational consumer or catalog permission fallback is authorized. Only isolated, props-only pricing presentation is permitted.

## Verification and reporting

The ADR-33 simulation checkpoint passed 107 backend tests on V25 with PostgreSQL Testcontainers. No new browser results are claimed. The roadmap also records earlier native V25 verification of 76 backend tests and browser results of 17/17 each for Chromium and Edge. These are historical results. The earlier V21 backend run recorded **71 passed, 0 failures, 0 errors, 0 skipped** in `.local/phase5dual.log`. It covered PostgreSQL 18 upgrades, architecture, isolation, policy evaluation, clinical drafts and private pricing. Removing either organization catalog grant blocked both history and replay despite branch grants. The log is local and may be absent in another checkout.

Earlier isolated inspector tests passed 7/7 and TypeScript compilation passed. The earlier Phase 5A browser run passed 9/9 in Chromium and 9/9 in Edge. Those results do not certify newer screens. Re-run appropriate Maven, frontend and browser checks on current code. Never weaken a test to make it pass.

For each task identify safety implications and acceptance criteria, implement permitted work, test it, review the diff and update the roadmap and handover. Report actual changes, migration versions, verification, limitations and next steps. Ask only for unresolved significant decisions under AGENTS.md. Continue independent work while awaiting input. Do not mark Phase 5 complete or advance to Phase 6 on the strength of staging tests alone.

Java 21 offline Maven verify passed 117 tests with zero failures, errors or skips and packaged the backend. PostgreSQL 18 Testcontainers covered the populated upgrade through V28, private-table privileges, role revision races, administrator loss, future restrictions, appointment expiry, competing withdrawals and emergency recovery. All 33 frontend feature tests passed. Logs in `.local/v28final.log` and `.local/phase5-check-ui.log`. No browser rerun, live permission switch or operational release.

V29 verification passed Java 21 offline Maven verify with PostgreSQL 18 Testcontainers (119 tests, zero failures, errors or skips). Includes a populated upgrade, restricted database privileges, branch scope opt-in and withdrawal, stale context rejection, exact retry, role snapshot removal, denial precedence and audit rollback. The synthetic patient registration and print rehearsal produced one A4 PDF via offline Chromium. Local evidence in `.local/mvp29third.log` and `.local/synthetic-report.pdf`. No manual operator-console drill, full workstation E2E rerun, physical printer test or production cutover.
