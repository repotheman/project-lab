# Phase 5 Commercial Draft Masters — Approval Record & Assignment Gap Review

**Status (Formal Phase 5 Closure — 25 December 2026):** **D-1 through D-6 approved and implemented** (`V33–V35`). **D-7 Option C (Centralized, Bounded Permission Assignment) approved** (`V36–V38`, superseding the earlier two-option proposal retained below as historical context). **Phase 5 generic software engineering (V38–V42, incl. SR-06/SR-07/SR-08) is formally accepted and `COMPLETE` for continued synthetic development; Phase 6 is `READY FOR DEVELOPMENT` (not implemented).** **`AuthorityUpgradeTest` (Docker Testcontainers), production authorization cutover, operational billing, live pricing, `Q08`/`Q09` financial rules, `Q05`/`Q15b` clinical rules, and clinical publication remain closed/gated.**

## 1. Approved Decisions (D-1 to D-6) & Architecture Refinements

| # | Decision | Implemented V33 outcome |
| --- | --- | --- |
| D-1 | Permission codes & ADR-34 classification | Added `price.read`, `discount.read`, `package.read`, `package.manage` as **`ORDINARY`** and `price.manage`, `discount.manage`, `discount.restrict` as **`PROTECTED`** in `permissions` and `mvp_permissions` (`enabled = false` until ADR-34 live switchover). Zero auto-grants; frozen `V11`/`V20` `authority_registry` unchanged. |
| D-2 | Draft-only runtime DB access & HTTP routes | Exposed draft-only routes (`/api/v1/catalog/price-drafts/*`, `/api/v1/catalog/package-drafts/*`, `/api/v1/billing/discount-drafts/*`). Forced ticket-bound RLS, column-level `UPDATE` on mutable metadata only, zero `DELETE`, `commercial_staging_receipts` kept `lab_migrator`-only, `organization_idempotency_records` / `idempotency_records` used for replay. Operational `/api/v1/catalog/prices`, `/discounts`, `/packages` remain absent from OpenAPI and denied. |
| D-3 | Workstation Masters allowlist | Expanded `MastersWorkspace` allowlist in `workstation.tsx` strictly from server-verified permissions (`catalog.read` → Departments/Tests, `package.read` → Packages, `price.read` → Rate Master, `discount.read` → Billing Settings). Catalog-only users still see 2 areas only. |
| D-4 | Employee discount restriction UX | Placed inside **Administration → Employees → Discount restrictions** (`discount-restrictions.tsx`). Requires `discount.restrict` matching org or branch scope, **fresh TOTP MFA** (`totp_verified_at` bound to current ticket revision, ≤ 300s, enforced in Java and PG RLS), and distinct actor/subject (`SELF_TARGET_FORBIDDEN` + PG restrictive `rt_author_no_self`). |
| D-5 | Independent package composition | `package.read` / `package.manage` compose inactive Test Master drafts independently (via SELECT-only `clinical_draft_revisions` RLS policy). Proposed draft prices remain strictly gated on `price.read` (`pricesVisible = false` and empty list when absent). |
| D-6 | `BOUNDED_REPLACEMENT` org ceiling | Added nullable `max_override_value` on `discount_draft_revisions` (backward compatible with V32 staging; required in V33 API/UI for org `BOUNDED_REPLACEMENT`), enforced by CHECK constraints, `validate_discount_draft_revision()` trigger, and `DiscountDraftMasterService`. |

## 2. Decision D-7 — Centralized, Bounded Permission Assignment (Approved: Option C)

**Decision (24 December 2026):** Product owner approved **D-7 Option C — Centralized, Bounded Permission Assignment** for implementation and isolated verification (neither earlier Option A global cutover nor Option B temporary V8 bypass was adopted verbatim).

