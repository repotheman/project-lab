# Cloud and Local operations

The Phase 6 Reception API defaults to disabled. Use labbuddy.reception.synthetic-enabled only with a disposable synthetic environment and its isolated catalog fixture. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

See [development commands](../README.md), [Compose](../compose.yaml) and [environment template](../.env.example) for the Phase 1 stack. The remaining sections describe the proposed production topology. Production access, public deployment and destructive changes require explicit authorization.

Phase 1 uses loopback HTTP, Java 21, Maven 3.9.12, Node 24, pnpm 12.3.4 and PostgreSQL 18. Only Nginx publishes a host port. Container startup runs the migration job before the restricted API. Development uses independent environment credentials, never production secrets. Production file-based secrets, TLS, worker and report storage configuration below are future requirements. For WSL check free space on both the project drive and the drive backing the Linux virtual disk before downloading tools or images.

## Installation sequence

1. Development uses Java 21, Maven wrapper, pinned Node/pnpm and lockfile, Docker Compose, PostgreSQL and synthetic fixtures. After scaffolding, build backend and web from a clean checkout, start private database and storage, run Flyway once, start API and web behind Nginx and run [smoke scenarios](TESTING_STRATEGY.md). Separate development, staging and production networks, data, keys and accounts.
2. Verify release signatures/digests, dependencies, backup destination, clock, DNS, free disk, persistent volumes and recovery key access. Linux proposed for Local. Benchmark CPU and memory during simultaneous rendering, searches and backups, disk IOPS and capacity growth for database, WAL, PDFs, staging and restore, LAN latency, printer throughput, power protection and recovery time. No minimum sizing claim.
3. Compose services: nginx alone publishes HTTPS, web serves Next.js internally, backend serves Spring Boot and bounded workers, postgres uses persistent private volume or approved private managed Cloud database. One-shot migration uses separate credentials. Keep file volumes outside static roots. Configure automatic engine startup and service restart on host boot, exclude migration from automatic restart. Order readiness by healthy database → successful migration → backend/web → proxy. Test unattended reboot including encrypted volume unlock procedure.
4. Initialize restricted roles and [RLS](MULTI_TENANCY.md). Restrict PostgreSQL client networks and authentication, require verified TLS across hosts. Keep durable commit and WAL protections enabled. Budget pool sizes across instances plus worker and recovery headroom. Use UTC instants, configured branch business zones and ORM validation only. Check restore-compatible database tools.
5. Nginx accepts configured hostname, routes /api/v1/ unchanged to backend and remaining UI to web. Reject unknown hosts, overwrite forwarded headers, trust only configured proxy, cap upload and request time, disable authenticated caching, suppress sensitive URL/query logging and apply [security headers](SECURITY_ARCHITECTURE.md). Private health endpoints only. Redirect HTTP only where approved. Never publish database, storage or management ports.

### Proposed environment contract

Inputs | Operator checks
---|---
DEPLOYMENT_MODE, PUBLIC_ORIGIN, TRUSTED_PROXIES | CLOUD or LOCAL, exact HTTPS origin, approved proxy addresses
DB_URL, DB_USER, DB_PASSWORD_FILE, SESSION_DB_PASSWORD_FILE | Private runtime and separate identity credentials, scoped grants
MIGRATION_DB_USER, MIGRATION_DB_PASSWORD_FILE | One-shot process only
STORAGE_MODE, REPORT_ROOT | FILESYSTEM with private persistent path locally
S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_CREDENTIALS_FILE | Cloud private encrypted bucket, least privilege, conditional create and version retrieval
TLS_CERT_FILE, TLS_KEY_FILE | Nginx-only mounts with monitored expiry
SESSION_IDLE, SESSION_ABSOLUTE, LOGIN_LIMIT, UPLOAD_LIMIT | Validated security settings, reject missing or invalid values
JOB_LEASE, JOB_MAX_ATTEMPTS, RENDER_TIMEOUT | Bounded and tested together with renewal
BACKUP_DESTINATION, BACKUP_KEY_REF, BACKUP_SCHEDULE | Operator-only encrypted destination, recovery key reference and approved schedule

Use placeholders in example environments. Reject wrong adapter or missing secrets at startup. Keep secret files outside Git and images.

## Site differences

**Cloud.** Configure DNS and trusted public certificate, renewal alert, host firewall, private network routing and private object policies. Test anonymous denial and cross-organization reads. Validate managed snapshot and point-in-time recovery against immutable file manifest. Cloud restore may affect all tenants, require explicit blast-radius review.

