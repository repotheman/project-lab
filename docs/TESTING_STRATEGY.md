# Verification plan

See [Phase 13 verification](PHASE_13_ENGINEERING.md) for the subsequent native clean build, dependency fixes and remaining release gates.

## Measuring everyday work

Use the [PRD task boundaries](PRD.md). During development run focused tests for the changed path. At closure run the required regression suites and demonstrate affected tasks keyboard-first against the real backend using synthetic records. Include a validation error, recovery without unnecessary re-entry, and reopening saved work where applicable.

For timing, start signed in with the correct branch and permissions, a ready screen and synthetic inputs at hand. Include typing, required checks and application waits. Record external delays separately. Capture the task, setup, run count, elapsed times, avoidable clicks, screen changes, repeated inputs and mistakes. Compare the same scenario before and after where possible. Distinguish human timings from automated checks and API latency. Mark unmeasured goals explicitly.

Record findings in the existing phase evidence. Fix incorrect outcomes, lost work, unsafe shortcuts and broken routine paths before acceptance. Investigate missed timing goals and prioritize the largest avoidable delay. A provisional timing miss alone does not create a new release gate.

For Phase 7, initialize a disposable native PostgreSQL D-7 fixture and run `infrastructure/docker/phase7-finance-check.mjs` against the loopback backend. It uses ordinary application commands for financial postings and synthetic operator inputs for configuration and corrections. `FinancialPdfTest` checks extracted Unicode names, rupees, wrapping and pagination. Run `financial-workspace-live.spec.ts` against the isolated browser gateway. Keep the evidence for each A–S scenario in the [Phase 7 engineering review](PHASE_7_BILLING.md).

The V50 Reception suite exercises bound date filters, creator authority, revision comparison and adoption, catalog and pricing denials, and rollback at successive writes using disposable database faults. Testcontainers and native results are tracked separately in [Phase 6 Reception](PHASE_6_RECEPTION.md).

For native Maven verification, give each complete run a fresh disposable loopback `labbuddy` database with the standard migration, runtime and identity roles. Several integration scenarios create fixed synthetic identifiers. Set `jdk.httpclient.allowRestrictedHeaders=host` for tenant-host tests and point `java.io.tmpdir` at a writable directory for Windows tests. Package from a separate build directory when a local demo is using the workspace JAR.

Phase 6 evidence separates browser workflows, protected settings, role-based access, native rollback and container verification. Track Scenarios A–K individually in the [Reception delivery record](PHASE_6_RECEPTION.md).

Masters acceptance creates reusable parameter and specimen drafts through the workstation. Reuse a parameter revision across individual and multi-parameter tests. Revise both reusable definitions and reopen the original test to check its saved values and turnaround unit. Exercise a missing formula input, valid exact-decimal preview, denied access, exact retry and cross-tenant API reads and writes. Use fresh synthetic fixtures and distinct ports from the product owner's demo. Record browser, native PostgreSQL and Testcontainers evidence independently. See the [Phase 5 engineering closure record](PHASE_5_MASTERS_CLOSURE.md).

## D-7 senior acceptance

Exercise real HTTP account enrollment using offline operator proofs for both account-only and independently verified identities. Test a populated V36 upgrade with each binding type. Check attempted mode update and deletion, an interrupted operator transaction, continued enforcement of active restrictions and revoked grants, stale tickets, and the legacy employee and shared-role endpoints. Verify legacy organization-role visibility before bounded opt-in.

In a browser, attempt the hidden patient create against the API in the restricted branch. Create synthetic patients through the workstation in the sibling branch and again after lifting the restriction. Exercise commercial access and revocation, stale context, protected MFA, the last administrator and alternate-account guards. Record browser and backend proof independently, including the database-aged TOTP assertion. Track Testcontainers separately from native PostgreSQL. See the [D-7 senior review](PHASE_5_D7_SENIOR_REVIEW.md).

All scenarios are planned. Use [traceability](REQUIREMENTS_TRACEABILITY.md) for module ownership and [questions](OPEN_QUESTIONS.md) for missing oracles. No clinical result, tax rule or pilot hardware is certified here.

## Layers and fixtures

- JUnit 5 parameterized domain tests cover state edges, decimal arithmetic, policy resolution and permissions. Mockito only at boundaries such as clock and storage failures. Verify package dependencies and prohibit cross-module repository access.
- PostgreSQL Testcontainers with production major version and Flyway from clean and prior release. Separate migrator, restricted runtime and worker connections. Assert catalog grants, ENABLE/FORCE, constraints and indexes. No H2. Use independent committed transactions, synchronization barriers and timeouts to prove race outcomes. Compare final rows, audit and replay counts after retry and rollback.
- Spring API tests compare OpenAPI requests, status, content type, field allowlists, Problem Details, pagination, no-store, headers and CSRF. Generate unauthorized cases per endpoint. Include injection-shaped inert text, malformed uploads, account throttling, lost responses and permission changes. Verify sanitized logs and errors.
- Frontend component and form checks cover duplicate clicks, field focus, server validation, stale context, query invalidation and timeout recovery. Playwright against built UI and actual backend in Chrome and Edge with separate staff contexts. Check no sensitive browser persistence. Use PDFBox text and geometry assertions plus visual and physical review.
- Seed deterministic fictitious patients, two organizations and sibling branches, overlapping codes, disabled users, limited and multi-role users and a platform operator. Use fixed clocks and disposable private stores. Qualified reviewers supply signed synthetic clinical expectations. Finance supplies tax and reversal vectors. Missing approvals block corresponding acceptance. Never use production dumps or publish sensitive traces.

