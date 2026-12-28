# Phase 8 engineering checkpoint

**Generic engineering COMPLETE** for the approved synthetic scope. Senior review formally accepted Phase 8 through V70 and accepted SR-01 as resolved. Phase 9 is **READY FOR DEVELOPMENT**, with implementation awaiting the consolidated assignment. The comprehensive workstation redesign remains deferred. [Phase 9 readiness](PHASE_9_READINESS.md)

## V70 senior correction SR-01

**Resolved and accepted.** Senior acceptance includes the V70 requirement for independent evidence bound to each new coordinated cancellation.

V70 replaces the existing booking cancellation insert trigger function. New coordinated cancellations require evidence bound to the exact order and optional item. PostgreSQL verifies the named executor, distinct verified people and the issuer’s current effective `invoice.cancel.approve` grant. The service checks the order and item inside the idempotent command before calling Finance. The existing financial validation still checks amount, invoice, version, branch, expiry and single-use posting. Execution retains fresh MFA for order and financial permissions.

V70 leaves the V53 financial evidence contract in place for Phase 7. It also preserves historical booking cancellations and their financial events. An authorized exact replay uses the stored outcome without reinserting the cancellation. An attempt with a new key still needs new bound evidence and an eligible order.

The HTTP runner uses the authenticated approval issuer for whole-order, item and race scenarios. Direct SQL creates unbound evidence only for a negative test. The browser cancellation case obtains evidence from the second employee and uses **Find my approval**.

The populated V69 upgrade applied V70 and validated all 70 migrations, with zero pending on repeat. Fingerprints matched for all 32 existing cancellations and 54 approval records across the upgrade. Twenty-seven existing cancellations referenced unbound evidence. Logs are under `.local/sr-d7/phase8-sr01-*`. [V70 migration](../backend/src/main/resources/db/migration/V70__require_bound_booking_cancellation_approval.sql)

| SR-01 coverage | Command and evidence |
| --- | --- |
| Whole-order and standalone-item cancellation | `node infrastructure/docker/phase8-booking-check.mjs --approval` and `--approval-item` passed using independent application-issued evidence. Both tested self-approval, stale MFA, wrong amount, wrong executor, expired evidence and concurrent use. Each race produced one posting and the winning key replayed it. `phase8-sr01-whole.log`, `phase8-sr01-item.log` |
| Legacy and target rejection | `node infrastructure/docker/phase8-booking-check.mjs` passed. A legacy reference returned HTTP 403 and PostgreSQL independently rejected the insert. Wrong-order and wrong-item evidence returned HTTP 403. Cancellation against payment and collection stayed atomic, and the nine booking rollback stages still passed. `phase8-sr01-core.log` |
| Issuer revocation | `node infrastructure/docker/phase8-booking-check.mjs --approval --approval-revoked` rejected previously issued evidence after the issuer’s grant was removed, with zero postings. `phase8-sr01-revoked.log` |
| Historical replay | `node infrastructure/docker/phase8-booking-check.mjs --historical-cancellation-replay` replayed a completed V69 cancellation under current MFA using its original key and digest. A new key was rejected and the posting count remained one. The test placed the archived fixture’s replay timestamp inside the existing 24-hour window and restored it afterward. `phase8-sr01-historical-replay-final.log` |
| Phase 7 A–S | `node infrastructure/docker/phase7-finance-check.mjs` passed on a separate V70 finance fixture using the original Phase 7 evidence contract. `phase8-sr01-finance-regression.log` |
| Browser and type checks | `playwright test tests/phase8-booking-live.spec.ts --grep 'one patient progresses\|order history submits' --timeout=120000` passed 2/2 in Chromium and 2/2 in Edge against the V70 API and existing production frontend. The separate cancellation case issued and consumed approval through the workstation. `tsc --noEmit --incremental false` passed. `phase8-sr01-final-chromium.log`, `phase8-sr01-final-edge.log`, `phase8-sr01-tsc.log` |
| Native Maven verification | `mvn -o "-Dtest=!AuthorityUpgradeTest" verify` passed 149 tests with zero failures, errors or skips. Fresh PostgreSQL 18.6 installed V1–V70. The local test JVM used `-Djdk.httpclient.allowRestrictedHeaders=host` for the multi-host fixture and a workspace-local `java.io.tmpdir` for JUnit cleanup. Earlier attempts lacked those settings and failed in the test harness. `phase8-sr01-native-complete.log` |

| External verification | Result |
| --- | --- |
| `mvn -o clean verify` | The clean lifecycle could not resolve `maven-clean-plugin:3.5.0` from the offline Maven cache. The native verification uses a new isolated build directory. `phase8-sr01-maven-clean.log` |
| `mvn -o -Dtest=AuthorityUpgradeTest surefire:test` | Testcontainers could not find a valid Docker environment. The populated-upgrade assertions did not run under Docker. `phase8-sr01-docker.log` |

## V68–V69 completion sprint

