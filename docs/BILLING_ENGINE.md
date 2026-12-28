# Billing and reconciliation

The Phase 7 synthetic ledger uses branch-scoped immutable documents, invoice events and exact issued lines. Totals derive from the original invoice and posted entries. Synthetic quote digest confirmation, protected access and bound correction evidence apply before commit. See the [Phase 7 engineering review](PHASE_7_BILLING.md).

Phase 6 compares exact saved and proposed price revisions. Explicit adoption creates a new draft revision. Existing rates and discount configuration are summarized in the [Phase 7 readiness inventory](PHASE_7_READINESS.md). Q22 and operational financial semantics remain gated.

Phase 6 draft enquiries store synthetic test selections and exact configuration revisions. Protected Billing Settings can store proposed validity and document metadata under its existing inheritance rules. [Phase 7](PHASE_7_BILLING.md) completed isolated synthetic issuance through V53. Q22 and operational issuance remain open.

Canonical proposed financial rules for [booking and ledger commands](API_SPECIFICATION.md). The PRD requires decimal arithmetic, immutable transactions and authorization. Examples illustrate arithmetic only. Q08 and Q09 require independent validation of supported methods and separate laboratory approval of actual settings. Q10 still governs issuance. See [open questions](OPEN_QUESTIONS.md).

## Commercial configuration boundary

Develop typed rate, tax, discount and settlement mechanisms with clearly labeled synthetic scenarios. The following example algorithms and calculation order remain proposals. No jurisdiction, customer price, tax rate, scale, method, category, precedence or overlap option is a built-in customer default.

The [Masters architecture](ADR-33.md) separates effective-dated organization rates, permitted branch variation and explicit customer or corporate categories from ledger operations. Select exactly one approved rate per eligible item using a validated precedence policy. Missing, overlapping or incompatible inputs block pricing. Test both tax bases, package overlaps, explicit decimal rounding modes and allocation conservation. Snapshot every applied revision and result. A laboratory can select only supported, validated methods. No setting can relax refund caps, double-capture prevention, transaction locks or immutable invoice history. V21 pricing remains private.

## Estimates before registration (P0, canonical lifecycle)

A quote is a transient calculation. An estimate is a saved branch document. An invoice is issued only with a booking. Reuse steps 1–5 below for calculation. Step 6 applies exclusively to booking. No estimate reserves a price, test slot or invoice number. No receipts, clinical results, samples, debts, collections or visits arise from an enquiry.

1. Require estimate.create, catalog.read and price.read. Accept optional name and mobile even when registration requires mobile. Never match or create a patient automatically. Allow discarding unsaved input. A saved DRAFT is editable by version, has a UUID and no issued number. Require a nonempty selection and validated terms to issue.
2. Reprice on issue and compare quoteDigest. Recheck discount.apply and evidence. Refuse stale terms until reviewed. Allocate an independent branch ESTIMATE counter, capture server issue time, configured validity and absolute expiresAt, branding, enquirer fields, selected versions, packages, originating price entries, discount, tax breakdown and totals. Persist ISSUED, immutable lines, audit and replay together. No assumed validity duration. Editing settings cannot alter issued terms.
3. At server time greater than or equal to expiresAt an unconverted ISSUED record is effectively EXPIRED. Use the same predicate for list filtering, detail, print and conversion, independent of cleanup jobs. Record expiry-driven decisions in audit. DRAFT, ISSUED and EXPIRED may be cancelled with estimate.cancel and a reason. CANCELLED and CONVERTED are terminal. A cancelled booking cannot revive its estimate.
4. On agreement, select or register a confirmed patient separately. Load the estimate with estimate.read. Recompute the original selection through the booking quote service. Show old and current terms side by side. Require explicit agreement for every conversion and separate confirmation of expiry or changed versions, composition, prices, tax or discount. Never substitute inactive tests. Resolve unavailable selections by reviewed replacement estimate. No expired price guarantee or discount carryover without fresh authority.
5. Use POST /bookings only. Require estimate.convert and all normal booking grants. Reserve replay key first, lock estimate before creating any order, check scope, state and expected version, then recheck validity, discount and quote under configuration locks. Bind confirmation to estimate, exact reviewed terms and expiry state. If anything changes after preview return 409 without booking, require new review. A valid confirmation of expired terms allows EXPIRED → CONVERTED at current terms. Never allow a DRAFT to convert.
6. Commit the booking, one conversion link, actor, patient agreement evidence, confirmation flags, final digest and audit together. Preserve originals even if final invoice differs. Rollback leaves the estimate available and no booking rows. Same-key replay returns original authorized outcome. Different-key competitor loses with 409. Collect payment separately. Closing reports count only posted invoice and tender events.

Grant estimate.read for history and private PDF access. Audit create, edit, issue, access, cancellation and conversion with references and actor, omitting contact values. Q08–Q10 govern finance policy. Q21 governs retention of retries. [Report rendering](REPORT_ENGINE.md) governs document output.

