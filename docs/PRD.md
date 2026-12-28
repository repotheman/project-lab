# LabBuddy — MVP Product Requirements Document

Phase 6 delivers a contact-free draft estimate and a rollback-only synthetic booking preview. Standalone patient registration remains supported through the existing patient workflow. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

## Self-service acceptance

After onboarding, a trained, authorized employee should be able to complete a routine task in the application without calling the vendor. This includes maintaining tests, parameters, validated ranges, formulas, specimen requirements, tariffs, discounts, packages, employee access, branch settings and reporting preferences. Labs own their values. LabBuddy enforces permissions, tenant boundaries, financial invariants and clinical safety. Routine administration must not require provisioning commands.

Measure completion by tasks demonstrated against a real backend. For Test Master the employee must be able to find, create, configure, revise, duplicate and reopen a test without changing old revisions. Track clinical activation and operational use separately.

**Version:** 0.2.0
**Status:** Phase 0 development baseline. Clinical, industry and production validation pending.
**Market:** Indian pathology laboratories  
**Deployment:** Cloud and on-premises, single codebase  
**Scope:** Manual result entry with no machine interfacing


## Everyday work should be fast and easy

After onboarding, authorized employees should complete routine tasks without developer help, retyping saved information or learning internal identifiers. Keep the current patient, branch and next action clear. Let staff correct mistakes in place and return to their work without losing authorized context. Use laboratory-configured defaults only where valid. Preserve patient confirmation, changed-term review, clinical judgment and financial controls.

### Initial usability targets

These are design goals for representative synthetic tasks. The upper end of a range is the target ceiling. Faster accurate completion is welcome. See the [measurement protocol](TESTING_STRATEGY.md).

| Routine task | Start and finish | Target |
|---|---|---|
| Returning patient booking | Ready Reception to confirmed booking, including patient lookup and selection of one test | 20–30 s |
| New patient booking | Ready Reception through registration and confirmed one-test booking | 45–60 s |
| Enquiry | Blank enquiry to saved one-test draft estimate without registration | 10–20 s |
| Find patient | First search input to correct patient identified | Under 5 s |
| Record collection | Ready queue with specimen in hand to saved collection, including identity checks | 5–10 s |
| Open result entry | Ready worklist to correct editable draft loaded | Under 5 s |
| Retrieve report | Ready search to correct existing authorized released document displayed | Under 5 s |

Measure returning booking **through payment** separately against the existing under-60-second goal. Retrieval and new report generation are separate measures. Never time-box clinical review, authorization or actual specimen collection. Targets describe intended workflows and do not establish feature availability or measured performance.

### Product and configuration ownership

LabBuddy is a commercial multi-tenant platform for independent laboratories and branches. The vendor provides configurable capabilities, safe operating boundaries, validation tools and version history. Authorized customer staff create and maintain their own masters. No laboratory's ranges, formulas, specimen rules, packages, rate schedules, tax settings or discounts are universal defaults or prerequisites for writing generic software.

The approved [Masters workspace](ADR-33.md) groups Department, Test, Parameter where reusable, Specimen, Package and Profile, Rate, Billing Settings, Turnaround Time, Doctor, Report Template, and Roles and Permissions. Each area needs scoped access, audit history and appropriate lifecycle controls. The approved workspace design does not grant new permissions or make a draft usable in operations.

**Acceptance.** Two synthetic laboratories can independently configure the same test code with different parameters, display order, specimen requirements, package membership and rates. Approved branch variations cannot leak between sites. Changing a master cannot alter a historical order, invoice or report. Missing required setup blocks only the dependent operation. Qualified engine validation, customer approval and release authorization remain distinct [gates](PHASE_5_APPROVALS.md).

## 1. Product overview

LabBuddy is a multi-tenant laboratory management platform covering patient registration, test booking, billing, sample collection, manual result entry, clinical authorization and report delivery. Authorized workstations access the application through a browser. Local deployments must function without internet access.

## 2. Objectives and target customers

Reduce registration time, repetitive data entry and transcription errors; centralize records; support configurable reports, employees and branches; preserve a foundation for future analyzer integration. The first pilot targets a small independent pathology laboratory comfortable with manual result entry. Medium laboratories are secondary targets; collection centers and multi-branch operational workflows follow after the initial pilot.

