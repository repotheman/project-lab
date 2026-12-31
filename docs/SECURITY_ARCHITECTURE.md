# Security architecture and review gates

See [Phase 13 verification](PHASE_13_ENGINEERING.md) for the subsequent native clean build, dependency fixes and remaining release gates.

## Phase 11 synthetic reporting

V84–V89 grant no automatic employee rights. The optional worker uses a dedicated function-only login. It rechecks requester authority and MFA before finalizing. Branch report.read gates history. Printing and downloading require the corresponding separate ordinary permission and read access. Protected report.release requires current clinical read prerequisites and fresh MFA on commitment and generation. Amendments also require protected report.amend. If MFA expires, generation pauses without releasing bytes. Only the original requester may resume after fresh verification. Protected report.template.manage checks the requested branch or organization scope. Restrict all fixtures to isolated development. Treat previews as sensitive clinical content. Never serve the private root as static content. See [verification and remaining gates](PHASE_11_ENGINEERING.md).

V51 classifies and registers Finance operations using D-7. It adds no grants or assignment scopes. Scoped synthetic policy rows and an explicit server setting are needed for the isolated billing workflow. Collections authority is distinct from invoice read and PDF delivery. V53 requires fresh TOTP and invoice-specific expiring approval evidence for high-risk corrections. Finance reauthorizes before replay and document delivery. See the [Phase 7 engineering review](PHASE_7_BILLING.md).

Reception compare requires estimate and catalog read. Adoption adds create authority, CSRF and a revision-bound idempotency key. History suppresses other employee account identifiers unless the reader has employee-management authority in the selected branch.

Phase 6 synthetic Reception uses bounded D-7 branch permissions and live ticket checks. Permission catalog changes create no exercise grants or assignment scopes. A deferred database constraint rejects preview visit commits. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

V38 excludes unresolved accounts from administrator continuity checks in bounded labs, even when they have MFA and all five branch administration permissions. Legacy labs retain the existing eligibility rules. V39 and V40 use both explicit organization catalog grants and ticket-bound RLS for reusable parameter and specimen reads and writes. A test draft cannot pin another tenant's revision. Profile usage follows existing package visibility. Reusable revisions and test pins commit with their respective draft and audit changes.

## V37 bounded access recovery and identity

Account enrollment consumes an offline proof bound to the lab, login and account. A verified person binding additionally requires independent operator evidence supplied through `VERIFY` or `ACCESS_SCOPE`. Alternate accounts use the same independently verified person UUID. V36 placeholders attributable to consumed account proofs are retained as unverified. Verified bindings are immutable and have no runtime DML path. Sensitive bounded employee and shared-role decisions reject unresolved identities.

Once enabled, bounded assignment cannot be disabled or deleted. A disabled V36 organization with assignment or exception history enters recovery for access-changing administration. Operational enforcement continues to honor restrictions and inactive grants regardless of the flag. Verified operator setup and access-changing requests serialize on the organization. An interrupted setup rolls back together. Committed changes advance authorization versions, and affected sessions must establish fresh context. An older database backup requires revocation and session reconciliation before promotion. See the [senior review](PHASE_5_D7_SENIOR_REVIEW.md).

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

[API permission names](API_SPECIFICATION.md) define operations. Deny by default. Union active roles only within selected branch membership, then require resource ownership, workflow state, competency and any independent approval. Organization management permissions require explicit organization authority across the organization (approved management grant in every active branch, recheck on branch creation). No implicit owner or platform clinical rights. Reject self-elevation, assignment outside delegable scope, editing a role affecting inaccessible branches and removal of last administrator. Lock role changes and audit before/after permission codes. V10 has role assignments only. The approved ADR-32 target adds employee grants and restrictions with deny precedence. Explicit organization administration and clinical qualification remain separate. See PRD §3.2. Validate a grant matrix with the lab. Restrict notes separately from directory data, and audit history separately from chart access.

## Data handling

Allowlist DTOs, constrain lengths and nested counts, parameterize SQL, suppress sensitive URLs, headers, bodies and stack traces from logs. Use private no-store for authenticated pages, files and errors. Escape user text in UI and PDF. Proposed CSP defaults to self with nonce scripts, object-src none, base-uri none, frame-ancestors none, permit only reviewed same-origin preview resources. Set nosniff, no-referrer, restrictive Permissions-Policy and HSTS after certificate rollout review. Never cache patient pages in service workers.

