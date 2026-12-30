# Phase 9 engineering and acceptance

**PHASE 9 — COMPLETE** through V76 for the approved isolated synthetic scope. The consolidated assignment authorizes specimen eligibility, configurable manual values, D-7 permissions and a keyboard-first workspace. It refers to Decision E without a separate definition. Implementation follows the explicit scope in the assignment.

Senior acceptance covers Phase 9 A–Z for the approved synthetic scope. It records 156 native Maven tests, 52 frontend tests independently rerun by the senior reviewer, Chromium and Edge live verification, 13 malformed configuration API cases, and historical revision and restoration verification. Existing external verification and production gates remain separate.

## Employee workflow

1. Open **Laboratory worklist**. Search by patient name, patient number, exact order identifier, test prefix or specimen barcode. Narrow the queue by department, UTC booking date and priority. Each row identifies outstanding collection, receipt, processing or recollection by requirement. Check the patient, test and sample before opening the item.
2. Open the result and enter values against the displayed units and options. Enter moves to the next editable field. Descriptive observations retain line breaks. The server previews calculations and flags using the same evaluator that checks saving and submission.
3. Choose **Save draft** to persist partial work. Reopen the same item to continue. If someone saved a newer revision or the specimen changed, reload the current evidence, compare the previous draft and review the current specimen before saving again.
4. Choose **Submit for verification** after saving the complete draft. The server checks the current revision, all applicable specimen requirements and the configured values. The submitted revision and previous drafts remain available in **Show revision history**.

## Implementation

- V71 registers branch-scoped ordinary `worklist.read`, `result.read` and `result.enter` through D-7. Access to linked patient, order and specimen details also requires their existing read permissions. The endpoints require explicit synthetic enablement and a Phase 8 synthetic booking site.
- Each immutable revision identifies the exact booked item, test revision, actor, MANUAL source and time. Its evidence contains specimen requirements, active specimen IDs, entered values, configuration and reference snapshots, formula inputs and outputs, flags and observations. V72 validates persisted specimen evidence and preserves the submitted draft payload at the database boundary. V75 checks that the captured configuration equals the configuration resolved from the booked item.
- Drafts require all active specimens to be received, processing or processed. Submission requires all specimens to be processed or received with explicitly configured no further processing. Rejected, missing, superseded and cancelled evidence blocks changes. An order lock serializes result mutations with specimen transitions, and revision and replay checks reject stale writes. A replacement requires review and a fresh draft save before submission.
- Numeric values use decimal strings and exact arithmetic. Qualitative values must match configured options. The restricted formula plan recomputes calculated values from the manual inputs on the server. Masters can mark parameters optional without changing previous configuration revisions. V73 uses the patient's revision at booking for supported sex and age criteria, alongside explicit reference boundaries and configured synthetic bands. Unresolved authored reference rules block submission. Clinical communication and `result.acknowledge` remain Q06-gated.
- V73 displays elapsed turnaround for a pinned `ORDER_REGISTERED` to `RESULT_ENTERED` target with explicit supported duration. V74 resolves identifiers through existing scope indexes before evaluating specimen readiness. V75 supplies department choices for the whole authorized queue. [V71](../backend/src/main/resources/db/migration/V71__synthetic_manual_results.sql) · [V72](../backend/src/main/resources/db/migration/V72__bind_synthetic_result_specimen_evidence.sql) · [V73](../backend/src/main/resources/db/migration/V73__synthetic_worklist_turnaround.sql) · [V74](../backend/src/main/resources/db/migration/V74__narrow_synthetic_worklist_lookup.sql) · [V75](../backend/src/main/resources/db/migration/V75__synthetic_result_configuration_and_departments.sql)
- Main application files are the [controller](../backend/src/main/java/com/labbuddy/laboratory/controller/ManualResultController.java), [service](../backend/src/main/java/com/labbuddy/laboratory/service/ManualResultService.java), [validator](../backend/src/main/java/com/labbuddy/laboratory/domain/ResultValidation.java), [workstation](../apps/web/src/features/laboratory/manual-results.tsx) and [browser acceptance spec](../apps/web/tests/phase9-results-live.spec.ts).

### V76 closure changes

- [V76](../backend/src/main/resources/db/migration/V76__laboratory_worklist_requirements.sql) serves material, sample number, current custody and entry or submission blockers from the existing specimen evidence in the same paged query. The queue separates custody from draft, submission and cancellation. Keyboard navigation, urgency, turnaround, filters and return position still use the existing workstation flow.
- The workstation clears the queue, editor, history, previews and unsaved values when it observes a denied or stale authorization context. Active queue and editor queries revalidate every 15 seconds. The refresh prompt rechecks D-7. Sensitive data uses in-memory state with zero inactive query retention and no persistent form storage. Recoverable validation and revision conflicts preserve editable values.
- Pinned result definitions fail closed on malformed parameter types, options, precision, reference boundaries, inclusion and applicability. Existing formula validation handles dependencies, units, syntax, cycles and zero divisors. Preview retains applicable critical warnings and exposes actionable errors. The [configuration acceptance runner](../infrastructure/docker/phase9-malformed-check.mjs) and [browser access spec](../apps/web/tests/phase9-access-live.spec.ts) exercise these boundaries against disposable PostgreSQL.