P0 means required for the pilot; P1 means subsequent expansion. All modules below are P0 unless otherwise specified.

## 3. Functional requirements

### 3.1 Organization and branches (ORG, BRN)

| ID | Requirement |
|---|---|
| ORG-001–007 | Configure organization, branding, contact details, registration/accreditation details, currency, timezone, numbering and report defaults. |
| ORG-008 | Enforce strict tenant isolation. |
| BRN-001–003 | Create, edit and deactivate branches; configure contacts; assign employees. |
| BRN-004–006 | Configure branch pricing, report templates and invoice sequences. |
| BRN-007–008 | Enforce branch access and permit authorized consolidated views. |

Patients have organization-wide identities; visits, orders and invoices belong to branches. Cross-tenant access is prohibited. Interbranch sample transfers are P1.

### 3.2 Authentication and permissions (IAM)

Provide secure login, password reset, employee lifecycle management, multiple roles per employee, granular permissions and branch scopes. Default roles: platform administrator, organization owner, branch manager, receptionist, cashier, phlebotomist, technician, pathologist and accountant. Platform administrators do not automatically receive clinical data access. Enforce all permissions server-side. Examples: `patient.create`, `invoice.create`, `payment.collect`, `refund.approve`, `sample.collect`, `result.enter`, `result.verify`, `report.authorize`, `report.amend`, `employee.manage`, `audit.read`.

IAM-001–008 in order: login, account recovery, employee lifecycle, multiple roles, permission enforcement, branch scope, organization context switching and denial of implicit platform clinical access.

Staff use laboratory-specific login aliases and automatic selection when only one valid scope exists. Shared workstations support lock, unlock, employee switch and offline recovery. Add Auditor as a restricted template. Organization owners, managers, receptionists, cashiers, phlebotomists, technicians, pathologists, accountants and auditors may combine roles per branch. Templates require review before assignment. No implicit clinical rights. Single-branch staff need no branch picker. See [approved controls](SECURITY_ARCHITECTURE.md).

### 3.3 Patients (PAT)

| ID | Requirement |
|---|---|
| PAT-001 | Register patients with generated patient IDs. |
| PAT-002 | Search by name, mobile or patient ID. |
| PAT-003 | Detect potential duplicates. |
| PAT-004 | Audit demographic updates. |
| PAT-005–006 | View previous visits and authorized historical results. |
| PAT-007–008 | Create repeat visits using organization-wide patient identity. |

Fields: full name, date of birth or age, sex relevant to clinical ranges where applicable, configurable mobile number, optional email/address/referring doctor/restricted clinical notes, registration timestamp. Patient, visit and sample IDs are distinct.

### 3.4 Reception (REC)

| ID | Requirement |
|---|---|
| REC-001–004 | Search/register patients, create walk-in visits and select referring doctor. |
| REC-005–007 | Search/select tests and packages; display prices. |
| REC-008–009 | Apply authorized discounts and urgent priority. |
| REC-010–011 | Generate invoices and sample labels. |
| REC-012–013 | Track report status and support keyboard navigation. |

Workflow: search patient → register or reuse patient → visit → tests → invoice/payment → sample labels. Proposed target: routine returning-patient booking and billing under 60 seconds.

### 3.4a Estimates (EST, P0)

A walk-in may ask for a price before deciding to register. Estimates are optional. Direct booking remains available.

| ID | Required outcome |
|---|---|
| EST-001 | Select tests and packages without a patient record. Name and mobile are optional. |
| EST-002 | Show branch pricing, authorized discounts, applicable tax, currency and estimated total using the booking pricing rules. |
| EST-003 | Save and retrieve drafts, discard unsaved work or cancel an unconverted estimate. |
| EST-004 | Issue a numbered estimate with configurable validity and preserve its original terms. |
| EST-005 | Preview, download and print a branded estimate PDF clearly distinguished from an invoice. |
| EST-006 | Find estimate history within the authorized branch and distinguish DRAFT, ISSUED, EXPIRED, CANCELLED and CONVERTED. |
| EST-007 | On agreement, select or register the patient separately and reuse the selected items without retyping. |
| EST-008 | Reprice before conversion. Require explicit confirmation for expiry or changed terms. |
| EST-009 | Convert once through atomic booking. Preserve the original estimate and link the successful booking. |
| EST-010 | Before conversion, create no visit, order, specimen, invoice, payment, debt, revenue or operational count. Restrict and audit estimate access. |