**Local.** One authoritative LAN server with reserved address and stable local DNS. Issue hostname-matching certificate from approved local CA, verify fingerprint independently, distribute public root to managed workstation trust stores, protect signing key separately. Test renewal and offline validation without bypassing warnings. Permit HTTPS only from authorized LAN or approved VPN. No public forwarding. Restrict private data directory to service and authorized recovery accounts. Bundle fonts, assets, images, authentication and recovery materials offline.

On each workstation verify Chrome/Edge trust and clock, login, branch, scanner input and logout. Install approved printer drivers locally. Select A4 tray and actual size, test all letterheads, configure approved label stock and calibrate offsets. Scan printed labels back against synthetic orders. Disconnect WAN and reboot before repeating. LAN server loss stops work. Follow approved downtime and reconciliation procedure, never create unsynchronized workstation databases.

## Backup and disaster recovery

1. Authorized operator initiates scheduled or manual run, records start, release digest, schema version, scope and run ID. Prefer maintenance window with all writes, worker claims, session cleanup and file garbage collection paused. Drain in-flight writes, confirm no bypass writers. Use this conservative approach for either mode until coordinated online snapshots are proven.
2. Take consistent PostgreSQL backup using compatible dump or validated snapshot, capture role definitions securely, configuration, template assets, report files and exact object versions. Record manifest with file sizes, checksums, referenced IDs and database recovery point. Include approved renderer assets. Never copy a live data directory as a logical backup.
3. Verify complete manifest against database references and encrypted recoverable copy before declaring success. Resume writers deliberately after consistent capture, flag failures and preserve last known good set. Store encrypted copies in separate failure domain with protected integrity manifest, independently recoverable keys and restricted custody. Apply approved retention and holds only. Publish sanitized status and alert on stale or failed runs.
4. For recovery obtain incident approval, fence old writers, preserve current state for investigation and select last verified common recovery point. Restore into isolated clean network with matching versions and workers disabled. Verify keys, integrity, roles, database, files, ownership and policies. Invalidate restored sessions and reset tokens. Reconcile leases, pending artifacts and replay records before enabling workers.
5. Compare tenant counts, latest postings, counter uniqueness, financial balances and report hashes, open sample PDFs under authorized review and test cross-tenant denial. Identify post-backup transactions for controlled reconciliation. Record loss window and elapsed recovery, obtain operator and lab acceptance. Switch traffic once, monitor and keep old system fenced. Rehearse periodically and before risky upgrades. Proposed RPO 24 h and RTO 4 h require validation. Never promise zero recovery loss.

## Updates and troubleshooting

Stage pinned artifacts including signed offline bundle locally. Rehearse upgrade on restored copy. Verify pre-upgrade backup, pause writes, run dedicated Flyway once and validate checksums. On failure stop rollout and inspect migration state. Deploy compatible images, smoke test access, booking, rendering and backup monitoring before reopening. Revert images only with schema compatibility evidence. Otherwise prefer reviewed forward fix or approved coordinated restore with explicit treatment of later writes. No automatic destructive rollback.

Signal | Investigation and safe action
---|---
Proxy unavailable | Check DNS, certificate chain, clock, routes and service readiness without disabling TLS
Liveness healthy but writes fail | Inspect readiness, pool saturation, disk and schema version, reconcile command key before retry
Pending render backlog | Check lease age, worker failures, storage permissions, checksum and free space, retry only through authorized command
Offline login fails | Verify local DNS, trust, session database, bundled assets and account state
Backup overdue | Inspect destination, key availability and last verified manifest, alert owner and rerun safely
Print clipped | Check PDF mode, stock, scaling and offsets using synthetic fixture

Liveness reports process health. Readiness checks schema, database and necessary storage access with bounded probes. Monitor redacted correlation logs, latency, errors, pool waits, capacity, certificate expiry, job failures and backup age. Route alerts to named on-call owner.

## Go-live checklist

- [ ] Approved host benchmark, support owner, incident and downtime runbook.
- [ ] Reproducible images, secrets, TLS, least privilege, RLS and revocation verified.
- [ ] Recovery rehearsal, separate keys, monitoring and rollback decision documented.
- [ ] Clinical, financial, legal and security sign-off plus authorized site access.
- [ ] Workstation, print, update, offline Local and [release gates](TESTING_STRATEGY.md) evidenced.

## Estimate readiness

