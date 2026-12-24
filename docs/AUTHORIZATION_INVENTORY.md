# LabBuddy — Authorization Inventory and Gap Analysis (Phase 5A.1-A)

**Status:** Revised per senior developer review · **Baseline inspected:** Flyway V1–V10 (post-Phase 5A verification, 19 December 2026) · **Target architecture:** [ADR-32](ADR-32.md) (**APPROVED in 5A.1-B — runtime implementation pending**) · **Machine-readable matrix:** [PERMISSION_MATRIX.csv](PERMISSION_MATRIX.csv).

No application code, migrations, tests, decisions, roadmap, handover, or `AGENTS.md` were modified for this inventory.

---

## Executive Summary

LabBuddy's implemented authorization model (V1–V10) enforces fail-closed session/ticket checks, forced ticket-bound PostgreSQL RLS, single-connection transaction scoping, CSRF/origin validation, and atomic replay/audit. Compared against proposed [ADR-32](ADR-32.md):

- **29 distinct permission codes are seeded** in `permissions` across Flyway V2, V6, V9, and V10 (**15 enforced** in production code — including `template.manage` as `PARTIAL` for logos only — and **14 seeded but not yet enforced**).
- **27 additional distinct codes are documented** in [API_SPECIFICATION.md](API_SPECIFICATION.md) and **not seeded** in V1–V10 (**26 employee permissions** + **1 offline operator command** `organization.provision` = **`56` total distinct documented codes**).
- **Primary architectural blocker (F-01):** Exercise-coupled delegation in [V8__administration.sql](../backend/src/main/resources/db/migration/V8__administration.sql) prevents owners/administrators from assigning operational permissions they do not personally exercise.
- **No demonstrated MFA bypass or cross-tenant exploit exists in current V1–V10 behavior.** Refinements to F-02, F-03, and F-04 separate current defects/asymmetries, intentional separation of organization vs. branch authority, latent ADR-32 risks, technical debt, and planned functionality.

---

## 1. Permission Inventory

Full 20-column matrix with per-code flags and exact line citations: [PERMISSION_MATRIX.csv](PERMISSION_MATRIX.csv) (56 unique rows).

### 1.1 Implemented & Seeded Permissions (29 codes in V1–V10)

| Permission code | Module | Current scope | DB seed | Backend enforcement | Frontend usage | Assignment | Test coverage | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `workspace.read` | identity | B | `V2:46` | `AuthController.java:108` | Implicit (`workstation.tsx:44`) | `Provisioning.java:132`, `ReceptionGrant.java:39`, `CatalogGrant.java:9`, admin | Integration + E2E | Implemented | Also in `Catalog manager` org role (`organization_role_grants`), though `available_scopes()` requires branch `workspace.read` |
| `organization.read` | organization | B→O | `V6:51` | `OrganizationService.java:25` | `workstation.tsx:66`, `administration.tsx:12` | `Provisioning.java:133`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | Selected-branch grant authorizes reading org profile |
| `organization.manage` | organization | O (`covers_sites`) | `V2:47` | `AdministrationService.java:21`, `V8:98,102` | `administration.tsx:95` | `Provisioning.java:133`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | Privileged in `V2:179` & `V8:96` |
| `branch.read` | organization | B (cross-branch projection) | `V6:51` | `BranchService`, `V7:12-24` | `workstation.tsx:66`, `administration.tsx:12` | `Provisioning.java:133`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | `directory_branches()` checks `available_scopes` |
| `branch.manage` | organization | B (`EDIT_BRANCH`) / O (`ADD_BRANCH`, deactivate) | `V2:47` | `AdministrationService.java:21,26`, `V8:99,102,126,142` | `administration.tsx:81,103,111` | `Provisioning.java:134`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | **Current UI defect (F-05):** shows Deactivate for branch-level `branch.manage` while `V8:142` requires `covers_sites`. Open-work deactivation guards are **planned** (F-06) |
| `employee.manage` | organization | B (`ASSIGN`) / O (`ENROLL`, `EDIT_EMPLOYEE`, list) | `V2:46` | `AdministrationService.java:22,26,43`, `V8:100,102,152-199` | `workstation.tsx:66`, `administration.tsx:13` | `Provisioning.java:133`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | **Current UI defect (F-05):** `administration.tsx:110` gates `"Assign roles"` on `role.manage` instead of `employee.manage` |
| `role.manage` | organization | O (`covers_sites`) | `V2:47` | `AdministrationService.java:23,43`, `V8:76-83,101,102,203-229` | `workstation.tsx:66`, `administration.tsx:13,110` | `Provisioning.java:134`, `browser-fixture.mjs:51` | Integration + E2E | Implemented | See **F-02** for `EDIT_ROLE` latent risk under ADR-32 |
| `template.manage` | reporting | B / O (`default_logo_allowed()`) | `V6:51` | `LogoService.java:27,31,35`, `V7:6-7`, `V8:248-260` | `administration.tsx:89`, `settings.tsx:59` | `Provisioning.java:134`, `browser-fixture.mjs:51` | Integration + unit | **Partial** | Logos only; PDF report templates planned for Phase 11 |
| `patient.read` | patient | B→O | `V2:47` | `PatientService.java:37,47,66,95`, `PatientRepository.java:25-27` | `workstation.tsx:68`, `patients.tsx:67,100,155,212` | `ReceptionGrant.java:39`, `browser-fixture.mjs:39` | Integration + E2E | Implemented | — |
| `patient.create` | patient | B→O | `V2:47` | `PatientService.java:64,68` | `workstation.tsx:68`, `patients.tsx:68,156` | `ReceptionGrant.java:39`, `browser-fixture.mjs:39` | Integration + E2E | Implemented | Blind duplicate warning when lacking `patient.read` |
| `patient.update` | patient | B→O | `V9:1` | `PatientService.java:64,68` | `patients.tsx:192` | `ReceptionGrant.java:39`, `browser-fixture.mjs:39` | Integration + E2E | Implemented | Requires `patient.read` + `patient.update` |
| `patient.notes` | patient | B→O | `V9:1` | `PatientService.java:48,67,68` | `patients.tsx:100,191,212` | Manual/SQL only (excluded from `ReceptionGrant`) | Integration | Implemented | Requires `patient.read` |
| `doctor.manage` | patient | B→O | `V9:1` | `PatientService.java:99` | `workstation.tsx:68`, `patients.tsx:155,175` | `ReceptionGrant.java:39`, `browser-fixture.mjs:39` | Integration + E2E | Implemented | — |
| `catalog.read` | catalog | B or O(explicit) | `V10:6` | `CatalogService.java:52,129`, `TenantTransactions.java:48` | `workstation.tsx:72`, `catalog.tsx:88` | `CatalogGrant.java:9`, `browser-fixture.mjs:69` | Integration + E2E | Implemented | Dual-source read |
| `catalog.manage` | catalog | O(explicit only) | `V10:6` | `CatalogService.java:62,87,139,170`, `TenantTransactions.java:41` | `workstation.tsx:73`, `catalog.tsx:90` | `CatalogGrant.java:9`, `browser-fixture.mjs:69` | Integration + E2E | Implemented | Branch `catalog.manage` ignored for mutations; non-privileged by ADR-31 |
| `audit.read` | audit | Not implemented | `V2:46` | None | None | `Provisioning.java:134` (`Organization owner`) | None | Seeded only | **Fixture parity gap (F-07):** granted by `Provisioning.java:134`, omitted by `browser-fixture.mjs:51`; endpoint planned Phase 12 |
| `estimate.create`, `estimate.read`, `estimate.cancel`, `estimate.convert` | billing | Not implemented | `V2:48` | None | None | None | None | Seeded only | Planned Phases 6–8; Q22 |
| `order.create` | order | Not implemented | `V2:48` | None | None | None | None | Seeded only | Planned Phase 8 |
| `invoice.create`, `payment.collect`, `collections.read` | billing | Not implemented | `V2:49,50` | None | None | None | None | Seeded only | Planned Phases 7–8; Q08–Q10 |
| `sample.collect` | specimen | Not implemented | `V2:49` | None | None | None | None | Seeded only | Planned Phase 8; Q15b |
| `result.enter`, `result.verify` | laboratory | Not implemented | `V2:49` | None | None | None | None | Seeded only | Planned Phases 9–10; Q04 |
| `report.authorize` | laboratory | Not implemented | `V2:50` | Privileged flag in `V2:179` only | None | None | None | Seeded only | See **F-04** (`V2:179` vs `V8:96`); planned Phase 10; Q04/Q06 |
| `report.read` | reporting | Not implemented | `V2:50` | None | `patients.tsx:195-196` (planned placeholder) | None | None | Seeded only | Planned Phase 11 |

