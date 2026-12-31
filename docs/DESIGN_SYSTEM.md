# LabBuddy — Design System & Standardization Spec

> **Status:** **FE-A implemented (pending senior acceptance)** — 31 December 2026.
> **Authority:** Approved monochrome + electric mint design system promoted from [FRONTEND_DESIGN_PILOT.md](FRONTEND_DESIGN_PILOT.md) into [`globals.css`](../apps/web/src/app/globals.css), [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css), [`workstation.css`](../apps/web/src/app/workspace/workstation.css), and [`apps/web/src/components/ui/`](../apps/web/src/components/ui/).
> **Typography update:** `Inter` variable font (`InterVariable.woff2`, SIL OFL 1.1) is now bundled locally under `apps/web/public/fonts/` with zero external CDN requests and full Unicode / `₹` support. (`apps/web/Dockerfile` note: ensure `COPY --from=build --chown=node:node /app/public ./public` is added before next Docker image rebuild so standalone mode serves `/fonts/InterVariable.woff2`.)

Every token and component rule distinguishes:
- **Approved (existing):** Already defined in [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css) or [`primitives.tsx`](../apps/web/src/components/pilot/primitives.tsx).
- **Proposed (FE-2):** Recommended addition, promotion, or defect fix awaiting approval.

---

## 1. Visual Identity & Distribution

Monochrome, high-density operational UI with selective electric mint accents:
- Shopify-inspired editorial clarity on authentication surfaces.
- Linear-inspired precision, crisp `1px` borders, and low visual noise.
- Stripe-inspired tabular hierarchy for money, revisions, and totals.
- Airtable-inspired dense, scannable operational tables.

**Surface ratio target (approved):** ~75% white/neutral surfaces · ~15% black/charcoal · ~7% mint/forest accents · ~3% secondary accents (`stone`, `acid`, `vermilion`, `amber`).

---

## 2. Colour Tokens

### 2.1 Approved Existing Tokens ([`pilot-theme.css`](../apps/web/src/app/pilot-theme.css))

| Token | Hex | Semantic Role | Verified Contrast (WCAG 2.2) |
| --- | --- | --- | --- |
| `--lb-ink` | `#000000` | Primary buttons, strong focus rings, key IDs, login brand panel | 21.00:1 on `#FFFFFF` |
| `--lb-charcoal` | `#1A1A1A` | Primary body text, headings, control foregrounds | 17.40:1 on `#FFFFFF` |
| `--lb-white` | `#FFFFFF` | Main panel, table cell, and input surfaces | — |
| `--lb-soft-grey` | `#F5F5F5` | Secondary backgrounds, segmented control tracks, hover states, disabled inputs | — |
| `--lb-surface-subtle` | `#FAFAFA` | App canvas, table headers, filter bars, summary footers | — |
| `--lb-divider` | `#E6E6E6` | Structural dividers and panel borders | — |
| `--lb-divider-strong` | `#D0D0D0` | Input and secondary button borders | — |
| `--lb-muted` | `#59606A` | Secondary text, metadata, table column headers | 6.35:1 on `#FFFFFF` · 6.09:1 on `#FAFAFA` · 5.83:1 on `#F5F5F5` |
| `--lb-muted-subtle` | `#6F7680` | **Audit warning:** fails AA on `#F5F5F5` | 4.59:1 on `#FFFFFF` · **4.21:1 on `#F5F5F5`** |
| `--lb-mint` | `#6BFF91` | Signature brand accent (always paired with `#000000` text) | 16.34:1 (`#000000` on `#6BFF91`) |
| `--lb-mint-hover` | `#52F07B` | Hover state for mint buttons | 14.11:1 (`#000000` on `#52F07B`) |
| `--lb-mint-soft` | `#EBFFF0` | Selected row/patient/service highlight, active branch pill fill | 10.23:1 with `#14472A` |
| `--lb-mint-border` | `#36C95D` | Active/linked identity border | UI border accent |
| `--lb-forest` | `#1C3B36` | Dark green package badge ink, clinical/brand accent surface | 12.15:1 (`#FFFFFF` on `#1C3B36`) |
| `--lb-forest-soft` | `#EAF2F0` | Forest badge background (e.g. `PACKAGE`, `Mobile`) | 10.68:1 (`#1C3B36` on `#EAF2F0`) |
| `--lb-acid` | `#BFFF04` | Occasional highlight motif (always with `#000000` text) | 17.52:1 (`#000000` on `#BFFF04`) |
| `--lb-stone` | `#DFD5CB` | Warm stone editorial accent and draft border | — |
| `--lb-stone-soft` | `#F6F2EE` | Draft badge and restricted-notes card surface | — |
| `--lb-vermilion` | `#FE432A` | Strong warning/invalid border accent (**never small text**) | **3.47:1 on `#FFFFFF`** (non-text/large only) |
| `--lb-vermilion-text` | `#B8220D` | Accessible error/destructive text | 6.42:1 on `#FFFFFF` · 5.83:1 on `#FFF1EE` |
| `--lb-vermilion-soft` | `#FFF1EE` | Danger button/badge/alert fill | — |
| `--lb-vermilion-border` | `#F5B4AA` | Danger button/badge/alert border | — |
| `--lb-amber-bg` | `#FFF9E6` | Warning/caution banner and badge fill | — |
| `--lb-amber-border` | `#E5C65C` | Warning/caution border | — |
| `--lb-amber-text` | `#6E5000` | Warning/caution text | 7.10:1 on `#FFF9E6` |

