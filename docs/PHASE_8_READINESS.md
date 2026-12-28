# Phase 8 readiness inventory

**ENGINEERING COMPLETE, PENDING SENIOR ACCEPTANCE** through V70 under approved synthetic Decisions D1–D6. Phase 7 engineering is accepted through V53. [Phase 8 engineering checkpoint](PHASE_8_ENGINEERING.md)

V64 adds composite foreign keys for same-order invoice and cancellation-item ownership and conversion-to-order patient identity. V65 optimizes the specimen read policies. V68 gives approval-only employees a protected branch grant and rechecks it at consumption. V69 adds scoped estimate lineage. Product review approved clinical profiles for draft review. Employees explicitly replace profiles with eligible priced selections before issuance, and the saved draft history preserves the original profile.

The first demonstration should take an authorized receptionist from an issued synthetic estimate to one booking, then let a collector scan its label and another authorized employee inspect the specimen history. Repeating the booking must return the original authorized outcome. A failed booking must leave the estimate available.

## Integration constraints

- **Separate previews from commitments.** [V44](../backend/src/main/resources/db/migration/V44__rollback_only_booking.sql) rejects visit commit through a deferred constraint trigger. [BookingPreviewService](../backend/src/main/java/com/labbuddy/order/service/BookingPreviewService.java) also deliberately throws to roll back. Retain both proofs. Proposed approach for review — reuse validation and order logic with distinct durable synthetic booking tables in a disposable environment. Preserve the original preview tables and guard. Use an explicit server-side opt-in, independently provisioned synthetic tenant/branch and pinned fixture references, default off. A client flag or a runtime role alone cannot authorize persistence. No operational numbering, external jobs or real patient data.
- **Resolve financial identity before coding.** [V51](../backend/src/main/resources/db/migration/V51__synthetic_financial_ledger.sql) ties the invoice to synthetic_invoice_orders with a scoped unique order key. Fixture insertion belongs to the migrator. [FinancialService.issueWithinBooking](../backend/src/main/java/com/labbuddy/billing/service/FinancialService.java) expects that identity. Propose a restricted database operation creating the financial identity from the just-created synthetic order with the same UUID, tenant and branch. Enforce a unique booking-to-invoice link and validate exact line coverage against V52 pins. Reject client-selected fixture orders. Keep existing V51 fixtures readable and V53 correction evidence intact. No blanket runtime insert or separate billing transaction.
- **One commit.** Follow ADR-17 and ADR-25. Reauthorize the current scope before replay. Bind the replay digest to patient, doctor, urgency, selections, quote, estimate revision and agreement. Within one TenantTransactions connection lock and recheck the estimate, current configuration, quote and authorization. Persist visit, order, items, invoice, specimen requirements and links, optional conversion, audit and replay atomically. Roll back on any failure. Keep payment separate and label output after commit. Return a conflict on changed terms. Preserve the issued estimate and require explicit agreement to changes or expiry under the [billing contract](BILLING_ENGINE.md).
- **Preserve isolation.** Use additive Flyway migrations after the actual head. All new tenant references need composite keys, forced RLS, restricted role access, branch validation and pool isolation tests. Lock the scoped parent, check expected version and append events. Reuse D-7 restrictions, fresh MFA where required and immediate invalidation. Do not enable ordinary inactive tests, historical staged grants or enterprise governance.

## Delivery inventory

Each row maps reusable work to proposed additions. Routes are relative to /api/v1 and describe target contracts from the [API specification](API_SPECIFICATION.md), not currently available operations. Product decisions D1–D6 and release gates below apply to the referenced rows.