## PRD to test matrix

Each row specifies a scenario and expected evidence. Grouped IDs retain PRD granularity.

Scenario | PRD | Exercise and oracle
---|---|---
ORG | ORG-001–007, BRN-001–003 | Provision two labs, edit profile, branding, contacts, defaults and branches, assign then deactivate staff. Confirm isolated settings and immediate revocation.
ISO | ORG-008, BRN-007–008, §5, §8, §10 | Run every scoped route and table under A1, A2 and B1 with identical business numbers. Swap context, foreign keys, file and job targets. Reject leakage in reads, writes, joins, counts, replay, native SQL and pooled reuse. Compare authorized consolidated totals.
BR | BRN-004–006 | Override a default price and template in A2, race invoice allocation in both branches. Confirm correct fallback, distinct scoped counters and frozen historical choices.
IAM | IAM-001–008 | Authenticate multiple memberships and roles, rotate and expire cookies, logout, throttle, recover offline, race reset code consumption, revoke roles. Deny missing CSRF, self-escalation, platform clinical access and stale sessions.
PAT | PAT-001, PAT-002, PAT-003 | Register synthetic observed age and birth date alternatives. Search by number, name and normalized mobile. Review duplicate candidates, allow distinct patients sharing a phone. Race counter allocation.
AUD | PAT-004, AUD-001–006 | Change demographics, permissions, clinical and financial data, stream a report. Check minimal attributed events, no secrets, denied tampering, restricted viewer and rollback on failed critical audit.
HIST | PAT-005–006, TST-016, RES-012–013 | Change patient and approved configuration after booking. Compare old ordered version, specimen links, MANUAL revisions and released content. Reject other sources and unauthorized branch history.
REC | PAT-007–008, REC-001–004, REC-010–011 | Register then reuse across permitted branches, select doctor and multiple tests. Confirm one visit per booking, invoice and linked labels. Inject failure after each insert and retry after lost response.
ENQ | EST-001, EST-003, EST-006 | Create anonymous and optional-contact drafts, edit by version, retrieve by branch and number, cancel with reason, reject edits after issue and conversion after cancellation.
ESTPRICE | EST-002, EST-004 | Compare branch package, discount and tax with booking quote. Deny unauthorized discount. Race issue and verify one independent number, frozen terms and configured validity.
ESTPDF | EST-005 | Preview, print and retrieve privately offline. Check non-invoice branding, original terms after catalog changes, failed render retry and denied foreign PDF.
CONVERT | EST-007, EST-009 | Select existing or separately registered patient. Reuse items. Race different keys, replay identical request and inject late failures. Assert exactly one complete booking, preserved original and independent payment.
REQUOTE | EST-008 | Cross expiry at commit, change prices, revoke discount and deactivate components. Block unconfirmed or stale terms. Accept reviewed current terms once and audit changes.
ESTISO | EST-010 | Compare patient, clinical, ledger and dashboard counts before and after issue. Deny swapped IDs, history and files across branches and tenants. Verify safe audit without contacts.
PRICE | REC-005–007, TST-017, BIL-001–004 | Book package plus individual test with branch override. Assert component links and one package charge, reject stale quotes, preserve old price after publication.
DISC | REC-008–009, BIL-005–006 | Exercise approved fixed and percentage examples, allocation remainder and urgent flag. Deny unauthorized, expired and excessive discounts.
KEY | REC-012–013, §5, §8, §10 | Complete returning booking through billing and check report progress by keyboard. Time repeated runs, check focus, zoom, screen reader announcements and dirty navigation.
CAT | TST-001–004, TST-009–010 | Publish department, test code, parameters, material and turnaround. Reject inactive dependencies, invalid durations and unapproved revisions.
RANGE | TST-005–008, RES-004–006 | Use approved synthetic fixtures at and around age, sex, unit and threshold boundaries. Compare selected range, flags and saved inputs. Reject ambiguous rules.
TYPE | TST-011–014, RES-001–003, RES-008–009 | Save numeric, qualitative, descriptive, calculated and observation fields, resume draft. Reject wrong unit/type, cycle, missing dependency and unsafe formula. Missing stays absent.
CRIT | TST-015, RES-007 | Use approved critical fixture, verify flag, communication recipient, acknowledgment and timing. Exercise missing evidence under approved gates.
PAY | BIL-007–009 | Run worked ledger with all supported methods in variants. Race last balance, replay tender and key, change payload and fail split leg. Assert no duplicate or partial commit.
REF | BIL-010–011 | Race refunds beyond eligible amount. Deny unapproved cancellation, preserve original invoice and verify correction and refund reconciliation.
CLOSE | BIL-012–014 | Compare printed invoice and day close across midnight, mixed approved tax treatments, rounding ties and later refund. Match ledger sums exactly.
SCAN | SMP-001–003, SMP-004–007 | Print and scan one barcode for multiple compatible tests, collect and receive with actor/time. Deny wrong patient, order, material and branch.
REJ | SMP-008–010, SMP-011 | Reject without then with reason. Stop progress, race replacement, require one new ID and linked event history. Block old sample submission.
WORK | WRK-001–009 | Filter pending tasks by department, date, urgency and barcode, advance clock across deadline. Compare identity, overdue indicator and result navigation.
AUTH | RES-010–011, AUT-001–008 | Submit, return, revise, verify and authorize. Check qualified actor/time and queue. Race reopen against approval and release, block stale or incomplete sets.
AMD | AUT-001–008, RPT-015–016 | Amend with reason and renewed decisions. Compare original bytes, checksums and signers before and after. Fail replacement and retain original.
PDF | RPT-001–003, RPT-013–014 | Combine authorized versions, change active template, crash after storage before commit and reclaim lease. Verify single immutable artifact, denied early reads, authorized preview, download and print.
LAY | RPT-004–007, RPT-008–012 | Render all three modes with multipage data. Inspect A4 boxes, margins, logo, patient, values, units, ranges, flags, fonts, signatory and physical print. Reject invalid uploads.
DASH | DSH-001–009 | Compare all counts, overdue tasks, collections, debt and billed totals to scoped source records. Verify restricted fields absent.
RESTORE | BAK-001–008, §5, §8, §10 | Run manual and scheduled encrypted backups. Test status, retention hold, missing keys, corrupt files, unauthorized restore and full isolated recovery with balance, access and checksum checks.
PERF | §5, §8, §10 | Measure latency distribution, throughput, pool waits, job age and resource use under representative load, record environment and regressions.
LAN | §5, §8, §10 | Disconnect WAN before cold boot. Complete login, recovery, booking through printing and backup on two workstations. Restart server and verify durable recovery.

