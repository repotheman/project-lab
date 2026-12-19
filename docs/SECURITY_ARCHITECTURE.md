# Security architecture and review gates

Protect patient identity, clinical decisions, money, credentials, audit evidence and recoverability. Assume hostile internet clients, compromised LAN workstations, curious employees, stale permissions, malicious uploads and stolen disks. Browser → TLS Nginx → same-origin UI/API → private PostgreSQL and storage are separate trust boundaries. Workers, deployment operators and recovery media have distinct privileges. [Tenancy](MULTI_TENANCY.md) owns discovery, scope and SQL policies. Q01–Q03 approved under ADR-22 through ADR-24.

| Threat | Attack surface | Impact | Mitigation | Verification |
|---|---|---|---|---|
| Credential guessing | Login and reset | Account takeover | Persistent account and source throttles, generic responses | Burst and restart tests |
| Stolen session | Shared desktop | Unauthorized work | Rotation, expiry, revocation, lock screen | Replay old cookie |
| CSRF | Cookie mutations | Forged payment | Session token and origin validation | Omit token, foreign origin |
| Object substitution | IDs, counts, caches | Patient disclosure | Composite links, scoped service and RLS | Two tenants and sibling branches |
| Privilege escalation | Role edits | Fraud or false approval | Delegation limits, qualified actor check | Self-grant denied |
| SQL injection | Sort and search | Data breach | Bind values, map sort keys | Reject unknown fields |
| Stored XSS | Notes and labels | Session abuse | Escape text, restrictive CSP | Render literal markup |
| Unsafe file or SSRF | Letterhead parser | Execution or outage | No remote fetch, parser limits, restricted runtime | Invalid fixture rejected |
| Replay or race | Capture and sign | Double charge or stale approval | Lock and bind exact version/key | Parallel requests |
| Artifact leak | Object store and printer | Clinical disclosure | Private keys, authenticated streams, supervised print | Anonymous request denied |
| Insider modification | Audit and backups | Loss of evidence | Append-only grants, separate custody | Runtime update denied |
| Theft or outage | Disk and backup | Loss or disclosure | Encryption, isolated recovery copy | Restore drill |

## Identity lifecycle

