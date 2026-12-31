# LabBuddy — Frontend Design Pilot

**Pilot acceptance** — Apply the [workstation rules](UI_UX_GUIDELINES.md) to Login, Reception and Patients. Show keyboard sign-in and branch selection, patient search and return, inline registration and a saved enquiry. Compare effort with the previous path where possible. Preserve focus, permissions, active branch, patient confirmation and existing booking integrations. Report unmeasured [task targets](PRD.md) honestly.

Status: **Promoted into FE-A application-wide design system (pending senior acceptance)**
Scope: **Global tokens & UI primitives (`components/ui/`)**, **Persistent AppShell & `/workspace/*` routing**, **Staff Login & System Status**, **Reception Workspace**, **Patient List & Search**

This pilot has been promoted into the FE-A design system and persistent application shell without modifying backend code, database migrations, authentication/session contracts, authorization rules, API payloads, financial calculations, or unrelated workstation workflows. The P0 unlayered `workstation.css` button color override (`#075985` on `#000000`) and `pilot-theme.css` `[role="alert"]` warning override identified during FE-0/FE-1 have been resolved in FE-A. See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) and [FRONTEND_ROADMAP.md](FRONTEND_ROADMAP.md).

---

## 1. Approved Visual Direction & Colour Palette

A monochrome operational interface with selective electric mint accents—inspired by Shopify's editorial clarity, Linear's precision, Stripe's hierarchy, and Airtable's data density.

| Token | Hex | Semantic Role |
|---|---|---|
| `--lb-ink` | `#000000` | Primary ink, primary buttons, strong focus rings, login editorial surface |
| `--lb-charcoal` | `#1A1A1A` | Primary body text and control foreground |
| `--lb-white` | `#FFFFFF` | Main panel and input surfaces |
| `--lb-soft-grey` | `#F5F5F5` | Secondary backgrounds, segmented control tracks, hover states |
| `--lb-surface-subtle` | `#FAFAFA` | Table headers, filter bars, summary footers |
| `--lb-divider` | `#E6E6E6` | Structural horizontal dividers and panel borders |
| `--lb-divider-strong` | `#D0D0D0` | Input and secondary button borders |
| `--lb-muted` | `#59606A` | Accessible secondary text (darkened from `#6F7680` to maintain ≥4.5:1 contrast on `#FFFFFF` and `#F5F5F5`) |
| `--lb-mint` | `#6BFF91` | Signature LabBuddy brand accent (always paired with `#000000` foreground) |
| `--lb-mint-soft` | `#EBFFF0` | Selected patient/service highlight background |
| `--lb-mint-border` | `#36C95D` | Active/linked identity border |
| `--lb-forest` | `#1C3B36` | Dark green package badge and editorial surface |
| `--lb-acid` | `#BFFF04` | Occasional highlight motif (always paired with `#000000` foreground) |
| `--lb-stone` | `#DFD5CB` | Warm stone editorial accent and draft badge surface |
| `--lb-vermilion` | `#FE432A` | Strong warning accent |
| `--lb-vermilion-text` | `#B8220D` | Accessible error/destructive text on white/soft-vermilion surfaces |

Distribution target: ~75% white/neutral surfaces, ~15% black/charcoal, ~7% mint/forest accents, ~3% secondary accents.

---

## 2. Typography & Spacing

- **Offline-safe font stack** (no external CDN requests):
  - Sans: `"Geist", "Inter", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif`
  - Mono: `"Geist Mono", "Cascadia Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- Monospace + `tabular-nums` applied to patient IDs, estimate UUIDs, test/package codes, revision numbers, and monetary proposals.
- Scale: Login editorial headline `44–56px`; main page headings `24–28px`; section headings `16–18px`; body `14px`; dense tables/labels `12–13px`.
- 4px spacing grid, flat white panels with `1px` `#E6E6E6` borders, `8–10px` radius on controls, `12px` radius on panels, pill radius reserved for status badges and segmented workflow toggles.

---

## 3. Scoped Architecture

- **Theme CSS:** `apps/web/src/app/pilot-theme.css` (imported only in `app/login/page.tsx` and `app/workspace/page.tsx`). All overrides are scoped under `.lb-pilot`, `.lb-login-shell`, `.lb-reception`, and `.lb-patients` so unrelated modules (`catalog`, `masters`, `organization`, `billing`, `specimen`, `order`) keep their existing styling.
- **Reusable primitives (`apps/web/src/components/pilot/`):**
  - `icons.tsx` — `LabBuddyMark` geometric logo + minimal inline SVG icons (zero new dependencies, zero emoji).
  - `primitives.tsx` — `PilotButton` (`primary` / `mint` / `secondary` / `ghost` / `danger`), `PilotBadge` (status pills with icon + text), `PilotAlert` (`info` / `success` / `warning` / `danger`), `PilotEmptyState`.