## Release gates

1. Pull requests run locked builds, TypeScript strict checks, unit, module, contract, migration, isolation and affected UI tests. Block failures and unreviewed secret, dependency or image findings. Phase 2 requires ISO before business modules.
2. Integration builds run Playwright new and returning patient → booking → partial and split payment → barcode → rejection and recollection → result → critical communication → review → explicit authorization → PDF → amendment. Repeat with denied roles, interrupted database and job recovery. Verify refund path independently.
3. Release candidate runs both storage adapters, offline local, update and [restore drill](DEPLOYMENT_GUIDE.md). Proposed load from system design: 10 concurrent users, 200 visits/day and 100k patient history. Record warm and cold p95 routine API against 500 ms, routine request-to-ready PDF against 5 s and returning booking against 60 s. Include burst and sustained tests. Targets provisional.
4. Retain build digest, fixture revision, redacted results, defect disposition, timings and clinical, finance, security and operator reviews. Block on any unauthorized tenant/branch or private file exposure, patient mismatch, unapproved release, altered history, duplicate money, unauthorized discount/refund, excess refund, lost committed write, offline dependency, critical security issue or failed restore. No weakened tests. Pilot requires witnessed acceptance and deployment approval, then track incidents and staff feedback for the proposed 30 days.

## Q20 measurement baseline

Use the workload in gate 3. Record build, host, mode, network, scenario mix, warm/cold sample sizes, error and timeout counts separately. Agree run duration and sample mix before acceptance.

- Measure p95 per patient search, catalog search, worklist and routine booking at the proxy through complete response, target below 500 ms. Separate PDF traffic.
- Measure routine report p95 below 5 seconds from accepted request through queue, rendering, storage and committed availability. A 202 alone cannot pass. Agree page count and template mix first.
- Time authenticated returning visits from first search input through confirmed routine payment. Target under 60 seconds. Record individual times, median, p95 and proportion meeting target. Separate external waits, printing and estimate consultations. Confirm operator mix and pass statistic with product.
- Count branch-local visits and releases by distinct respective IDs and posted flows by event date. Distinguish amendments. Show timestamped balances and queues separately from historical flows. Split submitted and verified counts. Overdue requires pending work and an elapsed known deadline. Exclude estimates from all operational and financial counts. Validate exact queue states with lab leads.
- For every route, record positive, denied, invalid and relevant race outcomes under its acceptance key. Include supporting reads, operator-only endpoints, stale context, download errors and recovery. Preserve redacted evidence by build. No exposure, wrong association, altered release or failed acceptance restore is tolerable.