| Workflow | Implementation |
| --- | --- |
| Review cancellation | Requires order and invoice read access and either applicable execution authority or `invoice.cancel.approve`. |
| Approve cancellation | The protected branch grant `invoice.cancel.approve` and fresh MFA authorize issuance for another verified person. The D-7 registry supplies bounded assignment, individual restriction, revocation and inspection. The migration grants the permission to no employee or role. |
| Find and execute cancellation | The named employee verifies MFA and uses **Find my approval**. Execution requires `order.cancel` plus `invoice.cancel` or `invoice.correct`. Consumption rechecks applicable authority, including the issuer’s current grant, and retains V53 versions, amounts, scope, expiry, idempotency and atomic posting. |
| Replace an issued estimate | Reception compares saved selections and creates a linked draft using reviewed selection IDs. Billing issues the draft using the normal quotation contract. The workstation displays original, replacement and current terms and requires agreement to changed terms and applicable expiry. |
| Review a revised draft in Billing | Billing reads the selected estimate’s current revision before reviewing its quote. Issuance still checks that revision and the quote digest in PostgreSQL-backed service execution. This fixes a 409 caused by a stale cached list after revising an enquiry in Reception. |
| Convert one estimate per lineage | PostgreSQL derives the root and enforces a scoped unique index across historical and new conversions. The booking transaction locks the root before validating the replacement. Order, visit, invoice, specimens and conversion keep their existing atomic boundary. |

| Cancellation operation | Effective branch permissions | Additional checks |
| --- | --- | --- |
| Review | `order.read`, `invoice.read` and either approval authority or the relevant execution rights | Scoped order and item, invoice version and specimen eligibility |
| Issue evidence | `order.read`, `invoice.read`, `invoice.cancel.approve` | Fresh MFA, active verified issuer, a different verified person as named executor and exact reviewed terms |
| Find and execute full cancellation | `order.read`, `invoice.read`, `order.cancel`, `invoice.cancel` | Fresh MFA, current issuer grant for workstation evidence, intended executor, expiry and single-use posting |
| Find and execute standalone-item correction | `order.read`, `invoice.read`, `order.cancel`, `invoice.correct` | The same safeguards plus an eligible standalone item and its exact invoice line |

Changes from V67 include [V68](../backend/src/main/resources/db/migration/V68__separate_synthetic_cancellation_approval_authority.sql), [V69](../backend/src/main/resources/db/migration/V69__link_synthetic_estimate_successors.sql), the booking [controller](../backend/src/main/java/com/labbuddy/order/controller/SyntheticBookingController.java), [service](../backend/src/main/java/com/labbuddy/order/service/SyntheticBookingService.java), [repository](../backend/src/main/java/com/labbuddy/order/repository/SyntheticBookingRepository.java) and [models](../backend/src/main/java/com/labbuddy/order/dto/BookingModels.java), and the [estimate draft](../backend/src/main/java/com/labbuddy/reception/repository/EstimateDraftRepository.java) and [finance](../backend/src/main/java/com/labbuddy/billing/repository/FinancialRepository.java) repositories. Workstation changes cover [Reception](../apps/web/src/features/reception/reception.tsx), [estimate conversion](../apps/web/src/features/reception/synthetic-booking.tsx) and [cancellation](../apps/web/src/features/reception/synthetic-order-cancellation.tsx). Verification changes cover the [HTTP runner](../infrastructure/docker/phase8-booking-check.mjs), [foreign-key checks](../infrastructure/docker/phase8-booking-foreign-keys.sql), [specimen access fixture](../infrastructure/docker/phase8-specimen-access-fixture.sql), [integrated browser tests](../apps/web/tests/phase8-booking-live.spec.ts) and [Reception adoption](../apps/web/tests/reception-adoption-live.spec.ts). The roadmap, handover, senior context, Phase 8 and Phase 9 inventories, and the API, database, financial, security, testing and permission contracts reflect the sprint.

### V69 verification and evidence

The following commands ran on isolated synthetic stacks. Logs and fixture backups are under `.local/sr-d7`.

