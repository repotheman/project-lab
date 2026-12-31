# LabBuddy — Frontend Acceptance Criteria

> **Status:** Active acceptance gate for **FE-A through FE-E** (updated 31 December 2026).
> **Reuses:** [UI_UX_GUIDELINES.md](UI_UX_GUIDELINES.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), [UX_WORKFLOWS.md](UX_WORKFLOWS.md), [TESTING_STRATEGY.md](TESTING_STRATEGY.md), [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md), and [PRD.md](PRD.md).

Every frontend pull request / phase submission must pass the applicable checks below before acceptance.

---

## 1. Functional & Contract Preservation

- [ ] Zero unapproved modifications to backend endpoints, DTOs, database migrations, authorization rules, financial calculations, clinical rules, or deployment config.
- [ ] All existing API paths, query keys, CSRF token fetches (`X-CSRF-TOKEN`), `X-Context-Revision` headers, `Idempotency-Key` UUIDs, `cache: 'no-store'`, and `redirect: 'error'` flags preserved verbatim.
- [ ] Decimal monetary values, tax inputs, discount ceilings, clinical thresholds, and numeric result values stay **exact plain decimal strings** (never IEEE-754 float math or `type="number"` rounding).
- [ ] Session lock (`423`), idle timeout, `BroadcastChannel('labbuddy-session')` cross-tab invalidation, and dirty-form `staff-exit` / `beforeunload` guards remain intact.
- [ ] No `localStorage` / `sessionStorage` persistence of passwords, session tokens, CSRF tokens, or patient/clinical PHI.
- [ ] MFA step-up preserves unsaved parent form state (`key={membershipId:branchId}` pattern) across `contextRevision` rotation, while still clearing state on branch or user switch.
- [ ] All 12 existing unit/SSR test suites (52+ assertions) pass without weakening assertions.

## 2. Visual & Design System Consistency