## Phase 2 gate

Exercise alias collisions, automatic and explicit context, stale tabs, grant changes, forced RLS with same pooled connection, cross-branch reads and writes, rollback, session fixation, lock, idle/absolute expiry, CSRF, throttling, offline codes, MFA and retry collisions. Require post-revocation denial. No cache optimization before measurement.

Use the [local verification commands](../README.md). A native test run generates its own authentication key so previous synthetic failures on the same loopback address do not contaminate the next run. Production and development keys must persist across restarts. Keep the real thresholds in tests. Confirm a failed password leaves an older hash intact and a successful login upgrades it.

For ISO, first prove no access with missing context. Inside an authorized transaction substitute another legal organization and branch with the same user and confirm no protected rows are visible. Exercise two simultaneous transactions at a barrier for the same replay key, require a single audit effect and reject changed payloads and expired entries. Repeat after rollback and a context switch. Future tenant tables must extend both the ordinary policy and the restrictive ticket guard and add their own tests.
## Phase 3 verification

Exercise provisioning and idempotent retry using synthetic verification references. Reject mismatched login, wrong organization and reused proofs. Check the owner's lack of clinical rights, cross-tenant edits, self-grant, foreign role IDs, duplicate and stale commands, branch visibility, the last active branch, employee revocation and administrator audit rows. Check both branch and shared PNG uploads, scoped reads, malformed content, oversized dimensions, metadata stripping, rollback cleanup and immutable writes. Run the browser owner flow and ordinary staff flow serially because shared role changes invalidate earlier sessions. Never use the fixture against a populated installation.

## Backend architecture regressions

Run Maven verify with a full JDK 21. ArchitectureTest inspects compiled classes with jdeps for illegal dependencies and module cycles. The PostgreSQL integration suite compares JDBC and Hibernate backend process IDs, flushes a JPA insert, checks JDBC visibility and verifies rollback. Retain the RLS, cross-tenant, stale context, permission, replay and concurrency tests when changing repositories. Exercise identity and administration in Chromium and Edge against isolated synthetic fixtures.

## Phase 4

Use synthetic records only. Race organization counter issuance. Verify normalized mobile matching, masked search, name and age matches, review with an audited reason, stale versions, replay, missing permissions, hidden notes, foreign patient IDs and absent transaction scope. The browser fixture gives synthetic reception staff patient read/create/update and doctor management. Exercise doctor registration, DOB registration, lookup, correction and shared-mobile review.

## Phase 5A.1 target — approved design, pending implementation

Trace AC01–09 in contract §6 to synthetic fixtures, expected decisions and evidence. Test clean and populated upgrades, revocation races and browser workflows separately. A design example, mocked UI or earlier Phase 5A run cannot certify the target resolver. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Stage C executable checks

Run Maven verify on Java 21 with Docker available. AuthorityUpgradeTest always uses its own PostgreSQL 18 Testcontainer even if FoundationTest is configured for native PostgreSQL. It populates V10, dumps and restores to a second database inside the container, then upgrades the original, validates Flyway replay and compares identity-discovery results. This checks synthetic database recovery only, not production backup readiness. AuthorityDecisionTest covers candidate rules. AuthScenarios covers live ticket invalidation, operator attribution and candidate comparisons. The other agent's acceptance scenarios are specifications, not executed test totals.

### Candidate review transactions

Run AuthorityUpgradeTest with PostgreSQL 18 Testcontainers. ReviewScenarios extends that fixture after legacy parity checks. It uses synthetic verification references, temporary operation classifications and a database constraint that rejects the application audit event. Verify no vote, grant or version increment survives that failure, then retry and require a single effect. Race two independent transactions after the first protected vote and verify only one terminal outcome. Run deterministic approval and rejection paths separately. These checks cover a private bounded branch grant only. They do not establish trusted MFA intake, multi-operation review, live authorization, or browser behavior.

### Phase 5 draft regression checks

CatalogDraftTest checks synthetic shape, explicit bounds, options, duplicate identifiers and decimal preservation. EmployeePolicyTest covers intersection, mandatory check union, provenance, scope and expiry with synthetic fields. AuthorityUpgradeTest checks the candidate matrix, restricted table privileges, tenant keys and version bumps. The catalog scenario in FoundationTest checks HTTP draft access with both, neither and each single explicit grant, replay after revocation, stale revision, audit, foreign targets and inactive-only safety. PriceDraftScenarios exercises private scope, dates, history, entry immutability, rollback, exact amounts and audit. Browser sign-off remains independent.

The catalog HTTP test also checks revision totals for empty, populated and out-of-range history pages. V22 regressions distinguish password-only tickets, unscoped TOTP login, scoped TOTP verification, lock and context rotation. The populated upgrade fixture includes a legacy ticket and checks that migration adds no positive evidence to it. V23 tests offline enrollment and revocation replay, failed-operation rollback, immutable identity, typed operator audit and authority invalidation.