Configure approved branch validity, separate number series and offline branding assets before issue. Include estimate snapshots, conversion links, counters and referenced layout assets in encrypted recovery sets. Verify an issued document reprints offline after restore, a converted document cannot be booked again and unconverted amounts are absent from collections. Keep public ingress closed to operator-only provisioning and recovery routes.

## Phase 2 development upgrade and operator workflow

See [README](../README.md) for the additive role bootstrap on a Phase 1 volume. Use a separate identity password, a separate 32-byte random AUTH_KEY encoded as 64 hexadecimal characters and the existing migration and runtime credentials. Keep the key out of images, backups of unencrypted data, browser state and ordinary logs. Preserve it separately for recovery. Changing this key without re-enrolling or re-encrypting factors will invalidate them and pending recovery codes. COOKIE_SECURE defaults true. Only the loopback development proxy overrides it. Use a trusted reverse proxy that overwrites forwarding headers. Register laboratory aliases against lowercase server hostnames without ports. Only loopback hosts are accepted in development.

The operator must have independently authorized migration-environment access, verify the global user through the laboratory's approved independent process and record the operator and evidence UUIDs. Run java -jar backend/target/labbuddy.jar recover in a private interactive terminal with DB_URL, MIGRATION_DB_PASSWORD and AUTH_KEY only. Do not use a recorded shell, web endpoint or shared terminal. The operator UUID and verification record refer to external identity evidence. Custody of the administrative database credentials controls access. Never grant these to branch managers as a consequence of their role.

- RESET issues a one-time code for 15 minutes. BACKUP replaces it with a single-use offline code for 30 days for recovery preparation. Deliver privately, separately from account identifiers. Only the latest code is valid. Reset via /login, then sign in again. Reset invalidates all prior tickets without clearing MFA.
- ENROLL replaces the user's TOTP secret and invalidates sessions and outstanding codes. Independently verify authorization for every enrollment including lost authenticators. Deliver the displayed Base32 seed privately once, configure six digits, SHA-1, 30 seconds and check synchronized clocks. Confirm login and protect the device and any sealed backup. No privileged account may proceed without enrollment.
- Confirm the issuance event against the verification record. Never copy codes into audit tickets. If both owner and operator access are lost, use separately authorized infrastructure recovery. There is no password bypass.

Policy environment variables AUTH_LOCK_SECONDS, AUTH_IDLE_SECONDS, AUTH_ABSOLUTE_SECONDS, AUTH_FAILURES, AUTH_MAX_SESSIONS and AUTH_FRESH_SECONDS map to 300, 1800, 43200, 5, 0 (unlimited) and 300 respectively. Validate workstation suitability before pilot.

## Provisioning a laboratory and enrolling employees

Run from an isolated interactive console under an authorized operator. The provision command is separate from the web application. Never give migration credentials to ordinary staff. Require independent verification before creating or linking a global identity. Record the operator UUID and verification evidence UUID in the approved external register. Keep one request UUID per intent for retry. Example Bash on a private development machine with the local Compose database running, after the backend image has been rebuilt

~~~sh
read -rsp 'Authentication key (same 64 hex digits as the application) ' AUTH_KEY
echo
export AUTH_KEY
docker compose run --rm --no-deps -e AUTH_KEY migrate provision
unset AUTH_KEY
~~~

For a native operator console supply DB_URL, MIGRATION_DB_PASSWORD and AUTH_KEY to java -jar backend/target/labbuddy.jar provision. Never pass credentials in command arguments. In development the trusted hostname is 127.0.0.1 or localhost, without protocol or port. Use the same host when visiting /login.

1. Choose PROVISION. Enter request, operator and evidence UUIDs, hostname and lowercase login. Enter NEW for a new owner or the independently verified global UUID for an existing owner with MFA enrolled. Enter lab, first branch, uppercase branch code and owner name. A new account needs a private 15–128 character passphrase. Have the user enter it privately.
2. Record the returned laboratory and user IDs. Deliver the one-time displayed Base32 seed privately to the owner. Use six-digit SHA-1 TOTP with 30 second steps. Never paste a seed into a ticket. A retry with the same request and evidence returns the same IDs without the seed. Use the authenticated operator recovery procedure above for lost enrollment.
3. Sign in and open Administration. Set profile, currency, time zone, patient mobile setting and contact information. Review series and logo before saving. New branches start with the current administrator as manager in the UI. To edit a different branch, switch to that branch first. Reauthenticate by locking and unlocking if the freshness window elapsed.
4. For each employee use VERIFY at the same console with a new request and evidence pair. Enter the destination hostname, requested login and verified user UUID or NEW. Give the single-use reference privately to the authorized lab administrator. In Employees choose Add employee and enter the exact login, display name and reference within 24 hours. The new membership has no branch grants until assigned. Enroll MFA before privileged assignment. Select the target branch and replace its roles, repeating per assigned branch. Verify access and revocation with synthetic accounts.
5. Back up the private logos volume together with PostgreSQL and the separately protected authentication key. Restore into isolation and verify checksums and access controls. The local backend runs as UID 10001. Keep LOGO_DIRECTORY inaccessible to other users. Never serve this directory through Nginx. Phase 14 must configure the private cloud adapter before cloud use.

