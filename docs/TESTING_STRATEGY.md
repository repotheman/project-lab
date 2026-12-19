# Verification plan

All scenarios are planned. Use [traceability](REQUIREMENTS_TRACEABILITY.md) for module ownership and [questions](OPEN_QUESTIONS.md) for missing oracles. No clinical result, tax rule or pilot hardware is certified here.

## Layers and fixtures

- JUnit 5 parameterized domain tests cover state edges, decimal arithmetic, policy resolution and permissions. Mockito only at boundaries such as clock and storage failures. Verify package dependencies and prohibit cross-module repository access.
- PostgreSQL Testcontainers with production major version and Flyway from clean and prior release. Separate migrator, restricted runtime and worker connections. Assert catalog grants, ENABLE/FORCE, constraints and indexes. No H2. Use independent committed transactions, synchronization barriers and timeouts to prove race outcomes. Compare final rows, audit and replay counts after retry and rollback.
- Spring API tests compare OpenAPI requests, status, content type, field allowlists, Problem Details, pagination, no-store, headers and CSRF. Generate unauthorized cases per endpoint. Include injection-shaped inert text, malformed uploads, account throttling, lost responses and permission changes. Verify sanitized logs and errors.
- Frontend component and form checks cover duplicate clicks, field focus, server validation, stale context, query invalidation and timeout recovery. Playwright against built UI and actual backend in Chrome and Edge with separate staff contexts. Check no sensitive browser persistence. Use PDFBox text and geometry assertions plus visual and physical review.
- Seed deterministic fictitious patients, two organizations and sibling branches, overlapping codes, disabled users, limited and multi-role users and a platform operator. Use fixed clocks and disposable private stores. Qualified reviewers supply signed synthetic clinical expectations. Finance supplies tax and reversal vectors. Missing approvals block corresponding acceptance. Never use production dumps or publish sensitive traces.

## PRD to test matrix

Each row specifies a scenario and expected evidence. Grouped IDs retain PRD granularity.