### 1.2 Documented Future Codes (27 codes in `API_SPECIFICATION.md`, NOT seeded in V1–V10)

- **Offline operator command (1 code — NOT an employee HTTP permission):** `organization.provision` (`API_SPECIFICATION.md:36`, `LabBuddyApplication.java:11-14`, `Provisioning.java`).
- **Employee permissions (26 codes):**
  - Catalog/Pricing: `catalog.publish` (negative assertion `AuthScenarios.java:663`), `price.read`, `price.manage` (negative assertion `AuthScenarios.java:664`).
  - Orders/Visits: `visit.read` (planned placeholder `patients.tsx:194,196`), `order.read`, `order.cancel`.
  - Billing: `invoice.read`, `invoice.correct`, `invoice.cancel`, `discount.apply`, `refund.approve` (referenced in `V2:179` privileged check, **not seeded** — see **F-04** / **F-07**).
  - Specimens: `sample.read`, `sample.label`, `sample.receive`, `sample.reject`, `sample.process`.
  - Laboratory: `worklist.read`, `result.read`, `result.acknowledge`.
  - Reporting: `report.release`, `report.amend`, `template.read`.
  - Ops/Dashboard: `dashboard.read`, `jobs.read`, `jobs.retry`, `backup.read`.

### 1.3 Programmatic Cross-Check Reconciliation

| Source scanned | Distinct matching codes | Reconciliation notes |
| --- | --- | --- |
| Seed migrations (`INSERT INTO permissions`) | **29** | `V2`: 21, `V6`: 3, `V9`: 3, `V10`: 2 (`21+3+3+2 = 29`) |
| Production SQL (all `V1`–`V10`) | **30** | All 29 seeded + `refund.approve` (`V2:179` privileged list only) |
| Production Java (`backend/src/main/java`) | **16** | 15 enforced (`template.manage` partial) + `audit.read` (`Provisioning.java:134` only) |
| Frontend TypeScript (`apps/web/src`) | **16** | 14 enforced (`workspace.read` implicit) + `visit.read` & `report.read` (planned placeholders at `patients.tsx:194-196`) |
| `docs/API_SPECIFICATION.md` | **56** | 29 seeded + 26 future employee + 1 offline operator (`organization.provision`) |
| Backend tests (`AuthScenarios.java`) | **14** | 12 implemented + 2 negative assertions (`catalog.publish:663`, `price.manage:664`) |
| Playwright tests (`apps/web/tests`) | **1** | `workspace.read` (`administration.spec.ts`) |
| Browser fixture (`browser-fixture.mjs`) | **14** | Omits `audit.read` vs `Provisioning.java:134`; omits `patient.notes` intentionally |

Every count reconciles identically with [PERMISSION_MATRIX.csv](PERMISSION_MATRIX.csv) (**56 unique rows**).

---

