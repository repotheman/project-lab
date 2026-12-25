# Phase 6 reception engineering

Phase 6 is **IN_PROGRESS**. The product owner approved Decisions A–E for isolated engineering following the V42 Phase 5 closure. Existing qualified validation, production cutover and activation requirements still apply.

| Decision | Approved scope | Implementation status |
| --- | --- | --- |
| A | Reuse D-7 branch permissions and keep future workflows unavailable. | V43 classifies the estimate draft operations and adds the missing future codes. V44 adds the isolated `order.create` preview operation. Neither migration creates role grants or assignment scopes. |
| B | Versioned enquiry estimates and authorized settings. | Contact-free estimates have immutable revisions, history and cancellation. Protected Billing Settings stores proposed estimate metadata under existing inheritance rules. Effective settings are inspectable there. Contact retention and public conversion remain gated. |
| C | Explicitly isolated synthetic catalog. | V43 starts with an empty branch allowlist. V45 pins allowlisted package and profile composition revisions. V46 links explicit synthetic prices to exact draft rates. V47 reuses the Test Master short name as an alias and snapshots the department. Enable the API with `labbuddy.reception.synthetic-enabled=true` on a disposable synthetic stack. |
| D | Unified keyboard-accessible reception workspace. | The workstation opens draft estimates and booking preparation. It uses the existing patient directory and registration component, with explicit confirmation, optional doctor selection and urgency. |
| E | Synthetic booking preview under the atomic ADR-17 boundary. | V44 adds visit, order, item and item-status storage for a rollback-only preview. The initial state is BOOKED. The public confirmed booking, cancellation and visit-history operations remain gated. |

V43 uses existing session context revisions, forced branch RLS, composite foreign keys, permission checks before replay, and transactional audit. Estimates cannot issue, print or convert. The catalog is draft fixture data.

The preview validates the selected patient and optional doctor under the caller's current branch context. Visit, order, items and initial status use one scoped transaction. A successful preview exits through an explicit rollback, and PostgreSQL rejects any commit containing a Phase 6 visit. Preview identifiers are random UUIDs. The preview does not allocate operational numbers, post money, create specimens, enqueue jobs or convert an estimate. Ordinary registration remains an independent action in the patient module.

Reception expands each package or profile in its saved component order and blocks duplicate test codes across selections. Groups require existing package read authority. Profiles may expose their test components and pin an exact profile revision. A parameter-only profile cannot become a booking line until a test component is available. Proposed prices require price read authority. The fixture identifies one proposal directly and supplies no live price precedence. The original pricing pointer is preserved across draft edits and cancellations. A changed proposal is displayed separately from the historical amount.

## Verification and acceptance

| Scenario | Executed evidence and status |
| --- | --- |
| A — New patient | Chromium registered a patient in Reception, selected two tests and a doctor, set urgent and ran preview. Native PostgreSQL confirmed rollback on success. |
| B — Returning patient | Chromium found the existing patient by number, name and normalized mobile, confirmed that patient and ran another preview. The native probe showed unchanged patient and counter state during preview. |
| C — Walk-in enquiry | Chromium saved and revised a contact-free test estimate, then saved a package estimate with its exact reference. The workflow displays proposed prices when authorized. |
| D — Cancellation | The browser cancelled a saved draft with a reason and reopened its history. Reopening as an editable draft is blocked. |
| E — Duplicate and overlap | The browser disabled adding the same test twice and identified the shared test in an overlapping package and profile. The actual draft POST returned 422 with the overlap code. |
| F — Historical revisions | Native verification advanced the synthetic test price from 10.2500 to 12.5000 and introduced a newer test revision. Fresh selection showed the newer configuration, a new draft rejected the older test UUID, and reopening and editing the original estimate preserved both exact pins and flagged differences. |
| G — Estimate settings | Chromium passed protected organization and branch save, reopening and restoring inheritance, including exact duration and unit and a branch-specific label. The existing V42 guard validates current parent revisions. Phase 6 sibling inheritance and stale-parent browser acceptance remains open. |
| H — Permission management | Chromium used Manage Access for grant, actual estimate creation, individual restriction and revocation. The restricted write returned HTTP 403 and the previous session returned HTTP 401 following restriction or revocation. |
| I — Isolation | Browser coverage verified that changing branches clears the open estimate. Sibling and second-laboratory reads returned no private history. The second lab's properly authorized account received 422 for a foreign catalog revision and 404 for a foreign patient during preview. Native PostgreSQL returned no draft rows without a verified scope. |
| J — Transactional safety | Native API checks covered successful rollback, unavailable patient, invalid selection after visit and order preparation, duplicate selection, and unchanged counters and sequence state. A forced estimate audit failure rolled back completely. Same-key retry and concurrent revision conflict passed. The native status fixture verified BOOKED → IN_PROGRESS → COMPLETED and blocked skipping the intermediate state. |
| K — Usability and recovery | Chromium used keyboard submission, dismissed an unsaved-work prompt, received HTTP 409 from a concurrent edit and reopened the winning revision. Edge verified branch-switch isolation. Full keyboard-only and browser-refresh recovery acceptance remain open. |