Use unique normalized login, strong passphrases and no silent truncation. Use Argon2id with random per-password salt, encoded parameters and rehash on login, calibrate cost under concurrent load against [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Review provider dependencies first.  Never log credentials. Throttle by keyed normalized account and trusted client address across processes with atomic windows, progressive delay, bounded cooldown and 429 Retry-After. Rate limit before expensive hashing, avoid permanent lockout and distinguishable unknown accounts. Test proxy trust. The organization hostname maps to a login namespace. Each alias selects a global identity bound to an active membership. Defaults are 15–128 characters, progressive delays after five failures, five-minute server-enforced workstation lock, 30-minute inactivity expiry and 12-hour absolute expiry. Privileged users require offline TOTP with encrypted seeds and one-use time steps. Require fresh credentials for unlock and sensitive operations. Concurrent session limit is configurable. Switching staff invalidates the old session. No persistent login.

Admin-assisted recovery must work without internet. Verify identity through approved independent procedure, audit issuer and subject. Only authorized identity operators may reset global credentials, never a branch manager solely by membership. Issue random short-lived single-use code via verified separate channel, persist digest only, consume under lock, replace hash, increment epoch, invalidate sessions and outstanding codes, require fresh login. Use equivalent controlled activation for new users. No default passwords. Use independently verified operator handoff or a previously issued single-use recovery code for a lost owner. Password recovery never removes MFA. Lost MFA needs independently verified operator intervention.

Spring Security with PostgreSQL sessions. Use host-only Secure HttpOnly SameSite=Lax Path=/ cookie over HTTPS, rotate on authentication and scope/privilege changes. Enforce idle and absolute deadlines server-side. Logout invalidates session and clears cookie. Invalidate affected sessions on reset or role loss, recheck grants even if invalidation delayed. Organization deactivation revokes that membership only. Reject business access without an active grant. Never store tokens in localStorage. Require synchronizer token header for all unsafe methods including login, upload and logout, refresh after rotation. Validate Origin, deny cross-origin credentials and keep GET free of business mutations. See [CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Authorization

[API permission names](API_SPECIFICATION.md) define operations. Deny by default. Union active roles only within selected branch membership, then require resource ownership, workflow state, competency and any independent approval. Organization management permissions require explicit organization authority across the organization (approved management grant in every active branch, recheck on branch creation). No implicit owner or platform clinical rights. Reject self-elevation, assignment outside delegable scope, editing a role affecting inaccessible branches and removal of last administrator. Lock role changes and audit before/after permission codes. Branch assignments combine templates only. No personal overrides. Explicit organization administration and clinical qualification remain separate. See PRD §3.2. Validate a grant matrix with the lab. Restrict notes separately from directory data, and audit history separately from chart access.

## Data handling

Allowlist DTOs, constrain lengths and nested counts, parameterize SQL, suppress sensitive URLs, headers, bodies and stack traces from logs. Use private no-store for authenticated pages, files and errors. Escape user text in UI and PDF. Proposed CSP defaults to self with nonce scripts, object-src none, base-uri none, frame-ancestors none, permit only reviewed same-origin preview resources. Set nosniff, no-referrer, restrictive Permissions-Policy and HSTS after certificate rollout review. Never cache patient pages in service workers.

Apply [upload controls](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [PDF checks](REPORT_ENGINE.md). Quarantine outside web root, allow only required image/PDF formats, validate bytes, bound decoded resources and re-encode images without metadata. Reject arbitrary URLs. Authorize every file request before streaming, safe filenames and content type, audit access and print requests. Staff control downloaded copies and collect printouts immediately.

Cloud uses trusted public TLS, private database connections with verified TLS across hosts, encrypted volumes and restricted encrypted object storage. Local uses trusted LAN HTTPS, firewall allowlist, restricted host accounts, encrypted data volumes and offline key recovery. Never assume LAN trust. Both encrypt backups separately, isolate keys, inject secrets through protected runtime files or environment, rotate and revoke after exposure. Pin dependencies/images, review licenses and advisories, scan secrets and artifacts, rehearse patched upgrades including offline bundles.

## Evidence and response

Commit critical audit events with mutations. Record actor, scope, correlation, entity, action, time and minimal changed fields. Record denied attempts separately after rollback, protect against log injection, omit values and secrets. Restrict reads and audit exports. Alert on repeated denials, privilege changes, backup failures and checksum mismatches.

On suspected breach restrict affected access, preserve redacted evidence and timestamps, revoke sessions/keys, identify affected organizations and records under authorized review. Escalate to security, lab and legal leads for clinical impact and notification decisions. Recover from verified state, reconcile ledger and artifacts, rerun isolation and document corrective tests before reopening.

Release requires evidence for every matrix row, tested restore, approved recovery and permissions, review of production grants, no unresolved critical findings and professional privacy review. [Operations](DEPLOYMENT_GUIDE.md) owns deployment evidence. No compliance assertion.

## Enquiry privacy

Treat estimated tests and optional contact data as sensitive even without a patient ID. Check estimate.create, estimate.read, estimate.cancel and estimate.convert per [API](API_SPECIFICATION.md). Conversion cannot confer discount, patient, order or invoice authority. Keep history lists minimal, avoid mobile numbers in URLs and logs, protect private PDFs and audit stream requests. Recheck grants on retries. Apply Q11 retention review to abandoned drafts, original estimates, exports and backups. Never auto-enroll an enquirer.

Phase 2 uses [Spring Session JDBC](https://docs.spring.io/spring-session/reference/configuration/jdbc.html) with its own identity connection and transaction manager. Spring Security Argon2id uses Bouncy Castle (permissive MIT-style license), 19 MiB, two iterations, one lane, a 16-byte random salt and 32-byte output. Benchmark before deployment. TOTP replay protection records the highest accepted time step, tolerating one adjacent step. AES-GCM binds encrypted seeds to global identity. Security events contain actor, action, timestamp and correlation, with separate subject on operator issuance. Credential hashes, session references, OTP and reset codes must never be logged. Runtime session freshness and active grant checks are server-side. Clinical and financial step-up rules still require domain-specific approval.

## Phase 3 administration

See ADR-26 and ADR-27. The first owner gets workspace, organization, branch, role, employee, template administration and audit permissions only. Other named templates initially contain workspace.read only. No automatic clinical or financial powers follow from a title. Review template grants with the lab before operational use. Protect self-assignment and the owner role, check old and new permissions and require a surviving MFA-enrolled administrator. Administrative changes require a fresh session. An operator reference and separate evidence reference identify first provisioning in the journal and audit changes. Never treat possession of an employee UUID as identity evidence.

PNG uploads require template.manage. Reject oversized inputs before decoding, enforce dimensions up to 2048 per side and at most 1,048,576 pixels, re-encode without metadata and limit stored bytes to 512 KiB. Preview checks access and digest and records the read.

## Backend enforcement points

Identity owns browser security and the offline operator entry points. Shared tenancy resolves authenticated scope. Organization services coordinate authorization and replay with the protected database operations under ADR-26 and ADR-27. Keep operator credentials outside the runtime persistence context. See the [backend guide](BACKEND_ARCHITECTURE.md) for review boundaries.

## Patient directory controls

Patient identity spans the selected organization. Verify the current branch grant and context revision before every operation, including retries. Protect patient notes with both patient.read and patient.notes. Require both read and update to edit. Use patient.create for registration and doctor.manage for creating referrals. See ADR-30 for the private operator grant. No new public operator endpoint. Search criteria travel in a POST body. Revision snapshots contain sensitive data and are subject to the same database access and backup controls as patients.
