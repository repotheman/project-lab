# Phase 13 — Security and reliability verification

**Isolated engineering test pass executed on 31 December 2026. Release gate open.** No Phase 14 deployment, production access, customer records or clinical activation. V91 remains the schema head. No migration changed.

## Decision

All ten workflow groups were exercised across the synthetic runs. The native suite and local restore passed. Performance missed the provisional target and Docker-backed AuthorityUpgradeTest remains unexecuted. Full site isolation, cloud recovery, hardware, timing with employees, qualified validation and production authorization remain separate. Do not treat this record as a production security certification.

## Build and dependency review

- Maven 3.9.12, JDK 21 and native PostgreSQL 18.6. The initial offline run passed 166 tests. After adding session boundary tests and updating libraries, an isolated copy of backend source passed Maven clean verify with -Dtest=!AuthorityUpgradeTest, 168 tests, no failures, errors or skips. The previously missing clean plugin was fetched. The retained clean build SHA-256 is E723A139BE8CFDC602FC9437C5258D94F08C3C6BAEAFED5475712D108B7B7483. The live patched runs used a separate package of the same main sources.
- AuthorityUpgradeTest ran separately and stopped at Docker provider discovery before executing its database assertions. WSL reported a missing Docker socket and systemd bus. No change to user groups, Docker permissions or shared services.
- Frontend pnpm audit initially flagged [GHSA-jg5c-8mvg-5wph](https://github.com/advisories/GHSA-jg5c-8mvg-5wph). Updated the tool, CI and container pins from 12.3.4 to 12.10.0. Regenerated lockfile, frozen isolated installation and production webpack build passed. Repeat audit returned zero findings. The separate strict TypeScript check and Node unit/SSR suite passed 52/52. Live Chromium used the existing production frontend build. The isolated rebuild verified the tooling update separately.
- OSV flagged JasperReports 7.0.3 (GHSA-7c3f-cg9x-f3gr and GHSA-9wxq-mwqw-8hhg) and Bouncy Castle 1.84 (GHSA-9pwp-9qqc-pr26, GHSA-cggx-vw4r-j93f and GHSA-qp49-qgx5-5m26). Updated to 7.0.7 and 1.85. OSV returned no matching entries for 118 packaged Maven coordinates and the separately queried Spring Boot 4.0.11 jarmode tools. These point-in-time checks cover known application advisories. Base images and deployment systems still need review.

## Security and integrity evidence

- The native suite includes scoped access and cross-organization denial, branch mismatch, foreign identifiers, self-escalation, revocation, login throttling, CSRF, credential recovery, audit rollback, file-size limits, malformed images and private storage. SessionBoundaryTest covers idle and absolute deadlines and the account and source buckets' retry delay.
- Patient directory query review confirmed bound search values and fixed sorting choices. A literal surname with an apostrophe round-tripped. The discount workstation SSR test requires literal markup characters to stay escaped. No direct raw HTML insertion was found in the workstation source reviewed. These are scoped defensive checks.
- Reviewed request correlation logging and sampled seven synthetic service/test logs for fixture names, result markers, authorization headers and password material. No selected marker matched. Removed query strings from shared fixture console output. Do not publish local logs or raw snapshots.
- Existing Phase 9 historical revision evidence and Phase 11 immutability tests were reviewed. The full historical master mutation matrix was not independently repeated. A release in the live run required exact independent sign-off. Concurrent amendment replay returned one successor and preserved the original PDF. The initial history assertion failed at 25 rows. The amended runner now verifies every page for the affected order.
- Two distinct concurrent bookings and identical retries produced two distinct invoice numbers. Concurrent payment replay preserved one settlement. The load run produced 200 distinct invoice numbers for 200 bookings. Concurrent refunds posted once with separately seeded synthetic approval. Recollection yielded one successor and one conflict. Earlier Phase 8 nine-stage rollback evidence remains prior evidence.

## Workflows and recovery

Run the scripts below only on the disposable Phase 11 pair stack. Use the earlier isolated secrets outside source control, REPORT_TEST_FIXTURE=phase11-disposable, PSQL_BIN and the native database on loopback 20558. Reserve different TOTP windows between sessions. Do not run the estimate and qualification fixture writers on a shared database.

| Scenario | Evidence |
| --- | --- |
| Anonymous estimates | phase13-estimates.mjs denied a cancelled enquiry, required renewed expiry and price confirmation and allowed one conversion in a race. The initial proxy connection reset after expiry review. The complete direct HTTP rerun passed. |
| Registration to print | phase9-results-live.spec.ts with PHASE13_LOCAL_ONLY=true blocked external browser routes, then completed registration, payment, specimen handling, correction, independent review, release and identical private print bytes. The host network stayed enabled. |
| Returning and multiple tests | phase13-journey.mjs searched existing patients, booked two services, collected payment and submitted results. The baseline reached a private partial report. The patched run deliberately left one request pending, then restarted with the worker enabled. The worker released it once. phase11-worker-check.mjs separately covered the combined report on the baseline. |
| Partial collection, refund and replacement | phase13-recovery-check.mjs exercised partial and remaining payment, rejection and replacement, specimen processing and concurrent refund. |
| Critical communication | phase13-critical.mjs used isolated qualification evidence. Premature acknowledgment failed, then communication, acknowledgment, verification and independent authorization succeeded. |
| Amendment | phase11-amendment-check.mjs preserved historical bytes and exact successor linkage. |
| Multi-branch | Native scoped authorization and API tests exercised branch selection, mixed scope denial, session revision and revocation. |
| Database interruption | Stopped only the disposable PostgreSQL instance. Readiness returned 200 before shutdown, 503 during outage and 503 immediately after restart, then 200 without an application restart. Later estimate and clinical writes succeeded. |
| Recovery | pg_dump -Fc, separate pg_restore --exit-on-error and a separate private file copy. phase13-restore-check.mjs compared all 147 public table counts and digests before later test writes. verify-recovery.mjs matched 12 business tables and 31 released PDFs. This proves local fixture restoration only. |

## Q20 measurements and open work

The Windows loopback load clone used a four-processor JVM cap, ten distinct synthetic employee sessions and 100,115 patient records. phase13-load.sql adds 100,000 records to the disposable p13load clone. Supply ten test-only branch employees load-0 through load-9 with the fixture role and independent sessions. phase13-workload.mjs uses the fixture credentials, REPORT_TEST_FIXTURE=phase13-load, an API at 20562 and local proxy at 20563. Run on a fresh clone for comparable results.

The first ten samples for each operation were separated from 190 warm samples. Each of 20 rounds ran ten parallel visits with sequential steps per employee, no think time and one test per visit. Both runs completed 200 bookings apiece without a request error or timeout. Other test processes ran on this host. The second run had 200 additional visits in history. Neither is a controlled site benchmark.

| Warm p95 in ms | Retained implementation | Discarded duplicate query experiment |
| --- | ---: | ---: |
| Patient number search | 890 | 940 |
| Catalog | 789 | 678 |
| Quote | 1,392 | 1,312 |
| Booking | 3,123 | 2,827 |
| Worklist | 2,814 | 1,549 |

The proposed routine target is below 500 ms. Separate indexed name and mobile queries combined with UNION passed the match fixture but still produced 200 sequential patient scans and 20,023,000 rows read in the second run. The change was reverted. The original duplicate safeguards remain. Profile scoped execution plans, authorization calls and lock waits before changing queries or indexes. Repeat on an otherwise idle host with the same snapshot. Measure report p95 separately with an agreed page mix. The single foreground report sample was 704 ms. Automated timings do not establish employee performance.

## Evidence locations

Ignored local files include p13-final.log, p13container.log, p13-final-web.log, p13-units.log, p13-new-audit.json, p13-scan-final.log, p13-journey2.log, p13-pending.log, p13-amend2.log, p13-ui.log, p13-estimates2.log, p13-critical.log, p13-recovery-flow.log, p13-outage.log, p13-restore.log, p13-allrestore.log, p13-bench.log and p13-tuned-bench.log under .local. Test code is under infrastructure/docker, backend/src/test and apps/web/tests. No generated artifacts or credentials belong in Git.