| Check | V69 result and evidence |
| --- | --- |
| Full native PostgreSQL Maven verification | `mvn -o "-Dtest=!AuthorityUpgradeTest" verify` from a fresh isolated source copy completed with 149 tests, zero failures, errors or skips. Flyway installed V1–V69 on empty PostgreSQL 18.6. `phase8-sprint-native-verify.log` |
| Maven clean and Testcontainers | `mvn -o clean verify` stopped during plugin resolution. The offline cache lacks `maven-clean-plugin:3.5.0`, and the dependency network fallback was unavailable. `mvn -o -Dtest=AuthorityUpgradeTest test` reached one test and failed during Docker provider discovery before the upgrade assertions. `phase8-sprint-clean-plugin.log`, `phase8-sprint-docker.log` |
| Populated upgrades | Flyway `migrate`, `validate` and repeat `migrate` succeeded for V53 and V67. All 69 checksums validated and repeat applied zero migrations. The new permission had zero employee, role and assignment-scope grants. `phase8-sprint-upgrade53.log`, `phase8-sprint-upgrade.log`, `phase8-sprint-default-deny.log` |
| Phase 8 HTTP and rollback | `node infrastructure/docker/phase8-booking-check.mjs` and `--retry-race` passed. Verified nine forced booking rollback stages, idempotency, cancellation races against payment and collection, conflicting lifecycle transitions and rejection of replay after invoice authority revocation. `--scope` and `--foreign-scope` denied sibling-branch and foreign-organization access, including barcode and label access. `phase8-sprint-core.log`, `phase8-sprint-retry.log`, `phase8-sprint-scope.log`, `phase8-sprint-foreign-scope.log` |
| Linked estimate and approval | The same runner passed `--successor`, `--successor --successor-expiry`, `--approval` and `--approval-item`. Measured reruns verified one conversion and one posting under concurrent requests using the same approval. An unexpired successor still required separate acknowledgement of its expired source. Tests covered separate employee capabilities, stale MFA, wrong amount, named executor, expired evidence, self-approval denial, replay and the surviving estimate snapshot and PDF. `phase8-sprint-successor-measured.log`, `phase8-sprint-successor-expiry-final.log`, `phase8-sprint-approval-measured.log`, `phase8-sprint-approval-item.log` |
| Authority revocation | `--approval --approval-revoked` and `--approval --approval-executor-revoked` each blocked posting after revocation with evidence still unconsumed. `--approval --approval-revocation-race` observed the authorization change waiting on the in-flight cancellation, then verified one posting and rejection of the stale executor session. `phase8-sprint-approval-revoked.log`, `phase8-sprint-approval-executor-revoked.log`, `phase8-sprint-approval-revocation-race.log` |
| Restore and database isolation | `pg_dump -Fc` and `pg_restore --exit-on-error` preserved 11 populated table fingerprints, including lineage, approvals, bookings, invoices, specimens, cancellation records and archived PDFs. `psql -v ON_ERROR_STOP=1 -f infrastructure/docker/phase8-booking-foreign-keys.sql` passed all 19 existing foreign-key probes and four new successor and approval probes, and rejected a cycle. The restored Code 39 label decoded to the exact specimen ID. A single-connection Hikari probe reused the same PostgreSQL backend after commit and rollback. Each checkout cleared all five local scope settings and denied unscoped order reads. `phase8-sprint-restore.log`, `phase8-sprint-restored-fks-final.log`, `phase8-sprint-barcode-exact.log`, `phase8-sprint-pool-context.log` |
| Historical configuration | The HTTP runner passed `--historical-requirements`, `--historical-material`, `--historical-label`, `--historical-group` and `--historical-catalog`. Prior orders retained test revision, nonempty parameter and reference pins, specimen requirements, invoice, readiness and archived label bytes. A changed eligible group invalidated a stale quote. `--historical-commercial` verified a committed package order and saved clinical profile, followed by new eligible composition revisions and changes to price and discount. Profile issuance was rejected under the existing pricing contract. `phase8-sprint-historical-*.log` |
| Phase 7 A–S | `node infrastructure/docker/phase7-finance-check.mjs` passed on a fresh disposable fixture seeded from V50 with the finance and discount scripts. Earlier attempts had exhausted orders or lacked the discount fixture. `phase8-sprint-finance-final-regression.log` |
| Frontend build | All 52 unit and SSR cases passed with `node --experimental-strip-types --test` across the frontend test files. `tsc --noEmit --incremental false` and the staged `next build --webpack` passed after the Billing revision fix. Output tracing warned about the verification directory’s dependency junction. `phase8-sprint-web-unit-final.log`, `phase8-sprint-tsc-final.log`, `phase8-sprint-web-profile.log` |
| Workstation | `playwright test tests/phase8-booking-live.spec.ts --grep 'one patient progresses\|order history submits' --timeout=120000` passed 2/2 in Chromium and 2/2 in Edge against the exact production build and restored V69 database. Covered replacement estimate issuance and booking, payments, specimen processing, cancellation eligibility and a second employee finding and consuming an approval. Suite wall time was 1.2 minutes in Chromium and 2.0 minutes in Edge. `phase8-sprint-exact-chromium.log`, `phase8-sprint-exact-edge.log` |
| Profile draft and priced revision | The updated integrated scenario passed in Chromium and Edge on the rebuilt production frontend. Billing returned 422 for a quote containing the unpriced profile. Staff reopened the estimate, selected priced services, saved revision 2 and issued it. Both saved revisions retained their exact selections. The workstation issued a linked replacement and booked it. Earlier browser runs exposed the stale Billing revision and a gateway reload continued serving the earlier build. The final runs used the verified new workspace bundle. `phase8-sprint-profile-production-chromium.log`, `phase8-sprint-profile-production-edge.log` |
| Browser regression | Reception access, three lifecycle cases and keyboard-only adoption passed 5/5 in each browser on dedicated fixtures. Specimen grant, restriction and revocation passed 1/1 in each browser with a fresh fixture subject. Separately, 10/10 passed in Chromium on the general workstation fixture, including administration, catalog, commercial Masters, foundation, patient and session. Edge passed 19/19 general workstation and mocked catalog cases. Chromium passed the same eleven mocked catalog-draft cases. The dedicated D-7 live regression passed A–E, including genuine enrollment and rejection of an alternate-account self-grant. The mixed-stack attempt omitted three general browser accounts, and the first specimen run reused an employee with existing access history. Dedicated reruns addressed both fixture errors. `phase8-sprint-regression.log`, `phase8-sprint-reception-adoption.log`, `phase8-sprint-reception-edge.log`, `phase8-sprint-adoption-edge.log`, `phase8-sprint-specimen-*.log`, `phase8-sprint-foundation-browser.log`, `phase8-sprint-foundation-edge.log`, `phase8-sprint-d7-browser.log` |