---

## 4. Redesigned Screens

1. **Staff Login (`features/identity/auth-layout.tsx`, `credentials.tsx`, `selection.tsx`, `staff-shell.tsx`, `workstation.tsx`)**
   - Desktop split-screen: expressive dark precision-grid editorial brand panel (left) with electric mint highlight and original abstract laboratory geometry; quiet white sign-in surface (right).
   - No fabricated stats, testimonials, or certifications.
   - Accessible password show/hide toggle, numeric OTP styling, `autoComplete` compatibility, busy/disabled states, MFA unlock, password reset, and branch selection all preserved.
   - Collapses to a compact mobile brand bar above the form on `<1024px`.
   - Authenticated `Branch` workspace now uses a wide `max-w-[1440px]` header shell with organization/branch context and session controls (`Lock workstation`, `Switch employee`, `Sign out`).

2. **Reception Workspace (`features/reception/reception.tsx`, `reception-ui.tsx`)**
   - Compact header with `Back to workspace`, synthetic draft pill, unsaved-changes badge, `Estimate settings`, and segmented `New booking` / `Enquiries and estimates` toggle.
   - POS-style 2-column desktop layout:
     - Left: booking/enquiry context bar (clearly differentiating patient-linked booking vs patient-free enquiry), referring doctor chip, `Urgent` toggle, service search + department filter with dense rows, and comparison panel (`Estimate revision comparison`).
     - Right (sticky on desktop): ordered `Selected tests` panel with overlap alerts, proposed price/revision metadata (never calculating authoritative totals in frontend), change flags, estimate note/save/cancel controls, and untouched Phase 8 `<SyntheticBooking>` / preview actions.
   - Below: `Draft Estimates` directory with compact filter bar, status filter, scrollable results list, and expandable `Estimate revision history`.

3. **Patient List & Search (`features/patient/patients.tsx`, `patients-ui.tsx`)**
   - Segmented navigation (`Patient directory` / `Referring doctors`), primary `Register patient` action, `Selection mode` pill when embedded inside Reception.
   - Clean search bar (`Search by` select + `Find a patient` input + `Search` button) and result count badge.
   - Airtable/Attio-inspired `PatientMatchesTable` with sticky header, monospace patient IDs, masked mobile numbers, duplicate review pills (`Review match`), keyboard focus outlines, and horizontal scroll region on narrow screens.
   - Consistent styling for Patient profile, branch history details, Referring doctors directory, and Register/Edit patient form with duplicate-patient review flow.

---

## 5. Preserved Functionality & Accessibility

- Every existing API path, DTO, Zod schema, query key, mutation, `Idempotency-Key`, CSRF token fetch, `X-Context-Revision` header, session lock broadcast, unsaved-change prompt, duplicate-patient detection, and permission gate is preserved verbatim.
- All Phase 8 integration hooks (`<SyntheticBooking>`, `synthetic/bookings/availability`, `Prepare estimate conversion`, `Order history`, `Specimen tracking`, `Billing`, `visit.read` branch history) remain intact.
- Exact accessible names, headings, and status text relied upon by existing Playwright tests (`session.spec.ts`, `patient.spec.ts`, `reception-live.spec.ts`, `phase8-booking-live.spec.ts`) are preserved.
- Accessibility: WCAG 2.2 AA-oriented contrast (`#59606A` muted text, `#B8220D` error text, black text on mint/acid), visible 2px focus rings, icon+text status badges (no color-only signaling), keyboard-accessible scrollable regions, and `prefers-reduced-motion` support.

---

## 6. Known Limitations & Rollout Notes

- **Live backend E2E & screenshot capture:** Running Docker-backed Compose stacks and live Playwright specs requires Docker access (not available on the Windows host PATH in this session). Run the README disposable Compose stack and Playwright suite before production pilot approval.
- **Uncommitted concurrent work:** `workstation.tsx`, `reception.tsx`, and `patients.tsx` already contained uncommitted Phase 8 changes from parallel development; all were preserved carefully in place. Reconcile carefully before merging.
- **Next steps after pilot approval:** Extend `.lb-pilot` tokens and `components/pilot/` primitives incrementally to `Billing`, `Specimen tracking`, `Order history`, `Catalog`, `Masters`, and `Administration`, and promote shared primitives into `components/ui/`.