### 2.2 Proposed Token Additions & Fixes (FE-2)

Already used as hardcoded hex inside [`primitives.tsx`](../apps/web/src/components/pilot/primitives.tsx) or needed for standardization, but missing from `pilot-theme.css`:

| Proposed Token | Hex | Reason |
| --- | --- | --- |
| `--lb-success-text` | `#14472A` | Formalize text color used in `PilotAlert` success and active branch pill (10.23:1 on `#EBFFF0`) |
| `--lb-success-border` | `#8EE5A4` | Formalize success alert border |
| `--lb-forest-border` | `#BDD4CF` | Formalize `forest` badge border |
| `--lb-acid-border` | `#9CD100` | Formalize `acid` badge border |
| `--lb-danger-hover` | `#FFE4DE` | Formalize `PilotButton` `danger` hover |
| `--lb-divider-hover` | `#A8A8A8` | Formalize `PilotButton` `secondary` hover border |
| `--lb-disabled-bg` | `#D4D4D4` | Formalize disabled primary button background (check contrast: `#59606A` on `#D4D4D4` is 4.29:1 — acceptable for disabled controls, or darken to `#4A5058` for >=4.5:1) |
| `--lb-placeholder` | `#666E78` | Replace inline `#7A828C` (3.89:1) and `#9AA1AA` placeholders so hints stay legible |
| Deprecate `--lb-muted-subtle` | — | Use `--lb-muted` (`#59606A`) on all light surfaces including `#F5F5F5` |

### 2.3 CSS Layer & Token Promotion Defect Fixes (FE-2)

