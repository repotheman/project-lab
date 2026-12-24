# LabBuddy development handover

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
| 5A verified | V10 explicit `organization_role_grants`, offline `CATALOG` operator command, `organization_idempotency_records`, `departments`, inactive-only `tests`, org-scoped audit metadata, permission-gated catalog UI. Verified via Testcontainers `32/32`, Compose `healthy`, Playwright Chromium `9/9` and Edge `9/9`. |
| 5A.1 in progress | A inventory and B design complete. C underway. D–H pending. |
| 5B–7 pending | approved test versions, clinical rules, packages, operational pricing, reception, estimates and billing |
| 8–11 pending | Atomic booking, selected-branch visit history, samples, results, clinical authorization, reports and released history |
| 12–15 pending | Dashboard, system testing, deployment and pilot |

## Decisions to preserve

- ADR-17 and ADR-20 resolve Q16 and Q20. Deliver sequentially, expose atomic booking in Phase 8 and verify the complete clinical workflow in Phase 11. Preserve requirement groups and child acceptance identifiers.
- ADR-21 makes estimates P0. Allow pre-registration enquiries outside the ledger. Conversion requires explicit acceptance, price and validity checks and atomic booking. This remains pending.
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