See [estimate rules](BILLING_ENGINE.md) and [workstation flow](UI_UX_GUIDELINES.md).

### 3.5 Test catalog (TST)

| ID | Requirement |
|---|---|
| TST-001–004 | Configurable tests, codes, departments and parameters. |
| TST-005–008 | Units and age-/sex-specific reference ranges. |
| TST-009–010 | Specimen requirements and turnaround time. |
| TST-011–014 | Numeric, qualitative, descriptive and validated calculated results. |
| TST-015 | Critical result thresholds. |
| TST-016 | Version test configurations and preserve historical meaning. |
| TST-017 | Configurable test packages. |

Test Master supports laboratory-defined single and multi-parameter tests, numeric, qualitative, textual and calculated results, units, age and sex criteria, boundary inclusion, critical thresholds, typed dependencies, specimen requirements, turnaround configuration and report ordering. Store proposed values separately from approved versions. Reject invalid dependencies and arbitrary executable code. A text note is never an executable formula or interval rule.

### 3.6 Billing and payments (BIL)

Rate Master and Billing Settings must support organization lists, permitted branch overrides, customer and corporate rate categories, effective dates, test and package pricing, tax classifications, inclusive and exclusive tax options, currency precision, supported rounding methods, discount limits, allowed payment methods and package overlap policies. Only validated options are eligible for live use. No customer-specific price or commercial rule is hardcoded.

| ID | Requirement |
|---|---|
| BIL-001–004 | Invoices, individual/package prices and branch pricing. |
| BIL-005–006 | Fixed/percentage discounts with authorization. |
| BIL-007–009 | Multiple payment methods, partial payments and outstanding balances. |
| BIL-010–011 | Authorized refunds and eligible item cancellation. |
| BIL-012–014 | Printable invoices, daily collections and applicable tax configuration. |

Record cash, UPI, card, bank transfer and split payments; credit represents an outstanding balance, not a received payment. No payment gateway integration. Use decimal monetary values, transactional writes and separate refund records. Preserve original financial transactions. Track invoice lifecycle separately from derived payment status. Advanced financial reporting is P1.

### 3.7 Samples (SMP)

| ID | Requirement |
|---|---|
| SMP-001–003 | Unique sample identifiers, barcodes and multiple tests per specimen. |
| SMP-004–007 | Collection and receipt, timestamps and responsible employees. |
| SMP-008–010 | Rejection, rejection reasons and recollection. |
| SMP-011 | Sample event history. |

Lifecycle: PENDING_COLLECTION → COLLECTED → RECEIVED → PROCESSING → PROCESSED. Alternative states: REJECTED, CANCELLED, DISPOSED. Recollection creates a new linked specimen.

### 3.8 Laboratory worklist (WRK)

WRK-001–009: pending tests, department/date/priority filters, barcode search, patient/test context, turnaround deadlines, overdue highlighting and result entry navigation.

### 3.9 Results (RES)

| ID | Requirement |
|---|---|
| RES-001–003 | Manual entry, drafts and data-type validation. |
| RES-004–006 | Reference ranges, abnormal flags and critical thresholds. |
| RES-007 | Document critical-result communication and acknowledgment. |
| RES-008–009 | Validated calculations and clinical observations. |
| RES-010–011 | Submit for verification and return for correction. |
| RES-012–013 | Result version history and source provenance. |

Only MANUAL source is enabled. Future sources: ANALYZER, EXTERNAL_LAB, API. Future sources must enter the same validation and authorization workflow.

### 3.10 Clinical authorization (AUT)