## Verification record

- Fresh native PostgreSQL 18.6 migrated V1–V44 and confirmed zero pending migrations on rerun. Populated V42→V43→V44 succeeded. A populated backup restored four estimate identities, eleven revisions and eleven item pins, with zero visits and orders. `phase6-clean-install.log`, `phase6-repeat-migration.log`, `phase6-upgrade.log`, `phase6-preview-migrate.log`, `phase6-restore.log`
- PostgreSQL rejected a direct test commit with `PHASE_6_PREVIEW_MUST_ROLL_BACK`. Native API verification confirmed unchanged visits, orders, item statuses, patients, counters, sequences, audit and estimates after the preview cases. Estimate tests separately confirmed audit rollback, idempotent replay and one winner in concurrent writes. `phase6-commit-guard.log`, `phase6-data-verification.log`
- The Chromium live-stack regression batch passed 22 cases, including 11 mocked catalog cases. Final Chromium Reception passed two live cases, including D-7 access. Frontend unit and SSR passed 50 tests and the production webpack build completed with TypeScript checking. `phase6-regression-chromium.log`, `phase6-chromium-final.log`, `phase6-final-ui-unit.log`, `phase6-final-build.log`
- V47 passed a fresh native install and a populated V46→V47 upgrade, preceded by the populated V44→V45→V46 upgrade. Chromium passed both final Reception scenarios. The browser exercised alias and department search, package and profile selection, exact draft price display, patient lookup and rollback-only preview. The final unit set passed 50/50 and the production frontend build completed. `phase6-v47-clean.log`, `phase6-v47-populated-upgrade.log`, `phase6-v45-migrate.log`, `phase6-v46-migrate.log`, `phase6-v47-chromium.log`, `phase6-v47-web-unit.log`, `phase6-v47-web-build.log`
- Edge passed the final Reception workflow. The native V47 API confirmed original price preservation, audit rollback, exact replay, concurrent revision conflict and unchanged operational state. Repeat migration found zero pending changes. A V47 populated restore preserved six estimates, twelve revisions, two composition pins and eleven price pins, with zero visits and orders. `phase6-v47-edge.log`, `phase6-v47-http.log`, `phase6-v47-repeat.log`, `phase6-v47-restore.log`, `phase6-v47-status-rollback.log`
- V48 upgraded a populated V47 database and the fresh native install reached V48. The V48 Chromium workflow and native changed-configuration check passed. A populated V48 backup restored nine estimates, nineteen revisions, three composition pins and eighteen price pins, with zero visits and orders. The final web unit set includes two Reception state tests and passed 52/52. `phase6-v48-upgrade.log`, `phase6-v48-clean-final.log`, `phase6-v48-browser.log`, `phase6-v48-http.log`, `phase6-v48-restore.log`, `phase6-v48-web-unit-final.log`
- Chromium passed the final Reception stack cases, including concurrent recovery and the minimum patient projection. Protected Settings separately passed restore-and-reopen, including the refreshed inherited label, after correcting stale form state. The production web build passed TypeScript checking. `phase6-final-acceptance.log`, `phase6-settings-restore-final.log`, `phase6-v48-web-build-final.log`
- Final Edge browser regression passed the three Reception workflow cases covering drafts, booking preview, concurrency recovery and patient projection. `phase6-final-edge.log`
- A separate Edge run passed the extended D-7 grant, restrict, revoke, branch-switch, cross-tenant estimate and cross-tenant patient workflow. `phase6-access-edge.log`
- Final native Maven `verify` passed 142 tests with zero failures, errors or skips and rebuilt the application JAR. The command used `-Dtest=*,!AuthorityUpgradeTest` against disposable loopback PostgreSQL. All ten Reception and preview tables enforce forced RLS. The runtime role has no superuser or bypass privilege. The Phase 6 permissions produced zero role grants on the non-Reception upgrade fixture. `phase6-final-native.log`, `phase6-v48-grants.log`
- The final frontend unit run passed 52/52 and the webpack production build passed, including strict TypeScript checking. `phase6-frontend-unit.log`, `phase6-frontend-build.log`
- The final Chromium workstation run passed 3/3, and the commercial Masters, patient and session regression rerun passed 4/4. A preceding run delivered Enter while the recovery button was temporarily disabled during refresh. The test now waits for the control to become enabled and verifies that it opens the winning revision. `phase6-workstation-final.log`, `phase6-workstation-retry.log`, `phase6-workstation-regression.log`
- The final Testcontainers invocation of `AuthorityUpgradeTest` stopped before PostgreSQL startup with “Could not find a valid Docker environment.” The native PostgreSQL checks ran separately. `phase6-final-testcontainers.log`