Native load probes ran with synthetic data and competing verification processes on the same machine. `--load-concurrent` completed 20 serial and 100 concurrent bookings with zero errors. At six workers, the p95 was 2,662 ms for booking, 2,944 ms for 25-row specimen queue pages, 753 ms for patient history, 177 ms for order detail and 92 ms for exact barcode lookup. The fixture ended at 389 orders, 796 specimens and 395 invoices. Twelve sequential lookups each had a 266 ms median for an issued successor and a 41 ms median for pending approval. See `phase8-sprint-load-concurrent.log`, `phase8-sprint-load-reads.log` and `phase8-sprint-*-measured.log`. These are end-to-end HTTP measurements. The employee timing goals for search, booking, estimates and collection still need a human timing exercise.

## V66–V67 independent cancellation approval

The synthetic workstation lets an employee with protected order and applicable finance authority issue V53 evidence for a different, verified employee in the selected branch. Approval uses fresh MFA, the named submitter, the reviewed invoice version and amount, and the exact order and optional item. The reference expires after five minutes. The named submitter needs their own fresh MFA and applicable grants. The runtime role cannot write approvals directly. The database checks that any resulting posting belongs to the coordinated cancellation.

[V66](../backend/src/main/resources/db/migration/V66__issue_synthetic_booking_cancellation_evidence.sql) adds provenance, scoped issuance and consumption checks. [V67](../backend/src/main/resources/db/migration/V67__allow_booking_approval_scope_recheck.sql) lets the migration-role function call the existing fresh-MFA resolver. Native HTTP verified whole-order and eligible item approval. Both paths rejected stale MFA, self-approval, a changed amount, the wrong submitter and expired evidence. Valid issuance and consumption each supported exact replay without duplicating their writes. Logs are `phase8-final-review-v67-upgrade.log`, `phase8-final-review-v67-approval-complete.log` and `phase8-final-review-v67-item-approval.log`.

Native PostgreSQL migrated fresh and populated fixtures to V67, validated all 67 migrations and repeated with zero pending. The restored V67 approval, cancellation and posting matched their row fingerprints. All 19 direct foreign-key probes and the restricted runtime-role probe passed on the restored database. See `phase8-final-review-v67-fresh.log`, `phase8-final-review-v67-v53.log`, `phase8-final-review-v67-restore.log` and `phase8-final-review-v67-restore-fk.log`.

The current production frontend passed two scenarios each in Chromium and Edge. The integrated scenario covered estimate conversion, payment, specimen replacement and processing, readiness, blocked cancellation and eligible direct-booking cancellation. The separate two-employee scenario used the workstation to issue the approval, denied a self-approval attempt, consumed the reference under the named employee’s fresh MFA, and reopened cancellation history and the zero balance. Test setup provisioned employee roles and verified identities. Staff issuance used the application. See `phase8-final-review-v67-current-build.log`, `phase8-final-review-v67-current-chromium.log` and `phase8-final-review-v67-current-edge.log`.

Phase 7 A–S all passed again against the latest Java classes and a separate V67 PostgreSQL finance fixture. See `phase8-final-review-v67-finance-regression.log`.

Maven `verify` in an empty build directory on freshly installed native PostgreSQL V67 passed all 149 tests, with zero failures, errors or skips among the selected tests. These include architecture, Foundation, D-7 and Masters. The separately attempted `AuthorityUpgradeTest` is outstanding because Testcontainers could not find Docker. The `clean` goal remains blocked by plugin resolution. See `phase8-final-review-v67-maven-verify.log`, `phase8-final-review-docker.log` and `phase8-final-review-maven-online.log`.

The V67 frontend passed all 52 unit and SSR tests, strict TypeScript and a production build. See `phase8-final-review-v67-web-unit.log`, `phase8-final-review-v67-tsc.log` and `phase8-final-review-v67-current-build.log`.

The isolated V67 booking runner passed all nine rollback injections, cancellation races, competing specimen transitions, stale review and replay denial tests. A concurrent browser run initially changed the fixture-wide counts used by rollback verification. The isolated rerun used a restored clone. See `phase8-final-review-v67-http-isolated.log`.

The affected Chromium regression run passed 17 of 19 cases. The catalog draft case that timed out during page setup passed separately, bringing the verified total to 18 of 19. Reception access could sign in on rerun and then stopped because its expected eligible catalog option was absent in the fixture. The adoption test requires its dedicated Phase 6 or Phase 7 fixture and gateway. Final acceptance for those two Reception cases remains open. See `phase8-final-review-v65-regression.log`, `phase8-final-review-v67-regression.log` and `phase8-final-review-v67-regression-rerun.log`.

The review changed the booking controller, service, repository and DTOs, the existing financial correction service, the security route allowlist, and the workstation order and booking panels. The native and browser runners cover the new approval workflow. The Phase 7 runner now compares ledger reconciliation against the same branch and business date returned by the API. Existing migration files V1–V63 retain their contents.

## V64 engineering review