The V24 governance case uses a real scoped TOTP login for owner intake and synthetic persisted reviewer tickets to exercise the private database verifier. It checks stale revisions and authority, mismatched branch and operation, same-person independence, expired and missing TOTP, exact retry, fixture-path isolation, a rejected vote, concurrent final review and rollback of proof, vote and grant on audit failure. It also checks legacy access after a staged grant. The draft browser case checks exact decimal serialization and read-back on the running backend.

## Configurable Masters acceptance plan

[ADR-33](ADR-33.md) defines approved design behavior. Use the roadmap for executed evidence. Partial checks below do not certify an entire case. Keep synthetic fixtures isolated from installation data, demo exports and customer onboarding. Require distinct evidence for engineering correctness, qualified engine validation, customer configuration approval and release authorization.

| Case | Synthetic setup | Required observation |
| --- | --- | --- |
| M01 | Two labs reuse test codes and category names. Switch branches and pooled connections. | No cross-tenant read, reference, price, export or cache leak. Branch grants never substitute for explicit organization rights. |
| M02 | Missing configuration, conflicting dates, revision change during editing and duplicate retry. | Block dependent work only. No silent fallback or duplicate revision. Preserve audit and rollback atomically. |
| M03 | Typed dependencies include a cycle, missing reference, incompatible unit, unknown operator, excessive nesting and division by zero. | Deterministic validation errors or blocked evaluation. No code execution, guessed result or automatic release. |
| M04 | Synthetic age events, missing applicability facts, endpoint equality, overlapping bands and gaps. | Explicit selection or review-required outcome according to the supported contract. Qualified reviewers verify expected boundary cases separately. |
| M05 | Two synthetic routes, incompatible sharing, rejection, clock pause and calendar changes. | Preserve specimen identity, custody, prior events and pinned clock rules. No invented compatibility or deadline. |
| M06 | Multiple categories, partial overrides, conflicting rates, inclusive and exclusive modes, mixed packages, rounding residuals and repeated tenders. | No implicit precedence, duplicate charge or floating-point arithmetic. Reconcile exact totals and preserve financial snapshots. |
| M07 | Revise a test, formula, package, rate and template after booking. Revoke edit authority mid-write. | Original order, invoice, authorized result and report remain reproducible. Reject stale unauthorized mutations. |

Run relevant backend and browser regression tests on Cloud and Local paths. Keep proposed semantic options out of operational use until reviewers validate expected outcomes and qualified customer staff approve their own versions.

### Isolated catalog verification

FormulaPlanTest covers the synthetic arithmetic subset of M03 including parameter references, revision scope, ordering, precision and bounded failures. DraftConfigurationTest covers part of M01, M04 and M06 with synthetic grouped intervals, tenant/category mismatches and private rate timeline conflicts. These are domain tests. The caller must still verify membership and load scoped revisions. No clinical matching, production rate selection, operational result write or qualification review is covered by these simulations.

### V26 protected branch staging

Run `FoundationTest#verifiedProtectedGrantRequiresTwoCustodians` on disposable PostgreSQL only. It temporarily reclassifies one synthetic exercise of patient.read and restores the V20 classification in a finally block. Check same-person alternate logins, wrong host, replay, rejection, revoked reviewer epoch, atomic rollback on audit failure and concurrent final votes. Run the populated `AuthorityUpgradeTest` and the complete suite to detect shared fixture collisions. Production eligibility remains empty.

### V27 shared role staging

Run SharedRoleReviewTest, AuthorityUpgradeTest and FoundationTest.sharedRoleRequiresBothMandatesAcrossDormantAndActiveScopes on disposable PostgreSQL. Confirm the exact binding count including inactive users, deny on absent or mismatched authority, stale identity and duplicate account checks, rejection of protected changes and no unbound edits. Hold a competing membership update open and observe a blocked database backend before commit. Check that the stale request fails, an injected audit error leaves neither effects nor a version increment, and a successful candidate records the exact source differences without changing live permissions.

### V28 private governance and structural composition

Exercise continuity in disposable PostgreSQL using verified synthetic identities, explicit independent appointment evidence, paired administrative and custodian capacities, disabled membership, missing MFA, grant removal, scheduled DENY and branch creation, closure and reopening. Evaluate expiring appointments, concurrent withdrawals and emergency audit. Ensure stale or unqualified draft authors cannot write, competing revisions yield one successor and immutable history grants no authority. Use synthetic exact test revisions to check tenant collisions, old snapshots, duplicate components, conflicts between versions, presentation-only profiles and package overlaps. Never calculate a charge from those structural findings.

### ADR-34 and synthetic patient-to-print rehearsal