## Phase 3.5 build requirements

Use a full JDK 21 with jdeps in verification environments. Rebuild the backend from a clean output directory after package moves. Both deployment modes use the same application artifact. Existing operator command arguments remain valid. Phase 3.5 requires no additional database migration or runtime service.

## Enabling reception after employee enrollment

Use the private provision console described above. Enroll the verified employee and assign ordinary workspace access at the intended branch first. Obtain independent authorization for reception duties. Choose RECEPTION. Supply a new request UUID, authorized operator UUID, independent evidence UUID, laboratory hostname, lowercase staff login, existing user UUID and verified branch UUID. Do not enter NEW. Never use an owner or privileged administrator. Reuse the exact same input only to retry a lost acknowledgement.

The grant checks the employee and branch, records evidence, adds the five permissions listed in ADR-30 through a branch role and advances the organization authorization version. Refresh affected sessions. Confirm the employee can open Patients at the approved branch. Restricted notes and clinical history require separate grants. The existing role delegation checks continue to apply. Review ongoing access with the authorized operator.

## Enabling catalog management (Phase 5A, ADR-31)

Use the same private `provision` console. Enroll the verified non-privileged active employee and assign ordinary workspace access at an active branch first. Obtain independent verification evidence and a documented laboratory approval UUID. Choose `CATALOG`. Supply a new request UUID, authorized operator UUID, independent evidence UUID, laboratory hostname, lowercase staff login, existing user UUID, documented laboratory approval UUID and verified branch UUID. Never use an owner or privileged administrator.

The grant records `operator_journal`, `security_events` and `audit_events` (`GRANT_CATALOG_MANAGER`, `scope: ORGANIZATION`, `labApprovalRef`), creates or verifies the non-privileged `Catalog manager` role (`workspace.read`, `catalog.read`, `catalog.manage` only), inserts into `organization_role_grants` (never branch `role_grants`), and advances `organizations.authorization_version`. Affected sessions must re-authenticate. No `catalog.publish`, pricing, clinical, financial or administrative permissions are granted.

## Phase 5A.1 target — approved design, pending implementation

Until cutover the V10 operator procedures remain current. After activation restrict operational grant commands to verified bootstrap and recovery. Use central administration for routine changes. Verify backups, mandate coverage, parity and rollback readiness per organization. Never roll back to a resolver that ignores denials. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## V11–V25 upgrade precautions

Use a private backup and verify restoration before upgrading a populated installation. Plan a maintenance window for the V11 and V15 capture locks and audit constraints. Run outstanding migrations in order. Do not assign risk tiers, set an owner allowlist, or populate candidate grants through manual production SQL. Existing lab setup and grant verification remain in force. RECEPTION also rejects privileged organization roles and refuses to fill an empty reception role already bound at organization scope. After upgrade inspect new operator attribution and compare V15 pins and revision entries with current bindings and permissions. Reconcile any differences from V11 and track later edits through cutover. Never use a schema downgrade to bypass restrictions.

V16 through V18 install private staging structures. Do not connect the application to the migration role or manually insert governance evidence. No verifier or live administration route is provisioned. V19 stages employee constraints. Verify V20 against the [candidate table](PHASE_5_APPROVALS.md), with exactly four owner candidates and no new grants. V21 introduces private clinical drafts for dual organization grantees. Pricing remains unavailable to runtime roles. Do not use production data or grant price access to runtime. Exercise the review command only against disposable test data. A candidate grant advances the organization version and can invalidate context even while V10 remains authoritative.