- **Implemented architecture (`V36__centralized_bounded_access.sql`):** Opt-in per organization (`access_org_config.bounded_assignment = true`), leaving un-enrolled V8/V10 labs unchanged while always honoring explicit `DENY` restrictions across `available_scopes()` and `available_organization_grants()`.
- **Bounded assignment authority (`access_assignment_scopes`):** Explicit non-wildcard `(organization, administrator_membership, exact branch_or_null, code, action)` allowlist for `GRANT`, `REVOKE`, `RESTRICT`, and `RELAX` (`RELAX` also requires `GRANT`). Assignment authority never enters exercise unions; exercise never grants assignment authority; newly created branches start with zero assignment scopes; assignment authority itself is changed solely via the unified independently verified setup/recovery path (`Provisioning.java` mode `ACCESS_SCOPE`).
- **Ordinary vs Protected commercial codes:** All 7 V33 permissions (`price.read`, `discount.read`, `package.read`, `package.manage` = `ORDINARY`; `price.manage`, `discount.manage`, `discount.restrict` = `PROTECTED`) are registered in `access_permission_catalog` with zero auto-grants. Protected codes require the dedicated protected workflow, explicit protected assignment scope, fresh TOTP MFA (≤ 300s), distinct verified person (`access_people`), and target MFA enrollment.
- **Preserved historical gap analysis (pre-V36 baseline):**

1. **Exercise-coupled live delegation (`V8__administration.sql`):** `delegable_codes()` (lines 76–83) and `change_administration()` (lines 183–186, 206–207) only permit assigning or adding to a role permissions that the acting administrator **personally exercises** across all active branches (`covers_sites`) or in the selected branch (`allowed`). Because all 7 new codes are unassigned by default, an `Organization owner` cannot delegate or assign them.
2. **Missing live `organization_role_grants` administration UI/API:** Org-default Price Master writes, org Discount Master defaults, and `package.manage` require explicit `organization_role_grants` (ADR-31). Live `V8` administration manages branch `role_grants` only; `EDIT_EMPLOYEE` does not inspect `organization_role_grants`.
3. **ADR-34 pilot isolation (`V29`):** `MvpAccess` is operator-DB-only (`lab_migrator`) and intentionally covers `ORDINARY` codes only (`PROTECTED` codes `price.manage`, `discount.manage`, `discount.restrict` remain outside ordinary assignment).
4. **Privileged MFA flag gap in `V8`:** `change_administration()` lines 210 & 221 compute `roles.privileged` from `admin_codes[2:5]` only. In V33 we closed the login/write MFA hole by adding `price.manage`, `discount.manage`, and `discount.restrict` to `available_scopes()` `privileged` and enforcing `has_enrolled_mfa()` / `has_fresh_totp(300)` in PostgreSQL RLS, without expanding `V8` delegation authority.
5. **Same-person alternate account linkage:** In `lab_runtime`, `rt_author_no_self` blocks `actor == subject_membership.user_id`. Cross-account same-person linkage (`mvp_people`) stays private to `lab_migrator` until ADR-34 live resolver cutover.

**No auto-expansion, no module-specific CLI provisioning, and no new governance subsystem were introduced.**

**Options for senior review (D-7):**
- **Option A (Recommended):** Approve ADR-34 live resolver cutover including a unified `organization_role_grants` admin editor and operator-verified `mvp_assignment_scopes` bootstrap (covering both ordinary and separately approved protected financial scopes).
- **Option B (Interim split):** Approve explicit `V8` delegation decoupling for the 4 ordinary codes (`price.read`, `discount.read`, `package.read`, `package.manage`) only, keeping the 3 protected codes (`price.manage`, `discount.manage`, `discount.restrict`) operator-bootstrapped until ADR-34 cutover.

## 3. Separate Financial Validation & Activation Gates

Unchanged and still closed: **Q08** (currency scales, tax rules, rounding), **Q09** (precedence/overlap selection, discount stacking, allocation, refund/credit rules), customer onboarding (zero hardcoded defaults), and ADR-34 live cutover.
