# Phase 12 — Dashboard and administration

See [Phase 13 verification](PHASE_13_ENGINEERING.md) for the subsequent native clean build, dependency fixes and remaining release gates.

**COMPLETE through V91 for isolated synthetic engineering.** Phase 11 reporting through V89 was accepted for this scope after [review](PHASE_11_ENGINEERING.md). No production activation, physical printing or Phase 13 drill is implied.

## Daily use

Select the branch in the workspace and open **Dashboard**. The default date follows the branch clock. Change the date in place or refresh. Open Specimen tracking, Laboratory worklist or Report history directly. Those shortcuts use the destination's standard filters. Use the workspace selector to change branches. A ticket represents one selected branch, with no cross-branch rollup.

- Visits count registrations of visits, including repeat visitors. Released reports count release events, including amendments. The day runs from local midnight to the next local midnight using branch, organization, then UTC fallback.
- Pending samples are active specimens created on the selected date that still need collection or processing. Rejected and processed specimens leave the queue. Cancelled work is excluded. Pending tests cover active items booked on that date awaiting entry or correction. Submitted results awaiting authorization appear separately. Overdue counts use the existing pinned turnaround calculation and exclude authorized work. These are current states for a date cohort, not reconstructed historical snapshots.
- Each currency has its own row. Billed includes signed adjustments and cancellations. Receipts and refunds use their own posting days. Net collected deducts refunds. Outstanding includes prior balances through the selected business date. Enquiries and estimates do not contribute. Unavailable measures are omitted.
- **Audit** uses UTC day and optional exact action. No raw changes, contacts or result values. **Jobs** defaults to failed reports and lets the original requester retry an unchanged target. Enter a reason, complete MFA if prompted and confirm. A new job links to the immutable failure. Stale clinical inputs require renewed review. **Backup** shows the organization's last recorded check or unknown age. Only an offline operator can check recovery.

## Implementation and authority

V90 adds the D-7 entries, recovery check history, retry links, scoped indexes and restricted SQL projections. V91 fixes date boundaries when server and branch zones differ. No automatic grants or expanded delegation. Preserve V1–V89. Existing account recovery remains offline. See [security](SECURITY_ARCHITECTURE.md), [API](API_SPECIFICATION.md) and [recovery procedure](DEPLOYMENT_GUIDE.md).

The dashboard module owns read projections. The reporting module owns retry validation, idempotency, audit and release. The new workstation view reuses the context revision, CSRF client, TanStack Query and existing reauthentication. It refreshes pending job information without fetching patient details per row.

## Verification on disposable fixtures

- Native PostgreSQL 18.6. Fresh install and populated V89 → V90 → V91 upgrade. Maven offline test with -Dtest=!AuthorityUpgradeTest passed 166/166, including architecture and branch-filter checks. Local evidence in .local/p12-native.log, p12-migrate.log and p12-migrate91.log.
- V90 initially included records from the preceding UTC day. V91 converts each midnight explicitly. The UTC fixture had nine visits before new bookings. After one additional booking, direct SQL and Dashboard showed ten visits, 20 releases and SYN 172.90 each billed and collected. After another booking, ten received specimens remained pending, six were processed and all sixteen items had authorization. The dashboard showed ten pending specimens and zero pending tests, approvals and overdue items.
- Run node infrastructure/docker/phase12-check.mjs against the Phase 11 disposable loopback fixture on port 20558. Use the Phase 11 test secrets, PSQL_BIN and REPORT_TEST_FIXTURE=phase11-disposable. Explicitly assign the owner dashboard, jobs and backup access in the fixture. Give the limited reviewer dashboard access with invoice read and no collections authority. Every populated posting date and an empty date matched independent SQL for visits, releases and currency rows. Mixed and foreign scope, unauthorized audit, jobs, backup and retry, blank reason and unsupported state were rejected. Raw audit and backup table reads were denied to runtime. The initial blank-reason test expected 400. The API correctly returned its existing 422 validation response. See .local/p12-http.log.
- The production webpack build, strict tsc --noEmit and all 52 Node frontend tests passed. Run dashboard-live.spec.ts in apps/web against the live proxy with DASHBOARD_FIXTURE=disposable, BASE_URL, REPORT_TEST_PASSWORD and a distinct FAILED_REPORT_ID per run. Prepare a fresh signed synthetic selection with the Phase 11 pair fixture. Make its disposable output unavailable for three generation attempts and restore storage before retrying. Reserve a new TOTP step between runs.
- Chromium and Edge passed daily overview, empty date, backup status, failed job inspection, missing reason, MFA denial and recovery, linked retry, release, audit lookup and reopening history. The first repeated login reused a TOTP step. Another run exposed a race with the refreshed context. Confirmation now waits through verification and query refresh. Final logs in .local/p12-chromium-final.log and .local/p12-edge-final.log.
- Run node infrastructure/docker/phase12-retry-check.mjs with a separate FAILED_REPORT_ID. Two concurrent requests returned one successor. Changed reason returned 409. The exact retry after release returned the original identifier. Private PDF and print bytes matched. See .local/p12-retry.log.
- A fresh pg_dump and separate pg_restore plus copied private files matched all twelve tracked table fingerprints and 22 released PDF sizes and hashes at the backup point. The same verifier rejected an older file set. The successful check was recorded in the isolated source. The utility does not restore into the active site.

## Remaining gates

Docker-backed AuthorityUpgradeTest and Maven clean were outside this native run. Physical printer and scanner checks, employee timing, full security and recovery drills, cloud storage, qualified clinical and financial validation, per-lab approval, production cutover and activation remain open. Phase 13 results follow in the verification record.
