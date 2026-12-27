# Phase 8 readiness inventory

Phase 8 awaits its senior assignment. Phase 6 provides rollback-only booking and estimate-conversion preflight. Phase 7 provides isolated quotation, scoped financial snapshots, a synthetic invoice writer and ledger evidence for the handoff.

| Area | Phase 8 integration work |
| --- | --- |
| Atomic coordination | Join verified visit, order, order items, issued invoice, specimen plan and estimate conversion in one scoped transaction. Bind replay and audit to commit. |
| Estimate conversion | Lock the exact issued estimate and expected version. Revalidate availability, expiry, financial terms and recorded agreement. Enforce a unique conversion link. |
| Visit and order | Establish durable approved records, exact clinical and price references, business identifiers and scoped history. Reuse the rollback preview for failure coverage. |
| Quote and invoice | Upgrade the synthetic invoice boundary to consume the real order reference inside the surrounding transaction. Confirm exact server-calculated terms. Keep collection separate. |
| Specimen planning and collection | Use approved specimen rules for order-item links, sample identifiers and labels, collection, rejection, recollection and tracking. |
| Cross-module cancellation | Recheck invoice, payment, specimen, laboratory and report dependencies. Keep refunds, financial correction and clinical history in their owning modules. |
| Qualification and release | Keep Q05/Q15b clinical settings, Q08/Q09 finance, Q10/Q22 documents, authorization cutover and production activation independently gated. |

## Phase 7 V53 senior correction review

Phase 7 remains **IN_PROGRESS** pending senior acceptance. Future booking integration must keep invoice and tender identity, authorization, idempotency, quote confirmation and immutable posting inside the approved booking transaction. Synthetic Phase 7 approval evidence and numbering do not confer operational authority. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)
