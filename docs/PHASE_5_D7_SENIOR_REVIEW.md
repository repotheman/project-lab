# Phase 5 senior review

> **Superseded closure status (25 December 2026):** This file preserves the historical V37 senior review record. Formal senior architectural review subsequently accepted **V38–V42**, **SR-06**, **SR-07**, **SR-08**, and the integrated 22-step workflow for continued synthetic development — **Phase 5 generic engineering is `COMPLETE`**, and **Phase 6 is `READY FOR DEVELOPMENT` (not implemented)**. `AuthorityUpgradeTest` (Docker Testcontainers), `Q05`/`Q15b`/`Q08`/`Q09`, production authorization cutover, production activation, and deferred visual redesign remain open/gated. See [PHASE_5_MASTERS_CLOSURE.md](PHASE_5_MASTERS_CLOSURE.md).

Phase 5 remains in progress. D-7 acceptance and any production authorization cutover require separate senior decisions. This review covers the V37 correction and disposable synthetic environments.

## SR-01 — Verified person identity

V36 consumed an account proof and assigned the account UUID as a person UUID. The proof established the account, login and lab. It carried no evidence that two accounts belonged to distinct people.

V37 accepts a person UUID only from independent operator evidence. The existing offline `VERIFY` flow can attach that evidence to a one-time proof. `ENROLL` consumes the proof and creates its verified binding in the same transaction. Account-only proofs leave the person unresolved. The existing `ACCESS_SCOPE` flow can verify enrolled accounts. During upgrade, rows matching the V36 account-derived pattern are flagged as unverified using the consumed journal proof, subject, lab and login. Other bindings are preserved. Verified bindings are immutable, and runtime table privileges remain closed. An unresolved actor or target fails bounded employee-access checks, including indirect shared-role changes and replay. An operator must use the same independently established identifier for multiple accounts belonging to one person. LabBuddy cannot infer the link from names or accounts.

The API integration uses `Provisioning.issue` and real HTTP enrollment for the alternate account, exercises unresolved account-only enrollment and tests that an attempted replacement of an existing verified binding is rejected.

## SR-02 — Mode transition and legacy administration

V37 rejects disabling or deleting committed enabled mode. Labs with an off flag and bounded access history stay on the same operational resolver, with legacy delegation blocked. The guard detects assignment history, active and inactive employee exceptions and an earlier recorded enable. Recovery uses verified forward setup under the same organization lock as administration. A setup failure rolls back mode, person, scopes, audit and authorization version together. A committed authority change invalidates previous authorization contexts. Existing denials and revoked grants remain in place.

Legacy `EDIT_EMPLOYEE` now considers the target's organization-scope codes and requires matching organization authority. Branch coverage alone cannot authorize an edit to those employees. The legacy role editor also refuses to edit a role with organization-role bindings. Bounded role editing keeps its existing affected-scope checks.

## SR-03 — Browser and operational acceptance

The D-7 browser case enrolls the alternate through the workstation using a synthetic independently attested proof. It attempts the hidden alternate-account grant through a real browser request, sends a valid patient creation request in the restricted branch, switches branches, creates a patient in the available branch and creates another in the first branch after restriction removal. It verifies rejected writes from an old context revision and from a session revoked after an access change. It also checks package and discount access before and after revocation, shared-role state after a rejected edit, and an attempted restriction of the sole administrator by a branch delegate.

The browser checks a protected mutation without MFA evidence for the selected branch revision. The backend scenario explicitly ages the stored TOTP verification timestamp and then attempts a protected mutation.

## SR-04 — Verification record

All records in the database and browser checks are synthetic. Logs are under `.local/sr-d7` in the development workspace.

| Check | Executed evidence |
| --- | --- |
| Full Maven invocation | `mvn -o verify` attempted all 130 tests. The initial run failed on Docker discovery and local test setup, including the JDK Host-header option and temporary-directory access. The corrected native run and separate Testcontainers result provide the acceptance evidence. `full-verify.log` |
| Final native Maven verification | `mvn -o -Djdk.httpclient.allowRestrictedHeaders=host "-DargLine=-Djava.io.tmpdir=<workspace test temp>" "-Dtest=*,!AuthorityUpgradeTest" verify` passed 129 tests with zero failures, errors or skips and rebuilt `backend/target/labbuddy.jar`. This includes the corrected D-7 integration, Commercial Masters API and 33 foundation tests. `native-verify-final.log` |
| PostgreSQL Testcontainers | `mvn -o -Dtest=AuthorityUpgradeTest test` failed before starting PostgreSQL with “Could not find a valid Docker environment.” Windows found no Docker provider and WSL enumeration returned `Wsl/EnumerateDistros/Service/E_ACCESSDENIED`. OS privileges and Docker group membership were left alone. |
| Native populated upgrade | PostgreSQL 18.6 passed the V10 → V14 → V37 harness using the existing upgrade test body, including V10 dump and restore, preserved legacy access and attribution, Flyway validation and repeat migrate, transaction rollback, private table privileges and commercial and frozen governance regressions. `native-upgrade.log` |
| Native populated V36 upgrade | PostgreSQL 18.6 passed V36 → V37 separately, including the old account-derived row, preserved verified identity, retained restriction and rejected downgrade. `v36-to-v37.log` |
| Interactive operator setup | Ran `provision` → `ACCESS_SCOPE` → `ENABLE` in a private console against an isolated V37 restore. The command recorded one journal entry, one explicit scope and two correlated audit events. The API integration separately verifies interrupted setup rollback and the disabled-history recovery path. |
| D-7 Chromium and Microsoft Edge | `pnpm exec playwright test centralized-access-live.spec.ts` passed 1/1 in each browser against fresh synthetic fixtures, real PostgreSQL, Spring Boot and Nginx. `d7-final-chromium.log`, `d7-final-msedge.log` |
| Existing Chromium regressions | 9/9 patient, catalog, catalog-draft, session and foundation cases passed. Employee administration and commercial Masters passed on separate reruns. Mocked catalog drafts passed 11/11. |
| Microsoft Edge regressions | 9/9 patient, catalog, catalog-draft, session and foundation cases passed. Employee administration and commercial Masters passed on separate runs. |
| Frontend | `pnpm typecheck`, `node --test --experimental-transform-types` on the eight source suites and `pnpm build` passed. Unit and SSR result was 46/46. |