| # | Area and existing foundation | Required persistence, API and acceptance evidence | Decision |
|---|---|---|---|
| 1 | Atomic booking · preview and replay | POST /bookings for direct and estimate paths. Persist scoped booking identity. Inject failure after each write and at deferred commit. Prove no partial rows or consumed estimate. | D1 |
| 2 | Conversion · EstimateConversion preflight | Under /bookings lock the issued source, capture patient agreement and digest. Unique link per estimate across all revisions. Same-key retry succeeds once, competing conversion conflicts. Draft or cancelled source fails. | D1 |
| 3 | Visit · patient lookup and V44 | Persist distinct visit ID and patient FK inside booking. Verify returning visits retain one patient and failed bookings add none. | D1 |
| 4 | Orders · V44 and OrderItemStatus | Persist order and ordered item snapshots with exact clinical revisions and versioned history. Validate multiple items and cross-patient denial. | D1 |
| 5 | Confirmation · Reception and FinancialQuoteService | POST /bookings/quote and confirmation pin tests, expanded components, price, policy and specimen requirements. Reject missing or changed terms without silent repricing. | D1 |
| 6 | Invoice · V51–53 writer | Bind invoice and immutable line-to-item links inside booking. Test package billed once, outer rollback and retry. No standalone booking bypass. | D1 |
| 7 | Planning · Specimen Master and pinned tests | Store each required material and its exact requirement revision, planned specimen and pending event. Reject incomplete plans. | D2 |
| 8 | Test linkage · schema specimen_tests | Link specimen, order, item and requirement with scoped uniqueness. Test multiple requirements per item and multiple items per permitted specimen. Reject links across orders. | D2 |
| 9 | Grouping · V40–41 specimen/container revisions | Snapshot approved grouping rule and container versions. Exercise explicit synthetic share and separate cases. Matching names alone cannot authorize sharing. | D2 |
| 10 | Identifiers · transactional counter pattern | Allocate distinct specimen UUID and human ID under scoped uniqueness. Race allocations, retries and replacements. Reject ambiguous scans. | D3 |
| 11 | Barcode · private PDF infrastructure | GET /specimens/{id}/label from committed identity and pinned layout. Verify encoded ID round trip and readable fallback. No contact or result data in code. | D3 |
| 12 | Printing · private delivery and audit | Same label route, check eligibility every time. Record issue and reprint reason against same ID. Distinguish download from confirmed physical printing. | D3 |
| 13 | Collection · order and patient verification | POST /specimens/{id}/collect. Check pending state, scan, patient, authorized branch and version. Record actor/time once. Reject wrong-patient and duplicate collection. | D4 |
| 14 | Receipt · documented lifecycle | POST /specimens/{id}/receive. Verify collected identity, location and receipt evidence. Keep receipt distinct from any additional acceptance needed for results. | D4 |
| 15 | Rejection · event history | POST /specimens/{id}/reject with permitted state and versioned reason. Block dependent work, preserve unaffected items and original evidence. | D4 |
| 16 | Recollection · rejection link | POST /specimens/{id}/recollect. Unique direct successor for each eligible rejected parent. New ID and linked requirements. Race two attempts and retain the chain. | D4 |
| 17 | History · specimen_events and audit pattern | POST /specimens/{id}/events. Append version, actor, transition, timestamps and required reason. Reject skipped or conflicting transitions. | D4 |
| 18 | Tracking · branch workspace | GET /specimens and /specimens/{id}. Indexed branch queue, exact barcode, state and date filters, linked items and replacements. Verify restricted history after scope change. | D5 |
| 19 | Urgency · existing booking flag and turnaround targets | Persist urgency in order snapshot. Filter GET /orders by priority. Preserve price, handling, qualification and clock rules. | D5 |
| 20 | Cancellation · OrderCancellation and V53 corrections | POST /order-items/{id}/cancel. Lock order, verify dependency evidence and protected authority, reconcile eligible charges and links atomically. Block unresolved payments, shared obligations and downstream clinical work. | D6 |
| 21 | History · patient profile and order status | GET /patients/{id}/visits, /orders and /orders/{id}. Scope to selected branch, paginate and separate financial and result visibility. Test denied branch and stale session. | D5 |
| 22 | Phase 9 handoff · pinned parameters and report eligibility | Define read-only readiness evidence per item linking patient, visit, order, active replacement and every required accepted specimen. Block missing, rejected or unresolved links. No result writes. | D4 |

## Approved decisions for isolated implementation

