# Clinical decisions and report release

See [Phase 11 engineering](PHASE_11_ENGINEERING.md) for the V89 synthetic implementation and checks. The optional scheduled worker supports private local recovery. Cloud storage and deployment recovery still require validation.

Synthetic financial documents use PDFBox with embedded Noto fonts, width-based wrapping, explicit page breaks and original text for extraction. The first authorized archive preserves the original bytes for subsequent reprints. Financial rendering is outside ledger locks and separate from clinical artifact release. See the [Phase 7 engineering review](PHASE_7_BILLING.md).

Approved ADR-16 under [system design §7](SYSTEM_DESIGN.md). Laboratory decisions bind to immutable result revisions. Reporting owns snapshots, delivery and amendments. RELEASED belongs to a persisted report and projects only onto included revisions. Q04–Q07 still govern clinical policy and layout.

## From specimen to decision

Validate specimen_tests through order item → order → visit → patient. Confirm expected material, accepted receipt, active link and approved processing stage for every required specimen. Rejected or cancelled material cannot progress. Recollection creates a distinct linked sample with its own barcode. Serialize rejection and result changes under the order lock. Freeze affected work on disputes, escalate any previously released impact for clinical review.

Each save appends MANUAL result revision. Preserve typed values, units, specimen links, ordered test version, applicable demographic snapshot and observations. Missing means absent. Match quantitative units exactly, enforce approved qualitative choices, escape descriptive text. Evaluate calculated parameters only from reviewed versioned typed operations with bounded depth and acyclic dependencies. Reject missing inputs, unsafe arithmetic or arbitrary scripts. Resolve applicable criteria using approved age event, age units, sex and boundaries. Save chosen range, flags, critical policy and inputs. Where a range is required but missing or ambiguous, stop submission for review. Never supply medical defaults.

1. DRAFT → SUBMITTED requires complete current revision. Return with reason requires a fresh draft revision before resubmission.
2. SUBMITTED → VERIFIED records exact reviewer and time. VERIFIED → AUTHORIZED records qualified signer, credentials snapshot and time. Lock current result and compare expected revision for every decision. Require [permissions](API_SPECIFICATION.md), approved separation rules and required critical events. Record each communication and acknowledgment with recipient, time, actor and value link. Escalation timing and gates require clinical sign-off.
3. Correction after verification or authorization uses explicit reopen with reason under approved authority, increments revision and restarts review. Prior decisions remain historical. After release require original reference, report.amend and amendment path. No automatic approval or release.

For correction, create the successor DRAFT under lock on return or reopen, carrying the reason and predecessor revision in interpretation metadata. Retain original values as history. Require a new deliberate submission and all subsequent decisions. A correction cannot silently replace a pending snapshot. Mark affected pending work FAILED with a safe reason and prevent retry of obsolete inputs.

## Render contract

Use reviewed bundled JasperReports templates and application-supplied DTO data only. Never accept user JRXML, compiled reports, SQL, expressions, filesystem paths or remote resources. Version layout, asset hashes, bundled renderer build, locale, fonts and template revision. Branch default takes precedence over organization default subject to approval. Validate printable rectangle before publication.

Mode | JasperReports output | PDFBox and physical check
---|---|---
DIGITAL | Draw approved logo, laboratory identity, contact, header and footer | Verify embedded assets and margins on plain A4
PDF | Reserve branded regions, draw clinical content only | Place approved background behind each page, normalize page boxes and rotation
PREPRINTED | Leave printed regions blank | No digital overlay, calibrate each tray at actual size

Use A4 210 × 297 mm, convert mm to points by 72/25.4. Store top/right/bottom/left margins in mm. Reject overlaps and overflow. Group combined tests by approved order within one patient and order. Repeat patient identifiers, report number, page counts and table headers on continuation pages. Keep label/value/unit/range/flag together and wrap long observations without clipping. Use approved text indicators and emphasis visible in grayscale. Include specimen identity and dates, authorized signer name, designation, approved credentials and decision time. Do not imply cryptographic signing. Bundle licensed embeddable fonts for required scripts and units. Reject missing glyphs in fixture review.

PDF upload requires template.manage, verified type and parser inspection, private quarantine and bounded bytes, pages, dimensions, decoded streams, memory, CPU and timeout. Proposed single A4 background only. Reject encryption, malformed structure, actions, scripts, links, forms, attachments and external references. Import only validated page content in restricted processing context, require visual approval before selecting a version. Review concrete limits and sanitizer capability before enabling uploads. See [security](SECURITY_ARCHITECTURE.md).

## Explicit release and persistence

~~~mermaid
sequenceDiagram
    participant C as Authorized clinician
    participant B as Backend
    participant D as PostgreSQL
    participant W as Worker
    participant S as Private storage
    C->>B: Confirm exact authorized versions
    B->>D: Commit snapshot, links, audit, job and replay
    B-->>C: 202 PENDING_RENDER
    W->>D: Claim lease and load scoped snapshot
    W->>S: Create once and verify bytes
    W->>D: Recheck lease and approvals, commit artifact and RELEASED
    C->>B: Request released file
    B->>S: Read verified authorized version
