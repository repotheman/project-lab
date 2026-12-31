# Phase 10 clinical review engineering

**COMPLETE** with formal senior acceptance through V83 for approved isolated synthetic Decisions A–E. Phase 9 is **COMPLETE** with formal senior acceptance through V76, including A–Z, 156 native Maven tests, an independent senior rerun of 52 frontend tests, Chromium and Edge, 13 malformed API cases and restoration of historical revisions. [Phase 9 evidence](PHASE_9_ENGINEERING.md)

## Implementation

| Decision | Implemented scope |
| --- | --- |
| A | Versioned organization defaults and branch overrides. Combined review records two decisions atomically, standard separates the actions, and independent requires a distinct verified signatory. Version mismatch and unavailable policy fail closed. |
| B | D-7 protected branch permissions and fresh TOTP. Synthetic qualification evidence is independent of permissions and bound to an applicable verified member, scope, action and workflow revision. Migrations seed no role grants or administrator assignment authority. |
| C | Workstation queue with patient, barcode, order and test search, phase, priority and department filters, scoped result review, exact revision context, history, blocked actions and keyboard navigation. |
| D | Return and amendment intent identify the exact submitted or authorized revision, record reasons and preserve prior decisions. The normal result editor creates a linked corrective draft and requires explicit resubmission. |
| E | Scoped critical communication and acknowledgment bind to the exact revision and parameter, with an explicitly configured synthetic recipient. Eligibility reports blockers. No release artifact or external message is created. |

V77 adds workflows, independent synthetic qualifications, decision storage and protected permission catalog entries. V78 adds SQL preflight and the locked command. V79 adds linked corrective revisions and exact synthetic report eligibility. V80 adds the paged queue. V81 scopes workflow settings and adds a transactional decision audit trigger. V82 rechecks result configuration at the database write boundary and original qualification evidence during replay. V83 uses pinned custody and a shared deadline calculation in the queue. Applied V1–V76 remain unchanged. Key application files are [ClinicalReviewController](../backend/src/main/java/com/labbuddy/laboratory/controller/ClinicalReviewController.java), [ClinicalReviewService](../backend/src/main/java/com/labbuddy/laboratory/service/ClinicalReviewService.java), [ClinicalReviewRepository](../backend/src/main/java/com/labbuddy/laboratory/repository/ClinicalReviewRepository.java), [ManualResultService](../backend/src/main/java/com/labbuddy/laboratory/service/ManualResultService.java), and the [clinical workstation](../apps/web/src/features/laboratory/clinical-review.tsx).

The final verification run opened and verified a preserved result from before V75. Its stored values lacked the later `referenceUnresolved` field. The service recomputes result evidence, requires all existing fields to match, and accepts the older shape when that redundant field is absent. The stored revision is preserved.

Acceptance uses the [live HTTP fixture](../infrastructure/docker/phase10-clinical-check.mjs) and the [real workstation journey](../apps/web/tests/phase9-results-live.spec.ts). The [Phase 8 booking regression](../apps/web/tests/phase8-booking-live.spec.ts) can run against the same disposable gateway. Supporting contracts are updated in the roadmap, handover, senior context, API specification, database schema, security architecture, permission matrix, report architecture, workstation guidance and testing strategy.

## Workstation steps

1. Select the authorized location and open **Clinical review**. Filter the queue by stage, patient or specimen. Open the matching test and confirm the patient, specimen, test and revision before any action.
2. Review typed values, units, references, flags, observations, the effective workflow and previous decisions. Select **Verify**, **Authorize** or **Verify and authorize** when the configured model and your qualification allow it. Check the patient, test and revision in the confirmation. Re-verify MFA when prompted and retry the exact action.
3. To return a result, enter a reason and select **Return for correction**. Open the affected test in **Laboratory worklist**, read the reason, save a corrective draft, then submit. The corrected submission requires renewed clinical review.
4. When an authorized result needs correction, use **Request amendment** with a reason. Review the prior decisions and new draft separately. Authorization and synthetic eligibility are visible in the review workspace.
5. Use the blocker text to check missing qualifications, specimen changes, critical evidence or stale revisions. Reload the current revision before another attempt.

Staff with settings authority can select the organization default or active branch in **Clinical workflow settings**, choose the synthetic model, enter a reason and save. Verify the effective policy, its scope, and the recorded version before relying on it. Synthetic qualifications are issued separately for the applicable workflow version and scope.

## Acceptance record