Closure code changes are limited to the additive migration, `ManualResults.java`, `ManualResultRepository.java`, `ResultValidation.java`, `manual-results.tsx`, `phase9-results-live.spec.ts`, `phase9-access-live.spec.ts`, the existing `phase8-booking-check.mjs` runner, and `phase9-malformed-check.mjs`. Documentation updates cover the roadmap, handover, senior context, readiness, API, schema, verification strategy and this report.

## Final V76 verification

Evidence files are under `.local/sr-d7`. The disposable PostgreSQL 18.6 backend used branch fixtures and separately scoped D-7 employee and administrator sessions.

| Check | Command and evidence |
| --- | --- |
| Native backend | `mvn -o "-Dtest=!AuthorityUpgradeTest" verify` passed 156 tests with no failures, errors or skips among the selected tests. The focused `mvn -o "-Dtest=ResultValidationTest,FormulaPlanTest,ArchitectureTest" verify` run passed 33. The native suite included Foundation, D-7, clinical and commercial Masters, formula and result validation. `phase9-v76-native.log`, `phase9-v76-focused.log` |
| Migration and preservation | Flyway installed all 76 migrations on an empty native database. It upgraded the populated V75 snapshot with one migration and applied zero on repeat. All 75 prior checksums and 60 original revision fingerprints matched. `phase9-v76-native.log`, `phase9-v76-upgrade.log`, `phase9-v76-preservation.log` |
| Live authorization and transactions | `node infrastructure/docker/phase8-booking-check.mjs --phase9-results --phase9-demographic-history --phase9-audit-rollback` passed custody and result statuses, shared requirements, exact revision conflict and replay, patient correction and audit rollback. `--foreign-scope` and `--phase9-access` verified isolation and scoped employee access. `phase9-v76-acceptance.log`, `phase9-v76-foreign.log`, `phase9-v76-employee.log` |
| Malformed configurations and correction | `node infrastructure/docker/phase8-booking-check.mjs --phase9-results --phase9-malformed` passed 13 malformed API cases. Reference faults retained usable drafts, preserved any matching critical warning, and blocked submission. Other invalid drafts returned `422` without a revision. A normal Masters append corrected the definition, and a new booking saved a partial draft and submitted the completed result. The older booking remained bound to its malformed revision and still could not save. `phase9-v76-malformed-verified.log` |
| Frontend and SSR | `node --experimental-strip-types --test` over the frontend test files passed all 52. `tsc --noEmit --incremental false` and `next build --turbopack` passed. `phase9-v76-unit.log`, `phase9-v76-final-tsc.log`, `phase9-v76-web-build.log` |
| Browser and Phase 8 regression | `playwright test phase9-results-live.spec.ts phase9-access-live.spec.ts` passed 2 tests each in Chromium and Edge, including the full workstation, stale-tab recovery with `PHASE9_VERIFY_CONFLICT=true`, and independent D-7 revocation and restoration of all three permissions. The packaged API passed the existing Phase 8 estimate, split payment, PDF label, specimen replacement and readiness scenario using a temporary copy with disposable gateway and database settings. `phase9-v76-chromium-final.log`, `phase9-v76-msedge.log`, `phase9-v76-phase8.log` |
| Backup restoration | `pg_dump -Fc` and `pg_restore --exit-on-error` preserved 63 draft revisions, 24 submissions, all 87 pinned configuration links, 344 orders and 669 specimens. Restored fingerprints matched. Both integrity triggers and 20 validated result constraints were present. Forced RLS remained active, the runtime role lacked update and delete privileges, and unscoped results, worklist and department reads returned zero rows. `phase9-v76-delivery-source.log`, `phase9-v76-delivery-target.log`, `phase9-v76-delivery-rls.log` |
| Tooling gaps | The existing offline Maven `clean` check lacks `maven-clean-plugin:3.5.0`. Docker discovery previously prevented `AuthorityUpgradeTest` from reaching the upgrade assertions. They remain separate external dependencies. The native build used a fresh isolated directory. `phase9-clean.log`, `phase9-docker.log` |

The V76 HTTP sample measured 1,733 ms for the first queue page, 284 ms for patient search, 268 ms for barcode search, 73 ms to open the result, 189 ms to save and 149 ms to submit. Opening the result and focusing the first field took 165 ms in Chromium and 132 ms in Edge. These are automated timings against the populated synthetic fixture. Human task timing and production load remain unmeasured.