- [V64](../backend/src/main/resources/db/migration/V64__bind_synthetic_booking_relationships.sql) adds validated same-order relationships for booked items and invoices, cancellation items, and conversion patients. V1–V63 were preserved.
- [Order cancellation](../apps/web/src/features/reception/synthetic-order-cancellation.tsx) provides a scoped eligibility check, financial preview, reason, independent approval reference, MFA and cancellation history. [The service](../backend/src/main/java/com/labbuddy/order/service/SyntheticBookingService.java) uses the same eligibility check for the preview and submission. The financial preview and posting share calculation code. The preview creates no approval.
- [Quotation review](../apps/web/src/features/reception/synthetic-booking.tsx) presents the original issued and proposed terms with selection, component, price and policy references. This V65 checkpoint predates V69 linked replacement conversion.
- [The direct PostgreSQL matrix](../infrastructure/docker/phase8-booking-foreign-keys.sql) verified 19 rejected relationships and the restricted runtime role without tenant context. This includes wrong-tenant patient, wrong-branch invoice coverage, same-branch wrong-order invoice and cancellation item, and same-tenant wrong-patient conversion. It also covers specimen links, replacement and event order, container, approved correction reference and archived label.
- Populated V53 and V63 upgrades reached V64. Flyway validated all 64 migrations and repeated with zero pending. A V64 restore matched 83 orders, 166 items, 89 invoices, 173 specimens, 249 links, 14 conversions, eight cancellations and 433 audit rows. It also matched fingerprints for 15 archived financial files and nine archived specimen label records.
- The V64 native HTTP runner passed exact full and standalone cancellation review, rejection of unrecognized evidence without an order change, shared specimen preservation, simultaneous full cancellation, cancellation versus payment and collection, and nine injected booking failures including deferred commit. It also verified rejection after authority revocation and rejection of a stale billing-policy quote. Evidence is in `phase8-final-review-http-final.log`.
- The historical V64 probes verified unchanged readiness evidence after appending a specimen requirement and byte-identical label reprint after appending a newer template. Evidence is in `phase8-final-review-history-requirements-final.log` and `phase8-final-review-history-label-final.log`.

The A–Z ledger below retains V63 evidence and records later checks against their migration baseline.

## Specimen queue performance

The V64 workload committed 120 bookings without errors. Serial booking (20 requests) ran at 1.51/s with median 530 ms and p95 1,413 ms. Six-worker booking (100 requests) ran at 2.81/s with median 1,881 ms and p95 3,528 ms. Six-worker order detail (60 requests) ran at 25.57/s with median 194 ms and p95 441 ms. Six-worker filtered queue paging (48 requests) had nine 15-second timeouts. The 39 completed reads had median 10,922 ms and p95 13,959 ms.

The PostgreSQL restricted-role plan for a 25-row, date-and-status filtered page visited 446 specimen rows and took 2,391 ms. The same plan without RLS ran in 4.13 ms. The latest-event lookup already used its backward primary-key index. Repeated live permission resolution, including nested buffer hits per row, dominated the scoped plan. With V65 in a rollback-only comparison, the equivalent scoped query ran in 59 ms. The change uses the same row-scope comparisons and permission functions without adding indexes. Logs are `phase8-final-review-load-final.log`, `phase8-final-review-role-plans.log` and `phase8-final-review-v65-plan.log`.

After applying V65, the fixture held 218 orders, 446 specimens and 224 invoices. Six-worker reads had zero failures. Filtered queue paging (48 reads) ran at 5.23/s with median 943 ms and p95 2,253 ms. Visit history (36 reads) ran at 11.78/s with median 364 ms and p95 1,211 ms. Barcode lookup (36 reads) ran at 10.74/s with median 421 ms and p95 1,530 ms. Order details (60 reads) ran at 18.42/s with median 306 ms and p95 620 ms. These are local synthetic readings from one fixture, with other development processes active. See `phase8-final-review-v65-load.log`.

| V65 verification | Result and evidence |
| --- | --- |
| Fresh and populated PostgreSQL | Fresh V1–V65 and populated V53 and V63 paths reached V65. The populated paths first reached V64, then applied V65. Each validated all 65 migrations and repeated with no pending changes. See `phase8-final-review-v65-fresh.log`, `phase8-final-review-v65-v53.log` and `phase8-final-review-v65-upgrade.log`. |
| Live booking, cancellation and isolation | The V65 native HTTP run passed conversion competition, correct approval denial, coordinated full and partial cancellation, collection/payment races, nine rollback stages, pricing-policy change and replay denial after revocation. Duplicate receipt and competing rejection versus processing each recorded a single transition. Four simultaneous exact retries produced one booking and two conflicting valid requests using one key produced one winner. Sibling and foreign scope checks passed, including barcode lookup denial. See `phase8-final-review-v65-http.log`, `phase8-final-review-v65-lifecycle-race.log`, `phase8-final-review-v65-retry-race.log`, `phase8-final-review-v65-scope-final.log` and `phase8-final-review-v65-foreign-final.log`. |
| PostgreSQL direct constraints and RLS | The 19 constraints and restricted-runtime-role probe passed at V65. See `phase8-final-review-v65-fk.log`. |
| V65 backup and restore | The restored dataset matched booking, finance, specimen, label, conversion, cancellation and audit row fingerprints, including original archived file and label bytes. The 19 foreign-key probes and restricted-runtime check also passed on the restored database. See `phase8-final-review-v65-restore.log` and `phase8-final-review-v65-restore-fk.log`. |
| Native backend regression | The direct JUnit run on freshly compiled application classes and a clean isolated PostgreSQL database passed 149 of 149 tests, including architecture tests and bounded employee access. Its migration evidence spans V64 and V65 because V65 was added while the suite was running. See `phase8-final-review-native-fresh-suite.log`. |
| Phase 7 A–S regression | All A–S scenarios passed against the V65 package on a fresh Phase 7 fixture migrated from V50. The reconciliation oracle compares the same branch and business date as the API. See `phase8-final-review-v65-finance-regression-fresh.log`. |
| Frontend unit and static checks | 52 of 52 unit and SSR tests and final strict TypeScript passed. See `phase8-final-review-web-unit.log` and `phase8-final-review-v65-tsc.log`. |
| Full Maven lifecycle and Docker | Maven `clean verify` stopped before verification because the `maven-clean-plugin:3.5.0` POM was missing from the offline cache and the network fallback was denied. Maven packaging with tests skipped succeeded through V65. A separate rerun of `AuthorityUpgradeTest` stopped during Docker provider discovery before upgrade assertions. See `phase8-final-review-maven-online.log`, `phase8-final-review-v65-package.log` and `phase8-final-review-docker.log`. |