- [ ] Uses shared tokens and promoted primitives from [`apps/web/src/components/ui/`](../apps/web/src/components/ui/) / [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css) per [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- [ ] Zero new local `INPUT_CLASS` / `BTN_PRIMARY` / `BTN_SECONDARY` constants or legacy `#075985` / `bg-sky-*` / `border-gray-400` / `bg-slate-*` ad-hoc classes.
- [ ] Monochrome + selective electric mint palette ratio maintained; zero decorative gradients, excessive shadows, oversized headings inside workspace, or unapproved color palettes.
- [ ] Consistent page header height, container width, and spacing grid (`4px` base) across modules — no jarring width jumps when switching screens.
- [ ] Consistent `LabBuddyMark` and inline SVG icons (`icons.tsx`); zero external CDNs, remote fonts, or emoji UI icons.
- [ ] Human-readable identifiers displayed prominently; technical UUIDs, raw schema field keys, and internal jargon (`D-7`, `V8`, `ACCESS_SCOPE`, `Synthetic` unless runtime-flagged) kept out of primary labels.

## 3. Accessibility (WCAG 2.2 AA-Oriented)

- [ ] Verified text contrast `>= 4.5:1` on actual rendered backgrounds (especially muted labels, placeholders, error banners, warning banners, mint/acid badges, and disabled states).
- [ ] No color-only status indicators — every clinical flag, specimen stage, payment status, and environment badge uses **icon + text**.
- [ ] Single `<h1>` per page, semantic heading hierarchy, real `<table>`/`<thead>`/`<th scope="col">` for all tabular grids (no `aria-hidden` fake headers).
- [ ] Every input has a persistent visible `<label>` (never placeholder-only); errors linked via `aria-describedby` + `aria-invalid="true"`.
- [ ] Tabs use WAI-ARIA `role="tablist"`, `role="tab"`, `aria-selected`, `tabpanel`, and roving `tabIndex`.
- [ ] Dialogs use native `<dialog>` or `role="dialog" aria-modal="true"` with focus trap, `Escape` close (non-committing only), and focus restoration to trigger.
- [ ] Live regions: `role="status"` (`aria-live="polite"`) for loading/routine saves; `role="alert"` for errors/validation blockers — with unlayered CSS never overriding warning/info text color!
- [ ] `prefers-reduced-motion: reduce` respected.

## 4. Keyboard Navigation & Scanner Safety

- [ ] Complete core workflow achievable without a mouse (logical `Tab` / `Shift+Tab`, visible `2px` `#000000` focus rings).
- [ ] `/` focuses primary search input outside editable fields and open modals.
- [ ] `ArrowUp`/`ArrowDown` moves row selection in high-volume queues where specified; `Enter` opens/selects only.
- [ ] `Enter` or barcode scanner suffix **never** silently commits a charge, collects a specimen, authorizes a result, or releases a report.
- [ ] Returning from detail views or closing dialogs restores focus to the launching row/button.
- [ ] Zero conflicting browser shortcuts (avoid overriding `Ctrl+P`, `Ctrl+F`, `Ctrl+W`, `Ctrl+Tab`, `F5`).

## 5. Responsive Behavior & Zoom

- [ ] Primary desktop viewports verified cleanly at **1440×900** and **1280×720** (no clipped controls, hidden flags, or overlapping sticky bars).
- [ ] Narrow/tablet check at **768×1024** (sidebar collapses to drawer; tables scroll inside labeled `.lb-scroll-region` without hiding units, flags, or balances).
- [ ] Mobile auth check at **390×844** (where auth/status screens are in scope).
- [ ] Usable at **125%** and **150%** browser zoom.

## 6. Loading, Empty, Error & Recovery States

- [ ] Distinct states for: initial loading (skeleton or explicit status), empty result (actionable guidance), permission denied (explains missing grant without leaking hidden data), stale context/version (`409`), MFA required (`403 FRESH_MFA_REQUIRED`), rate limit (`429`), and network timeout (unknown outcome).
- [ ] Safe entered form inputs are preserved on validation (`422`), conflict (`409`), MFA step-up, and transient errors.
- [ ] Duplicate submission disabled (`inFlight` ref + disabled `loading` button) on every mutation; uncertain outcomes retry with the **same `Idempotency-Key`**.
- [ ] Stale/conflict recovery provides explicit `Reload latest` / comparison without blind overwrite.
- [ ] No silent `catch {}` blocks swallowing user-visible failures (e.g., report retry generation follow-up).

## 7. Clinical & Financial Safety

- [ ] Clinical banner keeps patient name, patient number, age/sex context, order, specimen number, test, urgency, and exact revision visible during entry, review, and release.
- [ ] Missing clinical values render as missing (`—` / blank), **never** coerced to `0`.
- [ ] `Save draft`, `Submit for verification`, `Verify`, `Authorize`, and `Release` remain distinct explicit actions.
- [ ] Billing keeps `Billed`, `Collected`, `Refunded`, and `Outstanding` visually separated, with currency always shown; payment never implies clinical release.
- [ ] Every irreversible clinical or financial action opens a `ConfirmDialog` showing identity, version/amount, effect, required reason field, explicit action verb, and **default focus on Cancel**.
- [ ] Estimates never show collection/payment controls; clinical reports and invoices always stream immutable backend PDFs.

## 8. Permission-Based Visibility (UX Only)

- [ ] Navigation items, tabs, and action buttons reflect current branch and explicit organization permissions strictly for UX clarity.
- [ ] Zero frontend-only security assumptions: restricted API calls still fail closed (`403`/`404`) and UI handles revocation mid-session cleanly (clearing cached PHI and offering refresh/re-login).
- [ ] Restricted notes (`patient.notes`), branch history (`visit.read`), reports (`report.read`), prices (`price.read`), and audit (`audit.read`) remain gated individually.
- [ ] Environment/draft notices accurately reflect server availability flags (no misleading "live" claims on synthetic/draft workflows).

## 9. Browser & Build Verification

- [ ] `pnpm --dir apps/web typecheck` (`next typegen && tsc --noEmit`) exits `0` with strict TypeScript.
- [ ] `pnpm --dir apps/web build` exits `0` (verify offline asset integrity; zero external CDN requests when `PHASE13_LOCAL_ONLY=true`).
- [ ] All 52+ Node unit/SSR tests pass.
- [ ] Affected Playwright `.spec.ts` suites pass in **Chromium** (and **Microsoft Edge** at phase closure) against real isolated backend fixtures — mocked specs alone never certify live workflows.
- [ ] `git diff --check` exits `0`; zero untracked secrets or build artifacts.
- [ ] Screenshots inspected visually (desktop + responsive + error/empty states where applicable).

### Playwright Locator Compatibility Caution

The repository contains **21 Playwright `.spec.ts` files** with **1,700+ `getByRole` / `getByLabel` / `getByText` locators** (heaviest: `phase5-integrated-22-live.spec.ts` 277, `commercial-masters-live.spec.ts` 186, `centralized-access-live.spec.ts` 167, `catalog-drafts.spec.ts` 143, `phase8-booking-live.spec.ts` 143, `financial-workspace-live.spec.ts` 131, `reusable-parameters-live.spec.ts` 129, `phase9-results-live.spec.ts` 122, `reception-live.spec.ts` 116, `settings-visible-access-live.spec.ts` 103).

When a phase replaces `window.confirm()` with `ConfirmDialog`, renames labels to remove UUIDs/jargon, or switches to URL routing:
1. Preserve existing accessible names where they are already clear and employee-friendly.
2. When a label must improve (e.g. removing `"Synthetic"` or adding human-readable IDs), update the corresponding Playwright `.spec.ts` file **in the same change** and rerun both Chromium and Edge live specs.

## 10. Employee Task Efficiency

- [ ] Complete the primary journey in [UX_WORKFLOWS.md](UX_WORKFLOWS.md) with zero avoidable extra module hops or repeated re-entry of known server data.
- [ ] Reopen saved work, inject one validation/conflict error, and recover cleanly without retyping safe fields.
- [ ] Record measured click counts, keyboard steps, and remaining friction honestly. Mark human timing goals as **unmeasured** until observed with actual employees (never equate automated Playwright durations with human speed).


## Theme & Appearance Acceptance Criteria (FE-A.1)

- [x] Light (default), Dark, and System modes selectable via keyboard-accessible `Sun`/`Moon`/`Monitor` radiogroup (`ArrowLeft`/`ArrowRight`/`Home`/`End`).
- [x] Zero theme flash on initial load via inline blocking init script reading only `labbuddy-theme`.
- [x] Immediate switching without page reload or loss of unsaved input; synchronized across browser tabs.
- [x] All verified Light & Dark token pairs meet WCAG 2.2 AA contrast (`>= 4.5:1`).
- [x] `sessionStorage` remains empty; `localStorage` permits only `labbuddy-theme` with values `light | dark | system`.
- [x] `@media print` resets `color-scheme: light` and white background so printing and backend PDFs are unaffected.
- [ ] Populated real-backend E2E visual confirmation of Confirmation dialogs, Reception, Patients, Billing, Result entry, Reports, and Settings in both Light and Dark themes (pending senior demo walkthrough).


## Consolidated FE-A & FE-A.1 Corrections Status (2026-12-31)

- [x] `tests/theme.spec.ts` uses retryable `toHaveCSS()` assertions (passed in Chromium and Edge).
- [x] `apps/web/Dockerfile` copies `/app/public` so local `Inter` font ships in standalone images.
- [x] Dashboard, Audit, Jobs, and Backup tabs synchronize with `/workspace/dashboard|audit|jobs|backup` and respond to Browser Back/Forward.
- [x] User-initiated `Lock`, `Switch employee`, `Sign out`, `Change location`, sidebar navigation, and `System status` dispatch cancelable `staff-exit` for unsaved-work protection.
- [x] Mobile drawer provides `role="dialog"`, `aria-modal="true"`, `aria-expanded`, initial focus, focus trap, `Escape` close with focus restoration, and body scroll lock.
- [ ] Full authenticated Playwright suite (`tests/session.spec.ts:15`, `tests/shell-routing.spec.ts:27`, and operational workflows) awaits execution against a disposable seeded backend with `LAB_TEST_PASSWORD`.


## FE-B Acceptance Tracking (2026-12-31)

- [x] Zero floating-point arithmetic in Billing running tender total / remaining balance (`src/lib/decimal.ts` verified with `BigInt` unit tests).
- [x] Native `window.confirm()` replaced by accessible `ConfirmDialog` in Billing financial corrections.
- [x] Cross-module handoffs operate via in-memory state only (never exposed in URLs or persisted in browser storage; cleared on branch/membership change).
- [x] `typecheck`, `test` (66/66), `build`, and `git diff --check` green; live demo refreshed at `http://127.0.0.1:20961/login`.
- [ ] B01–B30 authenticated Playwright execution and populated Light/Dark screenshots against a disposable seeded real backend (`LAB_TEST_PASSWORD`).


## FE-B Senior Review Verification Update (2026-12-31)

- [x] **Real-backend Chromium (disposable ports `21958–21961`):** `6 passed, 0 failed, 0 skipped` (`patient.spec.ts`, `session.spec.ts` ×2, `shell-routing.spec.ts` ×2 incl. Back/Forward/Back, `theme.spec.ts`).
- [x] **Real-backend Microsoft Edge (disposable ports `21958–21961`):** `6 passed, 0 failed, 0 skipped` across the exact same authenticated suite.
- [x] **Booking-to-Payment & Order-to-Specimen handoffs:** Wired with one-time consumption lifecycle (`handoffTo` + `staff-exit` guard + clear on branch/membership/logout).
- [x] **Dark-mode visual defect fixed:** Removed `bg-[#fff9e6]/70` (`patients.tsx`) and `bg-[#ebfff0]/60` (`reception.tsx`) light opacity flashes caught in real `1366×768` authenticated screenshots.
- [ ] **Remaining B01–B30 catalog/billing/booking live specs:** `browser-fixture.mjs` seeds patient/admin/catalog/commercial accounts only (no priced test catalog/synthetic billing fixture). Full B06–B19 live tests require extending the disposable seed with the Phase 8/9 synthetic clinical/pricing fixture before claiming full B01–B30 real-backend sign-off.


## Reception Visual-Reference Acceptance (2026-12-31)

- [x] `New booking` is default tab; `Estimates` and `Today's bookings` tabs sit directly below `Reception` + `Demo` badge.
- [x] Inline patient search (name/mobile/patient number, keyboard navigation) and `+ New patient` inline registration without leaving Reception.
- [x] Selected patient card shows initials avatar, full name, age/sex/patient number, masked mobile, `Change patient`, `Referring doctor` dropdown, and `Urgent` checkbox.
- [x] `Add tests` supports `/` search, `All | Tests | Packages` chips, formatted prices, and compact `+ Add` / mint `✓ Added` buttons without repeating test names inside the button.
- [x] Sticky `Booking summary` displays count badge, line items with remove controls, `Subtotal`, `Discount`, `Tax`, `Total payable`, `Review booking →`, and `Only checking prices? Create estimate`.
- [x] `BookingReviewView` and `BookingSuccessPanel` (`Collect payment`, `Print invoice`, `Collect sample`, `New booking`) implemented and visually verified against approved reference in Light & Dark modes.
- [ ] Live real-backend execution of priced catalog/booking/payment specs (`reception-live.spec.ts`, `phase8-booking-live.spec.ts`, `financial-workspace-live.spec.ts`) awaits a disposable priced Phase 8/9 fixture seed.