Result revisions progress DRAFT → SUBMITTED → VERIFIED → AUTHORIZED with documented correction paths. RELEASED is a milestone derived only from a stored report referencing that exact revision (ADR-16). AUT-001–008: qualified authorized users only; verification queue; correction workflow; authorization timestamps and actor; release enforcement; immutable released reports; documented amendments. Preserve the original report when issuing an amendment.

### 3.11 Reports and letterheads (RPT)

| ID | Requirement |
|---|---|
| RPT-001–003 | PDF generation, printing and download. |
| RPT-004–007 | Logo, header/footer, configurable margins and A4. |
| RPT-008–012 | Patient details, results, units, reference ranges, abnormal flags and authorized signatory. |
| RPT-013–014 | Combined reports and versioned templates. |
| RPT-015–016 | Preserve released PDFs and generate amendments. |

Support digital branding, uploaded approved PDF backgrounds and preprinted letterhead margins. No drag-and-drop designer in MVP.

### 3.12 Dashboard (DSH)

Permission-scoped metrics: today's visits, collections, outstanding balances, pending samples/tests/approvals, released reports and overdue tests. Collections are not necessarily recognized revenue.

DSH-001–009 in order: visits, collections, outstanding, pending specimens, pending tests, pending approvals, released reports, overdue tests and permission-scoped filters. Phase 12 also presents billed totals under BIL reporting, separately from collections.

### 3.13 Audit (AUD)

Record significant patient, financial, clinical, authorization, permission and export events with event ID, tenant, branch, actor, action, entity, timestamp and relevant changes. Protect audit records against unauthorized modification and unnecessary exposure of patient information.

AUD-001–006 in order: patient changes, financial activity, clinical decisions, permission changes, file/export access and event integrity with restricted reads.

### 3.14 Backup and restoration (BAK)

BAK-001–008: scheduled and manual backups, encryption, status monitoring, retention, authorized restoration, report file backups and periodic restoration testing.

## 4. Screens

| Area | Screens |
|---|---|
| Authentication | Login, password reset |
| Dashboard | Operational overview |
| Reception | Patient search, registration, new estimate, estimate history, new visit |
| Patients | Directory, profile, visit history |
| Orders | List, details |
| Billing | Invoices, payments, refunds, collections |
| Samples | Collection queue, tracking |
| Laboratory | Worklist, result entry |
| Authorization | Verification queue, report review |
| Reports | History, preview, print |
| Catalog | Tests, parameters, packages, departments |
| Employees | Directory, roles, permissions |
| Settings | Organization, branches, letterheads, numbering, pricing |
| Administration | Audit logs, backup status |

Desktop-first, keyboard-friendly workstation interface.

## 5. Non-functional requirements

- Provisional routine operation latency target: 500 ms under defined pilot load; report generation under 5 seconds for routine reports.
- Server-side authorization, tenant isolation, secure authentication, encryption and privacy-conscious logging.
- Transactional clinical and financial writes; no silent loss of committed records.
- Local operation without internet; modern Chrome and Edge support.
- Modular architecture, tested backup restoration and accessible keyboard navigation.
- Applicable Indian privacy, clinical and tax obligations require professional validation before production use.

## 6. Architecture and technology

Cloud: browsers → HTTPS/Nginx → Next.js and Spring Boot → PostgreSQL and protected report storage. Local: authorized LAN browsers → local server running the same components. Use secure local networking; no distributed offline branch synchronization.

| Layer | Proposed technology |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind, shadcn/ui |
| Data/forms | TanStack Query, React Hook Form, Zod |
| Backend | Java 21, Spring Boot modular monolith |
| Security/data | Spring Security, JPA/Hibernate, PostgreSQL |
| Migrations/API | Flyway, OpenAPI |
| Reporting | JasperReports, PDFBox |
| Deployment | Docker Compose, Nginx |
| Testing | JUnit, Testcontainers, Playwright |
| CI/CD | GitHub Actions |

## 7. Out of scope

Machine interfacing (HL7, ASTM, serial/TCP, analyzer drivers, bidirectional communication), advanced inventory, reagent/QC management, patient/doctor portals, radiology, WhatsApp automation, automated commercial licensing, accounting integrations, distributed offline synchronization and drag-and-drop report design.

## 8. Pilot acceptance criteria