## 2. Authorization Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant SC as SecurityConfiguration
    participant AC as AuthController
    participant CS as CredentialService
    participant SS as SessionService
    participant IR as IdentityRepository / DB
    B->>SC: GET /api/v1/auth/csrf
    SC-->>B: CsrfToken (Spring Session)
    B->>AC: POST /api/v1/auth/login (Origin + CSRF)
    AC->>CS: verify(host, login, password, otp, ip)
    CS->>IR: resolve_login(host, alias) + LoginThrottle
    CS->>IR: activeAccount + Argon2id match
    CS->>IR: available_scopes(user, null, null) + available_organization_grants(user, member)
    CS->>CS: Enforce MFA if mfa_secret!=null OR any scope.privileged()
    AC->>SS: login(priorTicket, newTicket, host, verified)
    SS->>IR: TicketRepository.open(auth_tickets row)
    AC->>B: SessionResponse + HttpOnly cookie
    B->>AC: POST /api/v1/context (membershipId, branchId, X-Context-Revision)
    SS->>IR: Re-query scopes; check choice.privileged() && enrolled(); rotate session & CSRF
    AC-->>B: SessionResponse (new contextRevision)
```

```mermaid
sequenceDiagram
    participant C as Controller
    participant S as Service
    participant TT as TenantTransactions
    participant DB as PostgreSQL (lab_runtime)
    participant IS as IdempotencyService
    C->>S: call(actor, X-Context-Revision, Idempotency-Key, DTO)
    S->>TT: execute / executeOrganization / executeReadOrOrganization / administer
    TT->>DB: [if administer] lock_administration(ticket, revision)
    TT->>DB: verify_scope(ticket, rev, perm) OR verify_organization_scope(ticket, rev, perm)
    DB-->>TT: Lock auth_tickets, users, organizations FOR SHARE; verify active, version, grants
    TT->>DB: set_config(lab.org, lab.branch, lab.actor, lab.ticket, lab.revision, true)
    S->>IS: once(...) [branch] OR onceOrganization(...) [org]
    IS->>DB: INSERT ON CONFLICT DO NOTHING -> compare SHA-256 digest on conflict
    S->>DB: JPA/JDBC mutation (RLS checks lab.org/branch/actor + valid_runtime_scope())
    S->>DB: audit_events INSERT (same transaction)
    S->>IS: seal result_id (BEFORE UPDATE trigger keep_replay_result)
    TT-->>C: Commit transaction & clear tx-local settings
```

- **Authorization version invalidation:** `bump_authority()` (`V2:124-134`) triggers on 6 V2 tables (`V2:147`) and `organization_role_grants` (`V10:22-24`), incrementing `organizations.authorization_version`. `change_administration()` (`V8:234-235`) updates the **acting** ticket's `authorization_version` so the acting administrator stays signed in while other tickets fail on next request.
- **Replay authorization:** Both `once()` and `onceOrganization()` (`IdempotencyService.java:21-57`) run inside `TenantTransactions` (`Propagation.MANDATORY`) after live permission checks.

---

## 3. Database Inventory

### 3.1 PostgreSQL Roles (`infrastructure/docker/init.sql`, `identity.sql`)

| Role | Login | Privileges | ADR-32 disposition |
| --- | --- | --- | --- |
| `lab_migrator` | Yes | Schema `USAGE, CREATE`; `lab_resolver` (`INHERIT FALSE`); owns migrations, `operator_journal`, `admin_receipts`, `change_administration()` | Preserve (migrations & bootstrap/recovery only) |
| `lab_runtime` | Yes | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`; table/column DML only; no identity-graph writes; no `flyway_schema_history` | Preserve |
| `lab_identity` | Yes | DML on `spring_session*`, `auth_tickets`, `login_limits`, `recovery_tokens`; `SELECT/UPDATE(password_hash,security_epoch,last_step)` on `users`; `INSERT` on `security_events`; `EXECUTE` on `resolve_login`, `available_scopes`, `available_organization_grants` | Preserve & extend |
| `lab_resolver` | No | `SELECT` on identity graph + `organization_role_grants`; `SELECT(id,active,security_epoch,mfa_secret)` on `users`; `SELECT` on `auth_tickets`; `UPDATE` row-lock columns (`organizations.authorization_version`, `auth_tickets.locked`, `users.security_epoch`) with `WITH CHECK (false)` on `organizations` | Preserve & extend |

### 3.2 Authorization Tables & Constraints