| Historical surface | Evidence and remaining verification |
| --- | --- |
| Test and parameter revisions, reference applicability and order turnaround | V69 verified booked items, invoice views and nonempty parameter and reference pins after appending a new test, unit, reference and test-specific turnaround draft. Applying organization or branch turnaround settings to compute an operational deadline remains subject to Q15b. No deadline was inferred from draft metadata. |
| Package and clinical profile composition | V69 changed the eligible package and profile members, preserved the committed package invoice and order, and reopened the original saved profile. The product owner approved the draft-only clinical profile path. Staff explicitly choose eligible priced tests or packages before issuance. |
| Specimen, container, handling and grouping | A newer requirement left committed links unchanged. V65 appended newer specimen, handling and container drafts and rechecked specimen, order, invoice, readiness and the exact committed requirement rows, including quantities, units and grouping references. V67 added a separate eligible group, rejected the stale quote, and booked three specimens under the new quote while the prior booking retained two. See `phase8-final-review-v65-historical-material.log` and `phase8-final-review-v67-historical-group.log`. |
| Prices, discounts and billing policy | V69 retained a discounted booking invoice after advancing the price revision and withdrawing the selected discount through a new revision. Stale booking confirmation after a policy change returned 409. The A–S regression matched the earlier issued document and PDF after a price change. |
| Label templates and document bytes | V69 added a later synthetic label template revision, reprinted identical archived bytes through the API and decoded the restored barcode to the original specimen ID. Physical device validation remains a separate gate. |

| Decision | Current implementation |
| --- | --- |
| D1 | V54 scopes durable synthetic visits and orders to explicitly provisioned branches. Booking recomputes the Phase 7 quote. A transaction-bound trigger creates the matching financial order identity. V55 records one conversion per issued estimate under the existing estimate lock and records separate changed-terms and expiry agreements. |
| D2 | V54 pins test, specimen and container revisions, records quantity and unit, and seals invoice coverage and specimen relationships at commit. V63 checks that shared specimens reference one explicit grouping configuration with matching quantity and unit. Entries without a grouping reference form separate specimens. |
| D3 | V54 allocates a UUID and a separate human-readable sample identifier using an explicitly seeded branch prefix. V59 archives the versioned Code 39 PDF and records issuance and fresh-MFA reprints. Native HTTP verified same bytes and ineligible scans. |
| D4 | V56 adds immutable specimen state events. V58 provisions scoped reason codes and links one replacement to a rejected parent. Native HTTP verified both collection and receipt, rejection, replacement races, processing and terminal readiness. |
| D5 | V54 classifies the approved branch permissions without granting roles or assignment authority. V56 scopes specimen, order and visit visibility. Order and patient history and the specimen queues are connected to the workstation. |
| D6 | V57 blocks standalone financial cancellation. V60 enables coordinated cancellation for a full unpaid original invoice or an unpaid standalone line with scoped V53 evidence. Native HTTP verified a partial cancellation preserved the shared specimen and blocked cancellation after specimen work. |

The Phase 6 preview uses its existing rollback guard. Phase 8 routes require explicit booking, billing and Reception server settings, a synthetic site record and live scope. Financial writes share the booking transaction. Payments retain their separate Phase 7 transaction. The engineer must exercise failure cases and stale authority before marking a route ready for senior acceptance.

## V63 historical checkpoint

- The populated V53→V63 upgrade applied ten migrations, repeated with zero pending migrations and retained six estimates, six invoices, 22 invoice events and the original financial PDF digest.
- The V63 backup and restore matched 83 sealed orders, 249 specimen links, 255 lifecycle events, billed total 3106.59 and the archived label digest. An unscoped runtime session sees zero orders or labels. A separate archived label HTTP reprint and rasterized Code 39 check matched the original evidence.
- V63 left additional A–Z variants and Docker provider verification open. The sprint table above records later evidence.

## Acceptance evidence