| Scenario | Expected outcome |
|---|---|
| Enquiry before registration | Print estimate without debt, confirm changed terms and convert once |
| New/returning patient | Unique record created or existing record reused |
| Multiple tests | Correct order and pricing |
| Partial payment | Correct outstanding balance |
| Barcode | Correct specimen/test association |
| Sample rejection | Rejection and recollection tracked |
| Manual result | Validated and saved |
| Abnormal/critical result | Correct flags and documented critical workflow |
| Authorization | Authorized actor and timestamp recorded |
| Printing | Correct letterhead and clinical content |
| Amendment | Original released report preserved |
| Unauthorized branch/tenant | Access denied |
| Local internet disconnected | Local workflow continues |
| Backup restored | Database and report files recovered |

## 9. Development roadmap

The [roadmap](DEVELOPMENT_ROADMAP.md) governs delivery. Sprints below are indicative scope groupings only. Estimate management begins in Phase 6, pricing and issue in 7, direct and estimate-based atomic booking in 8. The first complete patient-to-PDF scenario closes in 11.

| Sprint | Deliverable |
|---|---|
| 1 | Repository, database, development infrastructure |
| 2 | Authentication, tenancy, permissions |
| 3 | Organizations, branches, employees |
| 4 | Patients and reception |
| 5 | Test catalog and packages |
| 6 | Orders, billing and payments |
| 7 | Sample management |
| 8 | Worklists and results |
| 9 | Verification and authorization |
| 10 | Reports and letterheads |
| 11 | Dashboard, audit, backups |
| 12 | Security testing, deployment, pilot |

Sprint duration is not guaranteed. Prioritize a complete vertical slice and revise estimates after discovery.

## 10. Success metrics

Proposed targets: routine returning-patient booking/billing under 60 seconds; routine report generation under 5 seconds; zero cross-tenant exposure, incorrect patient-result associations or silent released-report modifications in acceptance testing; successful restoration in all backup acceptance tests; one controlled laboratory pilot with 30 days of feedback.

## 11. Open decisions and risks

Validate registration fields, test catalog and clinical ranges, barcode printers and label sizes, invoice/report formats, clinical authorization hierarchy, regulatory/tax obligations, migration needs, server hardware and willingness to adopt without interfacing. Pricing is not finalized. Obtain authorized examples and qualified clinical input. Machine interfacing remains the main commercial gap; clinical correctness, financial integrity and tenant isolation are major technical risks. No production clinical use before validation and security review.

## 12. Repository documentation

Use the [traceability matrix](REQUIREMENTS_TRACEABILITY.md) for versioned group and child acceptance keys and [measurement definitions](TESTING_STRATEGY.md) for performance evidence. The baseline preserves every legacy group. Original individual meanings within a group remain unspecified. Machine integration documentation remains future scope.

## Phase 5A.1 target — approved design, pending implementation

Laboratories own custom roles and employee exceptions within the system permission vocabulary. Separate assignment authority, exercise, operating policy and professional eligibility. Support explicitly verified sole-administrator and standard governance. No implicit owner access or title-based capabilities. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Phase 5 Masters & Settings self-service milestone (V36–V41)

Authorized laboratory staff can maintain Departments, Parameters, Reference Ranges, Tests (with pinned reusable revisions, diff comparison, and explicit adoption), Containers, Specimens, Commercial Packages, Clinical Profiles (with independent reusable parameters and report sections), Rates, Discounts, Turnaround Settings (org default → branch override → test-specific hierarchy), Generic Billing Settings (metadata drafts and non-operational simulations), and centralized bounded employee access (D-7 Option C) through the workstation. Clinical approval/publication, Q05/Q15b/Q08/Q09 validation, operational billing, and global authorization cutover remain separately gated. Comprehensive visual redesign is deferred until core laboratory workflows are complete.

## Phase 8 synthetic engineering

Decisions D1–D6 authorize isolated committed booking, estimate conversion, specimen planning and tracking. Booking binds the patient, exact configuration, reviewed terms, financial snapshot and planned specimens in one transaction. Specimen readiness assesses synthetic evidence for future Phase 9 work. [Phase 8 engineering](PHASE_8_ENGINEERING.md)