## SR-05 — Engineering closure assessment

| Phase 5 area | Implemented capability | Remaining engineering or evidence |
| --- | --- | --- |
| 5A departments and inactive Test Master definitions | Real storage, scoped API and workstation create and edit flows. Multi-parameter revision drafts support numeric, descriptive, qualitative and calculated metadata. Reopened history pins saved units, proposed bands and other draft content. | Keep tests inactive. A reusable Parameter Master and structured, version-pinned applicability remain separate work. Exercise UI dependency impact and error handling as those slices are integrated. |
| 5A.1 authorization | V10 remains available for untouched labs. Bounded grants, restrictions, roles, protected workflows, audit and ticket invalidation exist for explicitly configured labs. | Obtain SR-01 through SR-04 acceptance, close container and any unexecuted browser coverage, and complete resolver parity across remaining enforcement points before cutover. The V28 enterprise work and V29 pilot staging are outside this closure criterion. |
| 5A.1 operational policy F/G | Isolated typed inheritance, timelines and employee-policy restrictions exist. V33–V35 expose dedicated draft commercial workflows. | Wire only workflow-required settings and their typed domain contracts. Domain-owned persistence, publication, concurrent writes, audit and consumers are still incomplete where the policy engine remains isolated. |
| 5B clinical definitions | Draft editor/history and isolated arithmetic, dependency, interval and unit checks exist. Profiles and packages support exact revision composition in their draft workflows. | Build trusted draft adapters for structured criteria, formula dependencies and reusable parameters. Complete generic profile presentation integrations and versioned Specimen and Turnaround Time Masters with structural validation, evidence and audit. Keep clinical execution, formal review and activation gated. |
| 5C commercial drafts | Dedicated Rate, Package and Discount Masters support scoped draft revisions, history and comparisons. Structural rate windows, category metadata, overlap and discount constraints exist in isolated or draft paths. | Complete the workflow-required generic Billing Settings and isolated typed simulations for category resolution, allocation, tax, rounding and payment options as approved. Maintain explicit ambiguity handling. Keep estimates and ledgers disconnected from drafts. |
| Adjacent Masters | Doctor directory is available from Patients. Existing logo workflows provide asset storage. | Doctor navigation can reuse the existing directory if needed. Operational report templates, signing and report generation belong to the reporting phase. |

### Proposed engineering closure checklist

- [ ] Senior review of the V37 identity, transition and legacy boundaries. Verify the relevant tenant, branch, replay and session invariants.
- [ ] Complete the approved generic Test Master, reusable parameter, profile, specimen, timing and settings slices required by the roadmap. Demonstrate each available workflow with real storage, API and workstation reopen and error handling.
- [ ] Record which checks are isolated simulations, which workflows are usable with synthetic records, and which acceptance runs remain unexecuted.
- [ ] Keep Q05 and Q15b qualified clinical and laboratory validation and Q08 and Q09 qualified financial validation separately tracked. Independently specified expected cases and configuration approval are distinct.
- [ ] Record distinct authorization cutover approval and parity, recovery and session evidence before any production switch.
- [ ] Record each lab's approved configuration, qualifications and release authorization before operational activation. Keep clinical execution and live pricing, taxes and charges disabled while approval is outstanding.
- [ ] Track Phase 6 reception and orders, Phase 7 billing and payment posting, and Phase 8 specimen operations independently. Missing production values or cutover do not block synthetic work once the subsequent scope is authorized. This review starts none of those phases.

### Principal changes

- V37 migration, `Provisioning`, `AccessSetup`, access error handling and legacy administration checks.
- `CentralizedAccessApiTest`, `AccessOnboardingFixture`, `centralized-access-live.spec.ts` and the disposable D-7 browser fixture. `commercial-masters-live.spec.ts` scopes checks and revocation to records created by that run.
- Roadmap, development and senior handovers, staff guide, security architecture, database schema, API contract and testing strategy.
