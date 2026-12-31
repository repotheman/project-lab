# LabBuddy — Employee UX Workflows & Usability Targets

> **Status:** Updated after **FE-A** implementation (31 December 2026). Primary module navigation is now **1 click** via the persistent collapsible sidebar under `/workspace/*`. Remaining module workflow optimizations belong to **FE-B through FE-E**.
> **Evidence caveat:** Provisional time targets below are **unmeasured design goals** until timed with real staff using the [TESTING_STRATEGY.md](TESTING_STRATEGY.md) protocol. Automated Playwright runtimes and Phase 13 HTTP latencies are cited separately and **never** substituted for human task timing.

---

## 1. Evaluation of Proposed Usability Targets vs PRD & Phase 13

| Proposed Target | PRD Baseline ([PRD.md](PRD.md)) | Current Friction / Bottleneck | Backend Latency Context ([Phase 13 Q20](PHASE_13_ENGINEERING.md)) | Status |
| --- | --- | --- | --- | --- |
| Find an existing patient within **5 s** | `< 5 s` (first input → correct patient identified) | Extra `Search by` dropdown click; requires pressing `Search` button (no debounced prefix); `ArrowUp`/`ArrowDown` missing | Patient number search warm p95: **890 ms** (target `< 500 ms` open) | **Unmeasured** (human); API > target |
| Register a routine new patient within **30 s** | `45–60 s` full new-patient booking (incl. 1 test) | Contacts require clicking `+ Add contact` before mobile field appears; DOB vs age inputs stay simultaneously active; duplicate check threatens dirty form discard | Not isolated in Q20 | **Feasible as sub-task**; unmeasured |
| Prepare a routine estimate within **30 s** | `10–20 s` blank enquiry → saved 1-test draft estimate | Draft estimate works from Reception POS, **but** issuing/downloading an estimate PDF forces navigating to Billing and picking a raw **UUID** from a dropdown | Catalog warm p95: **789 ms**; Quote warm p95: **1,392 ms** (target `< 500 ms` open) | **Unmeasured** (human); PRD ceiling is stricter (`10–20 s` draft!) |
| Returning-patient booking & payment within **60 s** | `20–30 s` booking only; `< 60 s` through payment | After confirming booking in Reception, user must click `Back to workspace` → `Billing` → search/pick invoice → `Add tender` → `Record payment` with **no direct handoff link**! | Booking warm p95: **3,123 ms** (target `< 500 ms` open) | **At risk** until Reception → Billing handoff & Q20 API latency improve |
| Open an existing report for printing within **3 clicks** | `< 5 s` search → authorized released doc displayed | Today: Workspace → `Reports` (1) → `Report history` (2) → type/search → `Print` (3) works for simple case, **except** if user lands on `Authorized results` first it takes extra switches; Patient profile embeds unstyled `ReportHistory` | Foreground single report sample: **704 ms** (PDF p95 mix unmeasured) | **Meets click budget** (when starting from sidebar), unmeasured in seconds |
| Navigate between primary modules within **2 clicks** | Compact persistent left nav ([UI_UX_GUIDELINES.md](UI_UX_GUIDELINES.md)) | **Currently fails:** opening any module hides all navigation! Every switch requires `Back to workspace` (1) → target button (2), plus sub-hub jumps for Masters/Settings take **3–4 clicks** | Client-side state | **Fixed in FE-3** (persistent sidebar = **1 click**) |
| Enter routine results using keyboard-first interaction | Logical `Tab`, `Enter` moves fields, never commits | `ManualResults` already focuses first input and uses `Enter` to advance fields! Gaps: worklist has no `ArrowUp`/`ArrowDown` row selection; `window.confirm()` breaks dialog keyboard flow; parameter save/submit lacks shortcut hint | Worklist warm p95: **2,814 ms** (target `< 500 ms` open) | **Partially met**; complete in FE-8 / FE-9 |

> **Recommendation:** Align the estimate target with PRD (`10–20 s` for blank draft estimate; `30 s` only if counting quote + issue + print preview). Treat all targets as provisional until human-timed runs are completed after FE-12 and Q20 backend tuning.

---

## 2. Core Employee Journeys