Use Java 21 Maven verify with Docker and PostgreSQL Testcontainers. FoundationTest.mvpAccessIsIndependentBoundedAndPrivate checks distinct exercise and assignment rights, scope, audit and candidate isolation. FoundationTest.syntheticPatientToPrint registers a synthetic patient through the real authenticated HTTP endpoint, retries the registration, then supplies its ID to an isolated single-item domain rehearsal. The rehearsal uses supplied synthetic staff, qualifications and a fixed total. It does not resolve live permissions, select clinical criteria, compute taxes or write a production invoice.

After a successful run copy backend/target/synthetic-report.html from the disposable build to .local/synthetic-report.html. Run `node apps/web/tests/print-synthetic-report.mjs` from the repository root with installed Playwright Chromium. The offline check requires the warning, exact value and identifiers and prints one A4 page to .local/synthetic-report.pdf. This HTML fixture is test-only. No printer, signed release, JasperReports template, patient data or clinical acceptance is implied.

## Self-service workflow checks

Use the disposable browser fixture from README. Run `pnpm --dir apps/web exec playwright test catalog-drafts-live.spec.ts catalog-drafts.spec.ts catalog.spec.ts` with BASE_URL and LAB_TEST_PASSWORD supplied by that fixture. The live scenarios cover department and test maintenance, saving parameters and specimen details, reopening history, recovering from a duplicate code and revising a copy independently. Mock scenarios separately cover picking department 101, sorting, access changes, concurrent edits, retry and scope switching. Never count a mock workflow alone as live acceptance.

## D-7 Option C bounded access verification (V36 — 24 December 2026)

- **Backend (`CentralizedAccessApiTest.java`, native PostgreSQL 18.6):** Verifies separation of assignment vs. operational exercise, reserved/unknown/unimplemented permission rejection, template immutability, same-person alternate-account self-escalation denial, ordinary-vs-protected workflow enforcement, legacy route bypass prevention, org-vs-branch scope rules, dormant binding enumeration in `access_role_impact`, cross-branch `assignmentCount` (`4` across A1/A2 while viewing A1), atomic rejection of uncovered shared-role edits, branch `DENY` vs. sibling branch `ALLOW`, `ALLOW`-under-`DENY` precedence, `RELAX` without `GRANT` rejection, immediate session revocation (`401`), target MFA requirement for `price.manage`, newly created branch zero-scope rule, stale MFA rejection, **`check_access_replay_scope()` rejecting withdrawn-scope idempotent replays (`403`)**, last-effective-administrator guard, concurrent role-edit race (`200`/`409`), cross-tenant isolation, and zero direct `lab_runtime` privileges on V36 private tables and `audit_events`.
- **Upgrade, rollback & backup/restore (`NativeV36Upgrade`, native PostgreSQL 18.6):** `V10 → V14 → V36`, repeat migration = `0` pending, zero auto-enabled `bounded_assignment` or unintended grants, zero `lab_runtime` privileges on private V29/V32/V36 tables and `audit_events`, un-ticketed `access_change_history` denied (`42501`), `ReviewScenarios`, `CommercialMastersScenarios`, atomic rollback of `change_access('CREATE_ROLE', ...)` when an `audit_events` constraint fails (`23514`), and `pg_dump`/`pg_restore` round trip at schema version `36`.
- **Real-browser acceptance (`centralized-access-live.spec.ts` + `d7-browser-fixture.mjs`):** Scenarios A–E against PostgreSQL 18.6, V36, `labbuddy.jar`, `next start`, and Nginx (`1/1 passed`, `17.0s`).
- **Existing regressions on V36:** `catalog-drafts-live.spec.ts` (`1/1`), `commercial-masters-live.spec.ts` (`1/1`), `catalog-drafts.spec.ts` (`11/11`), `administration.spec.ts` (`1/1`), and frontend unit/SSR (`46/46` across 8 suites, incl. string-only commercial decimal contract tests in `access-management.test.ts`).
- **Unexecuted:** `AuthorityUpgradeTest` under **Docker Testcontainers** remains blocked because WSL user `repotheman` lacks access to `/var/run/docker.sock` (`permission denied`; OS privileges unchanged). Do not report native PostgreSQL verification as a Testcontainers pass.

## V41 Phase 5 final engineering verification (25 December 2026)