## Quote to issue

1. Select active published test versions or expand a package into pinned items. Proposed price resolution uses latest effective matching branch entry then organization entry for the target and currency, with revision breaking same-time ties. Reject missing, ambiguous or stale prices. Charge package once and link all included items to that line. Block ambiguous overlapping selections until reviewed.
2. Quote without reserving numbers. Include target versions, price entry, applicable tax policy, approved discount and currency in server digest. Recompute at confirmation. If changed return conflict with fresh quote requiring explicit confirmation.
3. Check discount.apply and approved amount, scope, actor, reason, limit and validity. Fixed discount cannot exceed eligible gross. Percentage must be within 0–100 and lab cap. Proposed one discount without stacking. Allocate invoice discount proportionally across eligible gross lines, round down to minor units then distribute residual units by descending fractional remainder and stable line ID. Reject positive discount against zero basis. Store allocation and evidence.
4. Proposed exclusive example uses line gross less discount plus applicable tax. Inclusive pricing must separate included tax before adding components back, never add it twice. Configure effective treatment per service/package and jurisdiction, inclusive flag, taxable basis, component rates, exemptions and rounding stage. No fallback to zero or one universal rate. Require reviewed package allocation for mixed treatment. Preserve policy version, basis, components and displayed amounts.
5. Use BigDecimal from strings and finite NUMERIC. Proposed currency scale from approved currency configuration, exact addition and multiplication, explicit division precision and HALF_UP at approved component boundaries, sum rounded components once. Reject excess tender precision. Test exact ties, proportional remainders and negative reversals. Example at two decimals only, 1.005 becomes 1.01 under this proposal. Validate precision and tax rounding before use.
6. Commit visit, order, items, DRAFT → ISSUED invoice, immutable lines and links, planned samples, audit and replay record together. Lock branch invoice counter by approved series and period. Enforce unique formatted number, never reuse issued or cancelled numbers. Freeze seller, patient billing identity, time zone, currency, service labels and calculations. Print original from snapshot, corrections separately. No guarantee of gapless numbering.

## Balance definitions

For one invoice let I be original issued total, A signed posted adjustments, P successful recorded payments and R posted refunds. Exclude drafts. Never aggregate unlike currencies.

Measure | Computation | Meaning
---|---|---
Original billed | I | Issuance even if later reversed
Adjusted billed | I + A | Current charge after documented corrections
Collected | P | Cash, UPI, card or bank transfer entries
Refunded | R | Separate positive reversals of particular payments
Net collections | P − R | Cash movement recorded across all methods
Outstanding | I + A − (P − R) | Remaining receivable under proposed no-credit model

Require 0 ≤ R ≤ P and 0 ≤ net ≤ adjusted billed at commit under proposed policy. No negative receivable silently clipped. Credit means unpaid balance. Derive PAID for zero due, UNPAID for positive due and zero net, otherwise PARTIALLY_PAID. Display CANCELLED lifecycle separately and exclude cancelled rows from active debt. Zero-value treatment subject to review.

## Collections and corrections

- Payment is separate from booking. Recover uncertain outcomes with the same key. Require payment.collect, one stable tenderId per leg and applicable external reference. Enforce branch tender uniqueness even across keys. Proposed unique confirmed method/reference within approved provider scope, investigate duplicates before new cash entry. Separate genuine cash transactions cannot be distinguished without preserving receipt intent. No gateway or settlement claim.
- Lock order if needed, then invoice, payments in ID order and counters. Check expected invoice version, recompute sums after waiting, reject stale or over-limit requests. Append all split legs or none with distinct receipts. Increment invoice version, persist replay and audit in same transaction. No mutation of previously posted rows.
- refund.approve requires documented reason and operator approval evidence bound to payment and amount. Limit to lesser of unrefunded original tender and remaining approved refundable amount, accounting for previous use under lock. Require positive amount. A payment reversal alone reopens debt. A service reduction needs a separate adjustment. Never infer one from the other.
- Eligibility for item cancellation depends on processing, specimen, clinical and financial history. Require order.cancel and correction authority. Lock items and affected invoice. Preserve observations and history. If approved, append linked line deltas, cancel eligible item, stop only unused pending samples, record events. Do not prorate a package cancellation without policy. For paid services an approved refund may precede reduction only if independently valid. Otherwise require a reviewed combined transaction and API extension before enabling that case. Block unresolved credit or settlement.
- Full cancellation requires invoice.cancel, approved reason, no unresolved net payment, complete reversing entries and lifecycle event. Retain original. For incorrect issued charges use authorized adjustment or required credit document and linked reissue after format review. Never overwrite issued invoice, payment or refund. Record actor, branch, time, references, approval, reason, old/new sums, correlation and replay identity for issue, discount, payment, refund, adjustment and cancellation.

## Worked synthetic ledger

Assume approved example with no applicable tax, package 800 plus standalone 200 and authorized 10% discount. Gross 1000, allocations 80 and 20, issued 900. A fixed 100 on the same basis would produce the same total.

