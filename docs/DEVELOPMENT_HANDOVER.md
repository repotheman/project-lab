# LabBuddy development handover

Snapshot after Phase 4, 19 December 2026. Start with [AGENTS.md](../AGENTS.md), the [roadmap](DEVELOPMENT_ROADMAP.md), [architecture decisions](ARCHITECTURE_DECISIONS.md) and [open questions](OPEN_QUESTIONS.md). This is a local development checkpoint. Production and pilot readiness remain unverified.

**Phase 4 is complete. Phase 5 has not started.** The catalog package contains only package-info.java. All 16 Phase 5 tasks remain open. This handover changes documentation only.

## Resume here

The next implementation task is **Phase 5, task 1 — create laboratory departments**. Read the department rows in the [schema](DATABASE_SCHEMA.md) and [API](API_SPECIFICATION.md), then inspect the patient module and the [backend conventions](BACKEND_ARCHITECTURE.md).

1. Confirm the current Flyway head and existing grants. V9 is the latest file here. Neither catalog.read nor catalog.manage appears in V1–V9. Document and obtain approval under AGENTS.md §2 for how the first authorized catalog manager receives access. Existing owners cannot delegate permissions they lack. Do not extend the reception grant or silently give owners clinical rights.
2. Start with failing authorization, isolation and uniqueness tests. Use the next available migration (V10 if still free) for organization-owned departments, code uniqueness per organization, active state, version and audit metadata, forced ticket-bound RLS and restricted runtime grants. Seed the documented permission codes separately from assigning them.
3. Implement paged GET /api/v1/catalog/departments with catalog.read and POST on the same path with catalog.manage, code and name, returning 201. Use authenticated tenant context, scoped replay and transactional audit. Follow the controller, DTO, service and repository pattern. Add the corresponding department management workflow.
4. Verify permitted access, missing grants, invalid input, same-code races, safe retry, cross-tenant denial and reuse of a code in two labs. Exercise the browser workflow. Update only tasks actually verified. Leave clinical publication, specimen rules and prices behind their respective decisions.

## Delivery status

| Phase | Delivered or pending |
| --- | --- |
| 0–1 complete | Requirements, architecture, Java 21 and Next.js foundation, Flyway, health checks, Compose, Nginx and CI configuration |
| 2 complete | Staff authentication, PostgreSQL sessions, tenant and branch selection, scoped authorization, replay and audit foundations |
| 3 complete | Lab settings, private logos, branches, employees, roles and offline identity verification |
| 3.5 complete | Module-local layers, dependency tests, shared JPA and JDBC transaction verification |
| 4 complete | All 12 current tasks. Organization-wide numbering, registration, contacts, directory, masked search, duplicate review, corrections, profile, version history, audited changes and referring doctors. History sections are permission-gated. |
| 5–7 pending | Departments, versioned tests, parameters, ranges, specimen requirements, packages, pricing, reception, estimates and billing |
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

At inspection Git had no HEAD commit and all project roots were untracked. There is no reliable historical diff. Preserve the working tree, including untracked sources. Do not clean, reset, commit or push without authorization. The following is a functional map of the latest work.

- [Patient backend](../backend/src/main/java/com/labbuddy/patient/) contains PatientController, DoctorController, PatientService, PatientRepository, PatientRules, DuplicateReview and request/response records. The repository uses JDBC for the locked multi-table write, projections and replay snapshots.
- Under [identity](../backend/src/main/java/com/labbuddy/identity/), security/SecurityConfiguration.java allows the new routes. operator/Provisioning.java and operator/ReceptionGrant.java implement the private command.
- [Patient UI](../apps/web/src/features/patient/patients.tsx) and [workstation](../apps/web/src/features/identity/workstation.tsx) handle navigation, forms, search, correction and review.
- Tests and fixtures include [AuthScenarios](../backend/src/test/java/com/labbuddy/identity/operator/AuthScenarios.java), [PatientRulesTest](../backend/src/test/java/com/labbuddy/patient/domain/PatientRulesTest.java), [patient.spec.ts](../apps/web/tests/patient.spec.ts), [session.spec.ts](../apps/web/tests/session.spec.ts) and [browser-fixture.mjs](../infrastructure/docker/browser-fixture.mjs). Reception is enabled at Test branch 2 only in this synthetic fixture.
- Phase 4 documentation touched README, roadmap, decisions, open questions, API, schema, backend architecture, security, tenancy, deployment, testing and UI guidelines. This handover pass changes only this file and the roadmap.

[Flyway directory](../backend/src/main/resources/db/migration/) contains the following ordered migrations. Verify the target database history independently. Never modify an applied migration.

| Version | File and purpose |
| --- | --- |
| V1 | V1__foundation.sql |
| V2–V5 | V2__identity_and_scope.sql, V3__security_event_subject.sql, V4__resolver_row_locks.sql, V5__bind_rls_to_ticket.sql |
| V6–V8 | V6__organization_settings.sql, V7__branch_directory_and_logos.sql, V8__administration.sql |
| V9 | [V9__patients.sql](../backend/src/main/resources/db/migration/V9__patients.sql) adds patients, patient_contacts, patient_counters, patient_revisions and doctors, RLS and three permission codes. V1–V8 were preserved. |

## Verification and failure history

These are prior local results. No application tests were rerun for the handover. Logs under .local are machine-local and may not travel with the repository.

| Check | Last observed result |
| --- | --- |
| Java 21 Maven verify, PostgreSQL 18 Testcontainers | 28 passed, zero failures, errors or skips in p4finaltc.log. Includes architecture, grants, concurrency, replay, isolation and patient rules. |
| Frontend and infrastructure | Type checking, production build, isolated Compose startup, migration, Nginx syntax and proxied health passed. Backend image rebuilt after adding the offline command. |
| Playwright | Chromium 8/8 in p4pw2.log and Edge 8/8 in p4edge.log. Includes doctor entry, registration, lookup, correction, shared mobile review and branch visibility. |

No known failing final suite. The initial patient edit fixture still matched a sibling after removing the phone. The test now verifies that conflict before a distinct edit. The first browser run hit a logo preview timeout and an ambiguous alert selector. The preview passed unchanged on rerun. The patient assertion now targets the main content. Watch cold-start timing. Browser checks used the web stack before the final offline-only image rebuild. The grant service was integration-tested, the interactive console was not.

For a fresh run use a full JDK 21 with jdeps and Docker. Run `./mvnw verify` in backend and `pnpm typecheck` in apps/web. Follow the [README](../README.md) for the isolated Compose fixture and `pnpm e2e`. Use only synthetic data, a new disposable database and an unused loopback port. Allow a fresh MFA time window between browser runs. The labbuddy-p4-browser project on port 18086 was stopped with volumes retained. Do not reseed a populated database. Never copy secrets into source or handover notes.

## Open gates and limitations

- Q05 requires qualified clinical fixtures, age event, sex criteria, units, ranges, thresholds and formulas before publication or evaluation. Q15b remains open for specimen sharing, receipt, rejection, disposal and turnaround. Q15a approval covers development only.
- Q08 and Q09 block affected pricing, package, tax and financial decisions. Proposed defaults are not approvals. Q22 remains open for estimate configuration and printing.
- Q04, Q06 and Q07 gate later clinical authority, release and report design. Q11 gates affected retention logic. Consult the full open-question register for remaining pilot, legal, backup, deployment and hardware evidence.
- Hosted CI, production load, interactive operator verification, backup restoration and real laboratory acceptance have not been established by the Phase 4 runs. Review generated OpenAPI client names after the Phase 3.5 refactor. Never infer compliance or production readiness from local checks.