- **Backend & architecture (`native PostgreSQL 18.6`, JDK 21):** `ArchitectureTest` (`2/2`, 0 cycles/violations). Full native verify ran `140` tests (`138` passed; `2` test-fixture bugs fixed in `TurnaroundSettingsRulesTest` and `Phase5MastersApiTest`, plus added Billing Settings branch override/restore/compare assertion; rerun passed `5/5` and repackaged `backend/target/labbuddy.jar`). Surefire XML totals across 26 suites: `140/140` passing (`0` failures, `0` errors, `0` skipped).
- **Database upgrade & recovery (`NativeV41Upgrade`, native PostgreSQL 18.6):** Populated `V40 → V41` (1 migration), `validate()`, repeat migrate (`0`), 40 catalog codes with all 4 Decision A/B codes default-deny/disabled/0 grants, zero auto-activation of staged rows, legacy V40 specimen/parameter/test pins preserved verbatim, zero `lab_runtime` leaks on private/audit tables, audit rollback check, `sync_role_privileged_billing_settings` trigger, `ReviewScenarios.verify()` + `compareRoleSources()`, `CommercialMastersScenarios.verify()`, and `pg_dump`/`pg_restore` round trip at schema v41 (`NATIVE_V41_UPGRADE_AND_SCENARIOS_PASSED`, `PG_DUMP_RESTORE_V41_PASSED`).
- **Frontend build & unit/SSR:** `tsc --noEmit` exit `0`, Node unit/SSR tests **`50/50`** (`node --test --experimental-strip-types`), and `next build --webpack` exit `0` (rebuilt cleanly after `<BillingSettings>` MFA remount fix).
- **Real-browser integrated 22-step + Scenarios A–E (`phase5-integrated-22-live.spec.ts` + `phase5-integrated-fixture.mjs`):** Passed on **separate fresh disposable PG 18.6 + V41 + `labbuddy.jar` + `next start` + Nginx stacks** in **Chromium (`1/1`, `22.3s`, suite `23.8s`)** and **Microsoft Edge (`1/1`, `31.9s`, suite `34.1s`)**.
- **Existing Playwright regressions on V41:**
  - **Chromium:** `browser` suite **`23/23`** (`58.6s`: 11 API-mocked `catalog-drafts.spec.ts` over real `next start`, plus 12 live-backend specs: `administration`, `catalog-drafts-live`, `catalog`, `commercial-masters-live`, `foundation` [4], `patient`, `reusable-parameters-live`, `session` [2]) and `d7` `centralized-access-live` **`1/1`** (`17.8s`).
  - **Microsoft Edge:** `browser` suite **`23/23`** (`56.0s`) and `d7` `centralized-access-live` **`1/1`** (`54.9s`).
- **Unexecuted:** `AuthorityUpgradeTest` under **Docker Testcontainers** remains blocked (`permission denied while trying to connect to the docker API at unix:///var/run/docker.sock` in WSL; OS privileges unchanged). Do not report native PostgreSQL verification as a Testcontainers pass.

## V42 final senior review verification — SR-06, SR-07, SR-08 (25 December 2026)

**Formal acceptance (25 December 2026):** Senior architectural review accepted the V42 native PostgreSQL 18.6, Chromium, and Microsoft Edge evidence below for continued synthetic development (Phase 5 generic engineering `COMPLETE`; Phase 6 `READY FOR DEVELOPMENT`, not implemented). Earlier V1–V41 checkpoints remain historical, previously reported runs. `AuthorityUpgradeTest` under Docker Testcontainers remains explicitly unexecuted and open.

- **Clean full backend verification (`native PostgreSQL 18.6`, JDK 21):** `-Dtest=!AuthorityUpgradeTest -DargLine=-Djdk.httpclient.allowRestrictedHeaders=host verify` passed **`141/141` across 25 suites** (`0` failures, `0` errors, `0` skipped, `BUILD SUCCESS`, `04:07 min`) and repackaged `backend/target/labbuddy.jar` (`Phase5MastersApiTest` `3/3`, including `sr06EnforcesCurrentOrgRevisionForSettingsOverridesAndConcurrency` with concurrent distinct users `sr06-a`/`sr06-a2`, disable→fallback, re-enable→resurface, stale `409`, foreign `404`, branch-parent `422`, and restore inheritance).
- **Database upgrade, triggers & recovery (`run_v42_upgrade_restore.ps1`, native PG 18.6):** Populated `V41 → V42` (1 migration, `0.011s`), `validate()` 42, repeat migrate (`0`), all 6 direct SQL trigger rejections, atomic audit rollback on both tables, zero `lab_runtime` `SELECT` leaks on `audit_events`/private tables, `ReviewScenarios` + `CommercialMastersScenarios`, and `pg_dump`/`pg_restore` (`NATIVE_V42_UPGRADE_AND_TRIGGERS_PASSED`, `PG_DUMP_RESTORE_V42_PASSED`).
- **Frontend check, unit/SSR & build:** `tsc --noEmit` exit `0`, Node unit/SSR **`50/50`** across 8 suites (`0` failed, `0` skipped), `next build --webpack` exit `0` (`Compiled successfully in 21.2s`, `Finished TypeScript in 14.9s`).
- **Playwright V42 matrix (fresh disposable PG 18.6 + V42 + `labbuddy.jar` + `next start` + Nginx stacks):**
  - **SR-07 visible Manage Access (live, zero `page.evaluate()`, zero direct API mutations/SQL):** `settings-visible-access-live.spec.ts` — **Chromium `1/1`** (`12.5s`, suite `14.1s`); **Microsoft Edge `1/1`** (`16.6s`, suite `18.7s`).
  - **Integrated 22-step + Scenarios A–E (live; Scenario E API checks retained as supplementary):** `phase5-integrated-22-live.spec.ts` — **Chromium `1/1`** (`24.6s`, suite `25.9s`); **Microsoft Edge `1/1`** (`28.6s`, suite `31.7s`).
  - **D-7 Option C regression (live):** `centralized-access-live.spec.ts` — **Chromium `1/1`** (`18.5s`); **Edge `1/1`** (`57.2s`).
  - **Existing browser regressions (`12` live + `11` API-mocked `catalog-drafts.spec.ts` over real `next start`):** **Chromium `23/23`** (`47.8s`); **Edge `23/23`** (`1.3m`).
  - Total per browser: **`26/26`** (`15` live + `11` mocked).