Apply [upload controls](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [PDF checks](REPORT_ENGINE.md). Quarantine outside web root, allow only required image/PDF formats, validate bytes, bound decoded resources and re-encode images without metadata. Reject arbitrary URLs. Authorize every file request before streaming, safe filenames and content type, audit access and print requests. Staff control downloaded copies and collect printouts immediately.

Cloud uses trusted public TLS, private database connections with verified TLS across hosts, encrypted volumes and restricted encrypted object storage. Local uses trusted LAN HTTPS, firewall allowlist, restricted host accounts, encrypted data volumes and offline key recovery. Never assume LAN trust. Both encrypt backups separately, isolate keys, inject secrets through protected runtime files or environment, rotate and revoke after exposure. Pin dependencies/images, review licenses and advisories, scan secrets and artifacts, rehearse patched upgrades including offline bundles.

## MFA expiry and recovery

The original requester must reauthenticate before resuming a paused request. The server checks read, release and any amendment rights again. Expiry before claiming leaves the job untouched. Expiry during rendering or at finalization releases only the matching lease and reverses its attempt increment in an audited transaction. The snapshot stays pending and no file becomes available until release succeeds. A revoked permission or different actor does not grant recovery authority.

Two isolated amendments used a temporary database delay to let proof expire after file creation but before finalization. Both returned HTTP 403 FRESH_MFA_REQUIRED, left PENDING with zero attempts and no lease, and denied another generation attempt without fresh MFA. A second authorized employee received 403 FORBIDDEN. The original requester resumed from Report history in Chromium and Edge. Each job finished RELEASED with one counted attempt. No test trigger remains. The test uses REPORT_TEST_FIXTURE=phase11-paused and reporting-live.spec.ts with exactly one pending job for the disposable owner.

Evidence includes .local/p11-expire.log, .local/p11-expire-edge.log, .local/p11-pw-mfa.log and .local/p11-pw-mfa-edge.log. Strict TypeScript, the production build and 52 frontend tests passed. No migration or worker credentials were added for this change.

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

## Phase 5A catalog controls and delegation deadlock

Explicit organization-scoped `catalog.manage` is provisioned solely through the offline `CATALOG` operator command (`CatalogGrant`) under ADR-31, recording `operatorRef`, `evidenceRef`, and documented `labApprovalRef`. The `Catalog manager` role is strictly non-privileged and contains only `workspace.read`, `catalog.read` and `catalog.manage`. It excludes `catalog.publish`, pricing, clinical, financial and administrative permissions. Existing branch-scoped `catalog.manage` grants cannot mutate org-wide definitions. Column-level PostgreSQL grants prevent runtime changes to immutable `code` columns and forbid test activation until Phase 5B clinical publication gates (Q05/Q15b) are approved.

**Delegation deadlock (open architectural design item):** Under ADR-26, owners cannot assign new operational permissions they do not personally exercise. Future modules require an approved explicit delegation authority model separating assignment/delegation rights from operational execution rights. No general-purpose delegation redesign is implemented in Phase 5A.

## Phase 5A.1 target — approved design, pending implementation

Independent mandates replace exercise-coupled assignment. Require fresh MFA for access mutations, enforce independent review for protected changes and reject indirect self-elevation. Revoke stale authority in the same commit. Distinguish employee, operator and system principals from subjects. Never downgrade governance when a reviewer disappears. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Stage C controls

Follow [ADR-32 clarifications](ADR-32.md). Only explicitly listed R1/R2 operations qualify for independently approved ordinary owner requests. R3/R4 require protected governance. A separate emergency suspension power confers no exercise rights. Restoring access requires a complete effective-rights review, including organization grants. Unknown classifications remain unavailable to the candidate engine.

### Private governance rehearsal

V16–V18 are restricted to disposable migration-role verification. The application has no access to the evidence tables. AccessReviewRepository has no Spring registration. It locks the organization and immutable proposal before reading votes, reviewer appointments and database time. A terminal result, candidate grant, authority increment and SYSTEM audit event commit together. The audit correlation references the accepted evidence, or the request for expiry and staleness. No credential material belongs in these references.

The fixture supplies trusted natural-person mappings, independent verification and requester eligibility. These inputs are not established by a live verifier yet. Do not use the command as an API or accept browser-supplied verification facts. Production activation requires verified intake, authorization for the exact diff, replay control, current policy and mandate validation, and full ADR-32 cutover checks.

V18 accepts no client-created policy or approval facts. The staging command consumes one immutable verified preview for a specific sole owner. Recheck the server actor, branch membership, registry, version tuple, epoch, preview and MFA lifetime before returning even an existing submission receipt. Matching submissions produce one proposal and audit record. Changed keys or previews fail closed. An independent vote is still required. A verified preview producer and live server context integration remain pending.

### V19–V21 authority boundary

Employee restrictions narrow supported fields only. Use the event-time policy snapshot and current verified employee context. V19 stores private restriction and revocation history. V20 classifies the 15 baseline codes only for candidate evaluation. Neither migration grants operational authority. V21 requires explicit organization catalog.read and catalog.manage together for draft history, creation and replay. TenantTransactions checks both in one transaction. PostgreSQL independently requires a current ticket, both explicit grants, matching organization and authenticated author. Clinical drafts have no approval or activation path. Pricing tables are inaccessible to runtime roles. Never connect PriceDraftRepository to application credentials or infer pricing access from catalog rights.

### V22 TOTP evidence

The identity service records positive TOTP verification on a scoped ticket only after credential and one-time-code checks succeed. The database supplies the timestamp and the write binds it to the same ticket context revision. Context selection and lock clear the fields. An evidence consumer must check both fields against the unlocked current ticket so that evidence also fails closed after a revision change by an older writer. Recovery and logout continue to use the existing credential epoch and ticket lifecycle. The application runtime role cannot inspect or update the evidence, and no HTTP response exposes it. The existing authentication timestamp and live authorization rules retain their current semantics. See the [approved verifier boundary](AUTHORIZATION_CONTRACTS.md#trusted-verifier-boundary) for pending intake requirements.

### V24 private governance intake and review

The isolated repository locks the ticket before the organization, then verifies current scope, credential and authority versions, positive TOTP within the existing freshness window, and the enrollment used to establish the natural person. TOTP must postdate or coincide with enrollment. The authenticated path stages only a single bounded branch ALLOW for the verified sole owner. Review requires a separately appointed reviewer for the exact branch and code and an independent natural person. Duplicate active appointments make the review unavailable until reconciled.

The enrollment references distinguish authenticated staging from the preverified fixture rehearsal. A review produces proof and records the effect in one transaction, with employee attribution for the decision and system attribution for the candidate outcome. An eligible reviewer can close stale or expired requests without recording a vote. Existing live grant evaluation continues to use V10 semantics. Protected quorum, general mandate-backed changes and production integration remain outside this path.

## Masters authorization review

The approved [Masters workspace](ADR-33.md) reuses ADR-32. Treat listing, inspection, editing, effective-date changes, review, activation and retirement as distinct authorization decisions. Verify scoped authority, current qualification where applicable, evidence and all affected dependencies on the backend. Deny unmapped actions. Do not seed new grants, expose private pricing or infer clinical publication authority from catalog.manage. Keep authorization invalidation and immutable audit atomic with any future configuration change.

## Shared role staging under ADR-32

The private V27 path locks the verified ticket and organization and requires a current authorization version, fresh MFA and effective role.manage across active branches. A grant or removal requires two independent mandate checks for each changed code on every exact binding, including inactive memberships. EDIT_ROLE alone is insufficient. The second action is GRANT or REVOKE respectively. Unbound roles, missing identity, indirect self-change, partial scope, expired or insufficient authority and unsupported or protected changes fail closed.

A successful candidate transaction appends a versioned comparison and exact mandate evidence, increments organization authority and writes an organization audit event. It cannot change live role permissions. Effective administrator and custodian continuity must be evaluated on locked future projections before any live change. See [ADR-32](ADR-32.md).

## V28 governance safety

Before verified staging, lock the organization and inspect current and scheduled capacity using database time. Evaluate all active branches, verified identities, active memberships and accounts, MFA enrollment, five administrative rights, effective rules and separate organization custodian appointments. Fail closed on absent sites, future gaps and invalidated identities. Report upcoming expiration instants separately from the first gap. Enforce the same postcondition before committing proposed ordinary capacity changes. Emergency withdrawal records operator evidence and can leave governance in restricted recovery. No recovery action may authorize clinical, commercial or other operational work.

Unbound role drafts require fresh ticket proof and all-branch management access. They are immutable and never feed the permission resolver. Activation, live changes, recovery interfaces and general governance commands remain gated. See [ADR-32](ADR-32.md).

## ADR-34 MVP implementation boundary

[ADR-34](ADR-34.md) supersedes enterprise delivery sequencing for the MVP. The classification in V29 is independent of frozen enterprise staging. Operations are denied when missing, disabled, reserved or protected in the ordinary editor. Ordinary code additions require scoped enforcement and isolation tests. The developer can add such codes under ADR-34 without new owner decisions. The assignment allowlist must be extended explicitly per administrator and site.

MvpAccess is private to the isolated operator database. Its employee operation requires a current host-bound ticket, active account and membership, current context and security epoch, fresh ticket-bound MFA, all-branch administrator rights and verified distinct people. It locks the organization, checks every requested code, rejects self-change and stale sessions, validates the whole role snapshot and writes audit evidence atomically. An organization restriction also applies in the selected branch. Removing restrictions requires both RELAX and GRANT. Role permissions cannot silently expand when a template changes.

The workstation employee grant view uses current V10 sources only. Both employee.manage and role.manage are required across all active branches. The server resolves the tenant and branch from the verified session. A single RLS-scoped statement returns membership status, organization grants and selected branch role names and codes. Dormant bindings do not authorize work. The client discards mismatched results and hides data on refresh errors. Copying a role uses the existing create command with an independent name and explicit permissions. It copies no employee bindings or assignment authority.

Routine self-service uses scoped workstation operations. Test duplication requires explicit organization catalog.read and catalog.manage before replay or source inspection. An inactive source and active destination department must exist in the same lab. The source test row serializes concurrent saves and copies. Validate the expected revision, recompile copied formulas under the new identity and commit all changes with audit and replay. No operational capability is conferred by duplicating a test.

Separate private ADR-34 inspection covers only supported pilot permissions. In private staging, employee changes and scope configuration invalidate the organization context and remove affected login tickets for the lab host, including unselected tickets. An exact employee change replay leaves new logins intact. Audit failure rolls back eviction. This does not delete Spring Session data or affect live V10 enforcement.

The private comparison projects organization grants from V10 membership and role joins and reads branch grants through available_scopes. Staging lacks EXECUTE on available_organization_grants and must retain that restriction. Compare these sources with staged inspection for enabled ordinary codes under the same organization lock. A match, staged grant, staged restriction or unexplained difference is diagnostic only. Never authorize from this output. Direct SQL guards, jobs, file access, other codes and legacy write paths require separate verification.

Verified identity and lab approval evidence are checked independently outside the application by the authorized operator. An evidence UUID alone is not authentication. Before release replace the isolated operator adapter for employee operations with restricted scoped execution, enforce eligibility and last-admin guarantees on every legacy path, invalidate affected sessions and verify parity and rollback. Do not give the runtime service migrator credentials.

## V33 Commercial Draft Masters Controls

- **Default-deny permissions & zero auto-grants:** The 7 commercial draft permissions (`price.read`, `price.manage`, `discount.read`, `discount.manage`, `discount.restrict`, `package.read`, `package.manage`) are seeded unassigned. `price.manage`, `discount.manage`, and `discount.restrict` are classified `PROTECTED` and require MFA enrollment via `available_scopes()` and `has_enrolled_mfa()`.
- **Fresh TOTP MFA for employee restrictions:** Adding or revoking discount restrictions requires real `totp_verified_at` evidence bound to the current ticket revision (`<= 300s`) verified inside both `TenantTransactions.executeFreshTotp` and PostgreSQL RLS (`has_fresh_totp(300)`), not merely password `authenticated_at`.
- **Self-targeting prohibition:** Both `DiscountDraftMasterService` and PostgreSQL `rt_author_no_self` restrictive INSERT policies reject adding or revoking restrictions where `subject_membership.user_id = lab.actor`. Same-person multi-account linkage remains tracked under ADR-34 (`mvp_people`, D-7).
- **Separate pricing & composition visibility:** `package.read` / `package.manage` cannot query `price_draft_packages`; `proposedPrices` are returned only when the caller independently holds `price.read`. `package.read` / `price.read` receive SELECT-only reference visibility into `clinical_draft_revisions` without write access.
- **Assignment model (D-7 Option C approved & implemented in V36, opt-in per organization):** See the D-7 Option C section below. Existing un-enrolled V8 labs remain untouched with zero auto-expansion; no module-specific CLI provisioning or second governance subsystem was added. See [PHASE_5_COMMERCIAL_MASTERS_REVIEW.md](PHASE_5_COMMERCIAL_MASTERS_REVIEW.md).
- **Audit scope hygiene:** `AuditRepository.insertWithChanges` requires explicit validated `target_scope` (`ORGANIZATION` or `BRANCH`) instead of action-name heuristics; `audit_events` remains strictly write-only for `lab_runtime` (zero direct table or column `SELECT` privilege, with V33's unused `discount_audit_read` policy dropped in V35). V34 `discount_draft_audit(uuid, integer)` (enabled by V35 granting `lab_migrator` `EXECUTE` on the three read-only `lab_resolver` scope checks) exposes only tenant-, branch-, and permission-scoped discount draft/restriction events; `lab_identity` and `lab_resolver` have zero `EXECUTE`, and un-ticketed/spoofed calls fail closed (`42501`).

## V36 D-7 Option C — Centralized, Bounded Permission Assignment

Approved by the product owner for implementation and isolated verification (production cutover remains separately gated; opt-in per organization via `access_org_config.bounded_assignment = true`):

- **Separation of assignment vs. exercise:** Bounded `access_assignment_scopes` (`organization_id`, `administrator_id`, exact `branch_id` or org `NULL`, `code`, action `GRANT`/`REVOKE`/`RESTRICT`/`RELAX`) never enter `available_scopes()` or `available_organization_grants()`. Holding operational access never grants assignment authority. No wildcard, transitive delegation, or automatic coverage of newly created branches.
- **Same-person self-escalation prevention:** `access_same_person()` checks both identical `user_id` and linked verified `person_id` rows in private `access_people`. Direct and indirect self-targeting is blocked in `change_access()`, `check_access_replay_scope()`, and legacy `change_administration()`.
- **Ordinary vs. protected separation & MFA:** All 11 D-7 mutation commands require fresh TOTP (`<= 300s`). Protected permissions require explicit `protectedMode = true` and target MFA enrollment where configured (`requires_mfa = true`). `RESERVED` and unimplemented permissions fail closed (`PERMISSION_NOT_ASSIGNABLE`).
- **Deterministic DENY precedence:** Org-wide `DENY` blocks globally; branch `DENY` blocks locally (including blocking individual `ALLOW` and role grants). Removing a restriction requires **both** `RELAX` authority at the restriction's scope and `GRANT` authority across every affected branch/org scope being restored.
- **Immediate revocation & replay safety:** Mutations bump `organizations.authorization_version` and delete target `auth_tickets` in the same transaction. `check_access_replay_scope()` revalidates current bounded assignment scope, fresh TOTP, and same-person rules under org advisory lock `310` **before** `replay.onceOrganization()` can return any cached receipt — withdrawn scopes fail closed (`403`) on idempotent retry.
- **Least privilege & atomic audit:** `access_people`, `access_assignment_scopes`, `employee_permission_grants`, `employee_permission_restrictions`, and `audit_events` grant zero direct table privileges to `lab_runtime`. `access_change_history()` projects only tenant-authorized access audit events. Audit persistence failure rolls back the entire mutation, ticket eviction, and version bump.
- **Unified bootstrap/recovery setup:** `AccessSetup` (`ACCESS_SCOPE` mode inside `Provisioning`) replaces ad-hoc per-module operator commands for initial D-7 enablement, person linkage, and explicit assignment-scope grants/withdrawals.

## V38–V41 Settings and Reusable Masters Controls (25 December 2026)

- **V38 continuity acceptance:** Verified person binding is mandatory for bounded last-administrator continuity (accepted by senior review for isolated development).
- **Decisions A & B default-deny boundaries:** `billing.settings.read`, `billing.settings.manage` (`PROTECTED`, `requires_mfa = true`), `turnaround.read`, and `turnaround.manage` are seeded disabled/unassigned with zero auto-expansion of administrator assignment authority. `billing.settings.manage` triggers `sync_role_privileged_billing_settings()` so `roles.privileged` stays aligned, and `billing_settings_config` writes require fresh TOTP (`<= 300s`) in both service code and PostgreSQL RLS (`has_fresh_totp(300)`).
- **No cross-module privilege bleed:** `price.manage`, `discount.manage`, `catalog.manage`, and job titles never confer Billing Settings or Turnaround authority. `package.read` receives SELECT-only RLS visibility into reusable parameters (zero write access) and `billing_settings_reference_options()` projects minimal `{kind, id, code, name, active}` metadata only (zero prices or discount ceilings).
- **Write-only `audit_events` preserved:** `turnaround_settings_audit()` and `billing_settings_audit()` (`SECURITY DEFINER`, `search_path = pg_catalog`) project scoped audit events without granting `lab_runtime` any direct `SELECT` privilege on `audit_events`.
- **Immutable historical pins & explicit adoption:** Reference Range (`parameter_draft_reference_pins`, `test_draft_reference_pins`), Container (`specimen_draft_container_pins`, `test_draft_container_pins`), Parameter, Specimen, and Profile presentation pins never silently upgrade on newer revisions.
- **V42 settings concurrency & parent-revision enforcement (SR-06):** `validate_turnaround_settings_revision()` and `validate_billing_settings_revision()` serialize mutations per organization/domain via `pg_advisory_xact_lock`, reject foreign/missing parents (`404`), branch-scoped parents (`422`), inactive branches (`422`), disabled override policies (`422`), and stale org parents (`409`), and map only known trigger tokens from `DataIntegrityViolationException` (re-throwing unrelated violations). Visible Manage Access acceptance (`settings-visible-access-live.spec.ts`, SR-07) confirms ordinary vs. protected assignment gating, fresh MFA, immediate revocation against active sessions, and `403` denial after fresh sign-in.

## Phase 7 V53 senior correction review

Refund authorization, invoice visibility and fresh MFA are evaluated before replay. Legacy replay reservations may return their original immutable refund only. Ambiguous, expired or mismatched historic reservations fail closed. PDF download continues to reauthorize the selected document and branch on each request. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)

## Phase 8 synthetic engineering

V68 classifies `invoice.cancel.approve` as protected, branch-scoped and explicitly assigned through D-7. Approval requires read access and fresh MFA. Execution keeps its own existing grants and fresh MFA. PostgreSQL checks both the intended executor and the issuer’s current effective approval authority before posting. V68 adds no assignment scopes or employee grants.

V70 requires exact order and item binding for all new coordinated cancellations. Historical replay stays behind current execution authority and fresh MFA. V53 continues to govern Phase 7 financial corrections.

Cancellation review uses live branch-scoped order and invoice read grants and the applicable approval or execution authority. Submission rechecks eligibility and fresh MFA. D-7 verifies distinct people across memberships, including alternate accounts. The named submitter must use the resulting evidence on the exact cancellation. The runtime role has no direct approval insert grant.

V65 keeps the existing live scope resolver and grant predicates for specimen, order and lifecycle reads. Scope validity and permissions are evaluated per SQL statement. Every row still requires equality with the active organization and branch, and all mutation and replay authorization paths continue to recheck their own requirements.

Phase 8 adds default-denied branch grants through the ADR-34 catalog. Booking reauthorizes all applicable permissions before replay. Collection and receipt verify the selected patient, order, sample and expected version. Rejection, processing, coordinated cancellation and repeat label printing use fresh TOTP. Labels contain branch branding and a specimen identifier. [Phase 8 engineering](PHASE_8_ENGINEERING.md)

V71 enables `worklist.read`, `result.read` and `result.enter` as ordinary branch permissions for isolated synthetic engineering. Migrations create zero grants and assignment scopes. Existing D-7 assignment, denial and session invalidation apply. The module rechecks patient, order and specimen visibility, including when listing departments. V72 compares stored specimen evidence to the current eligible booking relationships during revision insertion, and V75 verifies the exact booked configuration. Result audit events identify the revision and actor without logging values.
## Phase 10 synthetic authorization

`result.verify`, `report.authorize` and `result.acknowledge` are protected branch permissions. Clinical commands require live D-7 bounded scope, matching context, linked read privileges, fresh TOTP, a verified person binding, applicable active synthetic qualification, and exact policy and result revision. The same person cannot authorize their entry through another account. The independent model also requires a separate verified signatory. No seeded role grants or assignment authority are added. Qualification fixtures remain isolated and operator-maintained. Q04, Q06, production authorization cutover and activation require separate approval. [Phase 10 engineering](PHASE_10_ENGINEERING.md)

### Phase 12 synthetic monitoring

Ordinary branch dashboard.read and jobs.read expose independently gated metrics and sanitized jobs. Protected audit.read remains branch scoped. Protected organization backup.read exposes check metadata only. Protected jobs.retry requires jobs.read, the original requester, current release rights and fresh MFA. Recheck amendment authority, frozen inputs and preview digest before enqueueing a successor. Exact replays require current authority. No automatic additions to employee permissions or assignment scope. Audit access excludes raw changes, clinical content and operator evidence. The database runtime still has no direct SELECT on audit_events. See [Phase 12](PHASE_12_ENGINEERING.md).