An initial Chromium revocation run timed out. The reruns used bounded action timeouts and handled both automatic and explicit branch selection. Early malformed fixture runs hit the reference foreign key and canonical test-code constraint. The completed run uses a valid pin to incomplete reference content and the same canonical code for the corrected revision.

## A–Z acceptance tracking

| Scenario | Verification evidence |
| --- | --- |
| A | Authorized branch worklist opened in HTTP and both seeded browsers. |
| B | Combined department, booking date and priority filters exercised through HTTP. |
| C | Patient name, patient number and exact barcode returned the item through HTTP. A shared barcode returned both eligible items for employee selection. |
| D | Correct patient, test revision, order and specimen verified in HTTP and both seeded browsers. |
| E | Draft write before receipt returned 409 over HTTP. |
| F | Incomplete draft saved over HTTP and in both seeded browsers. |
| G | Draft reopened with its value and exact revision across the HTTP and browser runs. |
| H | Numeric zero and entered decimal digits preserved over HTTP. |
| I | Qualitative and descriptive values saved and validated over HTTP and in both seeded browsers. |
| J | Multiline observations preserved in the submitted HTTP revision. |
| K | Pinned unit shown and excessive decimal precision rejected. |
| L | Focused tests verified synthetic demographic selection and explicit boundaries. The live patient update preserved the demographics recorded at booking. |
| M | Live API cases covered missing reference intervals, overlapping applicable ranges, invalid boundaries, invalid inclusion flags and malformed applicability. None returned a normal interpretation. Applicable critical warnings remained visible, while unresolved configuration blocked submission. |
| N | HTTP showed low and critical flags. The browser displayed critical text. |
| O | HTTP checked exact configured calculation outputs and immutable revision evidence. |
| P | Live API and formula tests rejected incompatible units, unknown and circular dependencies, invalid syntax, invalid precision and division by zero. Missing input in a valid calculation could be drafted and blocked submission until corrected. |
| Q | Incomplete submission returned 422 over HTTP. Both browsers focused the missing field. |
| R | HTTP and both seeded browsers submitted a valid complete draft. |
| S | HTTP rejected submitted-result edits and both seeded browsers removed the edit action. |
| T | HTTP checked all revisions and both seeded browsers reopened history. |
| U | Concurrent HTTP saves produced one success and one conflict. A stale Chromium tab preserved unsaved work after its conflict, then reopened the winning draft after confirmation. |
| V | V76 HTTP verified collection, receipt, processing, rejection, replacement and cancellation in the queue. A recollection required active specimen review and preserved the earlier draft on the original specimen. |
| W | A shared barcode returned both items. The item with a second requirement identified the outstanding sample and stayed blocked until that specimen was processed. |
| X | Default denial and the D-7 regression passed. Live branch restriction and revocation denied writes from stale and fresh contexts. Both browsers exercised independent revocation, cleared inaccessible content, checked browser storage and restored the authorized saved draft after fresh grants. |
| Y | V76 proved sibling-branch and authenticated foreign-organization denial, stale context rejection, audit rollback, populated restore and unscoped RLS. A Hikari probe reused one physical runtime connection and showed that commit and rollback cleared all five scope settings and hid scoped result revisions. `phase9-v76-pool-final.log` |
| Z | Chromium and Edge completed workstation registration, test selection, booking, invoice and payment, collection, receipt, processing, barcode lookup, result entry, draft reopening, recovery from a required-field error and submission. |

## External verification and activation gates

Order lookup uses the existing synthetic order identifier. Turnaround supports the configured booking-to-entry anchors. Q05 and Q15b require qualified validation of clinical configuration, interpretation and specimen policies. Q06 governs critical communication and acknowledgement. Clinical authorization, production authorization cutover and production activation remain separately gated. Docker Testcontainers and the offline Maven clean plugin remain external verification dependencies.

## Phase 10 readiness

| Approval | Consequential decision |
| --- | --- |
| Q04 reviewer and signatory authority | Approve reviewer and signatory qualifications, scope, substitutes and same-person rules. Confirm the D-7 classifications and scope of `result.verify` and `report.authorize`. |
| Q04 return for correction | Approve the stages at which a result may be returned, who may correct it, and when the exact corrective revision requires renewed verification or sign-off. |
| Q06 critical communications | Approve recipients, deadlines, escalation and any required acknowledgement before protected clinical communication or release gating is enabled. |

## Proposed senior acceptance

- [x] Verify the synthetic A–Z workflow, browser authorization, malformed configurations and recovery. Record the evidence above.
- [ ] Review result versioning, specimen eligibility, turnaround and safe failure against the synthetic decisions.
- [x] Track Docker and Maven clean dependencies separately from the native PostgreSQL results.
- [x] Formal senior acceptance received for isolated synthetic engineering through V76. Q05, Q06, Q15b, production cutover and activation remain separate.