Final acceptance requires live evidence for each row. This record distinguishes exercised behavior from implementation inspection.

| ID | Scenario | Evidence |
| --- | --- | --- |
| A | Open authorized queue | Live API returned authorized branch queue |
| B | Find by patient or specimen | Live barcode search and scoped name, patient number, order, department/date and test/priority queries found the correct item |
| C | Show exact scoped patient, test and specimen | Live API and Chromium opened the submitted revision created from the booking and linked barcode |
| D | Review numeric, qualitative and descriptive values | Chromium saved, reopened and reviewed all three fixture types. Corrected text and its prior value were visible |
| E | Show abnormal and critical flags | Live queue and acknowledgment used the pinned critical flag. Chromium displayed the flag on both submissions |
| F | Review calculated value and provenance | Chromium and Edge checked the calculated value, pinned expression and grammar in the workstation |
| G | Verify exact submitted revision | Live API retained the exact result ID and replayed the decision |
| H | Reject verification without permission | Live API denied a signatory with no verification permission |
| I | Reject missing authorization qualification | Live API denied a reviewer with signing permission and missing qualification |
| J | Combined verify and authorize | Edge completed the combined workstation action. Live API confirmed distinct decision records |
| K | Independent verification and signing | Live API and Chromium used separate verified reviewer and signatory accounts |
| L | Same-person rejection including alternate accounts | Live API denied two distinct logins linked to the result entry person or verifier |
| M | Return with mandatory reason | Live API rejected missing reason and then recorded the return |
| N | Correct and resubmit | Live API and Chromium saved and submitted a linked corrective revision |
| O | Require renewed verification after correction | Live API denied stale review on the predecessor and verified the corrected revision |
| P | Reject modification of authorized data | Live write returned `RESULT_REVISION_CHANGED` and preserved the signed revision ID |
| Q | Preserve original authorization and amendment intent | Live API retained the original decision chain, linked a corrective revision, and required new authorization and eligibility for that revision |
| R | Critical communication and acknowledgment | Live API denied uncommunicated acknowledgment and recorded both events explicitly |
| S | Exact synthetic eligibility and reasons | Live API assessed eligible signed and blocked amended revisions. A competing specimen rejection blocked eligibility |
| T | Stale and concurrent decisions | Live API rejected stale workflow and result revisions. Competing corrections, authorizations and authorization versus return each produced a single result. Identical verification keys replayed the same decision |
| U | Permission restriction, revocation and stale tab | Expired MFA and stale and fresh restricted API commands were denied. Chromium discarded the stale review and reopened it after authorized D-7 removal |
| V | Expired, revoked and mismatched qualifications | Live API rejected expired and wrong-test proof, signing after verifier revocation, and replay after proof replacement. A held qualification update blocked a concurrent combined command, which left no decisions |
| W | Branch and tenant isolation | Live API rejected sibling-branch and foreign-tenant inspection |
| X | Audit rollback and idempotent retry | Live API forced audit failure, found no partial decision, then retried with the same key |
| Y | Restore clinical history with constraints and RLS | Custom-format dump and restore matched clinical fingerprints, decision audit and corrective links. Forced RLS and unscoped denials were intact |
| Z | Patient to authorized result through real workstation | Chromium and Edge registered, booked, recorded payment, collected, received, processed, saved, submitted and corrected a synthetic result. Chromium used independent sign-off and Edge used the combined action. Both displayed exact synthetic eligibility |

## Verification and production boundaries

