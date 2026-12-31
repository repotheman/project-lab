# LabBuddy — Frontend Modernization Roadmap

> **Status:** **FE-A & FE-A.1 accepted for continued development.** FE-B remains pending formal senior acceptance. The FE-C continuation assignment authorized clinical frontend implementation and FE-B regression testing while that acceptance remains open. See the [FE-C acceptance record](FRONTEND_ACCEPTANCE.md#fe-c-verification).
> **Consolidated delivery strategy (Decisions A–G approved):**
> - **FE-A** (FE-2 + FE-3): Shared design system, locally bundled `Inter`, CSS cascade/contrast fixes, reusable UI primitives, persistent collapsible sidebar + slim header, App Router `/workspace/*` navigation, polished auth & system status screens.
> - **FE-B**: Reception, patients, estimates, booking, orders and billing.
> - **FE-C**: Specimens, worklist, results, clinical review and reports.
> - **FE-D**: Masters, employees, permissions, organization and settings.
> - **FE-E**: Dashboard, system administration and final integrated acceptance.
> **Stack:** Next.js 16.5.3 · React 19.3.1 · Strict TypeScript 5.9.3 · Tailwind CSS 4.3.5 · TanStack Query 5.108.7 · React Hook Form 7.93.0 · Zod 4.6.7 · Playwright 1.66.0 · pnpm 12.10.0.
> **Backend baseline:** Generic functional engineering complete through Phase 12 (V91). Phase 13 security/reliability pass completed with open release gates ([PHASE_13_ENGINEERING.md](PHASE_13_ENGINEERING.md)). No backend, migration, auth, clinical, or financial logic changes are part of this roadmap.
> **Companion docs:** [SCREEN_INVENTORY.md](SCREEN_INVENTORY.md) · [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) · [UX_WORKFLOWS.md](UX_WORKFLOWS.md) · [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md)

## Overview

| Phase | Title | Status | Priority | Key Dependencies |
| --- | --- | --- | --- | --- |
| **FE-0** | Existing frontend and UX audit | **Completed (accepted)** | P0 | — |
| **FE-1** | Existing design pilot review and standardization | **Completed (accepted)** | P0 | FE-0 |
| **FE-2** | Shared design system and reusable components (**FE-A**) | **Accepted for continued development** | P0 | FE-1 approval |
| **FE-3** | Application shell and navigation (**FE-A** + **FE-A.1**) | **Accepted for continued development** | P0 | FE-2 |
| **FE-4** | Reception, estimates and booking (**FE-B**) | **Engineering complete, pending senior acceptance** | P0 | FE-3 |
| **FE-5** | Patient management (**FE-B**) | **Engineering complete, pending senior acceptance** | P0 | FE-2, FE-3 |
| **FE-6** | Laboratory Masters and commercial configuration (**FE-D**) | Not started | P1 | FE-2, FE-3 |
| **FE-7** | Billing, payments and financial corrections (**FE-B**) | **Engineering complete, pending senior acceptance** | P0 | FE-3, FE-4 handoff |
| **FE-8** | Specimen management and laboratory worklist | Frontend changes in verification with API gaps open | P0 | FE-3 |
| **FE-9** | Result entry and clinical authorization | Frontend changes in verification | P0 | FE-8 |
| **FE-10** | Reporting, templates and printing | Frontend changes in verification with API gaps open | P0 | FE-9 |
| **FE-11** | Dashboard, administration and permissions | Not started | P1 | FE-2, FE-3 |
| **FE-12** | Integrated UX, accessibility and performance acceptance | Not started | P0 | FE-4 through FE-11 |

> **Sequencing note:** After FE-3, daily-revenue/clinical-path phases (**FE-4, FE-5, FE-7, FE-8, FE-9, FE-10**) take priority over heavy configuration/admin polish (**FE-6, FE-11**) unless parallelized carefully on non-overlapping files.

---

## FE-0 — Existing frontend and UX audit

- **Objective:** Inspect every implemented module under `apps/web/src`, inventory screens, compare backend controllers vs frontend coverage, quantify duplication/defects, and verify baseline tooling.
- **Existing implementation:** Full read-through of core app shell, pilot screens, and all operational modules (`billing`, `catalog`, `dashboard`, `laboratory`, `masters`, `organization`, `patient`, `reception`, `reporting`), plus backend controller mapping.
- **Remaining tasks:** None (keep `SCREEN_INVENTORY.md` updated as later phases land).
- **Dependencies:** None.
- **Employee workflows audited:** All 10 primary workflows documented in [UX_WORKFLOWS.md](UX_WORKFLOWS.md).
- **Acceptance criteria:** Every screen mapped to real source files; verified findings separated from assumptions/unmeasured targets; backend dependencies flagged without implementing workarounds.
- **Verification performed:** `pnpm --dir apps/web typecheck` (exit `0`), Node unit/SSR suite (`52/52` pass), `git diff --check` (exit `0`), read-only Playwright screenshot capture on `http://127.0.0.1:18080`.
- **Progress status:** **Completed (pending senior review).**

---

## FE-1 — Existing design pilot review and standardization

- **Objective:** Evaluate the Login/Reception/Patient design pilot, verify WCAG contrast ratios, design the unified app shell & navigation, reconcile docs conflicts, and create the FE-2..FE-12 roadmap.
- **Existing implementation:** Pilot tokens in [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css), primitives in [`primitives.tsx`](../apps/web/src/components/pilot/primitives.tsx), icons in [`icons.tsx`](../apps/web/src/components/pilot/icons.tsx), and initial redesigns of Login, Reception, and Patient List & Search.
- **Remaining tasks:** Senior review + product owner approval of: token fixes, shell/sidebar structure, URL routing approach, `ConfirmDialog` replacement plan, and backend DTO/UUID enhancement requests.
- **Dependencies:** FE-0.
- **Employee workflows:** Shell switching, keyboard rules, and target evaluation ([UX_WORKFLOWS.md](UX_WORKFLOWS.md)).
- **Acceptance criteria:** Complete `DESIGN_SYSTEM.md`, `SCREEN_INVENTORY.md`, `UX_WORKFLOWS.md`, `FRONTEND_ACCEPTANCE.md`, and `FRONTEND_ROADMAP.md` with accurate existing vs proposed boundaries.
- **Verification performed:** Programmatic WCAG 2.2 luminance checks on all pilot tokens; cross-reference of documentation links; Playwright locator inventory across 21 specs.
- **Progress status:** **Completed (pending senior review & approval).**

---

## FE-2 — Shared design system and reusable components

- **Objective:** Promote the approved monochrome + electric mint design tokens globally, fix pilot CSS/a11y defects, build reusable operational primitives, and consolidate duplicated HTTP/CSRF/MFA utilities.
- **Existing implementation:** Scoped `pilot-theme.css`, `PilotButton`/`PilotBadge`/`PilotAlert`/`PilotEmptyState`, `icons.tsx`, legacy 9-line `components/ui/button.tsx`, legacy slate/blue `globals.css`.
- **Remaining tasks:**
  1. **Fix P0 live-verified CSS cascade bug first:** wrap or scope [`workstation.css`](../apps/web/src/app/workspace/workstation.css#L9-L11) unlayered `button:not(.bg-primary), a` rule (`@apply text-primary`) so it stops overriding `PilotButton` (`Sign in` / `Reset password` currently render `#075985` on `#000000` at **2.78:1 contrast**!) and links/icons inside `.lb-*` screens.
  2. Promote `--lb-*` tokens to `globals.css` `@theme`, add missing tokens (`--lb-success-text`, `--lb-success-border`, `--lb-forest-border`, `--lb-acid-border`, `--lb-danger-hover`, `--lb-divider-hover`, `--lb-disabled-bg`, `--lb-placeholder`), deprecate `--lb-muted-subtle`, fix unlayered `[role="alert"]` color override bug.
  2. Update `UI_UX_GUIDELINES.md` palette line to match approved tokens (with sign-off).
  3. Build/promote shared UI components in `apps/web/src/components/ui/`: `Button` (with `loading` state; keep `PilotButton` alias), `Input`, `Select`, `Textarea`, `Field`, `SearchInput` (`/` shortcut + clear), `DecimalInput` (exact plain string), `Badge`, `Alert`, `Toast` region, `EmptyState`, `Skeleton`, `Tabs` (WAI-ARIA `tablist` + arrow keys + underline/pill variants), `DataTable` (semantic `<table>` + sticky header + `.lb-scroll-region` + pagination footer), `ConfirmDialog` (native `<dialog>`, cancel default focus, explicit verb), `SlideDrawer`, `PageHeader`.
  4. Consolidate `access-reauth.tsx` into pilot-styled `ReauthPrompt` (remove duplicate inline MFA form later in FE-11).
  5. Extend `icons.tsx` with ~15–20 operational inline SVGs.
  6. Extract shared HTTP/CSRF/idempotency client out of `price-draft-preview/api.ts` into `apps/web/src/lib/api/http.ts` (preserving exact-decimal JSON parsing, `X-Context-Revision`, `Idempotency-Key`, and `no-store` semantics — incrementally replacing the 11 duplicated CSRF helpers).
  7. Add `"test"` script (and evaluate `"type": "module"`) in `apps/web/package.json` to eliminate `MODULE_TYPELESS_PACKAGE_JSON` warnings.
  8. Optional: evaluate bundling offline WOFF2 fonts in `apps/web/public/fonts` (check INR `₹` glyph & license).
- **Dependencies:** FE-1 approval.
- **Employee workflows:** Cross-cutting foundation for every screen.
- **Acceptance criteria:** Zero unlayered alert color bug; all primitives pass unit/SSR + contrast checks; `tsc --noEmit`, `next build`, and 52/52 tests pass; existing pilot screens render unchanged or cleaner.
- **Verification requirements:** Unit/SSR tests for `ConfirmDialog`, `Tabs`, `DataTable`, `DecimalInput`, `ReauthPrompt`; visual snapshot checks on `/`, `/login`, and pilot pages; Chromium `foundation`, `session`, `patient`, `reception-live`.
- **Progress status:** **Not started (awaiting FE-1 approval).**

---

## FE-3 — Application shell and navigation

- **Objective:** Replace the flat 13-button landing strip and `useState`-only switching with a persistent, permission-aware desktop workstation shell, slim header, left sidebar, and clean URL/hash routing.
- **Existing implementation:** `staff-shell.tsx`, `workstation.tsx` (540 LOC, 16 `useState` hooks, no sidebar, no routing), `auth-layout.tsx`, `selection.tsx`, `app/page.tsx`.
- **Remaining tasks:**
  1. Fix **`Switch employee` vs `Sign out`** ambiguity ([`workstation.tsx:156-157`](../apps/web/src/features/identity/workstation.tsx#L156-L157)) — clarify intent or combine cleanly in the employee account menu.
  2. Implement proposed persistent **sidebar navigation** (`220px` desktop / `60px` collapsed / drawer `<1024px`) grouped by workflow:
     - **Daily work:** Dashboard · Reception · Patients · Orders · Billing · Specimens · Worklist · Clinical review · Reports
     - **Configuration:** Masters (Catalog, Parameters, Specimens, Packages, Rates, Discounts) · Settings (Lab profile, Branches, Turnaround, Billing settings, Clinical workflow, Report templates)
     - **Administration:** Employees · Roles & Permissions · Audit logs · Jobs · Backup status
  3. Slim persistent **header** (`52–56px`): lab name, active branch pill + inline multi-branch switcher (with dirty-form confirmation), optional `Ctrl+K` quick jump, employee menu (`Lock workstation`, `Switch employee` / `Sign out`).
  4. Add real **Next.js App Router routes** (e.g. `/workspace/reception`, `/workspace/patients`, `/workspace/billing`, `/workspace/specimens`, `/workspace/worklist`, `/workspace/review`, `/workspace/reports`, `/workspace/orders`, `/workspace/masters/...`, `/workspace/settings/...`, `/workspace/admin/...`) with browser Back/Forward, refresh persistence, and safe `403`/redirect guards — keeping `LABSESSION` cookie check and `X-Context-Revision` intact.
  5. Standardize module container widths and unify `key={scope.membershipId}:${scope.branchId}` on MFA-capable routes so fresh TOTP never destroys unsaved form edits.
  6. Polish `auth-layout.tsx` decorative labels (replace `"ISO · LAN"`, `"REV · LOCK"`, `"BRANCH · SCOPED"` with plain non-misleading copy) and align System status (`/`) with pilot tokens and `LabBuddyMark`.
  7. Remember signed-in display name on Lock screen (no PHI) and add password reveal toggle to `Reset` form.
  8. Role-appropriate default landing redirect (e.g. Dashboard if `dashboard.read`, else Reception, else Worklist, else Patients).
- **Dependencies:** FE-2.
- **Employee workflows:** All module switching (`≤ 1 click` from sidebar, meeting the `≤ 2 click` target!), multi-branch switching, workstation lock/unlock, refresh recovery.
- **Acceptance criteria:** [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §§1–5, 8; zero context leakage across branch switch; dirty-form guard blocks accidental route change; sidebar hides unauthorized items.
- **Verification requirements:** `session.spec.ts` + new shell/routing Playwright test (Back/Forward, refresh, dirty guard, branch switch cache clear, mobile drawer, 125% zoom) in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-4 — Reception, estimates and booking

- **Objective:** Refactor the monolithic Reception screen, style `SyntheticBooking`, `SyntheticOrders`, and `SyntheticOrderCancellation`, replace UUID-centric flows with human-readable identifiers & handoffs, and eliminate `confirm()`.
- **Existing implementation:** Pilot-styled `reception.tsx` (**1,219 LOC**), `reception-ui.tsx`, unstyled `synthetic-booking.tsx`, `synthetic-orders.tsx`, `synthetic-specimens.tsx` link, `synthetic-order-cancellation.tsx`.
- **Remaining tasks:**
  1. Decompose `reception.tsx` into focused components (`BookingContextPanel`, `ServiceSearchPanel`, `SelectedBasketPanel`, `EstimateDirectory`, `EstimateComparisonPanel`, `SuccessorReview`).
  2. Replace typed English-substring `notice` check (`reception.tsx:408`) with typed `{ tone, text }` alerts; replace all 9 `confirm()` calls across `reception.tsx` & `synthetic-order-cancellation.tsx` with `ConfirmDialog`.
  3. Modernize `SyntheticBooking` with pilot tokens, readable line/tax/discount summary, clear changed-terms & expiry acknowledgments, and post-booking **next-action buttons** (`Collect payment` → Billing, `View / label specimens` → Specimens, `Open order` → Orders).
  4. Modernize `SyntheticOrders` & `SyntheticOrderCancellation` with semantic `DataTable`, status badges, clean approval lookup UX, and clear whole-order vs item-level explanation.
  5. Consume human-readable estimate/order numbers & patient lookup (pending **senior backend DTO review** — see Section 12 of submission).
  6. Add `ArrowUp`/`ArrowDown` + `Enter` selection in service search results (never auto-confirm booking!).
  7. Gate `"Synthetic draft"` labels behind server mode/capability instead of hardcoding 26× across Reception/Booking/Orders.
- **Dependencies:** FE-3; backend DTO review for human-readable estimate/order numbers & search filters (graceful fallback if phased).
- **Employee workflows:** Pre-registration enquiry/estimate, estimate conversion, returning-patient booking, order tracking & cancellation.
- **Acceptance criteria:** [UX_WORKFLOWS.md](UX_WORKFLOWS.md) §§2.4–2.5; [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md); zero UUID input fields required for routine lookup once backend supports human keys.
- **Verification requirements:** `reception-selection.test.ts`; live Playwright `reception-live.spec.ts`, `reception-access-live.spec.ts`, `reception-adoption-live.spec.ts`, `phase8-booking-live.spec.ts` in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-5 — Patient management

- **Objective:** Decompose `patients.tsx`, fix `PatientMatchesTable` table semantics & alert CSS bug, improve registration speed and duplicate review recovery, and polish embedded history.
- **Existing implementation:** Pilot-styled `patients.tsx` (**940 LOC**) and `patients-ui.tsx`.
- **Remaining tasks:**
  1. Decompose `patients.tsx` into `PatientDirectory`, `PatientProfile`, `PatientForm`, `DuplicateReviewDrawer`, `DoctorDirectory`.
  2. Convert `PatientMatchesTable` to a real semantic `<table>` (`DataTable`) with `ArrowUp`/`ArrowDown` + `Enter` row selection.
  3. Add quick search-type chips (`Name` / `Mobile` / `Patient ID`) and optional debounced prefix search (explicit `Enter` always supported; abort stale requests).
  4. Default first contact row to `MOBILE` in registration form when blank (respecting optional/required policy from backend); dim/clear mutual exclusive DOB vs age fields safely; fix redundant `read || (read && can('patient.notes'))` guard.
  5. Open duplicate candidates in a non-destructive `SlideDrawer` so checking a candidate never threatens to discard unsaved registration inputs; run candidate searches in parallel (`Promise.all`).
  6. Add `"New booking for this patient"` CTA on standalone Patient profile carrying confirmed identity into Reception.
  7. Format visit history timestamps and human-readable labels (replace raw UUIDs when backend DTO supplies numbers); embedded `ReportHistory` automatically upgrades in FE-10 (apply basic container styling early if FE-5 ships first).
  8. Replace 3 `confirm()` calls with `ConfirmDialog`.
- **Dependencies:** FE-2, FE-3.
- **Employee workflows:** Find patient, register new patient, duplicate review, demographic edit, branch history, referring doctor selection.
- **Acceptance criteria:** [UX_WORKFLOWS.md](UX_WORKFLOWS.md) §§2.2–2.3; duplicate warning renders in amber (never overridden to vermilion); screen reader announces all table column headers.
- **Verification requirements:** Live Playwright `patient.spec.ts`, `reception-live.spec.ts`, `phase8-booking-live.spec.ts` + keyboard-only & screen-reader table check in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-6 — Laboratory Masters and commercial configuration

- **Objective:** Unify all 11 ADR-33 Master areas & draft settings under the design system, remove 10+ duplicated style blocks, break up `clinical-draft-editor.tsx` (**1,136 LOC**), and streamline UTC/code/revision workflows.
- **Existing implementation:** `masters-workspace.tsx` (806 LOC), `catalog.tsx` (603 LOC), `clinical-draft-editor.tsx` (1,136 LOC), `parameter-editor.tsx`, `parameter-master.tsx`, `reference-master.tsx`, `specimen-master.tsx`, `container-master.tsx`, `turnaround-settings.tsx`, `live-price-master.tsx`, `price-master-workspace.tsx`, `live-package-master.tsx`, `package-master-workspace.tsx`, `clinical-profile-master.tsx`, `live-discount-master.tsx`, `billing-settings.tsx`.
- **Remaining tasks:**
  1. Connect all 11 Masters areas cleanly (`doctors`, `report-templates`, `roles-permissions` in addition to current 8), remove misleading `"Read-only Masters workspace shell"` header copy, and stop exposing full `contextRevision` UUID in `masters-workspace.tsx`.
  2. Replace plain text sub-tabs (`Parameters`/`Reference Ranges`, `Specimens`/`Containers`, `Packages`/`Clinical Profiles`, `Discount Master`/`Billing Settings`, `Departments`/`Tests`) with shared WAI-ARIA `Tabs`.
  3. Apply `DataTable`, `Button`, `Field`, `DecimalInput`, `Badge`, `Alert`, and `ConfirmDialog` across all live Masters & Settings screens (deleting all local `INPUT_CLASS`/`BTN_*` constants).
  4. Decompose `clinical-draft-editor.tsx` into collapsible sections (`Identity`, `Parameters`, `Specimens`, `Formula preview`, `History & diff`) with jump links and persistent Save/Status footer.
  5. Replace raw UTC ISO string inputs in Discount Master with branch-zone date+time pickers showing stored UTC instant + `Use now`.
  6. Keep exact plain-decimal string invariants, dual-org-grant gates, draft banners, inactive-only protections, and conflict reload (`SR-06`) intact.
  7. Clarify misleading folder names (`price-draft-preview/`, `package-draft-preview/`, `discount-draft-preview/`) only as low-risk rename after `lib/api/http.ts` extraction — **preserve isolated preview tests**.
- **Dependencies:** FE-2, FE-3.
- **Employee workflows:** Configure department, test, reusable parameter/range/specimen/container, package/profile, rate schedule, discount rule, turnaround & billing settings, compare/adopt revisions.
- **Acceptance criteria:** Zero duplicate button/input style constants in Masters; exact-decimal SSR tests remain 100% passing; all draft/unpublished warnings clear.
- **Verification requirements:** All Masters unit/SSR tests + `catalog.spec.ts`, `catalog-drafts.spec.ts`, `catalog-drafts-live.spec.ts`, `commercial-masters-live.spec.ts`, `reusable-parameters-live.spec.ts`, `phase5-integrated-22-live.spec.ts`, `settings-visible-access-live.spec.ts` in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-7 — Billing, payments and financial corrections

- **Objective:** Transform the unstyled single-page `financial-workspace.tsx` into a structured, Stripe-inspired cashier & collections workstation with clear invoice/balance hierarchy, live split-tender tally, and seamless Reception handoff.
- **Existing implementation:** Unstyled `financial-workspace.tsx` (299 LOC).
- **Remaining tasks:**
  1. Split into tabbed workspace (`Invoices & Payments`, `Pending Estimates`, `Issue Invoice`, `Daily Collections`) using WAI-ARIA `Tabs`, accepting deep-link query params (`?invoice=...`, `?estimate=...`, `?order=...`) from Reception & Orders.
  2. Replace invoice list `<ul>` with semantic `DataTable` (Number, Patient/Order if supplied, Amount, Status badge, Actions).
  3. Build clear **Balance Summary Strip** showing `Original`, `Adjustments`, `Billed`, `Paid`, `Refunded`, and prominent `Outstanding due` (currency always displayed, `.lb-tabular`).
  4. Enhance **Record payment** form: default first tender row option, live `"Entered total vs Remaining due"` decimal-safe helper indicator (**display aid only**, server authoritative!), inline receipt download + print button.
  5. Enhance **Financial corrections** (`Refund`, `Adjustment`, `Cancellation`): replace `window.confirm()` with `ConfirmDialog` showing exact amount, target payment/line, invoice version, reason, and MFA status; render invoice lines table/picker instead of bare line number `1..50`; reuse `ReauthPrompt`.
  6. Enhance **Daily collections**: date presets (`Today`, `Yesterday`), method/currency selects, structured KPI cards + per-method `DataTable`, clear `BRANCH_UNFILTERED` note.
  7. Remove raw estimate UUID labels once backend provides estimate numbers/summaries; replace free-text `Employee ID` filter if backend provides employee lookup.
- **Dependencies:** FE-3, FE-4 handoff; backend DTO review for invoice patient/order labels & estimate numbers.
- **Employee workflows:** Estimate quote/issue/PDF, invoice search & issue, partial/split payment, receipt print, MFA-gated refund/adjustment/cancel, daily collections close.
- **Acceptance criteria:** [UX_WORKFLOWS.md](UX_WORKFLOWS.md) §2.5; [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §7 (exact decimal strings, separate billed/collected/refunded/outstanding, `FRESH_MFA_REQUIRED` recovery).
- **Verification requirements:** Live Playwright `financial-workspace-live.spec.ts` + new Reception→Billing handoff check in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-8 — Specimen management and laboratory worklist

FE-C added the specimen queue and custody detail, authorized patient search, label actions and history, and the specimen-to-worklist handoff. The worklist has compact rows, arrow-key navigation, a manual refresh and optional polling. The backlog below records the original phase brief. See [FE-C verification](FRONTEND_ACCEPTANCE.md#fe-c-verification).

- **Objective:** Build fast barcode-first operational queues for phlebotomists and technicians with clear custody chains, label history, overdue/urgent badges, and keyboard row selection.
- **Existing implementation:** Unstyled `synthetic-specimens.tsx` (192 LOC) and `manual-results.tsx` `Worklist` table (lines 75–147).
- **Remaining tasks:**
  1. Modernize `Specimen tracking`: sticky barcode scan bar (auto-focused, lookup only!), filter toolbar (`State` pills, `Urgent only`, date range with branch-zone note), semantic `DataTable` with icon+text custody badges.
  2. Specimen detail panel / drawer: visual lifecycle stepper (`Pending → Collected → Received → Processing → Processed`, plus `Rejected` → `Replacement` link), human-readable patient/sample identity confirmation checklist, event timeline with formatted timestamps, inline **Print label** + **Download label** + **wire unused `GET /{id}/label-history` endpoint**!
  3. Re-use `ReauthPrompt` for MFA-gated reject/process/label actions.
  4. Modernize `Laboratory worklist`: pilot `DataTable`, `Urgent` / `Overdue` / `Returned` / `Ready` / `Blocked` icon+text badges, compact specimen progress chips, `"Last refreshed"` timestamp + pause/resume toggle for 15 s polling, `ArrowUp`/`ArrowDown` + `Enter` row open preserving filter/scroll/focus on return.
  5. Keep barcode `Enter` strictly read-only lookup — never mutate custody on scan.
- **Dependencies:** FE-3; backend DTO review for human-readable patient/order display & confirmation alternative to raw patient UUID on collection.
- **Employee workflows:** Scan → verify identity → collect/receive/process/reject/recollect → label print/history → worklist triage → open result entry.
- **Acceptance criteria:** [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §§3–4, 7; label history visible and accurate.
- **Verification requirements:** Live Playwright `phase8-booking-live.spec.ts`, `phase9-results-live.spec.ts`, `phase9-access-live.spec.ts` in Chromium + Edge.
- **Progress status:** Frontend delivered for isolated verification. Queue summary and status-filter API gaps remain open.

---

## FE-9 — Result entry and clinical authorization

FE-C added a compact parameter sheet, exact-revision confirmations, flags and conflict recovery that retains unsaved input. The backlog below records the original phase brief.

- **Objective:** Deliver a distraction-free, keyboard-first manual result entry sheet and a high-clarity clinical verification/authorization review screen with unmistakable abnormal/critical alerts and zero `window.confirm()`.
- **Existing implementation:** Unstyled `manual-results.tsx` `DraftForm` (lines 163–307) and `clinical-review.tsx` (320 LOC).
- **Remaining tasks:**
  1. **Result entry sheet (`DraftForm`):** sticky clinical identity banner (Patient, Patient No, Order, Specimen No/State, Urgent badge, Draft revision & dirty state), compact parameter `DataTable` (right-aligned numeric input, exact unit, applicable reference range, icon+text `NORMAL`/`ABNORMAL`/`CRITICAL` flag, read-only calculated cell with clear label), formatted revision history drawer showing parameter **labels** (not just codes).
  2. Preserve existing auto-focus, `Enter`-to-next-field (skip `<textarea>`), 350 ms live preview, invalid-field focus, and `Save draft` vs `Submit for verification` separation. Replace all 3 `window.confirm()` calls with `ConfirmDialog` summarizing missing/abnormal/critical values.
  3. **Clinical review queue & case sheet:** pilot `DataTable` with critical/abnormal/urgent/overdue badges and stage tabs (`Pending verification`, `Pending authorization`, `Returned / amendment`, `Authorized`, `All`); sticky case banner with DOB/sex/specimen/workflow revision; highlight changed values vs previous submitted revision; structured formula evidence popover/drawer; clear **Critical communication & acknowledgment** panel paired per critical parameter; replace raw UUID `Revision reference` / actor fallbacks where display names exist; accessible `ConfirmDialog` for `Verify`, `Authorize`, `Combined`, `Return`, and `Amend`.
  4. Move / surface `Clinical workflow settings` from both `Clinical review` and top-level `Settings` hub with pilot form styling and readable model labels.
  5. Keep `ReauthPrompt` inline without losing active review context.
- **Dependencies:** FE-8.
- **Employee workflows:** Enter/preview/save/submit results; review/compare/communicate critical/return/verify/authorize/amend exact revisions.
- **Acceptance criteria:** [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §§3–4, 7; missing values never coerce to `0`; exact revision binding unmistakable.
- **Verification requirements:** Live Playwright `phase9-results-live.spec.ts`, `phase9-access-live.spec.ts` (plus `PHASE9_VERIFY_CONFLICT=true`) and Phase 10 clinical review verification in Chromium + Edge.
- **Progress status:** Frontend delivered for isolated verification.

---

## FE-10 — Reporting, templates and printing

FE-C grouped release candidates by order, added explicit release confirmation and updated the report archive, PDF actions and template fields. The backlog below records the original phase brief.

- **Objective:** Make releasing, previewing, retrieving, amending, and printing immutable PDF reports effortless and reliable, and fix `Report settings` UX bugs.
- **Existing implementation:** Unstyled `reports.tsx` (233 LOC, hardcoded `#1c3b36` button, raw keys as labels, hidden iframe printing).
- **Remaining tasks:**
  1. Style `Reports` with WAI-ARIA `Tabs` (`Authorized results`, `Report history`, `Report settings`); link `Report settings` also from top-level `Settings` hub.
  2. **Authorized results:** group eligible items visually by patient/order so combining tests in one report is obvious; replace raw blocker strings with clean icon+text chips; replace `confirm()` with `ConfirmDialog` listing exact patient, order, items, amendment reason (if any), and immutable-release warning.
  3. **Report history (shared with Patient profile):** semantic `DataTable` (Report No, Patient, Tests, Status badge, Actions: `Print`, `Download`, `Amend`, `Resume`); clear paused-MFA / retry / failed recovery banners; better download filenames (human-readable report number if safe, fallback ID); print feedback message + fallback `"Open PDF"` button if hidden iframe print is blocked.
  4. **Report settings:** fix raw field keys (`heading`, `contact`, `footer`, `left`, `right`, `top`, `bottom`, `font` → proper labeled controls grouped into `Letterhead mode`, `Branding & Assets`, `Page Margins (mm)`, `Release Policy`); fix empty `throw Error()` at line 154 to report exact file-size limits (`240 KB PNG`, `2 MB single-page A4 PDF`); side-by-side preview pane on desktop.
  5. Keep `SYN-` prefix decision aligned with backend mode flag (senior review).
- **Dependencies:** FE-9.
- **Employee workflows:** Release report, amend released report, resume MFA-paused job, search/print/download from `Reports` or `Patient profile`, configure letterhead templates.
- **Acceptance criteria:** [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §§1–3, 6–7; released bytes immutable; `print=true` audited stream preserved; file-size error actionable.
- **Verification requirements:** Live Playwright `reporting-live.spec.ts`, `phase9-results-live.spec.ts` (`PHASE13_LOCAL_ONLY=true`), and MFA-pause resume check in Chromium + Edge.
- **Progress status:** Frontend delivered for isolated verification. Archive status filtering remains open.

---

## FE-11 — Dashboard, administration and permissions

- **Objective:** Replace unstyled Dashboard/Audit/Jobs/Backup tabs and legacy blue Administration screens with a clean, jargon-free operations & access console.
- **Existing implementation:** Unstyled `dashboard.tsx` (116 LOC), legacy-styled `administration.tsx`, `settings.tsx`, `access.tsx`, `access-reauth.tsx`, `discount-restrictions.tsx` (378 LOC), `manage-access.tsx` (726 LOC), `roles-permissions.tsx` (606 LOC).
- **Remaining tasks:**
  1. **Dashboard:** clean KPI strip (overdue > 0 highlighted with icon+danger badge), distinct currency breakdown `DataTable` (`Billed`, `Collected`, `Refunded`, `Net`, `Outstanding`), quick action shortcuts to Reception, Billing, Specimens, Worklist, Clinical review, and Report history.
  2. **Audit tab:** semantic `DataTable`, slide-over inspection drawer, UTC note & date presets, remove raw UUID emphasis where actor metadata becomes available (senior review).
  3. **Jobs tab:** status filter pills, clear retry modal (`ConfirmDialog`) without raw UUID in label, **fix silent empty `catch {}`** on follow-up `reports/{next.id}/generate` POST so users always see accurate queued/error state!
  4. **Backup tab:** clear health card (`Healthy` / `Warning` / `Unknown`), formatted timestamp & human age (`3h ago`), concise offline-operator recovery note.
  5. **Administration (`Lab profile`, `Branches`, `Employees`, `Roles & Permissions`):** remove legacy `bg-sky-100`/`bg-sky-50` classes, replace duplicate MFA prompt in `discount-restrictions.tsx` with shared `ReauthPrompt`, replace raw UTC ISO inputs with date+time picker, simplify `Employees` row actions into primary `Manage access` + secondary menu/drawer, group permissions into readable cards/badges (codes secondary monospace), remove internal jargon (`D-7`, `Legacy V8`, `ACCESS_SCOPE`), fix confusing duplicate `Roles & Permissions` button, replace `confirm()` calls with `ConfirmDialog` showing active-session revocation and branch impact, and improve inline form errors in `settings.tsx`.
  6. Keep `access-inspector/` and ADR-32 preview components isolated (do not mount or waste redesign time on them).
- **Dependencies:** FE-2, FE-3.
- **Employee workflows:** Triage daily operations, investigate audit, retry failed report job, check backup age, configure lab/branch/logo/numbering, enroll employee, manage roles/grants/restrictions with MFA.
- **Acceptance criteria:** [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md); zero jargon in primary headings; zero swallowed job-retry errors; unified `ReauthPrompt`.
- **Verification requirements:** `access-management.test.ts`; live Playwright `dashboard-live.spec.ts`, `administration.spec.ts`, `centralized-access-live.spec.ts`, `settings-visible-access-live.spec.ts` in Chromium + Edge.
- **Progress status:** Not started.

---

## FE-12 — Integrated UX, accessibility and performance acceptance

- **Objective:** Validate the complete modernized LabBuddy workstation end-to-end across browsers, viewports, zoom levels, offline LAN mode, keyboard-only operation, and real-employee task timing.
- **Existing implementation:** Phase 13 synthetic E2E coverage exists across 21 Playwright specs and `PHASE_13_ENGINEERING.md` records Q20 backend latency findings.
- **Remaining tasks:**
  1. Full regression pass of all **21 Playwright `.spec.ts` suites** in both **Chromium** and **Microsoft Edge** against fresh disposable fixtures (including `PHASE13_LOCAL_ONLY=true` offline check).
  2. Keyboard-only end-to-end walkthrough (login → patient → enquiry → booking → payment → specimen → result → review → release → print → amend) plus mid-session permission revocation & MFA expiry recovery.
  3. Responsive & zoom audit (`1440×900`, `1280×720`, `768×1024`, `390×844` auth, `125%` / `150%` zoom).
  4. Accessibility audit: contrast verification, screen-reader spot check on tables/dialogs/tabs/alerts, focus trap & restoration checks, `prefers-reduced-motion`.
  5. Bundle & request-waterfall check (verify zero unnecessary duplicate fetches per row, zero unused large assets, clean `next build --webpack` output, `pnpm audit` clean).
  6. Execute **controlled human task timing session** against [UX_WORKFLOWS.md](UX_WORKFLOWS.md) targets (coordinating with Q20 backend latency tuning if targets miss) and record results honestly.
  7. Update handover docs and sign off visual/UX parity separately from backend/clinical/production release gates.
- **Dependencies:** FE-4 through FE-11; Q20 backend query profiling for sub-500 ms API goals.
- **Employee workflows:** All 10 primary journeys in [UX_WORKFLOWS.md](UX_WORKFLOWS.md).
- **Acceptance criteria:** 100% pass across [FRONTEND_ACCEPTANCE.md](FRONTEND_ACCEPTANCE.md) §§1–10; zero critical/high UX or a11y defects open.
- **Verification requirements:** Full Playwright matrix (Chromium + Edge), `typecheck`, `build`, 52+ unit/SSR tests, `pnpm audit`, offline LAN test, human timing sheet, updated screenshots.
- **Progress status:** Not started.


## FE-A.1 — Light and Dark Theme Implementation (2026-12-31)

- **Status:** ENGINEERING COMPLETE, PENDING SENIOR ACCEPTANCE (tracked separately from outstanding FE-A senior corrections; FE-B has not started).
- **Delivered:** `lib/theme.ts`, `components/theme-provider.tsx`, `components/ui/theme-toggle.tsx`, `SunIcon`/`MoonIcon`/`MonitorIcon`, anti-flash inline `<script>` in `app/layout.tsx`, Tailwind v4 `@theme inline` + `@custom-variant dark` tokens in `globals.css`, `@media print` white-paper reset, dark-mode legacy compatibility mapping for FE-B–E modules, `fixed-dark` login brand panel preservation, `LabBuddyMark` dark-mode fill fix, `theme.test.ts` (SSR/unit), `tests/theme.spec.ts` (Playwright), and updated storage assertions in `session.spec.ts` / `shell-routing.spec.ts`.
- **Verified:** `typecheck` (0), `test` (64/64 passed), `build` (0), `git diff --check` (0), Chromium & Edge theme checks (`externalRequests=0`), WCAG 2.2 AA contrast audit (31/31 pairs `>= 4.5:1`), primary demo frontend refreshed at `http://127.0.0.1:20961/login` with DB and API untouched.
- **Pending:** Real-backend authenticated visual walkthrough of populated operational modules (Reception, Patients, Billing, Worklist/Results, Reports, Settings) and senior acceptance before starting FE-B.


## Consolidated FE-A & FE-A.1 Final Corrections (2026-12-31)

- **Resolved:**
  - `apps/web/tests/theme.spec.ts`: replaced intermediate computed color read with retryable `toHaveCSS()` assertions for dark Sign in button (`rgb(245, 245, 245)` / `rgb(17, 17, 17)`).
  - `apps/web/tests/shell-routing.spec.ts`: fixed strict-mode locator `getByLabel('New password', { exact: true })` so password toggle button does not conflict with input.
  - `apps/web/Dockerfile`: added `COPY --from=build --chown=node:node /app/public ./public` to package locally bundled `InterVariable.woff2` and `Inter-OFL.txt` into standalone builds.
  - `apps/web/src/features/dashboard/dashboard.tsx` & `workstation.tsx`: wired Dashboard/Audit/Jobs/Backup tab switches to URL synchronization (`/workspace/dashboard`, `/workspace/audit`, `/workspace/jobs`, `/workspace/backup`) without needlessly remounting across tab switches; synced active tab on `initialTab` change for Browser Back/Forward.
  - `apps/web/src/features/identity/workstation.tsx` & `app-shell.tsx`: extended `staff-exit` unsaved-work guards to `Lock workstation`, `Switch employee`, `Sign out`, and `System status` link navigation.
  - `apps/web/src/features/identity/app-shell.tsx`: completed mobile drawer accessibility (`role="dialog"`, `aria-modal="true"`, `aria-expanded`, initial focus on Close button, `Tab`/`Shift+Tab` focus trap, `Escape` close with focus restoration to menu button, and body scroll lock).
- **Verified:** `typecheck` (0), `test` (64/64 passed), `build` (0), `git diff --check` (0); live Playwright `tests/theme.spec.ts` & `tests/shell-routing.spec.ts` passed in both **Chromium** (`2 passed, 0 failed, 1 skipped`) and **Microsoft Edge** (`2 passed, 0 failed, 1 skipped`); live `http://127.0.0.1:20961` serves updated `/login` (`200`, `hasThemeInitScript: true`), `/api/v1/health` (`200 {"status":"UP"}`), and `/fonts/InterVariable.woff2` (`200`, `352240` bytes).
- **Remaining before closing authenticated E2E:** Real-backend authenticated Playwright specs (`tests/session.spec.ts:15` and `tests/shell-routing.spec.ts:27`) require a disposable seeded stack with `LAB_TEST_PASSWORD`; primary demo DB on `20958` was preserved untouched.


## FE-B — Reception, Patients, Orders and Billing Redesign (2026-12-31)

- **Status:** PARTIAL ENGINEERING COMPLETE, PENDING DISPOSABLE REAL-BACKEND B01–B30 E2E & SENIOR ACCEPTANCE (FE-C has not started).
- **Delivered:**
  - `apps/web/src/lib/decimal.ts` & `decimal.test.ts`: pure `BigInt` exact-decimal `sumDecimals` / `subtractDecimals` helpers (zero floating-point math).
  - `apps/web/src/features/billing/financial-workspace.tsx`: redesigned dedicated cashier workspace with FE-A `Tabs` (`Invoices`, `Estimates`, `Issue invoice`, `Daily collections`), financial breakdown grid, live exact-decimal running tender total & remaining balance, `ConfirmDialog` replacing native `window.confirm()`, semantic Light/Dark styling, and automatic preselection from handoff props (`initialOrder`, `initialEstimate`, `initialInvoice`).
  - `apps/web/src/features/reception/synthetic-orders.tsx`: upgraded to semantic `DataTable`, status badges (`Active`, `Urgent`, `Partial cancel`, `Cancelled`), specimen readiness card, and one-click `Open in Billing` + `Specimen tracking` handoffs.
  - `apps/web/src/features/patient/patients.tsx` & `patients-ui.tsx`: converted match table to semantic Light/Dark tokens and added `Start booking` handoff from patient profile to Reception.
  - `apps/web/src/features/reception/reception.tsx`: added `initialPatient` preselection and `Open in Billing` handoff from loaded estimates.
  - `apps/web/src/features/identity/workstation.tsx`: in-memory `handoff` state cleared on branch/membership change (never stored in URLs or browser storage).
- **Verified:** `typecheck` (0), `test` (66/66 passed, 10 suites), `build` (0), `git diff --check` (0), Chromium (`2 passed, 0 failed, 1 skipped`) & Edge (`2 passed, 0 failed, 1 skipped`) against live `http://127.0.0.1:20961`, primary demo refreshed (`200` on `/login`, `/api/v1/health`, `/fonts/InterVariable.woff2`).
- **Pending:** Disposable seeded real-backend execution for B01–B30 authenticated Playwright matrix and populated Light/Dark screenshots before starting FE-C.


## FE-B Senior Review Corrections (SR-01–SR-10, 2026-12-31)

- **SR-01 / SR-03 (`reception.tsx`, `synthetic-booking.tsx`):** Upgraded `SyntheticBooking` onto semantic Light/Dark tokens with clear discount/tax/total hierarchy, collapsible UUID references, `Continue to payment` (direct to committed invoice), `Specimen tracking` (filtered to committed order), and `Start new booking` reset; added `Clear patient`, live `BigInt` proposed subtotal (`sumDecimals`), `ConfirmDialog` replacements for native `confirm()`, tighter `1366×768` density, and semantic Light/Dark tokens.
- **SR-02 (`patients.tsx`, `patients-ui.tsx`):** Replaced `bg-[#fff9e6]/70` dark-mode duplicate-review panel defect with `bg-[var(--lb-amber-bg)]`; semantic Light/Dark tokens across visit history and form fields; progressive disclosure for technical references.
- **SR-04 (`synthetic-orders.tsx`, `synthetic-specimens.tsx`):** Order-to-Specimen handoff now passes `orderId` and initializes `SyntheticSpecimens` with `?order=` filtering plus a clearable filter banner.
- **SR-05 (`workstation.tsx`):** One-time handoff consumption (`handoffNonce` + `onConsumed` callbacks) with `handoffTo()` checking `staff-exit` before mutating state; cleared on unrelated navigation, branch/membership change, switch employee, and logout.
- **SR-06 (Technical IDs):** Draft estimate rows show note/item count/date ahead of ID; visit history shows human-readable date/urgency/status with UUIDs inside `<details>`. Remaining DTO gaps documented honestly.
- **SR-07 / SR-08 (Disposable real-backend stack):** Built isolated native PostgreSQL 18 + Java 21 + Next.js stack on ports `21958–21961` (zero impact on primary demo `20958/20959/20961`). Caught and fixed a genuine Browser Back/Forward bug (`router.replace('/workspace')` when authenticated at `/login`). Verified **6/6 PASS in Chromium** (`18.4s`) and **6/6 PASS in Microsoft Edge** (`25.2s`) across `patient.spec.ts`, `session.spec.ts`, `shell-routing.spec.ts` (including Back → Forward → Back!), and `theme.spec.ts`.
- **SR-09 (Visual acceptance):** Captured and visually inspected real authenticated `1366×768` Light & Dark screenshots (`workspace-home`, `patients-directory`, `patient-registration`, `patient-profile`, `patient-duplicate-review`). Caught and fixed `bg-[#fff9e6]/70` duplicate panel cream flash in Dark mode and two `bg-[#ebfff0]/60` opacity modifiers in Reception.
- **SR-10 (Docs & build):** Fixed contradictory status banner & overview table above; `typecheck` (0), `test` (66/66), `build` (0), `git diff --check` (0).


## Reception Visual-Reference Redesign (2026-12-31)

- **Status:** IMPLEMENTED & VISUALLY VERIFIED, PENDING SENIOR ACCEPTANCE (FE-C has not started).
- **Delivered:**
  - `apps/web/src/lib/money.ts` & `money.test.ts`: exact-decimal string currency formatting (`INR` → `₹`, `USD` → `$`, etc., zero floating-point) and `getInitials()`.
  - `apps/web/src/features/reception/reception.tsx`: rebuilt directly against approved visual reference — `Reception` + mint `Demo` badge, `New booking` (default) / `Estimates` / `Today's bookings` underline tabs, zero redundant Back button, inline debounced patient search dropdown (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`) + `+ New patient`, selected patient card with circular soft-mint initials avatar, phone icon + masked mobile, `⇄ Change patient`, inline `Referring doctor (optional)` `<select>` dropdown, `Urgent` checkbox, `Add tests` card with `/` shortcut + `All | Tests | Packages` chips + compact `+ Add` / mint `✓ Added` buttons, sticky `Booking summary` card with count badge, `Subtotal` / `Discount` / `Tax` / bold `Total payable`, full-width primary `Review booking →`, and `Only checking prices? Create estimate` card.
  - `apps/web/src/features/reception/synthetic-booking.tsx`: clean `BookingReviewView` (`← Back to edit` / `Confirm booking`, tightened to fit `1366×768`) and `BookingSuccessPanel` (loads real invoice balance/number via `GET /api/v1/billing/synthetic/invoices/{id}`, `Collect payment`, `Print invoice`, `Collect sample`, `New booking`).
  - `apps/web/src/features/reception/todays-bookings.tsx`: new `Today's bookings` tab inside Reception with `Collect payment`, `Collect sample`, and `Full order history` actions.
  - `apps/web/src/features/patient/patients.tsx`: enriches `PatientChoice` with `ageDisplay`, `sex`, and masked mobile when confirming or starting a booking.
  - `apps/web/src/components/pilot/icons.tsx`: added `PhoneIcon` and `SwapIcon`.
- **Verified:** `typecheck` (0), `test` (68/68 passed, 10 suites), `build` (0), `git diff --check` (0); visually inspected all 8 `1366×768` screenshots (Light & Dark) directly against the approved visual reference.
