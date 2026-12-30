# LabBuddy development handover

**For both agents** — Follow [AGENTS.md §§2.3–2.4](../AGENTS.md). Agree on ownership of shared screens, preserve each other's edits and verify the integrated employee task. Record keyboard steps, recovery and remaining friction alongside existing phase results. Keep optional refinements off the critical path.

Phase 7 generic financial engineering is **COMPLETE** through V53 for isolated synthetic development. Phase 8 generic engineering is **COMPLETE** with formal senior acceptance through V70 for the approved synthetic scope. Phase 9 is **COMPLETE** with formal senior acceptance through V76. The report records requirement-level queue status, permission recovery in Chromium and Edge, malformed configuration and corrected Masters verification. Q05, Q06 and Q15b, production activation, Docker Testcontainers and the Maven clean lifecycle remain separate gates or verification dependencies. [Phase 8 closure](PHASE_8_ENGINEERING.md) · [Phase 9 engineering and acceptance](PHASE_9_ENGINEERING.md)

Phase 10 is **ENGINEERING COMPLETE, PENDING SENIOR ACCEPTANCE** through V83 for approved synthetic Decisions A–E. Chromium exercised independent sign-off, Edge exercised combined review, and the HTTP and restore checks exercised exact decisions, replay, corrections and isolation. Q04, Q06, the other qualified validation gates, production cutover and operational activation remain open. Phase 11 has a readiness inventory pending assignment. [Phase 10 engineering](PHASE_10_ENGINEERING.md) · [Phase 11 readiness](PHASE_11_READINESS.md)

V68 adds the protected `invoice.cancel.approve` grant and checks current issuer authority at consumption. V69 links an issued estimate to its replacement drafts and enforces one conversion across the lineage. Clinical profiles remain in draft review. Staff explicitly choose eligible priced tests or packages before issuing an estimate. [Verification and acceptance checklist](PHASE_8_ENGINEERING.md)