- The native test run and packaged HTTP/browser runs use explicitly disposable loopback PostgreSQL and synthetic accounts. Verification logs are under `.local/sr-d7/phase10-*`.
- `node --experimental-strip-types --test` over the frontend test files passed 52 tests. `tsc --noEmit --incremental false` and `next build --turbopack` passed. See `phase10-delivery-final-unit.log`, `phase10-final-strict-tsc.log` and `phase10-delivery-final-build.log`.
- Chromium passed the independent full workstation workflow and stale-tab recovery. Edge passed the combined full workstation workflow. On the final bundle, Chromium passed the affected Phase 8 regression from estimate through payment, replacement and specimen readiness. A focused Chromium check confirmed pinned formula display and the queue's use of recorded result time for the existing turnaround indicator. See `phase10-browser-final-chromium.log`, `phase10-browser-final-edge.log`, `phase10-browser-final-phase8.log` and `phase10-browser-final-smoke.log`.
- Native `mvn -o "-Dtest=!AuthorityUpgradeTest" verify` passed 156 tests with zero failures, errors or skips among the selected tests. The fresh PostgreSQL 18.6 database installed V1–V83 and reapplied zero migrations. Architecture, Foundation, D-7 access, clinical and commercial Masters, formula and result validation ran. See `phase10-delivery-native.log`.
- The populated V76 archive upgraded through V83 and reapplied zero migrations. Fingerprints of all 87 existing result revisions, 76 prior Flyway checksums, 22 individual grants, five restrictions and nine existing role bindings matched. None of the three protected codes had a role grant outside the explicit test fixtures. See `phase10-delivery-upgrade.log`, `phase10-delivery-preservation.log` and `phase10-v83-grants.log`.
- `node infrastructure/docker/phase10-clinical-check.mjs --seed` passed on the final packaged API. The observed queue, barcode, open, history, concurrent-key verification and authorization requests took 592, 535, 298, 204, 540 and 372 ms respectively. The V83 queue used 6,337 logical buffer hits for 18 rows compared with 52,722 for 19 rows on V82. These are local samples taken alongside other verification, without representative pilot load. See `phase10-delivery-http.log`, `phase10-plans.log` and `phase10-v83-plans.log`.
- `pg_dump -Fc` and `pg_restore --exit-on-error` preserved 89 result revisions, 14 decisions and linked audit events, four workflow versions, 12 qualifications and both corrective links. The restore retained 87 validated constraints, both decision triggers and forced RLS. The unscoped runtime returned zero decisions and queue rows. A single-connection Hikari probe verified all five tenant settings cleared on commit and rollback. See `phase10-delivery-backup-source.log`, `phase10-delivery-backup-restored.log` and `phase10-delivery-pool.log`.
- `mvn -o "-Dtest=AuthorityUpgradeTest" verify` reached the test and failed to discover a Docker provider, before the upgrade assertions. `mvn -o clean` separately failed because `maven-clean-plugin:3.5.0` was absent from the offline cache. Native Maven used a fresh isolated build directory. See `phase10-final-docker.log` and `phase10-final-clean.log`.
- Q04 operational qualification issuance, separation and authority, Q05 clinical definitions, Q06 critical and release policy, Q15b specimen validation and each laboratory’s qualified acceptance remain open. Production access cutover and operational activation are separate approvals.
- Phase 11 is **READY FOR DEVELOPMENT** and awaits the consolidated assignment. [Phase 11 readiness](PHASE_11_READINESS.md)

The HTTP fixture uses the explicitly disposable `phase10_delivery` database on PostgreSQL port `55493` and the packaged API on `19990`. Playwright uses the isolated gateway on `19998`. The fixture requires the local PostgreSQL client path and synthetic credentials supplied in the environment. The browser regression uses the existing patient, booking, billing, custody and result-entry screens.

| Command in the isolated environment | Evidence file under `.local/sr-d7` |
| --- | --- |
| `node infrastructure/docker/phase10-clinical-check.mjs --seed` | `phase10-delivery-http.log` |
| `node infrastructure/docker/phase10-clinical-check.mjs --immutable-regression` and `--access-regression` | `phase10-delivery-immutable.log`, `phase10-delivery-access.log` |
| `node infrastructure/docker/phase10-clinical-check.mjs --amendment-regression` | `phase10-final-amendment.log` |
| `node infrastructure/docker/phase10-clinical-check.mjs --safety-regression` | `phase10-final-safety.log` |
| `psql -f phase10-search.psql` using a current synthetic ticket | `phase10-delivery-search.log` |
| `playwright test phase8-booking-live.spec.ts --grep "one patient progresses"` | `phase10-browser-final-phase8.log` |
| `playwright test phase9-results-live.spec.ts --trace retain-on-failure` with `PHASE9_VERIFY_CONFLICT=true` | `phase10-browser-final-chromium.log`, `phase10-browser-final-edge.log`. Edge uses `BROWSER_CHANNEL=msedge`. The independent and combined workflows were configured through the settings API. |

## Formal senior acceptance

Senior acceptance is recorded through V83 for the approved synthetic scope. The criteria below are retained as the review checklist. The outstanding verification and production gates above still apply.

- Confirm the three workflow models, exact decision chains, fail-closed identity and qualification, D-7 restrictions, and current specimen and policy evidence.
- Inspect the A–Z results, restore evidence, final regression totals and deferred infrastructure checks.
- Repeat the isolated patient-to-authorized workflow and correction, inspect blocking behavior, and record a separate acceptance decision for the synthetic scope.
