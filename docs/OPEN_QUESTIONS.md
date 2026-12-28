# Decisions requiring evidence

Q22 remains open for operational validity, wording, numbering, contact retention and issuance behavior. Phase 6 stores draft settings and supports synthetic previews under the approved scope.

Q16 and Q20 resolved by product owner approval on 2026-12-18. Product owner also approved Q01, Q02, Q03 and Q21 for Phase 2. See ADR-22 through ADR-25. D blocks the named development decision, P blocks production or pilot use as indicated, F deferred. Neither a draft nor a proposed default closes a question. Attach dated approval, owner, affected [ADR](ARCHITECTURE_DECISIONS.md), document changes and test evidence when resolved. Priorities below are planning recommendations.

V requires qualified evidence for the engine behavior. L requires laboratory approval of the applicable local revision. Neither requires real customer values for generic development. D applies only to the named unresolved decision, never to unrelated infrastructure. See [the evidence register](PHASE_5_APPROVALS.md).

ID | Question and required evidence | Impact | Priority | Responsible stakeholder | Gate | Status
---|---|---|---|---|---|---
Q01 | Restricted discovery, transaction-local RLS and versioned grants | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q02 | Host-scoped aliases, Argon2id, session lock, privileged TOTP and offline recovery | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q03 | V10 branch templates and membership-specific revocation. ADR-32 authorizes scoped employee exceptions at cutover | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved
Q04 | Which qualifications, separation of duties, same-user rules, correction paths and release authority apply? | Verification and signature gates | P0 | Clinical director | D Phase 10, P | Open
Q05 | Validate supported age events, sex criteria, interval and critical semantics, typed calculation behavior and clinical evidence lifecycle. Each lab supplies its tests, units, ranges, thresholds and expressions. | Clinical interpretation | P0 | Clinical reviewers and lab approvers | V engine semantics, L local configuration, P | Open
Q06 | Confirm partial or combined selection, amendment chains, outstanding balance interaction and critical communication recipients, deadlines and acknowledgment gates? | Eligibility and escalation | P0 | Clinical director and lab owner | D Phases 9–11, P | Open
Q07 | Provide authorized synthetic report examples, signer fields, languages, modes, fonts, asset approval and safe upload limits? | Layout and PDF validation | P0 | Pathologist, security lead and printer operator | D template publication, P | Open
Q08 | Validate supported currency scales, tax classifications, inclusive and exclusive methods, rounding stages, exemptions and mixed package handling. Each lab selects applicable settings. | Tax and totals | P0 | Finance and tax reviewers | V financial methods, L applicable settings, P | Open
Q09 | Validate rate selection, package overlap and allocation, discounts, credit, approvals, refunds and cancellation. Each lab supplies rate schedules, categories, packages and limits. | Pricing and financial corrections | P0 | Finance lead and lab owner | V transaction semantics, L commercial configuration, P | Proposed
Q10 | Provide approved invoice, receipt, credit note and reissue formats, numbering periods and gap requirements? | Legal document history | P0 | Accountant and legal adviser | D issuance, P | Open
Q11 | Which Indian privacy, clinical, accreditation, retention, hold, access, export and breach obligations apply by deployment? | Data lifecycle and incident response | P0 | Legal adviser and clinical director | D affected retention logic, P | Open
Q12 | Which local OS, CPU, memory, disk, power, LAN, certificate trust and supported workloads pass benchmarks? | Offline reliability and installation | P0 | Site IT and operations | P Local | Open
Q13 | Approve backup windows, retention, key custody, restore authority, downtime workflow, RPO and RTO after drill? | Recoverable data loss and downtime | P0 | Operator and lab owner | P | Proposed
Q14 | Which barcode symbology, printer models, scanner settings, label dimensions, media and reprint controls pass physical tests? | Specimen identity and label fit | P0 | Phlebotomy lead and site IT | D label format, P | Open
Q15a | Registration fields, age units, duplicate review and doctor data approved 2026-12-19 under ADR-29 | Patient identity | P0 | Product owner | Cleared for Phase 4 development, validate with reception before pilot | Approved for development
Q15b | Validate supported specimen sharing, routing, receipt, rejection, disposal and turnaround event semantics. Each lab supplies materials, compatibility, calendars and targets. | Specimen identity and timing | P0 | Laboratory and reception leads | V workflow semantics, L site configuration, P | Open
Q16 | Sequential module delivery with public atomic booking only in Phase 8 and complete slice in Phase 11, ADR-17 | Prevent incomplete booking | P0 | Product owner | Cleared | Resolved 2026-12-18
Q17 | Is legacy import essential for pilot? Identify authorized sources, ownership, quality and reconciliation criteria. | Onboarding and migration scope | P1 | Pilot owner and data lead | P if required, F utilities | Open
Q18 | Which pilot lab accepts manual entry, staffing, pricing assumptions, training and approximately 30 days of feedback? | Adoption and pilot feasibility | P0 | Product lead and lab owner | P pilot | Open
Q22 | What branch validity duration, approved estimate wording, contact retention and print layout apply? | No hardcoded commercial terms | P0 | Lab owner and finance lead | D issue configuration, P | Open
Q19 | Which future analyzer models, authorized protocols, LAN/serial links, directionality and physical access are available? | Future Connect feasibility | P1 | Integration lead and vendors | F only | Deferred
Q20 | Preserve source groups, add child acceptance keys and IAM, DSH and AUD IDs, use documented measurement baseline under ADR-20 | Traceable acceptance | P0 | Product owner | Cleared | Resolved 2026-12-18
Q21 | Scoped request fingerprints, minimal references and durable domain uniqueness | See approved ADRs | P0 | Product owner | Cleared for implementation | Resolved

