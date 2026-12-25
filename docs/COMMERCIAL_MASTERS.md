# Commercial Draft Masters — Staff Usage Guide

**Status:** Draft configuration only (V33–V42; Phase 5 generic engineering formally accepted 25 December 2026 for continued synthetic development; Phase 6 `READY FOR DEVELOPMENT`, not implemented). Operational pricing, live billing, invoice calculations, tax ordering, discount stacking, and clinical publication remain **disabled** pending Q05/Q15b/Q08/Q09 validation and separate activation approval. D-7 Option C bounded permission assignment (V36–V42) and Decisions A/B (`billing.settings.*`, `turnaround.*`) are accepted for isolated/synthetic verification; production authorization cutover remains separately gated.

## Who Can Access Each Area

Permissions are explicit, denied by default, and never derived from job titles or `catalog.*` grants.

| Area | Navigation | Read Permission | Edit Permission | Notes |
| --- | --- | --- | --- | --- |
| Rate Master (draft) | Masters → **Rate Master** | `price.read` (org or branch) | `price.manage` (org for defaults/categories; branch for permitted overrides) | MFA enrollment required for writes |
| Package & Profile Master (draft) | Masters → **Package and Profile Master** | `package.read` (org or branch) | `package.manage` (explicit org grant) | Independent of `price.*`; proposed prices appear only with `price.read`; **Clinical Profiles** tab supports independent reusable parameters and report sections |
| Discount Master (draft) | Masters → **Billing Settings** → **Discount Master** | `discount.read` or `discount.restrict` | `discount.manage` (org for defaults; branch for permitted overrides) | MFA enrollment required for writes |
| Billing Settings (draft metadata, V41) | **Settings → Billing settings** (or **Masters → Billing Settings → Billing Settings**) | `billing.settings.read` (org or branch) | `billing.settings.manage` (org or matching branch) | **Fresh TOTP MFA** (5-minute window) required; metadata drafts & non-operational decimal-echo simulation only; Q08/Q09 gates remain open |
| Turnaround Settings (draft, V41) | **Settings → Turnaround settings** | `turnaround.read` (org or branch) | `turnaround.manage` (org or matching branch) | Org default, org-enabled branch override, restore inheritance, test-specific targets; no calendars/SLAs |
| Employee Discount Restrictions | Administration → **Employees** → **Discount restrictions** | `discount.read` or `discount.restrict` | `discount.restrict` (org or matching branch) | **Fresh TOTP MFA** (5-minute window) required; self-restriction and self-relaxation are blocked |

## Routine Workflows

### 1. Price Master (Rate Master)
1. Sign in with MFA and open **Masters → Rate Master**.
2. Create customer or corporate categories (`New category`). Categories belong to the organization.
3. Create an organization default schedule (`New schedule` → Organization default) with a currency label and category.
4. Select **eligible branches** if specific branches should be allowed to override this schedule.
5. Switch to **Bulk edit**, enter plain nonnegative decimal prices (trailing zeros preserved verbatim), preview changes, add a revision reason, and save. Overlapping active windows for the same scope, category, and currency are rejected.
6. To override rates for an eligible branch, switch to that branch context, create a **Branch override** schedule, select the parent organization revision, and save the override. Entries not overridden remain clearly labeled `INHERITED`.
7. Open **History** to inspect immutable past revisions. Concurrent edits return `409` while preserving your entered values so you can reload and retry cleanly.

### 2. Package and Profile Master
1. Open **Masters → Package and Profile Master**.
2. Click **New package / profile**, choose `PACKAGE` or `PROFILE`, enter a unique code, name, description, and revision reason.
3. Add saved inactive **Test Master** draft revisions. Duplicate tests are blocked (even if different clinical revisions of the same test are chosen).
4. Save to create immutable revision #1. Reopen anytime to view components, structural overlap warnings, or save a new revision.
5. Linked proposed draft prices appear read-only **only** if you also hold `price.read`. Package pricing is edited separately inside Rate Master.

### 3. Discount Master (Billing Settings)
1. Open **Masters → Billing Settings**.
2. Click **New discount definition**, choose `PERCENTAGE` (unit fixed to `PERCENT`, ceiling ≤ 100) or `FIXED_AMOUNT` (currency label, never `PERCENT`).
3. Choose the branch override policy:
   - `LOCKED`: no branch overrides allowed.
   - `TIGHTEN_ONLY`: eligible branches may only lower the limit or add stricter checks.
   - `BOUNDED_REPLACEMENT`: enter a mandatory **Org max override ceiling** (`maxOverrideValue ≥ maxValue`, and `≤ 100` for percentages). Eligible branch overrides must stay at or below that ceiling.
4. Save the organization revision, then switch to **Revise / Override** to record a new org revision or a permitted branch override.
5. Use **Effective preview** to inspect the resolved org/branch/employee limit without calculating invoice totals.
6. Open **Audit history** to inspect append-only discount and restriction change events.

### 4. Employee Discount Restrictions
1. Open **Administration → Employees**.
2. On a colleague's row (never your own), click **Discount restrictions**.
3. Enter the discount definition, scope (organization-wide or current branch), operation code, maximum ceiling, effective window (**Valid from** defaults to the clearly displayed current UTC ISO time when opened, with a **Use now** button; adjust explicitly if scheduling another time), and reason, then click **Add restriction**.
4. If prompted for fresh MFA, confirm your password and current 6-digit authenticator code (TOTP) and retry.
5. To lift a restriction, click **Revoke**, enter a revocation reason, and confirm (also requires fresh TOTP and a separate actor).
6. Employee restrictions never loosen organization or branch limits — they only tighten the effective boundary.

### 5. Generic Billing Settings (V41 — Draft Metadata Only)
1. Open **Settings → Billing settings** (or **Masters → Billing Settings → Billing Settings**).
2. Click **Verify MFA for writes** and complete password + 6-digit authenticator verification (valid for 5 minutes). Your unsaved metadata edits stay intact during verification.
3. Maintain currency metadata labels, payment method definitions, workflow flags, generic tax category labels (zero tax rates), optional rate-category/discount-policy links, and **Permit branch-level billing settings overrides**.
4. Enter a required change reason and save the organization revision (or switch to a permitted branch to save a branch override or **Restore organization inheritance**). Under V42, branch overrides must reference the **current** organization revision while overrides are permitted; if the organization saves a newer revision or disables overrides concurrently, click **Reload latest** in the error alert to review the latest configuration before resubmitting. Disabling overrides falls back to `ORGANIZATION_DEFAULT` while preserving immutable branch history; re-enabling resurfaces that prior branch revision until replaced or cleared with **Restore organization inheritance** (which stays available even while overrides are disabled).
5. Use **Isolated non-operational simulation** to inspect inheritance and metadata flags and echo exact decimal strings verbatim. Tax calculations, rounding, stacking, precedence, allocation, invoicing, payments, refunds, and credits remain disabled pending Q08/Q09 validation.