1. **P0 live-verified bug — unlayered `workstation.css` overrides ALL pilot button/link colors:** [`workstation.css`](../apps/web/src/app/workspace/workstation.css#L9-L11) applies unlayered `:where(.workstation) button:not(.bg-primary), :where(.workstation) a { @apply text-sm font-semibold text-primary underline-offset-4 hover:underline; }`. Because `PilotButton` uses `bg-black` (not `bg-primary`) and Tailwind v4 utilities live inside `@layer utilities`, unlayered `text-primary` (`#075985`) **wins the cascade**. Verified in live screenshots of `/login`: **`Sign in` and `Reset password` buttons render `#075985` dark blue text on `#000000` black (`2.78:1` contrast — severe WCAG AA failure)**, and `Forgot password?`, `System status`, `Back to sign in`, and the password-reveal eye icon all turn legacy `#075985` blue. The same selector hits `.lb-pilot`, `.lb-reception`, and `.lb-patients` buttons/links because [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css#L65-L67) only resets `text-decoration: none`, not `color`. **Fix in FE-2:** wrap legacy rules in `@layer base` or `:not(.lb-pilot ...)` and remove legacy `text-primary` override once tokens are promoted.
2. **Unlayered `[role="alert"]` override bug:** [`pilot-theme.css`](../apps/web/src/app/pilot-theme.css#L121-L125) forces `color: var(--lb-vermilion-text)` on `.workstation .lb-* [role="alert"]`. Because unlayered CSS beats Tailwind v4 `@layer utilities`, a `PilotAlert` with `tone="warning" role="alert"` (such as the duplicate-patient warning in [`patients.tsx`](../apps/web/src/features/patient/patients.tsx#L874-L876)) has its `#6E5000` amber text overridden to `#B8220D` vermilion. Fix by scoping the legacy rule or giving `PilotAlert` explicit tone styling via CSS variables/data-attributes.
3. **Global promotion:** Move `--lb-*` tokens to `:root` / `@theme` in [`globals.css`](../apps/web/src/app/globals.css) (replacing legacy `#075985` blue defaults once FE-2 is approved), and delete the 13 duplicated local `INPUT_CLASS` / `BTN_PRIMARY` / `BTN_SECONDARY` / `BTN_CLASS` / `ACTION_BUTTON_CLASS` constants across feature files.
4. **Reference tokens, not hex literals:** Update [`primitives.tsx`](../apps/web/src/components/pilot/primitives.tsx) and `auth-layout.tsx` to reference `var(--lb-*)` tokens via Tailwind `@theme` utilities instead of hardcoded hex strings.

---

## 3. Typography

- **Approved font stack (offline-safe, zero CDN calls):**
  - Sans: `"Geist", "Inter", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif`
  - Mono: `"Geist Mono", "Cascadia Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Audit finding:** No `apps/web/public` directory or local `.woff2` files exist yet; Windows renders `"Segoe UI"` / `"Cascadia Mono"`.
- **Proposed (FE-2, optional):** Evaluate bundling WOFF2 weights of Geist or Inter + Geist Mono locally (with Indian Rupee `₹` glyph and Indic-script fallback verification) in `apps/web/public/fonts` only if license, offline build size, and rendering consistency across Linux/Windows workstations justify it. Otherwise keep system stack explicitly documented.
- **Numerals:** Apply `.lb-mono` (`tabular-nums`) to patient IDs, sample barcodes, order/invoice/estimate numbers, test/parameter codes, revision numbers, and timestamps. Apply `.lb-tabular` to monetary amounts, counts, and numeric result values (right-aligned in tables).
- **Scale:**

| Role | Size / Weight | Line Height / Tracking | Notes |
| --- | --- | --- | --- |
| Login editorial headline | `44–56px` / `600` | `1.04` / `-0.035em` | Auth split panel only |
| Page title (`h1`/`h2`) | `22–26px` / `600` | `1.2` / `-0.025em` | Compact to preserve operational space (avoid `>28px` inside workspace) |
| Section heading (`h3`) | `15–16px` / `600` | `1.3` / `-0.015em` | Panel headers |
| Card / sub-section (`h4`) | `13–14px` / `600` | `1.35` | Right rail, table toolbar |
| Body / form input | `14px` / `400` | `1.45` (`20px`) | 8+ hour readability |
| Dense table cell / control label | `12–13px` / `400–500` | `1.35` | Keep primary identifiers `12–13px` semibold |
| Badge / column header | `11px` / `500–600` | `1.25` / `+0.01em` to `+0.05em` | Uppercase only for short table headers |

---

## 4. Spacing, Layout & Density

- **Grid unit:** `4px` base (`gap-1` 4px, `gap-2` 8px, `gap-3` 12px, `gap-4` 16px, `gap-5` 20px, `gap-6` 24px).
- **Approved container widths:** Currently `max-w-[1440px]` inside `Branch`; some legacy modules clamp to `max-w-5xl` or `max-w-6xl`, causing width jumps on switch.
- **Proposed shell layout (FE-3):** Full-viewport desktop workstation frame:
  - Fixed/sticky compact left sidebar (`220px` expanded, `60px` icon-only collapsed on `<1280px` or by user toggle, slide-over drawer on `<1024px`).
  - Slim persistent top bar (`52–56px` height) with active lab/branch selector, optional global context slot/quick search trigger, employee avatar/menu (`Lock workstation`, `Switch employee`, `Sign out`), and connection/sync indicator where relevant.
  - Main content area: fluid up to `1600px` for dense worklists and POS grids, `max-w-5xl` only for focused forms (e.g. Lab profile, New patient), `px-4 sm:px-6 py-4`.
- **Density modes (proposed, FE-2):** Standard operational density by default (`36–40px` control height, `36–44px` table rows, `py-2.5 px-3` table cells). Compact row padding (`py-1.5`) allowed in parameter result-entry grids.

---

## 5. Border Radius & Elevation

- **Approved radii:**
  - `--lb-radius-control: 8px` (inputs, selects, `sm`/`md` buttons; `10px` on `lg` primary submit buttons).
  - `--lb-radius-panel: 12px` (top-level panels, cards, drawers).
  - `--lb-radius-pill: 9999px` (status badges and segmented mode toggles only).
- **Elevation (flat-first):**
  - Default panels: `0` shadow, `1px solid var(--lb-divider)`.
  - Sticky rails/headers: `1px` border divider, opaque background (`#FFFFFF` / `#FAFAFA`), optional `0 1px 2px rgba(0,0,0,0.04)`.
  - Proposed modals/drawers/popovers/toasts (FE-2): `0 12px 32px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)` plus `1px solid var(--lb-divider)`. Never drop-shadow ordinary table rows or metric tiles.

---

## 6. Core Components & Standardization

### 6.1 Buttons
- **Approved ([`primitives.tsx`](../apps/web/src/components/pilot/primitives.tsx)):** `PilotButton` with `primary`, `mint`, `secondary`, `ghost`, `danger`; sizes `sm` (`min-h-8`), `md` (`min-h-9.5`), `lg` (`min-h-11`).
- **Proposed (FE-2):** Promote to [`apps/web/src/components/ui/button.tsx`](../apps/web/src/components/ui/button.tsx) (replacing the 9-line legacy blue button) and keep `PilotButton` as a re-export alias during migration so pilot screens do not churn. Add optional `loading` prop (`aria-busy`, spinner icon, disabled duplicate-submit protection).
- **Placement rule:** Primary action at top-right of page headers or bottom-right of forms/sticky summaries; secondary actions precede destructive actions; destructive actions use `danger` tone and sit visually separated.

### 6.2 Inputs, Selects, Forms & Validation
- **Approved:** `1px solid var(--lb-divider-strong)`, `8px` radius, `focus-visible:outline-2 outline-black outline-offset-1`, `aria-invalid="true"` turns border `--lb-vermilion`.
- **Proposed (FE-2):** Create shared `Field`, `Input`, `Select`, `Textarea`, `SearchInput` (with leading icon, `/` shortcut badge, clear button), `DateInput`, `DecimalInput` (string-preserving plain decimal input — **never** `type="number"` for money or exact clinical decimals!), and `FormSection` components.
- **Label rule:** Persistent labels always above controls (never placeholder-only labels, never raw schema field keys like `heading`, `left`, `top`).
- **Validation rule:** Link field errors with `aria-describedby` + `role="alert"` (plain language, actionable next step); keep entered safe values on error; focus first invalid field on submit.
- **UTC timestamp rule (proposed FE-6):** Replace raw `"YYYY-MM-DDTHH:MM:SSZ"` text inputs in Discount Master and Restrictions with branch-timezone date+time pickers displaying the stored UTC instant alongside a clear `Use now` button.

### 6.3 Tables & Data Grids
- **Defect found in pilot:** [`PatientMatchesTable`](../apps/web/src/features/patient/patients-ui.tsx#L48-L57) uses `<div aria-hidden="true">` headers over `<ul><li><button>` rows, breaking screen reader column associations.
- **Proposed `DataTable` standard (FE-2):**
  - Always use semantic `<table>`, `<thead>`, `<th scope="col">`, `<tbody>`, `<tr>`, `<td>`.
  - Wrap wide tables in `.lb-scroll-region` (`overflow-x-auto`, `tabIndex={0}`, `role="region"`, `aria-label`).
  - Sticky `<thead>` (`bg-[#FAFAFA]`, `border-b border-[#E6E6E6]`).
  - Numeric/monetary columns right-aligned with `.lb-tabular`; codes/IDs use `.lb-mono`.
  - Left `3px` electric mint hover/focus accent bar (adopted from pilot `PatientMatchesTable`).
  - Standard footer: record range/count + `Previous` / `Page N` / `Next` (server-paged).
  - Never hide units, abnormal/critical flags, or balances on narrow widths; scroll horizontally inside labeled region instead.
  - Row selection via click or `Enter` on focused row button; `ArrowUp`/`ArrowDown` supported in high-volume queues (worklist, review, patient lookup).

### 6.4 Dialogs, Drawers & Confirmations
- **Audit finding:** **37** `window.confirm()` / `confirm()` calls across **16** files block the event loop, look jarring, cannot set default focus on Cancel, and cannot display structured identity/amount/diff summaries.
- **Proposed `ConfirmDialog` & `SlideDrawer` (FE-2):**
  - Native accessible `<dialog>` or focus-trapped `role="dialog" aria-modal="true"` (zero new dependencies required; native `<dialog>` supports `showModal()`, `Escape`, backdrop, and inert background offline!).
  - **Clinical/financial irreversible actions** (result submission, authorization, release, amendment, refund, cancellation, branch/role deactivation, MFA-sensitive access changes): always display explicit patient/order/invoice/role identity, version or exact amount, effect, required reason input where applicable, explicit action verb, and **default focus on Cancel**.
  - **Routine non-destructive saves:** no success modal; use inline status banner or subtle toast.
  - **Side drawers:** inspect audit events, revision histories, specimen event timelines, or quick help without navigating away from the queue.
  - **Unsaved changes:** custom in-app discard dialog for SPA navigation + `beforeunload` for browser close/reload.

### 6.5 Notifications & Status Banners
- **Approved:** `PilotAlert` (`info`, `success`, `warning`, `danger`) with icon + text.
- **Proposed (FE-2):**
  - Replace ad-hoc string sniffing (e.g. `reception.tsx:408` `notice.includes('could not')`) with typed `{ tone, text, action? }`.
  - Add lightweight non-blocking **toast region** (`aria-live="polite"`, bottom-right, auto-dismiss for transient `info`/`success` only; `warning`/`danger` persist inline until dismissed or resolved).
  - Clinical/financial errors **never** auto-dismiss.
  - Inline error recovery always offers a clear action (`Reload latest`, `Retry unchanged`, `Verify MFA`, `Back to workspace`).

### 6.6 Status Badges & Clinical/Financial Flags
- **Approved:** `PilotBadge` (`neutral`, `mint`, `forest`, `warning`, `danger`, `stone`, `acid`) — always **icon + text** (never color-only).
- **Proposed canonical semantic mapping (FE-2):**

| Domain | Status / Flag | Tone | Icon + Label Rule |
| --- | --- | --- | --- |
| General | `DRAFT`, `INACTIVE` | `stone` | Clock / dashed icon + `Draft` / `Inactive` |
| General | `ACTIVE`, `READY`, `RELEASED`, `CONFIRMED` | `mint` or `forest` | Check circle + exact state |
| Clinical | `NORMAL` | `neutral` | Text `Normal` (quiet) |
| Clinical | `ABNORMAL` (High/Low) | `warning` | Triangle/arrow + `Abnormal` / `High` / `Low` |
| Clinical | `CRITICAL` | `danger` | Bold triangle + `CRITICAL` (reinforced border) |
| Clinical | `URGENT` / `OVERDUE` | `danger` | Alert + `Urgent` / `Overdue` |
| Specimen | `PENDING_COLLECTION`, `COLLECTED`, `RECEIVED`, `PROCESSING`, `PROCESSED` | `neutral` / `stone` / `forest` / `mint` | Explicit stage text |
| Specimen | `REJECTED`, `CANCELLED` | `danger` | Alert + `Rejected` / `Cancelled` |
| Billing | `PAID` / `SETTLED` | `mint` | Check + `Settled` |
| Billing | `PARTIAL` / `UNPAID` / `PENDING` | `warning` | Clock + `Partial` / `Due` |
| Billing | `REFUNDED` / `CANCELLED` | `danger` | Alert + `Refunded` / `Cancelled` |
| Auth/Mode | `Active branch`, `MFA required` | `mint` (active), `warning` (MFA) | Dot/shield + text |
| Environment | Synthetic/dev draft banner (env-gated!) | `stone` / `warning` | Clear single banner only when backend flags synthetic/draft mode |

### 6.7 Icons
- **Approved ([`icons.tsx`](../apps/web/src/components/pilot/icons.tsx)):** Custom `LabBuddyMark` + minimal 20×20 inline stroke SVGs (`strokeWidth="1.75"`, `aria-hidden="true"`). Zero external icon CDN or emoji.
- **Proposed (FE-2):** Extend `icons.tsx` (15–20 additional operational icons: `Receipt`, `Flask`, `Barcode`, `Printer`, `Download`, `ClipboardCheck`, `LayoutDashboard`, `Users`, `Key`, `History`, `Server`, `ChevronDown`, `ChevronRight`, `PanelLeft`, `Refresh`, `Menu`, `Check`, `Copy`, `Calendar`). Do **not** add a new icon package unless approved.

### 6.8 Tabs & Segmented Controls
- **Audit finding:** All existing tab bars (workstation sub-tabs, `ManageAccess`, `RolesPermissions`, `Dashboard`, `Reports`, `Catalog`, `Patients` segmented toggle) use plain `<button>` without `role="tablist"`, `role="tab"`, `aria-selected`, or arrow-key navigation.
- **Proposed (FE-2):** Shared `Tabs` (underline style for multi-tab workspaces, pill segmented style for binary switches like `New booking` / `Enquiries and estimates`) implementing WAI-ARIA `tablist`/`tab`/`tabpanel` with `ArrowLeft`/`ArrowRight`, `Home`/`End`, and roving `tabIndex`.

### 6.9 Reusable MFA Step-Up Prompt
- **Audit finding:** [`access-reauth.tsx`](../apps/web/src/features/organization/access-reauth.tsx) uses legacy blue styling, and [`discount-restrictions.tsx`](../apps/web/src/features/organization/discount-restrictions.tsx#L227-L244) duplicates it inline.
- **Proposed (FE-2):** Consolidate to one pilot-styled `ReauthPrompt` (inline panel or modal wrapper) with clear 5-minute validity notice, password reveal toggle, numeric 6-digit OTP input, error recovery, and zero loss of parent unsaved form state (use stable `key={`${scope.membershipId}:${scope.branchId}`}` across all MFA-capable modules!).

---

## 7. Keyboard Interactions

Clinical queues use the shared table, button and badge components. Give urgency, critical flags and rejected samples a text label alongside the semantic color. Keep patient and specimen identity visible on desktop. At narrow widths, keep the summary in reading order and let the parameter table scroll in its named region.

Use `ConfirmDialog` for result submission, clinical decisions, specimen rejection or replacement, and release. Show the corresponding patient and test, sample or revision. Focus Cancel first. Result fields use Enter to advance, with multiline observations retaining normal Enter behavior.

| Shortcut / Key | Behavior | Safety Guard |
| --- | --- | --- |
| `/` | Focus primary search input (when focus is outside inputs/textareas/selects/contentEditable/dialogs) | Never steals typing |
| `Tab` / `Shift+Tab` | Logical DOM order across filters, rows, fields, actions | Visible `2px` black focus ring (`outline-offset: 2px`) |
| `Enter` | Selects focused candidate/row, advances to next result field in manual result entry (except `<textarea>`), submits search or login | **Never** silently charges, collects a specimen, authorizes, or releases a report |
| `ArrowUp` / `ArrowDown` | Navigate queue/search rows where implemented | Selection highlight only; no mutation |
| `ArrowLeft` / `ArrowRight` | Navigate `role="tablist"` tabs | Preserves unsaved-change guard |
| `Escape` | Close non-committing dialog, drawer, or popover and restore focus to trigger | Does not discard dirty forms without prompt |
| `Ctrl+K` (proposed, FE-3) | Optional permission-aware quick module jump palette | Never reveals unauthorized modules or patient data |
| Barcode scanner `Enter` | Lookup/focus matching specimen/report only | Confirm patient + sample identity explicitly before mutating |

---

## 8. Responsive Breakpoints

Primary target is **desktop operational workstations** (`1280px–1920px`, Chrome & Edge), with usable fallbacks:

| Breakpoint | Width | Layout Behavior |
| --- | --- | --- |
| `xl` (large desktop) | `>= 1280px` | Expanded left sidebar (`220px`), 2-column POS/review grids (`1fr` + `400–430px` sticky rail) |
| `lg` (laptop/compact desktop) | `1024px–1279px` | Collapsed or toggleable sidebar (`60px`/`220px`), 2-column POS grid with tighter rail (`360–390px`) |
| `md` (tablet landscape) | `768px–1023px` | Slide-over sidebar drawer, stacked single-column panels, labeled horizontal table scroll regions |
| `< md` (narrow/mobile) | `< 768px` | Auth split collapses to compact dark brand bar; workstation remains accessible for emergency lookup/status with stacked cards and horizontal table scrolling |

Zoom check: must remain fully usable at **125%** and **150%** browser zoom without clipped buttons or overlapping headers.

---

## 9. Accessibility Baseline (WCAG 2.2 AA-Oriented)

- Text contrast >= **4.5:1** (`--lb-muted` `#59606A`, `--lb-vermilion-text` `#B8220D`, `--lb-amber-text` `#6E5000`, `--lb-success-text` `#14472A`, `#000000` on `--lb-mint`/`--lb-acid`).
- Non-text UI borders/icons >= **3:1** where conveying state; never rely on color alone (always icon + text label).
- Visible `:focus-visible` ring (`2px solid #000000`, `outline-offset: 2px`) on every interactive element.
- Semantic HTML: one `<h1>` per page, logical heading order, `<table>`/`<th scope="col">` for tabular grids, `<fieldset>`/`<legend>` for option groups, `<label htmlFor>` or wrapping `<label>`.
- Live announcements: `role="status"` (`aria-live="polite"`) for routine saves/loading; `role="alert"` for errors/validation blockers.
- Focus restoration: closing dialogs, drawers, or returning from detail views (like `ManualResults` / `ClinicalReview`) restores focus to the launching row button.
- Motion: `@media (prefers-reduced-motion: reduce)` disables non-essential transitions (already in `pilot-theme.css`, preserve globally).
- Print: `print:hidden` on app chrome/navigation/buttons where printable views exist; clinical reports & estimates always stream backend PDFs, never DOM-scraped HTML.
- No compliance assertion: WCAG 2.2 AA-oriented engineering targets do not constitute a formal third-party accessibility certification.


## FE-A.1 — Light, Dark, and System Theme Tokens (Added 2026-12-31)

Three modes are supported: **Light** (default for users without a saved preference), **Dark** (calm charcoal surfaces, never pure black wash), and **System** (follows `prefers-color-scheme`). Switching is immediate, persists only the non-sensitive `labbuddy-theme` key in `localStorage`, syncs across tabs (`storage` event + `BroadcastChannel`), and runs an inline blocking init script before paint to prevent theme flash.

| Semantic Token | Light (`:root` / `[data-theme="light"]`) | Dark (`.dark` / `[data-theme="dark"]`) |
| --- | --- | --- |
| `--lb-app-bg` | `#FAFAFA` | `#101113` |
| `--lb-surface` | `#FFFFFF` | `#181A1D` |
| `--lb-surface-elevated` | `#FFFFFF` | `#212428` |
| `--lb-sidebar-bg` | `#FFFFFF` | `#141618` |
| `--lb-charcoal` (primary text) | `#111111` | `#F5F5F5` |
| `--lb-muted` (secondary text) | `#59606A` | `#A8AFBA` |
| `--lb-divider` (border) | `#E6E6E6` | `#303338` |
| `--lb-primary-bg` / `--lb-primary-fg` | `#000000` / `#FFFFFF` | `#F5F5F5` / `#111111` |
| `--lb-mint` (brand accent) | `#6BFF91` | `#6BFF91` |
| `--lb-hover-bg` | `#F3F4F6` | `#25282D` |
| `--lb-input-bg` | `#FFFFFF` | `#1D2024` |
| `--lb-placeholder` | `#666E78` | `#8E96A3` |
| `--lb-success-text` / `--lb-mint-soft` | `#14472A` / `#EBFFF0` | `#86EFAC` / `#13261C` |
| `--lb-vermilion-text` / `--lb-vermilion-soft` | `#B8220D` / `#FFF1EE` | `#FCA5A5` / `#2B1615` |
| `--lb-amber-text` / `--lb-amber-bg` | `#6E5000` / `#FFF9E6` | `#FCD34D` / `#2A2210` |
| `--lb-info-text` / `--lb-forest-soft` | `#1C3B36` / `#EAF2F0` | `#A7D7CE` / `#152422` |

- **WCAG 2.2 AA:** All 31 verified foreground/background pairs exceed `4.5:1` (`5.16:1` minimum on placeholders, `13.57:1`–`21:1` on primary controls and brand accents).
- **Printing:** `@media print` forces `color-scheme: light`, white background (`#FFFFFF`), and dark text (`#111111`). Backend-rendered PDFs, invoices, receipts, estimates, and archived reports are unaffected by browser theme selection.
- **Fixed brand surfaces:** `data-lb-surface="fixed-dark"` preserves the editorial login brand panel across both themes, and `LabBuddyMark` keeps its `#111111` background with `#6BFF91` flask in both themes.

- **Docker standalone packaging:** `apps/web/Dockerfile` copies `/app/public` into `./public` so `InterVariable.woff2` and `Inter-OFL.txt` remain self-hosted offline in production containers.

- **Exact-decimal display utility (FE-B):** `apps/web/src/lib/decimal.ts` provides `BigInt`-backed `sumDecimals` and `subtractDecimals` for live display-only tender totals and remaining balances in Billing. Server calculations remain authoritative.