| Table (migration) | Scope | Key constraints / indexes | Forced RLS & runtime grants | ADR-32 disposition |
| --- | --- | --- | --- | --- |
| `spring_session*` (V2:2-13) | G | `ix2(expiry_time)`, `ix3(principal_name)` | No RLS; `lab_identity` DML | Preserve |
| `users` (V2:15-20) | G | PK `id` | No RLS; `lab_identity` R/U cols, `lab_resolver` R cols | Preserve |
| `organizations` (V2:21-25) | G/O | `UNIQUE(hostname)` lowercase CHECK | Forced RLS (`scoped`, `ticket_guard`, `discover`, `resolver_lock`); `lab_runtime` SELECT | Preserve |
| `branches` (V2:26-30, V6:1-14) | O | `UNIQUE(org,id)`, `UNIQUE(org,name)`, `UNIQUE(org,code)` | Forced RLS; `lab_runtime` SELECT | Preserve |
| `memberships` (V2:31-36, V6:8-13) | O | `UNIQUE(org,id)`, `UNIQUE(org,user_id)`, `UNIQUE(org,login)`; idx `memberships_user`, `membership_directory` | Forced RLS; `lab_runtime` SELECT | Preserve |
| `roles` (V2:38-42, V6:8-13) | O | `UNIQUE(org,id)`, `UNIQUE(org,name)`; idx `role_directory` | Forced RLS; `lab_runtime` SELECT | Extend (versioned revisions) |
| `permissions` (V2:43-50, V6:51, V9:1, V10:6) | G | `UNIQUE(code)` | No RLS; `lab_runtime` & `lab_resolver` SELECT | Extend (registry metadata) |
| `role_permissions` (V2:51-55) | O | PK `(org,role,perm)` | Forced RLS; `lab_runtime` SELECT | Preserve legacy rows |
| `branch_memberships` (V2:56-62) | B | `UNIQUE(org,branch,id)`, `UNIQUE(org,branch,membership)` | Forced RLS; `lab_runtime` SELECT | Preserve |
| `role_grants` (V2:63-68) | B | PK `(org,branch,bm,role)` | Forced RLS; `lab_runtime` SELECT | Preserve (branch role bindings) |
| `organization_role_grants` (V10:10-20) | O | PK `(org,membership,role)`; idx `(org,role)` | Forced RLS; `lab_runtime` SELECT | Preserve (explicit org bindings) |
| `auth_tickets` (V2:71-81) | G | CHECK `num_nonnulls(org,member,branch) IN (0,3)`; idx `ticket_actor` | No RLS; `lab_identity` DML, `lab_resolver` S + U(`locked`) | Preserve |
| `login_limits` (V2:82-84), `recovery_tokens` (V2:85-88) | G | PK `bucket`; idx `recovery_user` | No RLS; `lab_identity` DML | Preserve |
| `security_events` (V2:89-92, V3:1) | G | `actor_id` nullable FK `users(id)`, `subject_id` nullable FK `users(id)` | No RLS; `lab_identity` INSERT | Preserve |
| `audit_events` (V2:93-100, V6:15) | B | `branch_id NOT NULL`, `actor_id` FK `memberships(org,user_id)`, `changes jsonb` | Forced RLS (actor & branch); `lab_runtime` INSERT | Preserve (see **F-03**) |
| `idempotency_records` (V2:101-108) | B | PK `(org,branch,actor,op,key)` | Forced RLS; `lab_runtime` S/I/U(`result_id`) | Preserve |
| `organization_idempotency_records` (V10:79-92) | O | PK `(org,actor,op,key)`, `origin_branch_id`; idx `org_idempotency_created` | Forced RLS (org + actor); `lab_runtime` S/I/U(`result_id`) | Preserve |
| `operator_journal` (V8:6-14) | G | `UNIQUE(evidence_ref)`, `UNIQUE(proof)` | Forced RLS (`lab_migrator` only) | Preserve |
| `admin_receipts` (V8:16-31) | B | PK `id` | Forced RLS (`lab_runtime` SELECT own row) | Preserve |
| `files` (V6:17-50, V7:1-8, V8:255-261) | S | `UNIQUE(storage_key)`, `UNIQUE(org,id)`, `UNIQUE(org,branch,id)` | Forced RLS (`branch_upload`, `default_upload`); `lab_runtime` S/I | Preserve |
| `departments` / `tests` (V10:111-168) | O | `code` regex, `tests` `CHECK (NOT active)`, `UNIQUE(org,code)` | Forced RLS; column-level UPDATE grants | Preserve |

### 3.3 Functions & Triggers

| Object (migration) | Owner / `SECURITY DEFINER` | Role | ADR-32 disposition |
| --- | --- | --- | --- |
| `bump_authority()` (V2:124) | Migrator / Invoker | Trigger on 6 V2 tables + `organization_role_grants` (V10:22) | Preserve & extend |
| `keep_replay_result()` (V4:5) | Migrator / Invoker | Trigger on `idempotency_records` (V4:12) & `organization_idempotency_records` (V10:94) | Preserve |
| `resolve_login` (V2:168) | `lab_resolver` / **Yes** | Host-scoped login lookup | Preserve |
| `available_scopes` (V2:174) | `lab_resolver` / **Yes** | Branch role union + `privileged` boolean | Extend with effective decisions |
| `verify_scope` (V2:195) | `lab_resolver` / **Yes** | Ticket/user/org lock + branch grant check | Extend with denials & expiry |
| `valid_runtime_scope` (V5:3) | `lab_resolver` / **Yes** | Statement-level RESTRICTIVE RLS check | Preserve |
| `directory_branches` (V7:12) | `lab_resolver` / **Yes** | Cross-branch `branch.read` projection | Extend for denials/expiry |
| `lock_administration` (V8:34) | Migrator / **Yes** | Org advisory lock `310` | Preserve |
| `covers_sites` (V8:40) | Migrator / Invoker | Requires `codes <@ s.grants` in every active branch | Replace for delegation; keep only for wide exercise checks |
| `require_admin` (V8:49) | Migrator / **Yes** | `verify_scope` + optional `covers_sites` | Separate entry perm from mandates |
| `employee_view` / `role_view` (V8:60,68) | Migrator / Invoker | JSON projections | Extend for org grants & direct rules |
| `delegable_codes` (V8:76) | Migrator / **Yes** | Lists permissions held across all active branches | Replace with mandate-based list |
| `change_administration` (V8:85) | Migrator / **Yes** | Guarded writer for 8 admin commands | Refactor for mandates, org grants & approvals |
| `default_logo_allowed` (V8:248) | Migrator / Invoker | Calls `require_admin('template.manage',true)` | Preserve/align |
| `available_organization_grants` (V10:38) | `lab_resolver` / **Yes** | Explicit `organization_role_grants` codes only | Extend for denials, expiry & risk |
| `verify_organization_scope` (V10:50) | `lab_resolver` / **Yes** | Locks ticket/user/org; checks explicit org grant + active selected branch | Extend for denials & expiry |

---

## 4. Existing Delegation Limitations & Deadlock

Every location coupling **assignment** to **exercise**:

- `V8__administration.sql:40-48` (`covers_sites`) — requires `codes <@ s.grants` in every active branch.
- `V8__administration.sql:49-58` (`require_admin`) — calls `verify_scope(needed)` + optional `covers_sites`.
- `V8__administration.sql:76-83` (`delegable_codes`) — returns only codes satisfying `covers_sites`.
- `V8__administration.sql:126-132` (`ADD_BRANCH`) — requires actor and `managerId` to satisfy `covers_sites` for `admin_codes` and all permissions in `'Organization owner'`.
- `V8__administration.sql:167-173` (`EDIT_EMPLOYEE`) — blocks deactivating/reactivating employees holding branch `role_grants` permissions actor lacks across all active branches.
- `V8__administration.sql:183-186` (`ASSIGN`) — checks target `role_ids` and existing branch `role_grants` against actor's selected-branch `allowed`.
- `V8__administration.sql:207,215` (`ADD_ROLE` / `EDIT_ROLE`) — requires `covers_sites` for all `old_codes` and new `codes`.
- `V8__administration.sql:231-233` (last-admin check) — requires one active MFA-enrolled user holding all 5 `admin_codes` across every active branch.
- `V8__administration.sql:248-252` (`default_logo_allowed`) — calls `require_admin('template.manage', true)`.
- `TenantTransactions.java:28-31` (`administer`) & `AdministrationService.java:34-36,44-45` — route all 8 mutations and directory lists through exercise-based `require_admin`.

**Deadlock impact:** Initial owners hold only 9 administrative permissions (`Provisioning.java:132-134`) and cannot assign `patient.*`, `doctor.manage`, `catalog.*`, or any future operational permission. Each new module therefore had to add an offline operator command (`RECEPTION`, `CATALOG`).

---

## 5. Offline Provisioning Inventory & Comparison

All offline commands require `lab_migrator` credentials, `AUTH_KEY`, and interactive `System.console()` (`LabBuddyApplication.java:11-18`).

| Command | Source | Effect | ADR-32 role |
| --- | --- | --- | --- |
| `PROVISION` | `Provisioning.java:24-142` | Creates org, config, first branch, owner membership, 9 roles (8 `workspace.read` only; owner with 9 perms incl. `audit.read`) | Bootstrap only |
| `VERIFY` | `Provisioning.java:24-115` | Verifies/creates global identity; emits single-use 24h `proof` UUID | Identity binding only |
| `RECEPTION` | `ReceptionGrant.java:7-66` | Grants branch `'Patient reception'` role (`role_grants`) | Legacy/bootstrap only |
| `CATALOG` | `CatalogGrant.java:7-95` | Grants org `'Catalog manager'` role (`organization_role_grants`, `granted_by = NULL`) | Legacy/bootstrap only |
| `RESET`/`BACKUP`/`ENROLL` | `AccountRecovery.java:14-63` | Issues 15m/30d reset token or rotates encrypted TOTP seed (`security_epoch+1`) | Recovery only |

### 5.1 `ReceptionGrant.java` vs `CatalogGrant.java` Comparison (V10 Differences)

| Aspect | `ReceptionGrant.java` (ADR-30, pre-V10) | `CatalogGrant.java` (ADR-31, V10) | Consistency status |
| --- | --- | --- | --- |
| Explicit input/regex validation | Relies on SQL/null checks (`ReceptionGrant.java:9-15`) | Validates `host`, `login`, non-null UUIDs explicitly (`CatalogGrant.java:17-22`) | Minor drift |
| Lab approval reference | Not present | Required `labApproval` UUID (`CatalogGrant.java:13,17,89`) | Intentional (ADR-31) |
| Privileged-employee check | Checks `role_grants` **only** (`ReceptionGrant.java:31-33`) | Checks `role_grants` **and** `organization_role_grants` (`CatalogGrant.java:43-47`) | **Drift introduced by V10** (harmless today since `Catalog manager` is `privileged=false`) |
| Empty-role reuse check | Checks `role_grants` **only** (`ReceptionGrant.java:45`) | Checks `role_grants` **and** `organization_role_grants` (`CatalogGrant.java:60-62`) | **Drift introduced by V10** |
| Target grant table | Branch `role_grants` (`ReceptionGrant.java:51`) | Org `organization_role_grants`, `granted_by = NULL` (`CatalogGrant.java:77-78`) | Intentional (branch vs org) |
| `authorization_version` bump | `bump_authority()` trigger (`V2:147`) **+** explicit `UPDATE` (`ReceptionGrant.java:52`) | `bump_authority()` trigger (`V10:22-24`) **+** explicit `UPDATE` (`CatalogGrant.java:80`) | Consistent (both double-bump on first insert) |
| `operator_journal` insert | `operator_ref`, `evidence_ref`, `intent`, `subject_id` (`ReceptionGrant.java:54-56`) | Same + `labApproval` in `intent` (`CatalogGrant.java:82-84`) | Consistent |
| `audit_events` attribution | `actor_id = r.user()`, `entity_type = 'branch_membership'`, no `scope` (`ReceptionGrant.java:58-61`) | `actor_id = r.user()`, `entity_type = 'membership'`, includes `scope: 'ORGANIZATION'` & `labApprovalRef` (`CatalogGrant.java:86-90`) | See **F-03** |
| `security_events` insert | `actor_id` omitted (`NULL`), `subject_id = r.user()` (`ReceptionGrant.java:62-63`) | Same (`CatalogGrant.java:91-92`) | Consistent |
| `roles.created_by` | Omitted (`NULL`) (`ReceptionGrant.java:36`) | Omitted (`NULL`) (`CatalogGrant.java:50`) | Consistent |

---

## 6. Frontend Authorization Inventory

