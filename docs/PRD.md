# LabBuddy — MVP Product Requirements Document

**Version:** 0.2.0
**Status:** Phase 0 development baseline. Clinical, industry and production validation pending.
**Market:** Indian pathology laboratories  
**Deployment:** Cloud and on-premises, single codebase  
**Scope:** Manual result entry; no machine interfacing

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

Example CBC parameters: hemoglobin (g/dL), RBC count (million/µL), WBC and platelet counts (cells/µL), hematocrit (%). Clinical ranges and formulas require qualified laboratory approval; examples are not clinical defaults.

### 3.6 Billing and payments (BIL)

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