V22 adds context-bound TOTP evidence. Existing tickets have empty evidence fields. V23 adds private membership-based identity enrollment for the approved governance staging path. Use the existing `provision` command in an authorized offline console against a disposable lab with governance staging already configured. Use `GOVERNANCE_ENROLL` after independent verification and laboratory approval. Supply the existing active lab account, its independently verified stable person UUID, and the operator, evidence and approval references. A verified person with multiple accounts must have the same person UUID on each binding. Keep supporting identity records in the approved external register.

Use `GOVERNANCE_REVOKE` with the exact active enrollment UUID and new independent evidence and approval references. Repeating the same request is safe. A stale enrollment UUID cannot revoke a replacement binding. Enrollment and revocation atomically write the operator journal, typed audit event and organization authority increment, which can require workstation reauthentication. These modes record identity evidence. Reviewer appointment, proof production and approval remain separate.

V24 preserves earlier rehearsal records and adds enrollment-backed provenance for isolated sole-owner requests and scoped reviewer proofs. Run the verified intake and review path only in disposable staging fixtures with separate appointments. It has no HTTP or operator console entry point. No new database access is granted to application roles.

V25 adds private receipt storage for a bounded branch grant under an exact existing mandate. The preview and apply methods are exercised in disposable staging fixtures. Mandate validity and branch management entry are rechecked at application and replay. Ordinary workstations continue to use the existing live authorization path.

## Customer onboarding and release evidence

Provision a clean laboratory without medical, price, tax, formula or package defaults from another customer or from test fixtures. Authorized staff configure masters using supported options. Record the validated engine build, approved configuration versions, scope, evidence, effective periods and release decision. Verify role boundaries, backups and historical restoration for the intended deployment. Block affected live workflows if evidence is missing. Onboarding does not require vendor developers to supply customer data.

[ADR-33](ADR-33.md) is approved for development. Its acceptance does not authorize live pricing, clinical publication, access to production data or an ADR-32 cutover. No new deployment step or migration is required for this documentation correction.

## Isolated MVP assignment-scope configuration

Use a disposable lab database only. The existing private Provisioning console accepts MVP_SCOPE when LABBUDDY_ISOLATED_MVP=true in that operator process. Keep the flag absent from deployed services. Use existing protected operator access and independently verify the lab approval, account, operator and person before entry. The operator reference must be the verified operator's person ID in the same identity namespace. Never let an employee supply or approve their own authority.

1. Enter a unique request ID, independent operator and evidence references, exact hostname, login, existing user ID, canonical verified person ID and lab approval reference. Reuse the same person ID across linked accounts.
2. Leave the scope list empty for identity only. For assignment authority add exact branch UUID or ORGANIZATION, code, action and ENABLE or DISABLE. Enter only the reviewed changes. Confirm the full list. No wildcard or implied site inheritance.
3. For a newly created site first establish the authorized administrator's access using existing branch administration. Check all active branches. Explicitly enable only the approved actions for that site. Disabling a scope stops future assignment. Revoke existing operational grants separately when required.
4. Obtain a new session context and inspect the changes in the isolated verification harness. The operator action does not give anyone live permission. No module-specific commands or changes to the production deployment are required.

## Phase 8 synthetic engineering

For disposable Phase 8 verification, restore a synthetic V53 fixture, run Flyway, then apply the isolated booking fixture. Start the loopback API with `labbuddy.booking.synthetic-enabled`, `labbuddy.billing.synthetic-enabled` and `labbuddy.reception.synthetic-enabled` explicitly enabled. The application additionally requires an independently provisioned synthetic site. [Workstation and verification guide](PHASE_8_WORKSTATION.md)

### Phase 12 offline recovery check

Use only a fenced disposable source and a separately restored database on the same isolated PostgreSQL instance. Retain the original recovery environment and never point the workstation at the verification copy. Use an authorized offline operator connection through PGHOST, PGPORT, PGUSER and protected PostgreSQL credentials. Set RECOVERY_FIXTURE=isolated and optionally PSQL_BIN. Run:

    node infrastructure/docker/verify-recovery.mjs SOURCE RESTORED RESTORED_PRIVATE_ROOT ORGANIZATION_UUID BACKUP_COMPLETION_ISO_UTC

Check the source and restored counts and fingerprints with access to all required rows. The utility streams the restored released files and checks their sizes and hashes. Append --record to write a sanitized success or failure check on the source. No automatic cutover or browser restore. A failure requires investigation and another restore. This is a bounded synthetic check. Complete the full recovery drill separately. Continue using the existing offline recover command for account recovery.