| ID | Current evidence |
| --- | --- |
| A | Native HTTP committed a registered patient’s visit, two items, invoice and planned specimen associations. |
| B | Native HTTP booked a second visit under the same patient. |
| C | Native HTTP issued and converted an estimate, and the booking link preserved its source. |
| D | A newer pricing policy and a changed eligible specimen grouping each made the prior digest return 409. A fresh quote and confirmation succeeded. |
| E | Native HTTP rejected draft, cancelled, converted, withdrawn and unagreed estimates. An expired original required acknowledgement even when its successor was still valid. |
| F | Native HTTP raced an original and two issued successors. One returned 201 and the others returned 409. One visit committed and the original PDF remained unchanged. |
| G | Native HTTP injected failures at nine stages, covering visit, order, invoice lines, items, specimen, specimen event, audit, replay sealing and deferred commit. All attempts left the tracked data counts unchanged. |
| H | Native HTTP verified one invoice and relational coverage. Chromium and Edge collected a partial payment and the remainder through Billing and opened daily collections. |
| I | Native HTTP verified three requirements produced two specimens, with explicit sharing and separation across two tests. |
| J | The wrong-patient scan was rejected. V64 separately verified wrong-tenant patients on visits, patient/visit mismatches and wrong-patient estimate conversions directly in PostgreSQL. |
| K | Native HTTP verified distinct committed specimen identifiers and a distinct linked replacement. |
| L | Native HTTP generated a private PDF, resolved the barcode, denied a reprint without fresh MFA and delivered identical bytes for an authorized reprint. Rasterizing the restored PDF decoded the original specimen UUID. |
| M | Native HTTP recorded collection, rejected a wrong patient and denied a repeated stale scan. |
| N | Native HTTP rejected receipt before collection, then recorded receipt and preserved history. |
| O | Native HTTP progressed receipt through processing and completion. Competing collection and processing requests each produced one accepted event and one version conflict. |
| P | Native HTTP rejected a received specimen using a configured reason and denied lookup as an active label. |
| Q | Concurrent requests created one replacement, with a new identifier. |
| R | Parent and replacement remained independently identifiable. The completed replacement fulfilled readiness evidence. |
| S | Native HTTP verified order detail, patient visits, urgency and specimen queues. The workstation supports exact identifiers and UTC planning date filters within the active branch. |
| T | Native HTTP verified one winner with concurrent consumers of the same approval and exact replay. It also verified partial cancellation, eligibility, issuer and executor revocation, and serialization against payment, collection and in-flight authority change. |
| U | Chromium used the D-7 interface to grant, restrict and revoke `sample.read`. Revocation of effective access invalidated the employee’s open specimen tab. Native HTTP denied a repeat label without fresh MFA. |
| V | Native HTTP denied sibling-branch order, specimen and label access and rejected an earlier context revision. A separate foreign organization could not read the order, visits, invoice, specimen or label or review its estimate conversion. V64 adds direct composite-key probes and proves empty reads with no context under the runtime role. |
| W | Native HTTP verified exact booking replay, changed-payload rejection, competing conversion and recollection, and replay denial after invoice authority was withdrawn. |
| X | Native HTTP verified readiness after processing the replacement and the other required specimen. |
| Y | V69 preserved captured orders, invoice terms, saved profile and package selections, pinned readiness, exact requirements and archived bytes after the changes listed in the historical matrix. The product owner approved preserving the clinical profile in draft history and issuing only after the employee explicitly chooses eligible priced selections. |
| Z | Passed on Chromium and Edge against the exact V69 stack. The workstation registered and found a patient, replaced and converted an issued estimate, collected payments, reopened records, generated a private label, rejected and replaced a specimen, processed specimens, checked readiness and exercised eligible and ineligible cancellation. |

## V63 verification log

- The first populated restore exposed transaction-ID checks that rejected historical values. V62 moved those checks to insert-time triggers and closes new rows at deferred commit. Repeat migration applied zero changes and a populated V62 backup restored successfully.
- Final native PostgreSQL 18.6 Maven verification through V63 passed 149 tests with zero failures, errors or skips. The separate Testcontainers run reported `Could not find a valid Docker environment` before executing `AuthorityUpgradeTest` assertions.
- The Phase 7 A–S finance runner passed against a separately seeded database migrated through V63 and the final package. It covered issuance, payment and refund concurrency, audit rollback, disabled replay after revocation and original PDF preservation.
- Authenticated staff received HTTP 404 for booking and specimen routes when the separate booking setting was disabled.
- The 50-booking load probe measured 45.5 seconds for sequential two-test booking and scoped reads, 3.1 seconds for four 25-row specimen pages, and 142 ms for exact barcode lookup. On 173 specimens, the isolated SQL queue plan ran in 1.218 ms and used a backward lifecycle index scan. The isolated identity lookup ran in 0.343 ms. Larger and concurrent load measurements remain open.
- Frontend unit and SSR passed 52 tests. Strict TypeScript and the Next.js production build passed. The local dependency junction triggered webpack output tracing warnings.
- The final V63 workstation flow passed in Chromium and Edge in approximately 72 and 42 seconds. The final browser regression passed all 18 cases with a 90-second per-test timeout. The earlier concurrent run had a login navigation timeout in one mocked catalog-draft case. The case passed in isolation and during the full rerun. The suite includes three real Reception cases, mixed live and mocked Foundation checks, and 11 mocked catalog-draft cases.

## Evidence and manual verification

Disposable logs are under `.local/sr-d7`.