Senior review accepted SR-01 as resolved. V70 makes independent bound evidence mandatory for each new booking cancellation and preserves cancellation and invoice history and authorized exact replays. The Phase 8 positive tests obtain new evidence through the application. The Phase 7 financial evidence contract still applies to its own workflows. [Senior correction SR-01](PHASE_8_ENGINEERING.md#v70-senior-correction-sr-01)

Docker Testcontainers `AuthorityUpgradeTest`, the exact Maven `clean` lifecycle, human workstation timings and physical printer and scanner checks remain outstanding. Qualified clinical and financial validation, document decisions, per-lab configuration approval, production authorization cutover and activation remain gated.

Senior review accepted SR-01 through SR-09 after inspecting refund replay, native Maven and A–S HTTP logs and browser evidence. The reviewer independently reran 52/52 frontend tests. The 149 native backend passes exclude Docker Testcontainers `AuthorityUpgradeTest`, which remains outstanding. Q05, Q15b, Q08, Q09, Q10 and Q22, production authorization cutover and operational activation remain open. Keep delivery backend-first with functional workstation tests and defer visual redesign.

**Formal Phase 6 engineering closure.** Senior review accepted V43–V50 and all eleven A–K scenarios for continued synthetic development. The reviewer inspected native Maven and browser logs and independently reran all 52 frontend tests successfully. Phase 6 generic engineering is **COMPLETE**. Earlier status entries describe their historical checkpoints. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

Phase 6 booking preview always rolls back. Phase 8 owns the operational transaction that commits the visit, order, invoice, specimen plan and any estimate conversion. Docker Testcontainers `AuthorityUpgradeTest`, qualified validation, lab configuration approval, authorization cutover and production activation remain open. Continue backend-first delivery with functional workstation verification and defer visual redesign.

**Formal Phase 5 Engineering Closure (V42 Senior Acceptance) — 25 December 2026.** Senior architectural review of V42 is complete. **Phase 5 generic software engineering is `COMPLETE` for continued synthetic development** (accepting **V38–V42**, **SR-06**, **SR-07**, **SR-08**, and the **integrated 22-step + Scenarios A–E acceptance workflow** within the verified native PostgreSQL 18.6, Chromium, and Microsoft Edge environment). **Phase 6 — Reception and Orders is `IN_PROGRESS`.** See the [current Reception delivery record](PHASE_6_RECEPTION.md). Verified V42 evidence (`141/141` native PG 18.6 Maven, `V41 → V42` upgrade + triggers + rollback + `pg_dump`/`pg_restore`, `tsc` + `50/50` unit/SSR + `next build --webpack`, `26/26` Chromium + `26/26` Edge Playwright = `15` live + `11` mocked per browser) is distinguished from historical V1–V41 previously reported runs. **Still open / gated:** `AuthorityUpgradeTest` under Docker Testcontainers (WSL `/var/run/docker.sock` `permission denied`), `Q05`/`Q15b`, `Q08`/`Q09`, production authorization cutover (`bounded_assignment = false` default), production activation (live pricing, clinical publication, test activation, real patient data disabled), and deferred frontend visual redesign. See [PHASE_5_MASTERS_CLOSURE.md](PHASE_5_MASTERS_CLOSURE.md) (incl. Phase 6 readiness inventory).

**V42 Final Senior Review Corrections (SR-06 / SR-07 / SR-08) — 25 December 2026.** *(Historical submission record; subsequently accepted above for continued synthetic development.)* Added additive **`V42__settings_current_org_parent.sql`** (V1–V41 immutable) enforcing domain advisory locking (`pg_advisory_xact_lock`) and **current** active organization parent validation on both Turnaround and Billing Settings branch overrides (`404 *_PARENT_NOT_FOUND`, `422 *_PARENT_INVALID`/`*_BRANCH_INACTIVE`/`*_OVERRIDE_NOT_ALLOWED`, `409 *_PARENT_STALE`), plus `Reload latest` alert banners and specific `DataIntegrityViolationException` mapping (**SR-06**). Preserved existing read-resolution behavior: disabling overrides falls back to `ORGANIZATION_DEFAULT` while retaining immutable branch history; re-enabling resurfaces that prior branch revision until replaced or restored to inheritance. Added **`settings-visible-access-live.spec.ts`** executing all 16 grant/exercise/revoke/enforcement steps for Decisions A & B strictly through visible **Administration → Employees → Manage Access** UI controls with zero `page.evaluate()`, direct API mutations, or manual SQL (**SR-07**). **Clean V42 full-suite matrix (SR-08):** native PG 18.6 Maven verify **`141/141`** across 25 suites (`0` failures/errors/skips, `04:07 min`, fresh `labbuddy.jar`; `Phase5MastersApiTest` `3/3`), populated `V41 → V42` upgrade + 6 SQL trigger rejections + atomic audit rollback + repeat migrate `0` + `pg_dump`/`pg_restore` passed, frontend `tsc --noEmit` + **`50/50`** unit/SSR (8 suites) + `next build --webpack` passed, and Playwright passed **`26/26` Chromium** (SR-07 `12.5s`, 22-step `24.6s`, D-7 `18.5s`, regressions `23/23` `47.8s` = `12` live + `11` mocked) and **`26/26` Microsoft Edge** (SR-07 `16.6s`, 22-step `28.6s`, D-7 `57.2s`, regressions `23/23` `1.3m` = `12` live + `11` mocked). Demo ports `19661`/`19761` untouched. **Open:** `AuthorityUpgradeTest` under Docker Testcontainers (WSL `/var/run/docker.sock` `permission denied`; OS privileges unchanged), Q05/Q15b/Q08/Q09, production authorization cutover, production activation, deferred visual redesign. See [PHASE_5_MASTERS_CLOSURE.md](PHASE_5_MASTERS_CLOSURE.md).

**V41 Phase 5 Engineering Closure Submission — 25 December 2026.** *(Historical prior checkpoint; superseded by V42 formal closure above.)* Phase 5 remained `IN_PROGRESS` at V41 pending SR-06/07/08; Phase 6 was `NOT_STARTED`. Implemented approved **Decisions A & B** (`billing.settings.read` `ORDINARY`, `billing.settings.manage` `PROTECTED` + fresh TOTP, `turnaround.read` `ORDINARY`, `turnaround.manage` `ORDINARY`; all 4 default-deny, 0 auto-grants), standalone **Reference Range Master**, standalone **Container Master**, Test/Parameter/Specimen revision comparison, pin summaries & explicit adoption, **Clinical Profile** independent reusable parameters & report sections, **Turnaround Settings** (org default → branch override → test-specific hierarchy), **Generic Billing Settings** (metadata drafts + non-operational decimal-echo simulation), top-level **Settings** hub, and fixed the `<BillingSettings>` MFA remount bug (`workstation.tsx` keyed on `${scope.membershipId}:${scope.branchId}`). Preserved V1–V40, V28 frozen, V29 `mvp_*` disabled, demo ports `19661`/`19761` untouched, comprehensive visual redesign deferred. *(Previously reported V41 runs: native PG 18.6 Maven **140/140**, `V40 → V41` upgrade + `pg_dump`/`pg_restore`, `tsc` + **50/50** unit/SSR + `next build --webpack`, 22-step Chromium `22.3s` / Edge `31.9s`, regressions `24/24` each.)*

V38–V40 continue Phase 5 with verified administrator continuity and reusable Parameter and Specimen Master drafts. Test Master preserves the selected unit of proposed turnaround targets. See the [current engineering closure record](PHASE_5_MASTERS_CLOSURE.md) for tested scope, open implementation and release gates. The product owner deferred comprehensive frontend visual redesign until the core workflows are complete.

## D-7 senior review

V37 makes verified person enrollment explicit and bounded authorization recovery forward-only. See the [senior review and Phase 5 closure checklist](PHASE_5_D7_SENIOR_REVIEW.md) for the verification record. Phase 5 remains in progress pending senior acceptance. The enterprise freeze and production release gates remain in force.

**D-7 Option C — Centralized, Bounded Permission Assignment (V36), 24 December 2026.** Implemented and verified in isolation (`V36__centralized_bounded_access.sql`, opt-in per organization via `access_org_config.bounded_assignment = false` by default; V1–V35 strictly immutable; V28 enterprise governance frozen; V29 `mvp_*` tables unexposed). Added `/api/v1/access/**` (17 endpoints), unified `AccessSetup` (`ACCESS_SCOPE` mode in `Provisioning.java`), **Manage Access** (`manage-access.tsx`, 5 tabs), **Roles & Permissions** (`roles-permissions.tsx`, 4 tabs), inline `AccessReauthPrompt`, string-only frontend commercial decimal schemas (`exactDecimalString`), and staff guide [ACCESS_MANAGEMENT.md](ACCESS_MANAGEMENT.md). Fixed `Assign roles` gate (`employee.manage`), ambiguous `reason` in `change_access`, **withdrawn-scope idempotent replay bypass** (added `check_access_replay_scope`), `administration.tsx` `placeholderData` remount bug on `auth/reauth`, and `access_role_view` cross-branch `assignmentCount` RLS bug. **Verified (Windows JDK 21 + native PG 18.6 + Nginx + Chromium):** backend Maven verify (`-Dtest=!AuthorityUpgradeTest`) **129/129 passed** (`labbuddy.jar` rebuilt); native `V10 → V14 → V36` upgrade, repeat migrate `0`, privilege isolation, `ReviewScenarios`, `CommercialMastersScenarios`, atomic audit-persistence rollback, and `pg_dump`/`pg_restore` all passed; frontend `typecheck`, **46/46** unit/SSR tests (8 suites), and `next build --webpack` passed; live Playwright `centralized-access-live.spec.ts` (**1/1**, 17.0s, Scenarios A–E), `catalog-drafts-live.spec.ts` (**1/1**, 6.6s), `commercial-masters-live.spec.ts` (**1/1**, 11.4s), `administration.spec.ts` (**1/1**, 6.0s), and mocked `catalog-drafts.spec.ts` (**11/11**, 11.6s) all passed. **Remaining blockers:** WSL `/var/run/docker.sock` remains `permission denied` (`AuthorityUpgradeTest` under Testcontainers unexecuted; OS privileges unchanged); Q05/Q15b/Q08/Q09 open; global production cutover and live activation separately gated; Phase 5 remains `IN_PROGRESS`; Phase 6 has not started.

**Post-V35 date, plain-decimal and UX hardening update, 24 December 2026.** Removed all residual hardcoded `2027-*` dates and `"STD-2027"` placeholder from production Price Master, Discount Master, and Employee Restriction components (current UTC ISO defaults with **Use now** buttons, saved dates preserved on edit, strict calendar-date and microsecond-ordered interval validation). Converted commercial draft monetary/decimal response fields in `DiscountDraftResponse`, `PriceMasterDraftResponse`, `PackageDraftResponse`, and their repositories to plain `String` (`.toPlainString()`) to prevent scientific notation and JS float loss, expanded `DECIMAL_KEYS` and `PLAIN_DECIMAL_REGEX` on the frontend, wrapped `LiveDiscountMaster` forms in disabled fieldsets, and fixed a `LivePriceMaster` unmount bug during post-save comparison refreshes. **Actual verification (no migrations added; V1–V35 immutable):** backend Maven verify on native PG 18.6 (`-Dtest=!AuthorityUpgradeTest`) **128/128** (0 failures/errors/skips, `labbuddy.jar` rebuilt); frontend `typecheck`, unit/SSR tests **44/44** (7 suites via `node --test --experimental-strip-types`), and `next build --webpack` passed; live Playwright E2E against PG 18.6 + rebuilt `labbuddy.jar` + `next start` + Nginx passed **2/2** (`catalog-drafts-live.spec.ts` 8.0s, `commercial-masters-live.spec.ts` 12.0s, including exact `'15.00 INR'`); mocked Playwright `catalog-drafts.spec.ts` passed **11/11** (10.7s). **Remaining blockers:** WSL Docker socket `/var/run/docker.sock` remains `permission denied` for `repotheman` (`AuthorityUpgradeTest` under Testcontainers not executed; OS privileges unchanged); V35 native upgrade/backup evidence preserved separately below; D-7 remains under senior review; ADR-34 disabled; Q08/Q09 open; Phase 6 on hold.

**V33–V35 commercial draft masters integration update, 24 December 2026.** Draft-only runtime APIs, workstation navigation, TanStack Query workspaces (**Price Master**, **Package & Profile Master**, **Discount Master**), fresh-TOTP MFA-gated **Employee Discount Restrictions**, and V34/V35 scoped `discount_draft_audit` projection (`audit_events` kept strictly write-only for `lab_runtime`) are implemented and verified. Review the [staff usage guide](COMMERCIAL_MASTERS.md) and [D-7 assignment-gap decision](PHASE_5_COMMERCIAL_MASTERS_REVIEW.md#2-open-decision-d-7--permission-assignment-gap-requirement-7) (under senior review — neither option implemented). **Actual verification:** backend Maven verify on native PostgreSQL 18.6 **128/128** (0 failures/errors/skips, `labbuddy.jar` rebuilt; `AuthorityUpgradeTest` under Testcontainers remains blocked because WSL user `repotheman` is not in the `docker` group); native PG 18.6 `V10 → V14 → V35` upgrade, repeat migrate `0`, privilege checks, `ReviewScenarios`, `CommercialMastersScenarios` and `pg_dump`/`pg_restore` all passed; frontend `typecheck`, unit tests **42/42** (7 suites) and `next build --webpack` passed; live Playwright E2E against PG18 + `labbuddy.jar` + `next start` + Nginx passed **2/2** (`catalog-drafts-live.spec.ts`, `commercial-masters-live.spec.ts`); mocked Playwright regression `catalog-drafts.spec.ts` passed **11/11**. Keep V28 frozen, Q08/Q09 open, and Phase 6 on hold.

**V32 commercial draft masters update, 24 December 2026.** Private staging and isolated props-only workspaces for **Price Master**, **Discount Master** and **Package & Profile Master** are implemented and verified without exposing HTTP routes, `lab_runtime` grants or live workstation navigation. Review the [consolidated decision checklist (D-1 to D-6)](PHASE_5_COMMERCIAL_MASTERS_REVIEW.md) before enabling any draft route or permission. Keep V28 enterprise governance frozen, Q08/Q09 financial validation open, and Phase 6 on hold. Details and exact test evidence are in the [roadmap](DEVELOPMENT_ROADMAP.md#v32-private-commercial-draft-masters--24-december-2026).

**Self-service update, 23 December 2026.** Follow [AGENTS.md §2.3](../AGENTS.md) and the [Test Master guide](TEST_MASTER.md). Test Master configuration and independent duplication use existing V31 storage. The live Chromium round trip uses a disposable lab. Continue Phase 5 with the next routine staff workflow in the [roadmap](DEVELOPMENT_ROADMAP.md#phase-5-completion-review). Older sequencing notes are historical. No live pricing, activation or Phase 6.

**V31 continuation** — Stay in Phase 5. Inspect the employee grant view, independent role copying, Masters navigation and private categorized package pricing in the [roadmap](DEVELOPMENT_ROADMAP.md#phase-5-completion-review). V10 remains the live authority. V31 is additive and grants no runtime price access. Do not connect the operator database to the web application. The V30 notes below are historical.

Final V31 evidence is in .local/phase5access3.log (120 backend tests), .local/access-ui.log (35 frontend tests), .local/access-ts.log, .local/access-build.log and .local/access-browser.log (10 mocked Chromium scenarios). The employee change preview remains separate from workstation administration. No direct permission change can be submitted from the preview. The directory and catalog parity test covers the expected staged denial and live grant withdrawal. Next extend that comparison to file access, SQL guards and jobs.

**Historical V30 checkpoint** — The private clinical editor supports structured applicability, threshold purpose, timing, specimen containers and revision-local formula validation. Private pricing compares exact saved windows. V30 adds isolated profile and package history. The ADR-34 adapter evicts affected lab tickets on changed authority and employee rules. No runtime switch.

Final V30 evidence is in local logs .local/phase5draft6.log (120 backend tests), .local/phase5-ui-final.log (34 frontend tests), .local/phase5-build-final.log and .local/phase5-chromium-final.log (8 mocked browser tests). The earlier phase5draft5 permission error was fixed without granting staging access to the V10 function. Next compare the private pilot against actual guarded reads and writes before any runtime integration. Keep Phase 6 on hold.

Phase 5A.1-C handover through V29. Start with [AGENTS.md](../AGENTS.md), the [roadmap](DEVELOPMENT_ROADMAP.md), [architecture decisions](ARCHITECTURE_DECISIONS.md) and [open questions](OPEN_QUESTIONS.md). This is a local development checkpoint. Production and pilot readiness remain unverified.

**Phase 5A is complete. Phase 5 remains in progress.** The private clinical editor and isolated price comparison are verified. The [roadmap](DEVELOPMENT_ROADMAP.md) records V25 verification separately from the earlier checkpoints.

## Resume here

**Advanced Stage C work is frozen at V28.** [ADR-32](ADR-32.md) and the shared-role clarification are approved. Use [the contracts](AUTHORIZATION_CONTRACTS.md). V11–V28 are present. [Inventory](AUTHORIZATION_INVENTORY.md) and [matrix](PERMISSION_MATRIX.csv) describe the V10 comparison baseline. Live rights still come from the original grant paths. Never rely on staged DENY rows to revoke real access.

Prioritize self-service Masters over additional governance work. See the [delivery order](DEVELOPMENT_ROADMAP.md#delivery-order). Advanced governance is frozen. Preserve V28 without activating it. [ADR-34](ADR-34.md) is approved for MVP implementation. Keep [engine and customer evidence](PHASE_5_APPROVALS.md) separate.

Private draft development is permitted. The following gates still apply to clinical evaluation, publication and operational use.

1. **Delegation design approved.** Implement and verify [ADR-32](ADR-32.md) before dependent operational use.
2. **CON-06 resolved in design.** Preserve approval_ref, approved_by and approved_at. Q05 evidence validation remains pending.
3. **Clinical validation (Q05, Q15b).** Use synthetic scenarios for generic mechanisms. Qualified reviewers must validate clinical, specimen and timing semantics. Labs supply and approve their own revisions. Keep activation disabled.
4. **Financial validation (Q08, Q09).** Exercise supported decimal and selection options privately with synthetic data. Validate engine semantics independently. Customers supply their own schedules and settings. No operational pricing.

## Delivery status

| Phase | Delivered or pending |
| --- | --- |
| 0–1 complete | Requirements, architecture, Java 21 and Next.js foundation, Flyway, health checks, Compose, Nginx and CI configuration |
| 2 complete | Staff authentication, PostgreSQL sessions, tenant and branch selection, scoped authorization, replay and audit foundations |
| 3 complete | Lab settings, private logos, branches, employees, roles and offline identity verification |
| 3.5 complete | Module-local layers, dependency tests, shared JPA and JDBC transaction verification |
| 4 complete | All 12 current tasks. Organization-wide numbering, registration, contacts, directory, masked search, duplicate review, corrections, profile, version history, audited changes and referring doctors. History sections are permission-gated. |
| 5A verified (historical baseline) | V10 explicit `organization_role_grants`, offline `CATALOG` operator command, `organization_idempotency_records`, `departments`, inactive-only `tests`, org-scoped audit metadata, permission-gated catalog UI. *(Previously reported: Testcontainers `32/32`, Compose `healthy`, Playwright Chromium `9/9` and Edge `9/9`.)* |
| 5 (generic engineering) | **COMPLETED (V38–V42 senior-accepted 25 Dec 2026 for continued synthetic development)** — Departments, Parameters, Reference Ranges, Tests (pins/diffs/adoption/formulas), Containers, Specimens, Packages, Clinical Profiles, Rates, Discounts & MFA restrictions, Turnaround Settings, Generic Billing Settings, D-7 Option C (`V36–V38`), SR-06 (`V42`), SR-07, SR-08. Testcontainers `AuthorityUpgradeTest`, Q05/Q15b/Q08/Q09, cutover, activation & deferred visual redesign remain open/gated. |
| 6 | **COMPLETE** for generic engineering — Senior accepted V43–V50, including estimates and internal rollback-only booking. See the [Phase 6 delivery record](PHASE_6_RECEPTION.md). |
| 7 | **COMPLETE** — isolated financial engineering through V53 |
| 8 | **COMPLETE** for approved synthetic engineering. Senior accepted through V70, including SR-01. |
| 9 | **IN_PROGRESS** for the approved isolated synthetic scope. |
| 10–15 | NOT_STARTED |

## Decisions to preserve

- ADR-17 and ADR-20 resolve Q16 and Q20. Deliver sequentially, expose atomic booking in Phase 8 and verify the complete clinical workflow in Phase 11. Preserve requirement groups and child acceptance identifiers.
- ADR-21 makes estimates P0. Allow pre-registration enquiries outside the ledger. The accepted Phase 8 synthetic workflow requires explicit acceptance, price and validity checks and atomic booking.
- ADR-22–25 resolve Q01–03 and Q21 for implementation. Resolve scope from authenticated membership, verify current branch permissions on the scoped database connection, enforce RLS, use server sessions and branch role unions, and reauthorize scoped idempotent retries. Keep permanent business uniqueness constraints.
- ADR-26–27 require management authority across active branches, delegation limits, last-admin protection and independently verified offline identity binding with single-use proofs. Initial owners have administrative rights only.
- ADR-28 keeps one modular monolith for cloud and local. Use JPA for ordinary entities and JDBC for specialized SQL and atomic commands inside the same verified transaction. Keep HTTP DTOs separate from entities.
- ADR-29 / Q15a requires full name and DOB or observed whole age in years, months or days with date. Apply the lab mobile policy. Shared normalized mobile or matching name and DOB or observed age tuple triggers review. Require an audited reason for distinct records. Never auto-merge. Create-only callers cannot inspect candidates. Notes require patient.read and patient.notes.
- ADR-30 permits the [offline RECEPTION procedure](DEPLOYMENT_GUIDE.md#enabling-reception-after-employee-enrollment) for a verified existing nonprivileged employee at one assigned branch. It adds workspace.read, patient.read, patient.create, patient.update and doctor.manage only. No notes or clinical history rights are added.

## File and migration inventory

The current working tree includes uncommitted Phase 5A and stage C work. Preserve the working tree, including untracked sources. Do not clean, reset, commit or push without authorization. The following is a functional map of the latest work.

- [Patient backend](../backend/src/main/java/com/labbuddy/patient/) contains PatientController, DoctorController, PatientService, PatientRepository, PatientRules, DuplicateReview and request/response records. The repository uses JDBC for the locked multi-table write, projections and replay snapshots.
- Under [identity](../backend/src/main/java/com/labbuddy/identity/), security/SecurityConfiguration.java allows the new routes. operator/Provisioning.java and operator/ReceptionGrant.java implement the private command.
- [Patient UI](../apps/web/src/features/patient/patients.tsx) and [workstation](../apps/web/src/features/identity/workstation.tsx) handle navigation, forms, search, correction and review.
- Tests and fixtures include [AuthScenarios](../backend/src/test/java/com/labbuddy/identity/operator/AuthScenarios.java), [PatientRulesTest](../backend/src/test/java/com/labbuddy/patient/domain/PatientRulesTest.java), [patient.spec.ts](../apps/web/tests/patient.spec.ts), [session.spec.ts](../apps/web/tests/session.spec.ts) and [browser-fixture.mjs](../infrastructure/docker/browser-fixture.mjs). Reception is enabled at Test branch 2 only in this synthetic fixture.
- Phase 4 documentation touched README, roadmap, decisions, open questions, API, schema, backend architecture, security, tenancy, deployment, testing and UI guidelines. See the stage C checkpoint below for later changes.

[Flyway directory](../backend/src/main/resources/db/migration/) contains the following ordered migrations. Verify the target database history independently. Never modify an applied migration.

| Version | File and purpose |
| --- | --- |
| V1 | V1__foundation.sql |
| V2–V5 | V2__identity_and_scope.sql, V3__security_event_subject.sql, V4__resolver_row_locks.sql, V5__bind_rls_to_ticket.sql |
| V6–V8 | V6__organization_settings.sql, V7__branch_directory_and_logos.sql, V8__administration.sql |
| V9 | [V9__patients.sql](../backend/src/main/resources/db/migration/V9__patients.sql) adds patients, patient_contacts, patient_counters, patient_revisions and doctors, RLS and three permission codes. V1–V8 were preserved. |
| V10 | [V10__catalog.sql](../backend/src/main/resources/db/migration/V10__catalog.sql) adds `catalog.read`, `catalog.manage`, `organization_role_grants`, `available_organization_grants`, `verify_organization_scope`, `organization_idempotency_records`, `departments`, and inactive-only `tests` with forced ticket-bound RLS and column-level UPDATE grants. |
| V11 | authority_baseline captures role definitions and scope binding snapshots. No implied mandates or personal access. |
| V12 | typed_audit_actors preserves historical attribution and separates operator identities from beneficiaries. |
| V13 | candidate_authority_rules stages tenant-bound employee rules and nontransitive mandates. No public mutation route. |
| V14 | authority_shadow_projection exposes a current-ticket comparison only. |
| V15 | Immutable legacy role revisions, entries and scoped pins captured from current grants under lock. Reconcile later changes before cutover. |
| V16 | Private governance configuration, scoped reviewers, branch grant proposals, evidence, decisions and outcomes. |
| V17 | Explicit branch operation eligibility disabled by default and reviewer appointment invalidation. |
| V18 | Staged sole-owner preview intake, revalidated submission and pending replay. |
| V19 | Private typed employee restrictions and separate revocation records. |
| V20 | Candidate-only classification of 15 baseline codes and four ordinary owner request candidates. |
| V21 | Clinical draft workspace and private price draft storage. No published versions. |

## Verification and failure history

These are prior local results. No application tests were rerun for the handover. Logs under .local are machine-local and may not travel with the repository.

| Check | Last observed result |
| --- | --- |
| Phase 5A Testcontainers PostgreSQL 18 `mvn verify` (WSL ext4, pool size 1) | **32 passed, 0 failed, 0 skipped** (`ArchitectureTest`, unit tests, `FoundationTest`, Spring Boot jar). Flyway V1→V10 applied cleanly; repeat migrate = 0 changes. |
| Phase 5A Frontend build | `pnpm --dir apps/web typecheck` and `pnpm --dir apps/web build` both exited 0. |
| Phase 5A Compose (`labbuddy-p5a-browser`, port `18087`) | Rebuilt `backend` & `web`, `migrate` exited 0 (v10), all services `healthy`, `nginx -t` succeeded, `/api/v1/health` returned `{"status":"UP"}`. Stopped afterward with volumes preserved. |
| Phase 5A Playwright | **Chromium 9/9 passed (`40.7s`)** and **Microsoft Edge 9/9 passed (`33.1s`)**, including `catalog.spec.ts` and all prior regressions. |
| Phase 5A ADR-31 review | Reviewed against `AGENTS.md` and ADR-22–30; zero security bypasses. Minor observations noted in `ARCHITECTURE_DECISIONS.md`. |
| Operational notes | `E:\` has **2.9 GB free (99% full)**; stage builds on WSL ext4 (`924 GB` free) and avoid leaving large caches on `E:\`. WSL Docker required clearing an orphaned `docker0` bridge conflict (`local-kv.db.bak-20261219` preserved; all 9 prior volumes untouched). |
| Phase 4 Java 21 Maven verify, PostgreSQL 18 Testcontainers | 28 passed, zero failures, errors or skips in p4finaltc.log. Includes architecture, grants, concurrency, replay, isolation and patient rules. |
| Frontend and infrastructure | Type checking, production build, isolated Compose startup, migration, Nginx syntax and proxied health passed. Backend image rebuilt after adding the offline command. |
| Playwright | Chromium 8/8 in p4pw2.log and Edge 8/8 in p4edge.log. Includes doctor entry, registration, lookup, correction, shared mobile review and branch visibility. |

No known failing final suite. The initial patient edit fixture still matched a sibling after removing the phone. The test now verifies that conflict before a distinct edit. The first browser run hit a logo preview timeout and an ambiguous alert selector. The preview passed unchanged on rerun. The patient assertion now targets the main content. Watch cold-start timing. Browser checks used the web stack before the final offline-only image rebuild. The grant service was integration-tested, the interactive console was not.

For a fresh run use a full JDK 21 with jdeps and Docker. Run `./mvnw verify` in backend and `pnpm typecheck` in apps/web. Follow the [README](../README.md) for the isolated Compose fixture and `pnpm e2e`. Use only synthetic data, a new disposable database and an unused loopback port. Allow a fresh MFA time window between browser runs. The labbuddy-p4-browser project on port 18086 was stopped with volumes retained. Do not reseed a populated database. Never copy secrets into source or handover notes.

## Open gates and limitations

- Q05 and Q15b require independent validation of clinical and specimen behavior. Use synthetic fixtures now. Real configurations are supplied by authorized lab staff before operational use.
- Q08 and Q09 require validated financial behavior and local approval. They do not prevent generic capability development.
- Q04, Q06 and Q07 gate later clinical authority, release and report design. Q11 gates affected retention logic. Consult the full open-question register for remaining pilot, legal, backup, deployment and hardware evidence.
- Hosted CI, production load, interactive operator verification, backup restoration and real laboratory acceptance have not been established by the Phase 4 runs. Review generated OpenAPI client names after the Phase 3.5 refactor. Never infer compliance or production readiness from local checks.

## Stage C checkpoint — 19 December 2026

[AuthorityDecision](../backend/src/main/java/com/labbuddy/identity/domain/AuthorityDecision.java), [Delegation](../backend/src/main/java/com/labbuddy/identity/domain/Delegation.java) and [MembershipLifecycle](../backend/src/main/java/com/labbuddy/identity/domain/MembershipLifecycle.java) are isolated candidate checks. [ShadowAccessRepository](../backend/src/main/java/com/labbuddy/identity/repository/ShadowAccessRepository.java) runs three comparisons only inside an existing transaction. Unclassified rows fail closed. The synthetic test assigns temporary tiers in its disposable database. No owner self-request codes were enabled.

The live reception grant guard now checks privileged organization roles and organization-bound empty-role reuse. Audit inserts receive typed attribution after V12. The existing actor and origin constraints still protect employee writes. The legacy metadata must not be interpreted as proof of a historical operator's identity.

Java 21 Maven verify with PostgreSQL 18 Testcontainers passed 71/71, no skips. See [upgrade test](../backend/src/test/java/com/labbuddy/AuthorityUpgradeTest.java), [candidate tests](../backend/src/test/java/com/labbuddy/identity/domain/AuthorityDecisionTest.java) and [integration scenarios](../backend/src/test/java/com/labbuddy/identity/operator/AuthScenarios.java). Historical V21 run in .local/phase5dual.log includes the dual-grant regression and private pricing scenarios. An initial DTO dependency violation was corrected by adding DraftMapper. The policy and catalog fixtures are synthetic. Earlier V17 verification logs are .local/auth17final.log and .local/auth16repeat17.log. The populated upgrade and review race passed a second time in a separate container. An initial partial-source build missed the fixture and an earlier test expected the wrong Spring wrapper for a PostgreSQL RLS denial. The corrected test verifies SQLSTATE 42501. Isolated inspector tests passed 7/7 and tsc passed. No new browser or Compose results are claimed. Run the full suite again after the next change. Do not assume that the new schema is installed on a developer or production lab.

[AccessReview](../backend/src/main/java/com/labbuddy/identity/domain/AccessReview.java) checks one proposed operation against the current snapshot and independent evidence. [Tests](../backend/src/test/java/com/labbuddy/identity/domain/AccessReviewTest.java) cover stale diff, expiry, scope, reviewer conflicts, quorum and terminal states. [AccessReviewRepository](../backend/src/main/java/com/labbuddy/identity/repository/AccessReviewRepository.java) consumes READY inside a private database transaction for a new, bounded branch ALLOW only. It cannot establish verifier trust, authorize live grants or serve a client replay. See [review scenarios](../backend/src/test/java/com/labbuddy/identity/repository/ReviewScenarios.java). Preserve V15 separately from future approved revisions.

## Clinical and pricing draft handoff

Clinical editor work may use only [the draft API](API_SPECIFICATION.md#private-clinical-drafts). Read and write require explicit organization catalog.read and catalog.manage together. Keep the [other agent's implementation brief](PHASE_5_UI_HANDOFF.md) separate from backend changes. The pricing repository is staging-only. No pricing service, endpoint, workstation link, review request, approval, withdrawal, publication or activation was authorized. Production policy and qualification gates remain closed.

## Senior review — 21 December 2026

The candidate mandate check now requires each restored grant's exact scope, bounds and validity when checking a relaxation. The ordinary owner review requires a concrete branch. Draft history entries and their optimistic concurrency baseline now use one PostgreSQL snapshot. V22 adds positive TOTP evidence bound to the ticket's current context revision. V23 adds offline enrollment and revocation of an independently verified person against an existing lab membership.

The draft conflict and reload follow-up is complete. See the V24 and V25 checkpoints below for verified scope and remaining governance work.

## V24 continuation

The private staging repository now derives an eligible sole-owner request and independent scoped reviewer proof from locked tickets, active account-to-person enrollments and an existing reviewer appointment. This slice handles one new, bounded branch ALLOW. The candidate grant, decision proof and audit are transactional. The authenticated path stays separate from the preverified fixture path. Continue with canonical mandate-backed projections and protected quorum before exposing administration or inspection routes.

The junior editor follow-up implements explicit post-conflict page-zero reload, rebase, access-loss clearing and duplicate-submit controls. It supplies a live-stack high-precision decimal test. See the current [roadmap checkpoint](DEVELOPMENT_ROADMAP.md#v24-private-governance-checkpoint) for independently verified results.

## V25 continuation

Private governance now supports preview and locked application of one ordinary branch ALLOW under an existing exact mandate. The command rechecks the impact, ticket, distinct verified people, management entry and duration under the organization lock. A persistent receipt records the exact mandate and enrollment provenance with the candidate rule and audit event. Continue general before/after coverage and authenticated protected quorum before administration integration. The [completion review](DEVELOPMENT_ROADMAP.md#phase-5-completion-review) records the separate qualified clinical and financial decisions required before closing Phase 5.

## ADR-33 approved development checkpoint

At V25, [isolated formula, band and timeline checks](CATALOG_SIMULATION.md) passed the 107-test Java 21 Maven verification with PostgreSQL 18 Testcontainers. See .local/adr33-complete.log. No database or live workflow change. The earlier 76-test result describes a separate native run. See the V26 review below for subsequent progress. For catalog integration, source immutable tenant-scoped input revisions and synthetic test projections before connecting any adapter. Preserve the existing draft API. The [Masters UI brief](MASTERS_UI_HANDOFF.md) has a controlled-selection correction pending.

## V26 continuation

Final Maven verify passed 108/108 including architecture and PostgreSQL 18 Testcontainers. Backend packaged successfully. Local log in `.local/v26roles.log`.

The new Flyway migration, AccessReviewRepository and AuthScenarios cover protected branch staging with two distinct custodians, member and mandate rechecks, reviewer epochs, retry, audit rollback and competing final approvals. No eligible R3 code was enabled. The disposable test restores its temporary classification. A fixture collision in the first full run was fixed by giving each synthetic management role a membership-specific name.

RoleImpactRepository compares existing role codes with proposed codes in one read snapshot. AuthorityUpgradeTest and ReviewScenarios exercise foreign tenant exclusion, empty roles and both assignment sources including inactive membership. V27 adds the bounded dual-mandate checks described below. Governance-sensitive changes still require full succession evidence.

The corrected Masters shell passed 16 Node tests, typecheck and production build. No browser verification yet.

## V27 private shared-role changes

The owner approved EDIT_ROLE plus GRANT for additions or REVOKE for removals on every affected membership, code and exact scope. role.manage in all active branches and fresh verification remain mandatory. Unbound changes are blocked. See [ADR-32](ADR-32.md) and [security architecture](SECURITY_ARCHITECTURE.md).

SharedRoleReview checks exact coverage, natural-person independence and source versions. StagedRoleRepository writes a private ordinary candidate with immutable mandate references and typed employee audit in one transaction. V27 increments organization authority but leaves live roles intact. Isolated continuity tests exercise overlapping and adjacent effective tenures and missing future coverage. These checks still need trusted effective timelines before any release. Protected changes require independent governance and cannot pass through the ordinary path.

Java 21 offline Maven verify passed 111 tests with zero failures, errors or skips on PostgreSQL 18 Testcontainers and packaged the backend. Final log in `.local/v27locks.log`. Includes the populated upgrade, denied runtime privileges, two branches and organization scope, dormant and active assignees, missing edit and direction mandates, alternate accounts, rejected protected changes, audit rollback, grant and removal evidence and stale membership race. The concurrency assertion observes a real lock wait through pg_locks and pg_blocking_pids. No browser run or production cutover.

## V28 private governance and composition

The owner approved five-right administrator continuity, independent organization custodian appointments, emergency removal into restricted recovery and unassignable role draft revisions. See [ADR-32](ADR-32.md), [security architecture](SECURITY_ARCHITECTURE.md) and the [remaining gates](DEVELOPMENT_ROADMAP.md#what-still-blocks-completion).

GovernanceCoverageRepository evaluates the database clock and every known permission and appointment boundary under the organization lock. It returns expiration times, person sets, eligible administrator memberships and the first gap. It has a private emergency withdrawal primitive with operator journal and audit. Verified staging refuses unsafe coverage. Tests seed appointments only in disposable PostgreSQL. No bootstrap appointments or permissions were created for live organizations. General lifecycle writers must call the guard in the same transaction and bind decisions to reviewed evidence before cutover. The warning data has no workstation delivery yet.

AccessReviewRepository supports isolated, audited draft creation and revision with fresh authentication and optimistic concurrency. No assignment, mandate, activation or live role change follows. DraftComposition inspects exact profile and package components independently of prices and clinical approval. The frontend feature suites passed 33 tests. Browser verification is pending.

Java 21 offline Maven verify passed 117 tests with zero failures, errors or skips and packaged the backend. PostgreSQL 18 Testcontainers covered the populated upgrade through V28, private-table privileges, role revision races, administrator loss, future restrictions, appointment expiry, competing withdrawals and emergency recovery. All 33 frontend feature tests passed. Logs in `.local/v28final.log` and `.local/phase5-check-ui.log`. No browser rerun, live permission switch or operational release.

## MVP workflow checkpoint

Test Master snapshots now summarize changes from the immediately preceding revision of the same test when available on the loaded history page. No new request, interpretation, approval or write. Local Node feature tests passed 33/33, TypeScript passed and the frontend production build succeeded. No browser or backend rerun for this UI and documentation change.

## ADR-34 and the first synthetic journey

The owner approved ADR-34. No V1–V28 changes. See [operator setup](DEPLOYMENT_GUIDE.md#isolated-mvp-assignment-scope-configuration) and [verification](TESTING_STRATEGY.md#adr-34-and-synthetic-patient-to-print-rehearsal). The V29 adapter is for the private database only. Never inject it into the running service. Next connect the existing Test Master revision and isolated rate projection to a tenant-scoped, idempotent booking transaction. Replace the in-memory synthetic order progressively with durable order, invoice, specimen, result and immutable report records. Keep the clinical and financial gates closed. Do not wait for live access cutover to build or test those paths.

V29 verification passed Java 21 offline Maven verify with PostgreSQL 18 Testcontainers (119 tests, zero failures, errors or skips). Includes a populated upgrade, restricted database privileges, branch scope opt-in and withdrawal, stale context rejection, exact retry, role snapshot removal, denial precedence and audit rollback. The synthetic patient registration and print rehearsal produced one A4 PDF via offline Chromium. Local evidence in `.local/mvp29third.log` and `.local/synthetic-report.pdf`. No manual operator-console drill, full workstation E2E rerun, physical printer test or production cutover.

## Phase 7 V53 senior correction review

Preserve rollback-only previews. The [Phase 8 decisions](PHASE_8_READINESS.md#approved-decisions-for-isolated-implementation) authorize isolated implementation. Q05, Q15b, Q08, Q09, Q10 and Q22, production authorization cutover and operational activation remain open. Keep delivery backend-first with functional workstation tests and defer visual redesign.