1. **D1 — Commit boundary.** Approve the isolated storage and invoice identity proposal above, with no independent public visit or invoice creation path. Confirm direct and estimate confirmation UX including changed terms. Exercise both entry paths with synthetic signed-in staff.
2. **D2 — Planning.** Confirm lab-owned, versioned requirement and grouping configuration and which staff may maintain it. Ask qualified reviewers under Q05/Q15b to define supported sharing, routing, material, quantity and container compatibility. Use explicit synthetic fixtures only. Fail closed on unknown requirements.
3. **D3 — Identity and labels.** Choose identifier uniqueness scope, series, reset and non-reuse rules, barcode payload and format, minimal visible fields, print timing and reprint authority. Q14 requires site printer, scanner, media, dimensions and damaged-label/reprint tests. PDF generation alone cannot certify a physical label.
4. **D4 — Lifecycle.** Confirm collection, acceptance, rejection, replacement, processing and disposal responsibilities. Labs configure reason catalogs and allowed transitions within validated Q15b rules. Obtain qualified guidance on stability, receipt criteria, rejected items, repeat replacements and turnaround event semantics. Never infer these from a job title or elapsed time.
5. **D5 — Branch permissions.** Confirm the mappings below, minimal history visibility, queue filters and any cross-location routing. Start with the selected branch and no automatic cross-branch access. Keep urgency informational unless a separate policy is validated.
6. **D6 — Cancellation.** Confirm full versus partial cancellation, shared specimen handling, approval evidence, affected lines and allowed downstream states. Q09 and Q15b govern financial and clinical dependencies. Use synthetic eligibility examples only. Unknown evidence blocks cancellation. Preserve originals and require separate authorized corrections.

## Approved branch permissions

V54 registers the approved permissions through D-7. They default to denied and require explicit assignment scope. Synthetic routes and branch fixtures have separate enablement. [Permission matrix](PERMISSION_MATRIX.csv)

| Operations | Branch checks |
|---|---|
| 1–6 booking | Ordinary order.create plus patient.read, catalog.read and price.read. Require package.read where applicable, protected invoice.create with existing MFA assurance and discount.apply when applicable. Conversion also requires estimate.read and estimate.convert. Recheck document and selection scope. |
| 7–10 plan | Internal booking step only. No independent planning grant or direct table access. |
| 11–12 labels | Propose ordinary sample.read + sample.label with audited reprint. Decide whether repeat printing requires stronger approval. |
| 13–18 and 22 | Propose ordinary sample.read for queue/detail, sample.collect for collection and recollection, sample.receive for receipt. Propose protected sample.reject and sample.process for higher-impact transitions. Confirm fresh MFA and qualification boundaries before enablement. Processing never confers disposal authority by implication. |
| 19 and 21 history | Ordinary order.read and visit.read for their respective views, plus patient.read for the patient profile. No implied result or billing visibility. |
| 20 cancellation | Protected order.cancel with fresh MFA and applicable approval evidence. Financial changes require separate invoice authority. |

V54 activates the Phase 8 catalog entries for explicit bounded assignment. V43 and V44 retain the rollback-only path. The committed synthetic routes apply their own branch, booking and financial checks.

## Sequence and release checks

1. D1–D6 are approved. Populated V53→V63, repeat migration and native preview isolation are recorded in the engineering checkpoint.
2. Direct booking and eligible estimate conversion use the existing invoice writer and commit with the specimen plan. The checkpoint records concurrent retries, permission withdrawal and rollback evidence.
3. Add identifier, label, collection, receipt, rejection and replacement history. Demonstrate scans and errors through the workstation.
4. Add scoped queues, history, cancellation and the Phase 9 readiness check. Reconcile restored invoices and specimen links after backup recovery. Run native PostgreSQL, Testcontainers and live browser regressions, distinguishing unavailable checks.
5. Keep Q05/Q15b, Q08/Q09, Q10/Q22, Q14 hardware validation, each lab's configuration approval, authorization cutover and production activation separate. Docker Testcontainers AuthorityUpgradeTest is outstanding from Phase 7. Retain backend-first delivery and defer visual redesign.

Sources include [PRD](PRD.md), [system design](SYSTEM_DESIGN.md), [schema](DATABASE_SCHEMA.md), [security](SECURITY_ARCHITECTURE.md), [report prerequisites](REPORT_ENGINE.md), [ADRs](ARCHITECTURE_DECISIONS.md), [Phase 6](PHASE_6_RECEPTION.md), [Phase 7](PHASE_7_BILLING.md) and [open questions](OPEN_QUESTIONS.md).