Event | Adjusted billed | P | R | Net | Due
---|---:|---:|---:|---:|---:
Issue | 900 | 0 | 0 | 0 | 900
Cash 300 and UPI 200 | 900 | 500 | 0 | 500 | 400
Card 400 | 900 | 900 | 0 | 900 | 0
Approved reversal of 100 from card | 900 | 900 | 100 | 800 | 100
Approved charge reduction of 100 | 800 | 900 | 100 | 800 | 0

A further card refund of 301 exceeds remaining 300 even before policy checks. Two clients racing to collect the last 400 must produce at most one posting.

## Daily close

Use branch local midnight to next local midnight as instants, persist posting date and offset context. Group issue and adjustment flows by their posting dates, payments and refunds by their own dates and original tender method. Show original billed, adjustments, gross receipts, refunds, net and closing outstanding separately. Reconcile opening debt + issues + adjustments − collections + refunds = closing debt. A refund on a later day may make that day's net negative. Compare receipts to drawer and external statements, record discrepancies and escalate without editing history. [Test matrix](TESTING_STRATEGY.md) covers races and rollback.

## Approved retry policy

Apply [ADR-25 transport rules](API_SPECIFICATION.md) alongside permanent tender, conversion and receipt constraints. Require fresh authentication for refund approval. Unknown cash outcomes require receipt reconciliation before any new intent.

## Phase 5A.1 target — approved design, pending implementation

Financial authority, employee ceilings and branch policy all apply. A mandate cannot authorize collection. Validate approved price, tax, currency, replay, refund and ledger invariants independently. No numeric example in the access design establishes commercial terms. Q08 and Q09 remain open. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## V41 generic Billing Settings metadata & non-operational simulation

Approved Decision A adds `billing.settings.read` (`ORDINARY`) and `billing.settings.manage` (`PROTECTED`, fresh TOTP `<= 300s`). `billing_settings_config` stores versioned organization defaults and org-enabled branch overrides for payment method definitions, currency code/display labels, generic tax category metadata (zero tax rates), workflow flags, and minimal linked rate-category/discount-definition IDs.

- **Inheritance:** `BRANCH_OVERRIDE` (when `branch_override_allowed` and non-inherited branch head bound to exact parent) → `ORGANIZATION_DEFAULT` → `UNRESOLVED`. Restoring inheritance appends an immutable `inherited = true` branch revision.
- **Simulation (`/api/v1/billing/settings/simulate`):** Non-operational only; checks inheritance and metadata flags, echoes `sampleAmount` verbatim as a plain decimal string (never JS float), and explicitly lists open gates (`Q08_TAX_BASIS_AND_INCLUSIVE_EXCLUSIVE_UNRESOLVED`, `Q08_CURRENCY_MINOR_UNIT_AND_ROUNDING_UNRESOLVED`, `Q09_DISCOUNT_STACKING_AND_ORDERING_UNRESOLVED`, `Q09_PRICE_PRECEDENCE_AND_ALLOCATION_UNRESOLVED`, `OPERATIONAL_BILLING_DISABLED`).
- **Strictly excluded:** Tax basis, inclusive/exclusive math, rounding stages, discount stacking, discount-to-tax ordering, price winner precedence, allocation, invoicing, payments, refunds, and credit accounting.

## Phase 7 V53 senior correction review

Refund retries bind the invoice, original payment and complete correction payload to the same replay key within tenant, branch and actor scope. The quote digest includes applicable employee restriction IDs. For fixed discounts, the effective discount policy currency must match the quoted currency. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)

## Phase 8 synthetic engineering

Synthetic booking creates its own scoped financial identity. The existing invoice writer verifies the reviewed digest in the caller’s transaction and writes one original invoice. Direct financial cancellation of a booked invoice is denied. For a full unpaid order or a standalone unpaid invoice line, V70 requires independent approval evidence bound to the exact booking target and executor. Payments and standalone Phase 7 financial corrections keep their existing workflows. [Phase 8 engineering](PHASE_8_ENGINEERING.md)

Clinical profiles may be saved, compared and reopened in Reception drafts. Before issuance, the employee explicitly removes the profile and selects eligible priced tests or packages. Issuance rejects a draft that still contains an unpriced profile. Earlier draft revisions retain their original profile and component references.

When selections need replacement, Reception records a linked draft and Billing reviews and issues it under the normal quotation contract. Booking compares the root issued estimate and the issued replacement with current terms, requires changed-terms agreement and acknowledges applicable expiry. Conversion and the single lineage claim commit with the visit, order and invoice.

Cancellation review calculates the signed correction and projected outstanding amount from the issued invoice using the same calculation as the commit path. In the synthetic workstation, an authorized employee with fresh MFA can issue five-minute V53 evidence for a distinct verified employee. The exact order, item, version and amount are required at consumption. Package component allocation and subsequent partial cancellations remain outside the approved scenarios.