## Remaining engineering

- Complete the remaining acceptance for stale browser tabs attempting mutations after revocation. Add explicit profile-only clinical acceptance if additional non-test components are approved for booking.
- Finish estimate settings acceptance for sibling inheritance and stale parents. Keep official validity, numbering, print and commercial behavior gated.
- Complete date and employee history filtering. Retain the D-7 restriction, revocation, scope isolation and PostgreSQL conflict regressions.
- Verify staged failures and order item status transitions inside rollback fixtures. Prepare future conversion and cancellation contracts without exposing their operations.
- Run all acceptance scenarios and the complete affected test set. Record qualified validations and production activation separately from engineering.

## Closure and handover

- [x] Verify the contact-free, test-only draft workflow and rollback-only preview.
- [x] Verify scoped estimate creation, cancellation, revision history and D-7 grant, restriction and revocation.
- [ ] Complete Phase 8 conversion and cancellation preparation and final historical configuration acceptance.
- [ ] Complete the remaining acceptance cases and PostgreSQL Testcontainers verification.
- [ ] Record senior engineering acceptance. Production activation remains a separate decision.

Q22 covers operational validity, numbering, contact retention and printing behavior. Q08 and Q09 govern pricing and financial semantics. Q05 and Q15b govern clinical and lab configuration validation. Phase 7 owns issuance, private printing and financial processing. Phase 8 owns public atomic booking, actual conversion, cancellation and specimen integration.

Phase 8 conversion should take the scoped estimate identifier and expected immutable revision, hold the estimate lock, recheck eligibility and compare exact item, composition and price revisions. Any difference needs an explicit confirmation tied to the compared revisions. A successful atomic booking should retain a unique link to the accepted estimate revision, then write its conversion event once. Public cancellation requires the protected branch permission and evidence that specimen, financial and clinical state permits the transition. Refunds, collected specimens and released results require their owning workflows.

Main implementation files include additive migrations V43–V48, the `reception` API and workstation, the `order` preview service and repository, the existing patient and Billing Settings integrations, and the isolated fixture scripts. Follow the [Reception staff guide](RECEPTION_STAFF_GUIDE.md) for manual verification. Verification logs are in `.local/sr-d7`.