- **Session structures ([session.ts](../apps/web/src/lib/api/session.ts#L3-L14)):** `scopes[]` holds `permissions: string[]` and `organizationPermissions: string[]` (default `[]`).
- **Cache & invalidation:** `gcTime: 0` across session/workspace/admin/patient/catalog queries; `BroadcastChannel('labbuddy-session')` (`workstation.tsx:27-32,110-118`) clears queries and reloads tabs. No tokens in `localStorage`.
- **Navigation gating (`workstation.tsx:66-74`):** `Administration`, `Patients`, and `Catalog` buttons driven by server-returned permission arrays.
- **Branch selection (`selection.tsx:7-34`):** Groups by `membershipId`; auto-selects sole org/branch.
- **Confirmed UI mismatches vs planned stubs:**
  - `administration.tsx:110` — **Defect (F-05):** `"Assign roles"` gated on `role.manage` instead of `employee.manage`.
  - `administration.tsx:103,111` — **Defect (F-05):** branch `Deactivate` shown for branch-level `branch.manage` while `V8:142` requires `covers_sites`.
  - `administration.tsx:103` — does not check `covers_sites` before showing `Edit` on roles/employees.
  - `access.tsx:37-62` — fetches all roles (`GET /roles`) during branch assignment without mandate filtering.
  - `catalog.tsx:88-90` — correctly gates `canManage` on `organizationPermissions.includes('catalog.manage')`.
  - `patients.tsx:194-196` — **Planned functionality (not a defect):** placeholder `<details>` for `visit.read` (Phase 8) and `report.read` (Phase 11).

---

## 7. Operational Policy Inventory

| Domain | Existing DB config | Backend behavior | Frontend config | Hardcoded defaults | Documented future | Open decisions |
| --- | --- | --- | --- | --- | --- | --- |
| Test pricing | None | None | None | None | `price_lists`, `prices`, `tax_policy` | **Q08, Q09** |
| Discounts | None | None | None | None | `discount.apply`, single non-stacking cap | **Q08, Q09** |
| Payment methods | None | None | None | None | `{CASH,UPI,CARD,BANK_TRANSFER}`, `tender_id` | **Q09, Q10** |
| Billing workflows | `organization_config.currency/numbering/mobile_required` (`V6:31-32`) | `AdministrationRules.validSettings` | `settings.tsx:50-71` | `PAT` / `CONTINUOUS` / `UTC` (`PatientService.java:53-59`, `PatientRepository.java:34`) | Estimates, invoices, refunds, adjustments | **Q08, Q09, Q10, Q22** |
| Report templates | `files` (`purpose='LOGO'`, `V6:17`) | `LogoService`, `PrivateLogos` | `settings.tsx:8-35` | PNG, 512 KiB, 2048 px, 1 MP (`V6:22`) | `report_templates`, `template_versions` | **Q07** |
| Turnaround times | None | None | None | None | `test_versions.turnaround`, `order_items.due_at` | **Q15b** |
| Specimen workflows | None | None | None | None | `specimen_requirements`, `specimens`, rejection/recollection | **Q14, Q15b** |
| Clinical verification/auth | `tests.active` `CHECK (NOT active)` (`V10:135`) | `CatalogService.java:179` (`409 CLINICAL_APPROVAL_REQUIRED`) | Activation UI omitted | Inactive-only in Phase 5A | `test_versions`, ranges, verifications, authorizations | **Q04, Q05, Q06**, `approvalRef` |

---

## 8. Compatibility and Migration Impact

- Keep `role_grants`, `organization_role_grants`, all 29 seeded codes, `authorization_version`, `idempotency_records`, `organization_idempotency_records`, and immutable `audit_events` intact via additive forward migrations after V10.
- Snapshot legacy `roles` / `role_permissions` into initial versioned role revisions; never promote branch grants into org grants or mandates.
- Preserve `ScopeResponse.permissions` and `organizationPermissions` as filtered effective projections so existing clients stay compatible.
- Existing `AuthScenarios` admin tests assume `covers_sites`-based delegation and will require explicit mandates at ADR-32 cutover.

---

## 9. Testing Inventory

- **Covered today (`FoundationTest`, `ArchitectureTest`, `AuthScenarios`, unit tests, Playwright Chromium & Edge):** health/OpenAPI/CSRF/runtime-role bounds, bytecode layer separation, session lock/fixation/expiry/rotation, host-scoped aliases, login throttling, TOTP replay, forced RLS, single-connection JPA/JDBC, pool-size-1 reuse, branch & org replay, `PROVISION`/`VERIFY`/`RECEPTION`/`CATALOG`, patient lifecycle/notes/concurrent numbering, catalog isolation/normalization/immutable codes/inactive-only enforcement/concurrent department edits.
- **Missing tests required before ADR-32 activation (do not write yet):** individual direct grants, explicit org/branch denials, scope conflicts & limit intersection, independent delegation mandates, indirect privilege escalation via `EDIT_ROLE` on `organization_role_grants`, last-custodian & sole-administrator governance, concurrent permission revocation vs. writes/jobs/downloads, policy inheritance, and clinical qualification enforcement.

---

## 10. Refined Findings and Classifications

### 10.1 Detailed Evidence — F-02 (`organization_role_grants` vs `role_grants` separation)

**Do NOT blindly union `organization_role_grants` and `role_grants`.** An organization-level `Catalog manager` is an *operational* role and must **never** satisfy `covers_sites`, `ADD_BRANCH`, or last-admin checks.

| Check / path | Source line | Current behavior | Classification |
| --- | --- | --- | --- |
| `available_scopes()` / `verify_scope()` | `V2:174-211` | Branch `role_grants` only | **Intentional separation** |
| `available_organization_grants()` / `verify_organization_scope()` | `V10:38-70` | Explicit `organization_role_grants` only | **Intentional separation** |
| `ADD_BRANCH` & last-admin check | `V8:126-132,231-233` | Checks `covers_sites` across active branches for `admin_codes` / `'Organization owner'` | **Intentional separation** (`Catalog manager` must NOT qualify as lab admin) |
| `EDIT_ROLE` / `ASSIGN` protection of `'Catalog manager'` | `V8:183-186,207,215` | Owners cannot edit or assign `'Catalog manager'` today because they lack `catalog.read`/`catalog.manage` in `covers_sites` | **Protected today by `covers_sites`** |
| `EDIT_EMPLOYEE` deactivation & reactivation | `V8:167-173` | Checks `available_scopes` / `role_grants` only — ignores `organization_role_grants`. An owner *can* deactivate an active `Catalog manager` (halting access via `m.active = false`) and *can* reactivate a deactivated `Catalog manager` (restoring org-scoped `catalog.manage`) | **Current confirmed asymmetry** (clarify whether intended HR lifecycle or gap) |
| `EDIT_ROLE` self-edit / inactive-branch / MFA checks | `V8:216-220` | Inspects `role_grants` only — ignores `organization_role_grants` | **Latent future risk** (triggers once ADR-32 replaces `covers_sites` with mandates) |

### 10.2 Detailed Evidence — F-03 (Operator vs Beneficiary Attribution)

| Table.column | Source / FK | Bound in `Provisioning.java` | Bound in `ReceptionGrant.java` | Bound in `CatalogGrant.java` | Bound in `AccountRecovery.java` | Identifies |
| --- | --- | --- | --- | --- | --- | --- |
| `operator_journal.operator_ref` | `V8:7` (external UUID, no FK) | `r.operator()` (`:108-110`) | `r.operator()` (`:54-56`) | `r.operator()` (`:82-84`) | *Not written* | **Operator** |
| `operator_journal.evidence_ref` | `V8:7` (`UNIQUE`, no FK) | `r.evidence()` (`:108-110`) | `r.evidence()` (`:54-56`) | `r.evidence()` (`:82-84`) | *Not written* | **Verification evidence** |
| `operator_journal.subject_id` | `V8:8` (FK `users`) | `actor` (`:108-110`) | `r.user()` (`:54-56`) | `r.user()` (`:82-84`) | *Not written* | **Beneficiary** |
| `security_events.actor_id` | `V2:90` (nullable FK `users`) | Omitted / `NULL` (`:111-112`) | Omitted / `NULL` (`:62-63`) | Omitted / `NULL` (`:91-92`) | `operator` (`:57-59`) | **Operator** (recovery only) / **`NULL`** |
| `security_events.subject_id` | `V3:1` (nullable FK `users`) | `actor` (`:111-112`) | `r.user()` (`:62-63`) | `r.user()` (`:91-92`) | `user` (`:57-59`) | **Beneficiary** |
| `audit_events.actor_id` | `V2:95,98` (**NOT NULL** FK `memberships(org,user_id)`) | `actor` (`:139-141`) | `r.user()` (`:58-61`) | `r.user()` (`:86-90`) | *Not written* | **Beneficiary** (schema cannot store external operator!) |
| `audit_events.changes` | `V6:15` (`jsonb`) | `operatorRef`, `evidenceRef` (`:140`) | `operatorRef`, `evidenceRef`, `roleId` (`:60`) | `scope`, `operatorRef`, `evidenceRef`, `labApprovalRef`, `roleId` (`:88-89`) | *Not written* | **Operator + evidence + approval metadata** |
| `organization_role_grants.granted_by` | `V10:14` (nullable FK `users`) | N/A | N/A | `NULL` (`:77-78`) | N/A | Neither (avoids false attribution) |
| `roles.created_by` | `V6:11` (nullable FK `users`) | `actor` (`:129-130`) | Omitted / `NULL` (`:36`) | Omitted / `NULL` (`:50`) | N/A | Beneficiary on `PROVISION`; `NULL` otherwise |

**Takeaway:** External operator identity **is** recorded in `operator_journal.operator_ref` and `audit_events.changes.operatorRef`, while `audit_events.actor_id` necessarily holds the beneficiary because of its `NOT NULL` FK to `memberships`. `AccountRecovery` writes `security_events` only (no `operator_journal` or `audit_events`). Do **not** alter the schema in this phase.

### 10.3 Detailed Evidence — F-04 (Privileged Permission Handling Trace)

**No demonstrated MFA bypass exists in current V1–V10 behavior.**

| Layer | Source | Exact check | Current impact | Future risk (after Phase 7/10/ADR-32) |
| --- | --- | --- | --- | --- |
| `available_scopes()` | `V2:179` | `r.privileged OR p.code IN ('employee.manage','role.manage','organization.manage','branch.manage','report.authorize','refund.approve')` | Authoritative at login/selection | — |
| `available_organization_grants()` | `V10:38-48` | Returns `text[]` only (no `privileged` flag) | None (`catalog.*` are non-privileged) | If a privileged code is ever granted via `organization_role_grants`, login/selection won't flag it |
| `verify_scope()` / `verify_organization_scope()` | `V2:195-211`, `V10:50-70` | Do **not** check `privileged` or `mfa_secret` directly | Relies on login/selection + `sensitive` freshness | Same |
| `change_administration()` (`ADD_ROLE`/`EDIT_ROLE`) | `V8:96,210,221` | `roles.privileged = codes && admin_codes[2:5]` (omits `report.authorize`, `refund.approve`) | None (owners lack both; `refund.approve` not seeded) | Roles with `report.authorize`/`refund.approve` would store `privileged = false` |
| Login MFA (`CredentialService.java:44-49`) | `CredentialService.java:47` | Checks `ScopeResponse::privileged` (from `V2:179`) | Enforces MFA even if `roles.privileged=false` | Safe (fail-closed) |
| Session selection (`SessionService.java:83-85`) | `SessionService.java:83` | Checks `choice.privileged() && !enrolled()` (from `V2:179`) | Enforces MFA even if `roles.privileged=false` | Safe (fail-closed) |
| `ASSIGN` (`V8:187-189`) | `V8:187-189` | Checks stored `r.privileged` column for `mfa_secret` | None today | Could assign `report.authorize`/`refund.approve` to non-MFA user (who is then blocked at login by `V2:179`) |
| `EDIT_ROLE` MFA guard (`V8:219-220`) | `V8:219-220` | Checks `codes && admin_codes[2:5] AND u.mfa_secret IS NULL` | None today | Same inconsistency as `ASSIGN` |
| Offline provisioning (`ReceptionGrant:33`, `CatalogGrant:45,47`) | Both check `x.privileged` stored column | None today | Could miss unflagged branch role holding `report.authorize` |

### 10.4 Summary Findings Register

| ID | Category | Severity | Summary | Source |
| --- | --- | --- | --- | --- |
| F-01 | **Architectural blocker** | **Critical** | Exercise-coupled delegation deadlock across `V8` and `AdministrationService` blocks assigning operational permissions without holding them | `V8:40-58,76-83,126-132,167-173,183-186,207,215,231-233`, `Provisioning.java:132-134` |
| F-02 | **Future risk / current asymmetry** | **High** (future) / **Low** (current) | Intentional separation of `organization_role_grants` vs `role_grants` must be preserved; `EDIT_EMPLOYEE` ignores `organization_role_grants` (current asymmetry), while `EDIT_ROLE` ignoring it is a latent ADR-32 risk | `V8:167-173,216-220`, `V10:10-70` |
| F-03 | **Technical debt / ADR-32 gap** | **High** | `audit_events.actor_id` holds beneficiary (due to `memberships` FK); operator sits in `operator_journal.operator_ref` and `audit_events.changes.operatorRef`. `AccountRecovery` writes `security_events` only | `V2:95,98`, `V8:7-8`, `ReceptionGrant.java:54-63`, `CatalogGrant.java:77-92`, `AccountRecovery.java:57-59` |
| F-04 | **Future risk / technical debt** | **Medium** (future) / **Informational** (current) | Privileged list diverges between `V2:179` (`report.authorize`, `refund.approve`) and `V8:96` (`admin_codes[2:5]`), and `available_organization_grants()` returns no `privileged` flag. No demonstrated current MFA bypass | `V2:179`, `V8:96,187-189,210,219-221`, `V10:38-48`, `CredentialService.java:47`, `SessionService.java:83` |
| F-05 | **Current defect** | **Medium** | `administration.tsx:110` gates `"Assign roles"` on `role.manage` instead of `employee.manage`; `administration.tsx:103,111` shows branch `Deactivate` for branch-level `branch.manage` while `V8:142` requires `covers_sites` | `administration.tsx:103,110-112`, `V8:142` |
| F-06 | **Planned functionality** | **Low** | `EDIT_BRANCH` deactivation has no open-work guard (no open-work tables exist yet) | `V8:141-148` |
| F-07 | **Technical debt** | **Medium** | `browser-fixture.mjs:51` omits `audit.read` (granted by `Provisioning.java:134`); `V2:179` references unseeded `refund.approve`; `ReceptionGrant` diverges from `CatalogGrant` on `organization_role_grants` checks | `Provisioning.java:134`, `browser-fixture.mjs:51`, `V2:179`, `ReceptionGrant.java:31-33,45`, `CatalogGrant.java:43-47,60-62` |
| F-08 | **Planned functionality** | **Informational** | `patients.tsx:194-196` renders intentional placeholders for `visit.read` (Phase 8) and `report.read` (Phase 11) | `patients.tsx:194-196` |
| F-09 | **Future risk / UX debt** | **Medium** | `access.tsx:37-40` calls `GET /roles` (requires wide `role.manage`) during branch assignment | `access.tsx:37-40`, `AdministrationService.java:42-46` |
| F-10 | **Technical debt** | **Low** | Both `ReceptionGrant:52` and `CatalogGrant:80` double-bump `authorization_version` on first insert (`bump_authority()` trigger + explicit UPDATE) | `V2:147`, `V10:22-24`, `ReceptionGrant.java:52`, `CatalogGrant.java:80` |
| F-11 | **Informational** | **Informational** | `catalog.manage` is non-privileged (no MFA) under ADR-31; confirm risk tier in future registry | `V2:179`, `CatalogGrant.java:8` |
| F-12 | **Architectural blocker (Phase 5B)** | **Informational** | `test_versions.approvalRef` discrepancy between `API_SPECIFICATION.md:144` and `DATABASE_SCHEMA.md:66` | `API_SPECIFICATION.md:144`, `DATABASE_SCHEMA.md:66` |
| F-13 | **Operational note** | **Informational** | `E:\` has `2.9 GB` free (`99%`); interactive console prompts for `RECEPTION`/`CATALOG` remain manually untested | `DEVELOPMENT_HANDOVER.md` |

---

## Recommended Review & Implementation Order (Not Started)

1. Completed in stage B — [ADR-32](ADR-32.md) approved. Follow the [implementation contracts](AUTHORIZATION_CONTRACTS.md) for stages C–H.
2. Additive forward migration after V10: permission registry, versioned role revisions, direct grants/denials, mandates, approvals, custodian config, and operator-attribution audit support.
3. Unified `lab_resolver` effective-decision engine keeping `role_grants` and `organization_role_grants` semantics explicit (never blindly unioned for admin checks).
4. Shadow-mode parity & adversarial Testcontainers tests (Section 9).
5. Cut over `/api/v1/access`, `TenantTransactions`, `IdentityRepository`, `AdministrationService`, and frontend UI (fixing F-05 and F-09).
6. Implement typed policy infrastructure in 5A.1-F. Keep live domain rules and dependent workflows subject to the applicable gates in the roadmap.