- **Unexecuted:** `AuthorityUpgradeTest` under **Docker Testcontainers** remains blocked (`permission denied` on WSL `/var/run/docker.sock`; OS privileges and Docker group unchanged). Do not report native PostgreSQL verification as a Testcontainers pass.

## Phase 7 V53 senior correction review

The V53 senior review distinguishes clean native PostgreSQL Maven verification, the separate Docker Testcontainers attempt, native financial probes and real browser acceptance. The live financial test requires an isolated phase7 database and loopback gateway, plus Java and the existing PDFBox test dependency classpath in `FINANCE_TEST_PDF_CLASSPATH` for extracting private downloads. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)

## Phase 8 synthetic engineering

Run `phase8-booking-check.mjs --successor` on the isolated sprint fixture to race the original and two issued replacements. Add `--successor-expiry` to verify separate expiry acknowledgment and `--measure-review-reads` for elapsed HTTP lookup times. Run `--approval` and `--approval-item` to verify independent authority and single posting. Use `--approval` with `--approval-revoked`, `--approval-executor-revoked` and `--approval-revocation-race` for both sides of authorization revocation. The browser flow supports the named disposable sprint and restored fixtures. Seed a fresh employee for the specimen access case. Keep automated measurements separate from human workstation targets.

Restore a populated fixture to a disposable database and migrate it to the verification head. Run [the direct foreign-key matrix](../infrastructure/docker/phase8-booking-foreign-keys.sql) as the fixture owner. Each probe requires PostgreSQL SQLSTATE 23503 and checks the affected relationship. V69 adds two successor and two approval probes. The role check switches to the restricted application role with no tenant context. Verify HTTP branch and organization scope and confirm that a reused physical runtime connection carries no tenant settings after either commit or rollback.

Phase 8 uses a PostgreSQL test runner for same-key retries, conflicting payload, competing conversion and recollection, shared grouping, full and partial cancellation, document delivery and audit rollback. Browser acceptance uses a separate loopback gateway and a synthetic fixture. Read outcomes under the same workstation session. Q14 hardware tests remain separate. [Phase 8 engineering](PHASE_8_ENGINEERING.md)

## Synthetic Phase 9 verification

Run `node infrastructure/docker/phase8-booking-check.mjs --phase9-results` on the isolated Phase 9 fixture. Add `--foreign-scope`, `--phase9-audit-rollback` or `--phase9-access` for the foreign organization, fault injection and bounded employee authorization checks. Run `playwright test tests/phase9-results-live.spec.ts` under default Chromium and repeat with `BROWSER_CHANNEL=msedge`. The default journey starts at patient registration. Set `PHASE9_TEST_BARCODE` from `--phase9-workstation-seed` for a focused worklist and result editor rerun. Record timings, restore results and outstanding cases in the Phase 9 acceptance record.

Against the disposable V76 fixture, add `--phase9-malformed` for malformed pinned configuration, safe draft behavior, rollback and the corrected Masters revision. Run `playwright test phase9-results-live.spec.ts phase9-access-live.spec.ts` against the same real backend in both browsers. The access spec gives the separate operator only the fixture's explicit branch assignment authority. It revokes and restores each laboratory permission through D-7 and checks both stale and freshly authenticated employee contexts. Set `PHASE9_VERIFY_CONFLICT=true` to exercise recovery from a competing browser save.
## Phase 10 synthetic clinical review

Run the clinical review HTTP fixture only against the disposable upgraded database. Exercise the three models, correction and amendment chains, exact specimen and result conflicts, permission and qualification changes, concurrent decisions, audit rollback and backup restoration. Exercise the real workstation from booking and result entry through separate reviewer and signatory sessions. Preserve the Phase 9 result, Phase 8 custody and D-7 regression evidence separately. Record actual command results and timing observations in the Phase 10 acceptance record.

### Phase 12

Use [Phase 12 verification](PHASE_12_ENGINEERING.md) with disposable tickets and distinct failed report IDs. Compare calendar boundaries on a server using a different timezone, immutable financial postings, negative access, scoped recovery, fresh MFA and private file restoration. Give each employee a new TOTP step between independent runs.
