# Phase 11 reporting readiness

**COMPLETE** through V89 for approved synthetic engineering. The original planning notes follow. See [implementation evidence](PHASE_11_ENGINEERING.md). The first reporting slice should use the existing modular monolith and private storage.

| Area | Reuse | Phase 11 work |
| --- | --- | --- |
| Clinical inputs | Immutable Phase 9 result revisions and Phase 10 exact VERIFY and AUTHORIZE decisions, pinned definition, specimens, values, flags, and qualification evidence | Freeze approved demographic display, selected test and parameter order, units, references, signatory metadata, and authorization links in the release snapshot. Recheck exact eligibility on command and finalization. |
| Eligibility | Read-only isolated eligibility contract and actionable blockers from Phase 10 | Define the report-level policy for a single patient and order across exact revisions. Preserve explicit release distinct from approval, atomic state transition, replay protection and audit. |
| Rendering | PDFBox financial and specimen PDFs, bundled fonts, original-byte reprinting and pagination examples | Integrate trusted bundled JasperReports templates with PDFBox. Prove fonts, grayscale highlights, long observations, table row wrapping, continuation headers, and page numbering on multi-page A4 fixtures. |
| Letterheads | Private logo upload and scoped organization and branch settings | Version assets and layout. Support digitally rendered identity and logos, validated PDF backgrounds, and preprinted stationery with reserved regions. Validate A4 dimensions and configurable margins in mm. Upload requires a bounded, private parser and explicit approval of a rendered sample. |
| Templates and signatories | Existing branch context and immutable clinical decisions | Version trusted template, assets, renderer provenance, fonts and overrides. Display authorized signer metadata from the applicable approved snapshot. |
| Storage and retrieval | Private local storage and application authorization patterns, report architecture for local and cloud storage | Persist released bytes and metadata under opaque scoped keys. Serve private preview, download and print through permission-checked endpoints. Exercise retry, integrity checks, unavailable storage, backup and restoration. |
| Corrections and amendments | Phase 10 immutable return and amendment intent with linked corrective revisions | Preserve original released bytes and decision chain. An amended artifact needs a new reference, reason, release decision and exact renewed authorizations. Test byte-identical historical downloads and failed replacement. |
| Synthetic acceptance | Real-backend reception, specimen, result and clinical-review fixtures | Exercise one authorized patient-to-private-PDF journey and corrections; test distinct letterhead modes, multipage layouts, wrong branch and tenant, stale prereqs, concurrency and storage failure. |

## Decisions for the assignment

- Q04 needs qualified rules for operational release authority, signatory qualifications and visible credentials, and amendment authority.
- Q06 needs explicit selection and release rules for partial and combined reports, outstanding balances if applicable, critical communication, and amended-report linkage and numbering.
- Q07 needs qualified approval of branding, approved signatory presentation, report content and physical print layouts. Confirm supported uploaded PDF limits and the required modes for the first acceptance slice.
- Q05 and Q15b still require validation of each laboratory's configuration and applicable specimen semantics. Production cutover, private artifact recovery, tenant validation and production activation remain separate gates.

[Report architecture](REPORT_ENGINE.md) · [Open decisions](OPEN_QUESTIONS.md) · [Phase 10 record](PHASE_10_ENGINEERING.md)