Scenario | PRD | Exercise and oracle
---|---|---
ORG | ORG-001–007, BRN-001–003 | Provision two labs, edit profile, branding, contacts, defaults and branches, assign then deactivate staff. Confirm isolated settings and immediate revocation.
ISO | ORG-008, BRN-007–008, §5, §8, §10 | Run every scoped route and table under A1, A2 and B1 with identical business numbers. Swap context, foreign keys, file and job targets. Reject leakage in reads, writes, joins, counts, replay, native SQL and pooled reuse. Compare authorized consolidated totals.
BR | BRN-004–006 | Override a default price and template in A2, race invoice allocation in both branches. Confirm correct fallback, distinct scoped counters and frozen historical choices.
IAM | IAM-001–008 | Authenticate multiple memberships and roles, rotate and expire cookies, logout, throttle, recover offline, race reset code consumption, revoke roles. Deny missing CSRF, self-escalation, platform clinical access and stale sessions.
PAT | PAT-001, PAT-002, PAT-003 | Register synthetic observed age and birth date alternatives. Search by number, name and normalized mobile. Review duplicate candidates, allow distinct patients sharing a phone. Race counter allocation.
AUD | PAT-004, AUD-001–006 | Change demographics, permissions, clinical and financial data, stream a report. Check minimal attributed events, no secrets, denied tampering, restricted viewer and rollback on failed critical audit.
HIST | PAT-005–006, TST-016, RES-012–013 | Change patient and approved configuration after booking. Compare old ordered version, specimen links, MANUAL revisions and released content. Reject other sources and unauthorized branch history.
REC | PAT-007–008, REC-001–004, REC-010–011 | Register then reuse across permitted branches, select doctor and multiple tests. Confirm one visit per booking, invoice and linked labels. Inject failure after each insert and retry after lost response.
ENQ | EST-001, EST-003, EST-006 | Create anonymous and optional-contact drafts, edit by version, retrieve by branch and number, cancel with reason, reject edits after issue and conversion after cancellation.
ESTPRICE | EST-002, EST-004 | Compare branch package, discount and tax with booking quote. Deny unauthorized discount. Race issue and verify one independent number, frozen terms and configured validity.
ESTPDF | EST-005 | Preview, print and retrieve privately offline. Check non-invoice branding, original terms after catalog changes, failed render retry and denied foreign PDF.
CONVERT | EST-007, EST-009 | Select existing or separately registered patient. Reuse items. Race different keys, replay identical request and inject late failures. Assert exactly one complete booking, preserved original and independent payment.
REQUOTE | EST-008 | Cross expiry at commit, change prices, revoke discount and deactivate components. Block unconfirmed or stale terms. Accept reviewed current terms once and audit changes.
ESTISO | EST-010 | Compare patient, clinical, ledger and dashboard counts before and after issue. Deny swapped IDs, history and files across branches and tenants. Verify safe audit without contacts.
PRICE | REC-005–007, TST-017, BIL-001–004 | Book package plus individual test with branch override. Assert component links and one package charge, reject stale quotes, preserve old price after publication.
DISC | REC-008–009, BIL-005–006 | Exercise approved fixed and percentage examples, allocation remainder and urgent flag. Deny unauthorized, expired and excessive discounts.
KEY | REC-012–013, §5, §8, §10 | Complete returning booking through billing and check report progress by keyboard. Time repeated runs, check focus, zoom, screen reader announcements and dirty navigation.
CAT | TST-001–004, TST-009–010 | Publish department, test code, parameters, material and turnaround. Reject inactive dependencies, invalid durations and unapproved revisions.
RANGE | TST-005–008, RES-004–006 | Use approved synthetic fixtures at and around age, sex, unit and threshold boundaries. Compare selected range, flags and saved inputs. Reject ambiguous rules.
TYPE | TST-011–014, RES-001–003, RES-008–009 | Save numeric, qualitative, descriptive, calculated and observation fields, resume draft. Reject wrong unit/type, cycle, missing dependency and unsafe formula. Missing stays absent.
CRIT | TST-015, RES-007 | Use approved critical fixture, verify flag, communication recipient, acknowledgment and timing. Exercise missing evidence under approved gates.
PAY | BIL-007–009 | Run worked ledger with all supported methods in variants. Race last balance, replay tender and key, change payload and fail split leg. Assert no duplicate or partial commit.
REF | BIL-010–011 | Race refunds beyond eligible amount. Deny unapproved cancellation, preserve original invoice and verify correction and refund reconciliation.
CLOSE | BIL-012–014 | Compare printed invoice and day close across midnight, mixed approved tax treatments, rounding ties and later refund. Match ledger sums exactly.
SCAN | SMP-001–003, SMP-004–007 | Print and scan one barcode for multiple compatible tests, collect and receive with actor/time. Deny wrong patient, order, material and branch.
REJ | SMP-008–010, SMP-011 | Reject without then with reason. Stop progress, race replacement, require one new ID and linked event history. Block old sample submission.
WORK | WRK-001–009 | Filter pending tasks by department, date, urgency and barcode, advance clock across deadline. Compare identity, overdue indicator and result navigation.
AUTH | RES-010–011, AUT-001–008 | Submit, return, revise, verify and authorize. Check qualified actor/time and queue. Race reopen against approval and release, block stale or incomplete sets.
AMD | AUT-001–008, RPT-015–016 | Amend with reason and renewed decisions. Compare original bytes, checksums and signers before and after. Fail replacement and retain original.
PDF | RPT-001–003, RPT-013–014 | Combine authorized versions, change active template, crash after storage before commit and reclaim lease. Verify single immutable artifact, denied early reads, authorized preview, download and print.
LAY | RPT-004–007, RPT-008–012 | Render all three modes with multipage data. Inspect A4 boxes, margins, logo, patient, values, units, ranges, flags, fonts, signatory and physical print. Reject invalid uploads.
DASH | DSH-001–009 | Compare all counts, overdue tasks, collections, debt and billed totals to scoped source records. Verify restricted fields absent.
RESTORE | BAK-001–008, §5, §8, §10 | Run manual and scheduled encrypted backups. Test status, retention hold, missing keys, corrupt files, unauthorized restore and full isolated recovery with balance, access and checksum checks.
PERF | §5, §8, §10 | Measure latency distribution, throughput, pool waits, job age and resource use under representative load, record environment and regressions.
LAN | §5, §8, §10 | Disconnect WAN before cold boot. Complete login, recovery, booking through printing and backup on two workstations. Restart server and verify durable recovery.

## Release gates