~~~

- Lock order and results in deterministic order. Require explicit report.release, exact current authorizations, approved inclusion policy, one patient, coherent versions and no duplicate pending/released intent. Check concurrent amendment chain. No implicit balance gate. Freeze patient display, clinical content, interpretation, signatories, header, template, file references and render inputs. Commit job with snapshot. A worker only fulfills this human decision.
- Use [scoped claim](MULTI_TENANCY.md) and bounded renewable lease. Render outside transaction. Write deterministic opaque tenant/branch/release key using conditional creation or same-volume atomic no-replace publication after durable flush. Persist trusted snapshot digest and renderer identity with private object metadata or durable manifest. Verify size and SHA-256 by readback. Reuse existing object only with proven matching provenance and integrity. Quarantine conflicts.
- Final transaction locks order, versions, release and job, rechecks lease, eligibility and requesting actor authority. Insert files and report_artifacts, set released_at, RELEASED and DONE with audit atomically. Disallow further file replacement. No stream until commit.

Failure | Recovery
---|---
Enqueue rollback | No accepted release, replay same request
Crash or storage unavailable | Reclaim expired lease, bounded exponential retry with jitter
Object written, commit failed | Reconcile existing verified object before retry, never blindly overwrite
Stale lease or revised result | Deny finalization, invalidate obsolete intent and require new review
Permanent render error or retry exhaustion | Persist FAILED and safe code, alert, authorized retry only for still-valid snapshot
Missing or corrupt released bytes | Deny stream, incident and exact backup recovery, never regenerate historical PDF

Reconcile unreferenced objects only after checking jobs, committed references, manifests, recovery windows and holds. Corrections create distinct release numbers and explicit report_amendments with reason, author and time. Show original, successors and current status separately. Failed replacement leaves original intact.

## Delivery gate

Authorize report.read on every preview, download and print stream. Preview released bytes inline, use attachment for download. Pre-release review shows clinical snapshot data without a distributable PDF. Use browser print dialog, confirm patient, mode, tray and actual size. Log stream intent without claiming physical success. Test all modes, combined results, multipage boundaries, missing glyphs, unauthorized access, storage interruption, duplicate workers and byte-identical original after amendment. Require qualified content review and pilot printer evidence per [testing](TESTING_STRATEGY.md).

## Branded estimate PDF (Phase 7)

Use trusted bundled backend A4 layout, local fonts and approved logo, separate from clinical templates, release jobs and clinical numbering. Render from the immutable issued estimate snapshot with laboratory and branch identity, estimate number, issue and expiry, optional enquiry details, tests, package components, currency, discounts, tax and estimated total. Label every page “ESTIMATE — NOT AN INVOICE”. Show effective expiry, cancellation or conversion as a distinct current status without changing original terms. Never include clinical results, signatories or a payment demand.

Authorize estimate.read for each inline preview or attachment, no public URL or shared cache. Render on demand from frozen branding and layout revision. Failure leaves issue and conversion state unchanged. Retry file retrieval without allocating another number. Test multipage output, offline print and historical reprint after catalog and branding changes.

## Phase 2 access preconditions

Require recent reauthentication for authorization in addition to clinical qualification and exact revision checks. Revalidate pending release eligibility before retries. Preserve release identity beyond temporary replay expiry.

## Phase 5A.1 target — approved design, pending implementation

A template choice or release grant cannot confer signer qualifications. Check the exact approved revision, live eligibility, required independent decisions and validated template before the protected effect. Retain previous artifacts and version references. Clinical decisions remain gated. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

The future clinical publication record retains approval_ref separately from approved_by and approved_at. Validate tenant ownership, evidence lifecycle and appropriate qualified approval before use. An evidence reference alone never authorizes publication or release.

## Master revision boundary

Under [approved ADR-33](ADR-33.md), the laboratory defines parameter order, display units, labels and permitted report layouts. Use the exact approved definition, selected reference context, authorized result revision and template retained for that report. A current master edit cannot regenerate a released artifact in place. Keep synthetic previews visibly separate from reports. Template permissions confer no clinical authority.

## Phase 8 synthetic engineering

The isolated specimen label is a private PDF with a versioned template, a human-readable sample number and a Code 39 UUID payload. Reprinting uses the archived bytes, rechecks the specimen and authorization, and records a reason after fresh TOTP. Label events describe PDF issuance or reprinting. Q14 governs physical printers, media and scanners. [Phase 8 engineering](PHASE_8_ENGINEERING.md)
## Phase 10 handoff to reporting

The isolated eligibility endpoint assesses exact synthetic result authorization, current workflow, verification and qualification, specimen readiness, correction status and configured critical evidence. It returns actionable blockers. An eligible assessment has no effect on report numbering, rendering, publication, printing or patient delivery. [Phase 11 readiness](PHASE_11_READINESS.md)