### 2.1 Sign In, Context Selection & Session Switching
- **Current path:** `/login` → enter username/password/(OTP) → auto-skips picker if 1 scope, else choose lab + branch → flat 13-button workstation landing strip.
- **Friction identified:**
  - `Switch employee` and `Sign out` execute identical `onLogout` logic ([`workstation.tsx:156-157`](../apps/web/src/features/identity/workstation.tsx#L156-L157)).
  - Multi-branch switch (`Change location`) discards current screen context entirely.
  - Refreshing browser loses active module (no URL route).
  - Lock screen hides which employee was signed in.
- **Target path (FE-3):** `/login` → auto-route to role-appropriate default module (e.g., Reception, Worklist, or Dashboard) via persistent URL route → switch branches via persistent top-bar switcher (with dirty-form confirmation and scoped cache clear). Clarify `Switch employee` vs `Sign out` (or consolidate with explicit lock/sign-out menu).

### 2.2 Find Existing Patient
- **Current path:** Workspace → `Patients` → choose `Search by` dropdown → type query → click `Search` / press `Enter` → click matching row → Patient profile.
- **Friction identified:**
  - Requires choosing `Search by` explicitly when a single smart input or quick radio chips (`Name` / `Mobile` / `ID`) would save a click (while preserving server-side bound search criteria!).
  - `PatientMatchesTable` is not a semantic `<table>` and lacks `ArrowUp`/`ArrowDown` navigation.
  - Standalone Patient profile has no `"New booking for this patient"` action to jump straight into Reception with the patient pre-selected.
- **Target path (FE-5):** Sidebar `Patients` (1 click, `/` auto-focuses search) → enter term (or scan ID) + `Enter` → `ArrowDown` + `Enter` opens profile → optional `"Start booking"` handoff carries confirmed patient identity into Reception.

### 2.3 Register Routine New Patient (with Duplicate Safety)
- **Current path:** `Patients` → `Register patient` → fill `Full name` → fill DOB or age tuple → click `+ Add contact` → select `MOBILE` → type number → `Save patient`. On duplicate conflict: alert + candidates list + reason input + `Confirm distinct record`.
- **Friction identified:**
  - Most labs require or capture a mobile number on every registration, yet zero contact rows appear by default (extra click).
  - Unlayered `[role="alert"]` turns amber duplicate-warning text vermilion red.
  - Opening a candidate profile to verify duplicates triggers `confirm('Discard unsaved changes?')` and risks losing entered form data.
  - Sequential `for` loop queries name + each mobile separately instead of parallel `Promise.all`.
- **Target path (FE-5):** Default first contact row to `MOBILE` (only empty-ignored if lab policy marks mobile optional — do not violate backend validation!). Disable/dim the opposite branch when DOB vs observed age is populated. Render duplicate candidates in a **side-by-side read-only peek drawer** so staff never lose unsaved registration inputs.

### 2.4 Pre-Registration Enquiry & Estimate
- **Current path (split across 2 modules!):**
  1. Workspace → `Reception` → switch to `Enquiries and estimates` → search/add tests → `Save draft estimate`.
  2. To quote/issue/download PDF: `Back to workspace` → `Billing` → pick **raw estimate UUID** from dropdown → `Review estimate quote` → `Confirm estimate issuance` → `Download estimate PDF`.
- **Friction identified:**
  - Split workflow forces leaving Reception and hunting for a UUID in Billing!
  - Draft Estimates list & heading display raw UUIDs (`Estimate {uuid}`, `Open {uuid}`).
  - Creator filter asks for `Account UUID`.
  - `confirm()` used for adopting current configuration and cancelling drafts.
- **Target path (FE-4 & FE-7):** Keep `New enquiry estimate` in Reception with human-readable estimate number/code (pending backend DTO review). Add a direct `"Issue / quote estimate"` handoff button opening the exact estimate pre-selected in Billing (or inline modal drawer) — zero UUID copy-paste! Never collect money from estimate screens.

### 2.5 Returning-Patient Booking → Payment → Sample Labels
- **Current path (disconnected 3-module hop!):**
  1. Workspace → `Reception` → `New booking` → `Find or register a patient` → search → open profile → `Confirm patient for booking` → add tests → `Review booking quotation` → `Confirm synthetic booking` (shows **3 raw UUIDs**!).
  2. `Back to workspace` → `Billing` → find invoice (manual search/pick) → `Add tender` → pick method, amount, reference → `Record payment` → download PDF.
  3. `Back to workspace` → `Specimen tracking` → hunt for **order UUID** in queue → open specimen → `Generate label` (downloads PDF).
- **Friction identified:**
  - Zero cross-links after booking confirmation! Staff must exit twice and match raw UUIDs across 3 modules.
  - `SyntheticBooking` dumps `Visit`, `Order`, `Invoice` UUIDs instead of human-readable numbers and next-action buttons.
  - Payment form shows no live remaining-balance tally as split tenders are entered.
  - Collection confirmation requires **manually typing/pasting raw patient UUID**.
- **Target path (FE-4 → FE-7 → FE-8):**
  - Booking confirmation panel shows **human-readable Visit / Order / Invoice numbers** + direct CTAs: **`Collect payment`** (opens Billing pre-focused on that invoice) and **`View / label specimens`** (opens Specimen tracking pre-filtered to that order).
  - Pre-fill a single tender row defaulting method picker + remaining due amount placeholder on click.
  - **Preserve patient identity & explicit confirmation safeguards** at every step; never silently commit charges or collect specimens via repeated `Enter`.

### 2.6 Specimen Collection, Rejection & Recollection

**FE-C workflow:** Open **Collect sample** from the confirmed booking, scan a barcode, or choose a patient in authorized search. Open the sample and enter the patient number and label number to confirm identity. Record the applicable custody action. Trace replacement links and check **Label history** from the selected sample. The audit bullets below describe the earlier screen.
- **Current path:** Workspace → `Specimen tracking` → scan/type barcode or filter by raw Order/Patient UUID → click specimen → pick action → manually type `Confirm patient identifier` (UUID!) + `Confirm sample number` → pick rejection reason if rejecting → `Record specimen action`.
- **Friction identified:**
  - Phlebotomists cannot realistically type a 36-char patient UUID per tube!
  - Unstyled list hides urgent/rejected status and sample event chronology.
  - Backend `label-history` endpoint is unused.
- **Target path (FE-8):** Auto-focus barcode scan field; show confirmed patient banner (Name + Patient No + Sample No + Tube/Material); require explicit identity verification checkbox/scan match against human-readable Patient No (pending backend contract check on whether UUID stays internal); show `Label history` tab and inline print preview trigger.

### 2.7 Laboratory Worklist → Result Entry → Submission

**FE-C workflow:** Open **Laboratory worklist** from a received or processing specimen to carry its sample number into the search. Check requirements before opening the test. Save the values, review the server evaluation and explicitly confirm submission. When a newer revision appears, review it using **Reload latest**. Discarding unsaved values requires confirmation.
- **Current path:** Workspace → `Laboratory worklist` → filter/scan barcode → click `Open {testCode}` → `Enter` moves through result inputs → auto-evaluates preview (350 ms debounce) → `Save draft` → `window.confirm` → `Submit for verification`.
- **What already works well:** Auto-focuses first editable input, `Enter` advances fields (skipping `<textarea>`), dirty `beforeunload` guard, focus restoration to launching worklist button on return, live server-side calculation preview, and explicit separation of `Save draft` vs `Submit for verification`!
- **Friction identified:**
  - Worklist lacks visual urgency/overdue/critical chips, `Last refreshed` indicator, pause toggle for 15 s polling, and `ArrowUp`/`ArrowDown` row focus.
  - `window.confirm()` breaks keyboard smoothness on submit/discard/reload.
  - Parameter codes shown instead of labels in revision history.
- **Target path (FE-8 / FE-9):** Keep existing keyboard mechanics verbatim, wrap in pilot `DataTable`, add sticky clinical identity banner (Patient, Age/Sex, Order, Specimen, Urgent, Revision), color+text+icon flags (`NORMAL`/`ABNORMAL`/`CRITICAL`), and accessible `ConfirmDialog` summarizing flagged/critical/missing values before submission.

### 2.8 Clinical Verification, Critical Communication & Authorization

**FE-C workflow:** Open the matching test from the verification or authorization queue. Review the saved values, specimen evidence and exact revision. Confirm the named decision, and re-verify MFA if prompted. An eligible result gives staff with release access a direct link to the patient's report queue.
- **Current path:** Workspace → `Clinical review` → filter queue → click `Review {testCode}` → inspect table/formulas → expand prior decisions → enter reason if returning/amending/communicating → click decision button → MFA prompt if required → `Next result` / `Back to queue`.
- **What already works well:** `Next result` queue progression, focus moved to heading on open and restored on back, blocked action explanations in plain language, and inline MFA recovery without losing case context.
- **Friction identified:**
  - Unstyled critical-result communication fieldsets; raw `Revision reference {uuid}` and parameter codes.
  - Previous-submitted comparison column shows value only when changed, without clear `↑`/`↓` delta highlight.
  - Workflow settings buried inside `ClinicalReview` instead of linked from `Settings`.
- **Target path (FE-9):** Structured split/stacked clinical review sheet with sticky patient + exact revision + specimen custody header, highlighted `CRITICAL` / `ABNORMAL` rows with paired inline `Communicate → Acknowledge` checklist, and clear `ConfirmDialog` before `Authorize` / `Return` / `Amend`.

### 2.9 Report Release, History & Printing

**FE-C workflow:** Select eligible results for one order, review the rendered pages and confirm release. **Report history** shows generation status, dates and amended or superseded releases. Use **Download** or **Print** to request the archived private PDF.
- **Current path:** Workspace → `Reports` → `Authorized results` (check items → `Preview report` → inspect PNG pages → `confirm()` → `Release report` → optional MFA resume) OR `Report history` → search → `Print` / `Download` / `Amend`.
- **Friction identified:**
  - `ReportHistory` shows `SYN-{number}` and downloads as `report-{uuid}.pdf`.
  - Hidden `<iframe>` printing gives no feedback ("Sent to print dialog" / popup-blocked fallback).
  - Template settings use raw object keys (`heading`, `left`, `top`, etc.) as labels and swallow file-size error details.
  - `Authorized results` does not visually group items by order/patient, even though mixed-order checkboxes disable automatically.
- **Target path (FE-10):** Group ready items by patient/order; show release eligibility checklist cleanly; structured `Report settings` with readable labels, exact file-size limits, and side-by-side layout preview; one-click `Print` / `Download` from both `Reports` sidebar and `Patient profile` (reusing the same pilot-styled `ReportHistory` component).

### 2.10 Administration, Access Grants & MFA Step-Up
- **Current path:** Workspace → `Administration` → `Employees` → row action links (`Edit`, `Manage Access`, `View grants`, `Discount restrictions`, `Assign roles`) → 5-tab `Manage Access` or 4-tab `Roles & Permissions` → `confirm()` + MFA prompt.
- **Friction identified:**
  - Overlapping legacy (`View grants`, `Assign roles`, `Roles`) vs D-7 (`Manage Access`, `Roles & Permissions`) entry points create confusion.
  - Technical jargon exposed (`D-7`, `ACCESS_SCOPE`, `Legacy V8`, `Authority v{n}`).
  - Raw permission codes concatenated with commas instead of grouped badges with human labels.
  - Two separate MFA prompt UIs (`access-reauth.tsx` and inline form inside `discount-restrictions.tsx`).
- **Target path (FE-11):** Unified `Employees` row drawer/detail with role badge summary and single `Manage access` action (internally selecting D-7 vs legacy read-only/edit mode without jargon); human-readable grouped permissions; single shared `ReauthPrompt`; structured `ConfirmDialog` showing exact added/removed permissions and active-session revocation impact.


## FE-B Cross-Module Handoffs (2026-12-31)

All handoffs pass strictly through in-memory React state inside `workstation.tsx` and clear immediately when branch or membership context changes (never written to URLs or browser storage):
- **Patients profile → Reception:** `Start booking` opens Reception with the selected patient prelinked and booking mode active.
- **Reception (loaded estimate) → Billing:** `Open in Billing` opens Billing on the `Estimates` tab with that estimate preselected.
- **Orders → Billing:** `Open in Billing` opens Billing with the selected order/invoice preselected.
- **Orders → Specimen tracking:** `Specimen tracking` switches directly to Specimen tracking.


## FE-B One-Time Handoff Lifecycle (SR-05, 2026-12-31)

All cross-module handoffs run through `handoffTo()` in `workstation.tsx`:
1. Checks cancelable `staff-exit` **before** mutating handoff state (cancelling navigation preserves the active task completely).
2. Target module consumes its handoff prop once on mount (`onInitialPatientConsumed`, `onHandoffConsumed`, `onInitialOrderConsumed`) without remounting (`handoffNonce` key).
3. **Booking → Billing (`Continue to payment`):** opens Billing directly to the committed invoice (`initialInvoice`).
4. **Booking / Orders → Specimens (`Specimen tracking`):** opens Specimens filtered to `?order={orderId}`.
5. **Finishing a booking (`Start new booking`):** resets patient, doctor, urgency, and selections cleanly.
6. Unrelated navigation, branch change, membership change, switch employee, and logout clear all handoff state immediately.
