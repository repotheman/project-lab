# Phase 9 readiness inventory

**Usability requirement for planning** — Follow the [worklist guidance](UI_UX_GUIDELINES.md). Plan for search or scan to the correct draft, visible patient and specimen context, keyboard entry, error recovery and return to the filtered queue. Measure opening the draft separately from clinical work. This adds no implementation or activation approval.

Phase 8 owns specimen readiness evidence. Phase 9 requires a separate engineering assignment.

The smallest Phase 9 workflow is a branch worklist that opens the exact eligible specimen by queue selection or barcode, displays patient and order context, and lets the employee enter and reopen a manual draft with keyboard navigation. Store result revisions against the exact booked item and pinned parameter and reference definitions. Validate supported result types, configured units and qualified typed calculations server-side, then submit for clinical verification. The permission registry, endpoint contracts and qualified reference and calculation decisions need review in that assignment.

| Area | Reusable infrastructure | Phase 9 dependency |
| --- | --- | --- |
| Manual entry and identity | Phase 8 scoped patient, visit, order and order-item identifiers | Consume exact identity and current specimen eligibility before allowing entry. |
| Specimen eligibility | Planned requirements and append-only specimen events | Assess every requirement against active replacement, receipt and required processing evidence. Fail closed on missing, rejected, inconsistent or superseded evidence. |
| Parameter, units and reference configuration | Versioned Test, Parameter, Specimen and Container Masters | Preserve exact parameter definitions, result types, units and qualified reference configuration used for each result revision. |
| Formulas and dependencies | Draft validation and typed formula plan | Apply only qualified versioned calculations. Record dependency inputs and output provenance. |
| Revision and source | Tenant-scoped audit and version history patterns | Append result revisions with actor, time, reason and MANUAL source. Keep future source conventions gated. |
| Abnormal and critical handling | Draft range and critical-limit configuration | Qualify semantics, communication workflow and historical evidence under clinical review. |
| Verification and authorization | D-7 permission infrastructure and existing clinical gates | Use the approved workflow and explicit permissions. Report release must refer to authorized revision evidence. |

### Minimum engineering boundary

- Use the planned `GET /worklist` and `worklist.read` for a branch queue with department and specimen lookup. Apply existing `sample.read`, `order.read` and patient visibility rules to any linked details returned. The default path opens directly from the queue or a barcode and restores the previous filter and focus on return.
- Use `GET /order-items/{id}/results` with `result.read` to reopen or inspect revisions. Use `PUT /order-items/{id}/result-draft` and `POST /order-items/{id}/submit` with `result.enter`. Confirm the code classifications, branch scope and bounded default-deny registry changes under ADR-34 in the separate assignment. Clinical verification belongs to the later `result.verify` workflow. [API specification](API_SPECIFICATION.md) · [Permission matrix](PERMISSION_MATRIX.csv)
- Scope the result series to the organization, branch and booked item. Constrain specimen links to that item’s planned requirements and active replacement chain. Attach immutable revision, value and audit rows to the same result series. Preserve exact parameter identity, unit, reference, calculation inputs and MANUAL source. Reject conflicting revisions and submitted-draft edits. [Database schema](DATABASE_SCHEMA.md)
- Move the cursor to the first editable field, preserve unsaved values during validation, show actionable row errors, and support keyboard movement and save-and-reopen. Exercise numeric, qualitative and textual values using validated fixture definitions. Use the existing restricted typed formula plan for calculated fields.

Resolve the exact specimen readiness gate for draft entry and submission, approved result types and unit/reference applicability, and qualified calculation semantics and configuration. Keep clinical verification, critical communication rules, report authorization and publication at their existing review boundaries. Tests may use approved synthetic definitions while customer configuration and activation remain gated.
