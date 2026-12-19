# Decisions requiring evidence

Q16 and Q20 resolved by product owner approval on 2026-12-18. Product owner also approved Q01, Q02, Q03 and Q21 for Phase 2. See ADR-22 through ADR-25. D blocks the named development decision, P blocks production or pilot use as indicated, F deferred. Neither a draft nor a proposed default closes a question. Attach dated approval, owner, affected [ADR](ARCHITECTURE_DECISIONS.md), document changes and test evidence when resolved. Priorities below are planning recommendations.

ID | Question and required evidence | Impact | Priority | Responsible stakeholder | Gate | Status
---|---|---|---|---|---|---
Q01 | Restricted discovery, transaction-local RLS and versioned grants | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q02 | Host-scoped aliases, Argon2id, session lock, privileged TOTP and offline recovery | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q03 | Branch role templates, no personal overrides, membership-specific revocation | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q04 | Which qualifications, separation of duties, same-user rules, correction paths and release authority apply? | Verification and signature gates | P0 | Clinical director | D Phase 10, P | Open
Q05 | Supply approved tests, units, age event, sex criteria, range boundaries, critical thresholds, typed formulas and expected fixtures? | Interpretation and calculations | P0 | Qualified laboratory personnel | D clinical publication and evaluation, P | Open
Q06 | Confirm partial or combined selection, amendment chains, outstanding balance interaction and critical communication recipients, deadlines and acknowledgment gates? | Eligibility and escalation | P0 | Clinical director and lab owner | D Phases 9–11, P | Open
Q07 | Provide authorized synthetic report examples, signer fields, languages, modes, fonts, asset approval and safe upload limits? | Layout and PDF validation | P0 | Pathologist, security lead and printer operator | D template publication, P | Open
Q08 | Which currency scales, tax obligations, exemptions, inclusive basis, rounding and mixed package rules apply? | Tax snapshots and totals | P0 | Accountant and tax adviser | D pricing and billing, P | Open
Q09 | Approve branch precedence, package overlap, discount limits, allocation, tender uniqueness, credit, refund caps, approvals and paid cancellation sequence? | Duplicate capture and financial corrections | P0 | Finance lead and owner | D Phases 5–7, P | Proposed
Q10 | Provide approved invoice, receipt, credit note and reissue formats, numbering periods and gap requirements? | Legal document history | P0 | Accountant and legal adviser | D issuance, P | Open
Q11 | Which Indian privacy, clinical, accreditation, retention, hold, access, export and breach obligations apply by deployment? | Data lifecycle and incident response | P0 | Legal adviser and clinical director | D affected retention logic, P | Open
Q12 | Which local OS, CPU, memory, disk, power, LAN, certificate trust and supported workloads pass benchmarks? | Offline reliability and installation | P0 | Site IT and operations | P Local | Open
Q13 | Approve backup windows, retention, key custody, restore authority, downtime workflow, RPO and RTO after drill? | Recoverable data loss and downtime | P0 | Operator and lab owner | P | Proposed
Q14 | Which barcode symbology, printer models, scanner settings, label dimensions, media and reprint controls pass physical tests? | Specimen identity and label fit | P0 | Phlebotomy lead and site IT | D label format, P | Open
Q15a | Registration fields, age units, duplicate review and doctor data approved 2026-12-19 under ADR-29 | Patient identity | P0 | Product owner | Cleared for Phase 4 development, validate with reception before pilot | Approved for development
Q15b | Which specimen sharing, receipt/rejection, disposal and turnaround clock rules match observed workflow? | Patient safety and worklist timing | P0 | Reception and laboratory leads | D affected Phases 5–9, P | Open
Q16 | Sequential module delivery with public atomic booking only in Phase 8 and complete slice in Phase 11, ADR-17 | Prevent incomplete booking | P0 | Product owner | Cleared | Resolved 2026-12-18
Q17 | Is legacy import essential for pilot? Identify authorized sources, ownership, quality and reconciliation criteria. | Onboarding and migration scope | P1 | Pilot owner and data lead | P if required, F utilities | Open
Q18 | Which pilot lab accepts manual entry, staffing, pricing assumptions, training and approximately 30 days of feedback? | Adoption and pilot feasibility | P0 | Product lead and lab owner | P pilot | Open
Q22 | What branch validity duration, approved estimate wording, contact retention and print layout apply? | No hardcoded commercial terms | P0 | Lab owner and finance lead | D issue configuration, P | Open
Q19 | Which future analyzer models, authorized protocols, LAN/serial links, directionality and physical access are available? | Future Connect feasibility | P1 | Integration lead and vendors | F only | Deferred
Q20 | Preserve source groups, add child acceptance keys and IAM, DSH and AUD IDs, use documented measurement baseline under ADR-20 | Traceable acceptance | P0 | Product owner | Cleared | Resolved 2026-12-18
Q21 | Scoped request fingerprints, minimal references and durable domain uniqueness | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved

No access to production, real records, pilot sites or analyzers is implied.