## Phase 5A follow-up status

- ADR-32 resolves the delegation design. V28 implements a private subset including shared-role dual mandates, governance continuity and isolated role drafts. Verify coverage and authorize cutover before dependent live use.
- CON-06 resolves the approval reference mapping. Q05 still requires evidence ownership, validity, independent review and retention decisions before publication.

No access to production, real records, pilot sites or analyzers is implied.

## ADR-32 clarifications · 19 December 2026

CON-01 through CON-07 are resolved at the design level in [ADR-32](ADR-32.md). The V20 risk and owner table is approved for candidate checks only. Production cutover and Q05 evidence validity and retention remain open. Approval of the evidence fields does not supply clinical content or lift Q04–Q09, Q15b or Q22 gates.

### Phase 5 gate clarification

Q05, Q15b, Q08 and Q09 remain unresolved for validated semantics and production use. Implement generic mechanisms with labeled synthetic cases within approved boundaries. Formal clinical review, operational pricing and authorization cutover remain closed. See [ADR-33](ADR-33.md) for the approved Masters design.

### Classification of outstanding work

Read each row across. A customer choice never overrides a mandatory control. This breakdown also covers development-approved items with pilot validation remaining. Deferred work stays deferred.

| ID | Generic software capability | Configurable policy | Mandatory invariant | Lab or site value | Validation evidence |
| --- | --- | --- | --- | --- | --- |
| Q04 | Review stages and role checks | Independence and escalation | Qualified human sign-off on exact revision | Authorized personnel and assignments | Clinical director validates workflow |
| Q05 | Typed test, range and formula tooling | Supported applicability and calculation modes | No code injection or unapproved interpretation | Tests, units, intervals and expressions | Clinical reference cases and local approval |
| Q06 | Selection, amendment and notification history | Release and escalation routes | Preserve originals and acknowledgment evidence | Recipients and deadlines | Clinical and owner workflow sign-off |
| Q07 | Template renderer and asset validation | Supported layout and output modes | Private immutable authorized reports | Letterheads, printers and approved text | Qualified content and physical print checks |
| Q08 | Decimal and tax calculation harness | Supported basis and rounding modes | Deterministic amounts and preserved snapshots | Rates, classifications, currency and exemptions | Accountant and tax reconciliation |
| Q09 | Price, package, payment and refund workflows | Allowed precedence, overlap and approvals | No duplicate collection, excess refund or lost allocation | Categories, prices, packages, caps and tenders | Finance cases and configuration sign-off |
| Q10 | Numbering and document history | Period and correction rules | Unique identifiers and immutable issuance | Series, periods and formats | Accounting and legal review |
| Q11 | Holds, access, export and retention controls | Jurisdiction-specific rules | Isolation, audit and enforceable holds | Applicable jurisdiction and retention schedules | Legal and clinical review |
| Q12 | Installation and benchmark tooling | Supported deployment profiles | Safe offline operation and private access | Site hardware, network and load | Site acceptance and load tests |
| Q13 | Backup, restore and recovery drills | Schedule and custody | Encryption and verified tenant-safe restoration | Recovery targets and operators | Timed restore drill |
| Q14 | Barcode and label rendering | Supported formats and reprints | Stable specimen identity | Media, printers and scanners | Physical scanner and label tests |
| Q15a | Registration and duplicate review | Required contact fields | No silent merge or unauthorized disclosure | Site field requirements | Reception pilot validation |
| Q15b | Specimen and clock configuration | Validated routing and timing modes | Custody and identity preservation | Materials, instructions, calendars and targets | Laboratory workflow simulations |
| Q17 | Optional import mapping | Approved migration scope | Reconciliation and access control | Authorized sources | Owner acceptance if required |
| Q18 | Pilot monitoring and feedback | Pilot scope and training | No unapproved deployment | Pilot participants and schedule | Readiness review |
| Q19 | Deferred integration design | Future supported protocols | Validated ingestion and authorization | Authorized devices | Future vendor and laboratory verification |
| Q22 | Estimate versions, expiry and printing | Allowed validity and retention | Enquiry stays out of ledger and converts once | Terms, validity and wording | Finance and lab approval before issue |

## Phase 8 synthetic engineering

D1–D6 authorize isolated Phase 8 behavior. Production policy approval remains open under Q05 and Q15b for requirements, grouping, processing and eligibility, Q08 and Q09 for pricing and reversals, Q10 and Q22 for financial documents, and Q14 for physical label and scanner compatibility. [Phase 8 engineering](PHASE_8_ENGINEERING.md)