| Verification | Evidence |
| --- | --- |
| V63 final clean Maven and Docker provider check | `phase8-release-maven-final.log`, `phase8-v63-docker.log` |
| V62 native HTTP and isolation | `phase8-http-final.log`, `phase8-scope-final.log`, `phase8-disabled-final.log` |
| V62 upgrade, repeat migration and restored barcode | `phase8-migrate-final.log`, `phase8-v57-migrate.log`, `phase8-v61-migrate.log`, `phase8-v62-migrate.log`, `phase8-v62-repeat.log`, `phase8-restore-sql-and-barcode.log` |
| Chromium, Edge, final TypeScript, frontend units and build | `phase8-v63-chromium.log`, `phase8-v63-edge.log`, `phase8-v63-tsc.log`, `phase8-v63-web-unit.log`, `phase8-v63-web-build.log` |
| Full affected browser regression | `phase8-release-regression.log` |
| D-7, estimate eligibility and restored authorized label | `phase8-d7.log`, `phase8-estimate-edges.log`, `phase8-restore-authorized-log.log` |
| Populated V53→V63 and historical specimen requirement | `phase8-v63-upgrade-from-v53.log`, `phase8-v63-history.log` |
| V63 date filters, cancellation race, cross-tenant denials, recovery and query plans | `phase8-v63-final-native.log`, `phase8-foreign-scope.log`, `phase8-v63-backup/restore.log`, `phase8-v63-query-plans.log` |
| Phase 7 A–S regression on the Phase 8 package | `phase8-finance-regression.log` |
| Build, frontend units and queue timings | `phase8-web-final-build.log`, `phase8-web-unit.log`, `phase8-tsc-final-ui.log`, `phase8-load.log` |

### Implementation references for A–Z

| Scenarios | Implementation | Verification |
| --- | --- | --- |
| A–H, W | [Booking service](../backend/src/main/java/com/labbuddy/order/service/SyntheticBookingService.java), [booking repository](../backend/src/main/java/com/labbuddy/order/repository/SyntheticBookingRepository.java) and [financial service](../backend/src/main/java/com/labbuddy/billing/service/FinancialService.java) | V69 native HTTP committed one conversion across an original and two issued successors racing, and preserved the original snapshot and PDF bytes. |
| I–R, X | [Specimen service](../backend/src/main/java/com/labbuddy/specimen/service/SyntheticSpecimenService.java), [specimen repository](../backend/src/main/java/com/labbuddy/specimen/repository/SyntheticSpecimenRepository.java) and [historical readiness](../backend/src/main/resources/db/migration/V63__seal_historical_specimen_requirements.sql) | Native HTTP covers events, specimen identity, label, readiness and replacement. Hardware acceptance remains separate. |
| S–V | [Order history](../apps/web/src/features/reception/synthetic-orders.tsx), [coordinated cancellation](../apps/web/src/features/reception/synthetic-order-cancellation.tsx) and [authorization rules](SECURITY_ARCHITECTURE.md) | Direct PostgreSQL, native HTTP and the browser flow. V67 native HTTP exercised independent staff approval issuance and consumption. |
| Y | [Native historical probes](../infrastructure/docker/phase8-booking-check.mjs), [immutable financial line evidence](../backend/src/main/resources/db/migration/V52__synthetic_financial_line_evidence.sql) and [historical requirements](../backend/src/main/resources/db/migration/V63__seal_historical_specimen_requirements.sql) | V64 or V65 values and limitations are under the historical integrity table. |
| Z | [Live browser spec](../apps/web/tests/phase8-booking-live.spec.ts) and [workstation guide](PHASE_8_WORKSTATION.md) | V69 Chromium and Edge results and the restored fixture are recorded above. |

Routine workstation and disposable environment steps are in the [workstation guide](PHASE_8_WORKSTATION.md). The [Phase 9 inventory](PHASE_9_READINESS.md) records future engineering and clinical qualification.

## Senior acceptance checklist

- [x] Implement linked replacement drafts and issuance, explicit review and agreement, separate expiry confirmation and a single atomic conversion across the estimate family.
- [x] Verify approval and execution with separate authority on V69, including unconsumed evidence after issuer revocation. Verify original-versus-successor and competing successor conversion through native HTTP.
- [x] Verify the V67 two-employee approval and cancellation path in Chromium and Edge.
- [x] Verify historical stability for supported booked configurations, commercial changes, specimen grouping and old label output. Verify saved clinical-profile revisions independently.
- [x] Verify transaction and isolation variants, including in-flight authorization revocation, competing lifecycle transitions and connection-pool context cleanup.
- [x] Confirm profile behavior with the product owner. Verify backend rejection for the unpriced draft and explicit replacement, historical preservation, issuance and booking on both browsers.
- [x] Complete Reception adoption and access and the specimen authorization case on dedicated fixtures in Chromium and Edge.
- [x] Record formal senior acceptance of Phase 8 through V70 and close SR-01.

## Outstanding verification and activation gates

- [ ] Run the exact Maven `clean` lifecycle and Docker-backed `AuthorityUpgradeTest` when their prerequisites are available.
- [ ] Measure human workstation task times and verify physical printer and scanner compatibility under Q14.
- [ ] Complete qualified clinical and financial validation under Q05, Q15b, Q08 and Q09, resolve Q10 and Q22 document decisions, and obtain per-lab configuration approval.
- [ ] Obtain production authorization cutover approval and separate production activation approval.

## Product and qualified decisions

V69 links replacement estimates and validates both issued terms at conversion. The product owner approved clinical profiles for draft review and explicit selection of priced tests or packages before issuance. Earlier revisions retain their original profile references. Repeated partial cancellation, package allocation, paid-order settlement and related corrections require approved policies.

Qualified clinical validation covers applicable specimen configurations and workflow, and qualified financial validation covers pricing, discounts, rounding, tax, correction semantics and each lab’s configuration. Physical printer and scanner acceptance, production authorization cutover and production activation remain separate gates. [Phase 9 readiness inventory](PHASE_9_READINESS.md)