1. Pull requests run locked builds, TypeScript strict checks, unit, module, contract, migration, isolation and affected UI tests. Block failures and unreviewed secret, dependency or image findings. Phase 2 requires ISO before business modules.
2. Integration builds run Playwright new and returning patient → booking → partial and split payment → barcode → rejection and recollection → result → critical communication → review → explicit authorization → PDF → amendment. Repeat with denied roles, interrupted database and job recovery. Verify refund path independently.
3. Release candidate runs both storage adapters, offline local, update and [restore drill](DEPLOYMENT_GUIDE.md). Proposed load from system design: 10 concurrent users, 200 visits/day and 100k patient history. Record warm and cold p95 routine API against 500 ms, routine request-to-ready PDF against 5 s and returning booking against 60 s. Include burst and sustained tests. Targets provisional.
4. Retain build digest, fixture revision, redacted results, defect disposition, timings and clinical, finance, security and operator reviews. Block on any unauthorized tenant/branch or private file exposure, patient mismatch, unapproved release, altered history, duplicate money, unauthorized discount/refund, excess refund, lost committed write, offline dependency, critical security issue or failed restore. No weakened tests. Pilot requires witnessed acceptance and deployment approval, then track incidents and staff feedback for the proposed 30 days.

## Q20 measurement baseline

Use the workload in gate 3. Record build, host, mode, network, scenario mix, warm/cold sample sizes, error and timeout counts separately. Agree run duration and sample mix before acceptance.

- Measure p95 per patient search, catalog search, worklist and routine booking at the proxy through complete response, target below 500 ms. Separate PDF traffic.
- Measure routine report p95 below 5 seconds from accepted request through queue, rendering, storage and committed availability. A 202 alone cannot pass. Agree page count and template mix first.
- Time authenticated returning visits from first search input through confirmed routine payment. Target under 60 seconds. Record individual times, median, p95 and proportion meeting target. Separate external waits, printing and estimate consultations. Confirm operator mix and pass statistic with product.
- Count branch-local visits and releases by distinct respective IDs and posted flows by event date. Distinguish amendments. Show timestamped balances and queues separately from historical flows. Split submitted and verified counts. Overdue requires pending work and an elapsed known deadline. Exclude estimates from all operational and financial counts. Validate exact queue states with lab leads.
- For every route, record positive, denied, invalid and relevant race outcomes under its acceptance key. Include supporting reads, operator-only endpoints, stale context, download errors and recovery. Preserve redacted evidence by build. No exposure, wrong association, altered release or failed acceptance restore is tolerable.

## Phase 2 gate

Exercise alias collisions, automatic and explicit context, stale tabs, grant changes, forced RLS with same pooled connection, cross-branch reads and writes, rollback, session fixation, lock, idle/absolute expiry, CSRF, throttling, offline codes, MFA and retry collisions. Require post-revocation denial. No cache optimization before measurement.

Use the [local verification commands](../README.md). A native test run generates its own authentication key so previous synthetic failures on the same loopback address do not contaminate the next run. Production and development keys must persist across restarts. Keep the real thresholds in tests. Confirm a failed password leaves an older hash intact and a successful login upgrades it.

For ISO, first prove no access with missing context. Inside an authorized transaction substitute another legal organization and branch with the same user and confirm no protected rows are visible. Exercise two simultaneous transactions at a barrier for the same replay key, require a single audit effect and reject changed payloads and expired entries. Repeat after rollback and a context switch. Future tenant tables must extend both the ordinary policy and the restrictive ticket guard and add their own tests.
## Phase 3 verification

Exercise provisioning and idempotent retry using synthetic verification references. Reject mismatched login, wrong organization and reused proofs. Check the owner's lack of clinical rights, cross-tenant edits, self-grant, foreign role IDs, duplicate and stale commands, branch visibility, the last active branch, employee revocation and administrator audit rows. Check both branch and shared PNG uploads, scoped reads, malformed content, oversized dimensions, metadata stripping, rollback cleanup and immutable writes. Run the browser owner flow and ordinary staff flow serially because shared role changes invalidate earlier sessions. Never use the fixture against a populated installation.

## Backend architecture regressions

Run Maven verify with a full JDK 21. ArchitectureTest inspects compiled classes with jdeps for illegal dependencies and module cycles. The PostgreSQL integration suite compares JDBC and Hibernate backend process IDs, flushes a JPA insert, checks JDBC visibility and verifies rollback. Retain the RLS, cross-tenant, stale context, permission, replay and concurrency tests when changing repositories. Exercise identity and administration in Chromium and Edge against isolated synthetic fixtures.

## Phase 4

Use synthetic records only. Race organization counter issuance. Verify normalized mobile matching, masked search, name and age matches, review with an audited reason, stale versions, replay, missing permissions, hidden notes, foreign patient IDs and absent transaction scope. The browser fixture gives synthetic reception staff patient read/create/update and doctor management. Exercise doctor registration, DOB registration, lookup, correction and shared-mobile review.
