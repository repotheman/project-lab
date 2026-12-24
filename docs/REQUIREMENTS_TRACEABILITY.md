# MVP requirements coverage

[PRD v0.2.0](PRD.md) preserves legacy groups. New IAM, DSH, AUD and EST identifiers supplement the original baseline. Phase-specific evidence is recorded in the roadmap. Employee lifecycle and delegation remain Phase 3.

Read [tables](DATABASE_SCHEMA.md), [routes](API_SPECIFICATION.md), [screens](UI_UX_GUIDELINES.md), [authorization](SECURITY_ARCHITECTURE.md), [scenarios](TESTING_STRATEGY.md) and [phases](DEVELOPMENT_ROADMAP.md) together. API paths omit /api/v1. Grants are highlights, full endpoint conditions apply. Every business row also requires [tenant isolation](MULTI_TENANCY.md), ISO and audit testing. Phase numbers indicate dependencies, not delivery commitments.

PRD | Module | Principal tables | API | Screen | Security | Scenario | Phase | Implementation
---|---|---|---|---|---|---|---|---
ORG-001–007|organization|organizations organization_config files business_sequences|PATCH /organization|Organization settings|organization.manage|ORG|3,11|IN_PROGRESS
ORG-008|identity|memberships branches|POST /context|Login|scope checks|ISO|2,13|IN_PROGRESS
BRN-001–003|organization/identity|branches branch_memberships role_grants|POST /branches, PUT /employees/{id}/roles|Branch management, Employee management|branch.manage employee.manage|ORG|3|NOT_STARTED
BRN-004–006|organization/catalog|branch_config price_lists business_sequences|PATCH /branches/{id}, POST /catalog/prices|Branch management|branch.manage price.manage|BR|3,5,7,11|NOT_STARTED
BRN-007–008|identity/dashboard|branch_memberships role_grants|GET /dashboard|Dashboard|dashboard.read|ISO|2,12|NOT_STARTED
IAM-001–008|identity|users memberships roles permissions role_permissions recovery_tokens SPRING_SESSION|POST /auth/login, POST /auth/reset, GET /me, PUT /roles/{id}|Login, Employee management|role.manage and session checks|IAM|2,3|COMPLETED
PAT-001|patient|patients business_sequences|POST /patients|Patient registration|patient.create|PAT|4|NOT_STARTED
PAT-002|patient|patients patient_contacts|POST /patients/search|Patient directory|patient.read|PAT|4|NOT_STARTED
PAT-003|patient|patients patient_contacts|POST /patients|Patient registration|patient.create|PAT|4|NOT_STARTED
PAT-004|patient|patients audit_events|PATCH /patients/{id}|Patient profile|patient.update|AUD|4|NOT_STARTED
PAT-005–006|patient/reporting|visits report_releases|GET /patients/{id}/visits, GET /patients/{id}/reports|Patient profile|visit.read report.read|HIST|4,11|NOT_STARTED
PAT-007–008|order|patients visits|POST /bookings|Reception workspace|order.create invoice.create|REC|6–8|NOT_STARTED
REC-001–004|patient/order|patients visits doctors|POST /patients/search, POST /patients, GET /doctors, POST /bookings|Reception workspace|patient.read patient.create order.create|REC|4,6–8|NOT_STARTED
REC-005–007|catalog|tests packages prices|GET /catalog/tests, GET /catalog/packages, POST /bookings/quote|Test selection|catalog.read price.read|PRICE|5–7|NOT_STARTED
REC-008–009|order/billing|orders invoice_items|POST /bookings|Reception workspace|discount.apply order.create|DISC|6,7|NOT_STARTED
REC-010–011|billing/specimen|invoices specimens|POST /bookings, GET /specimens/{id}/label|Billing, Sample collection|invoice.create sample.label|REC|6–8|NOT_STARTED
REC-012–013|order|orders report_releases|GET /orders/{id}|Reception workspace, Order list|order.read|KEY|6,11|NOT_STARTED
EST-001|billing|estimates estimate_items|POST /estimates|New estimate|estimate.create|ENQ|6,7|NOT_STARTED
EST-002|billing|estimates estimate_items|POST /bookings/quote|New estimate|price.read discount.apply|ESTPRICE|7|NOT_STARTED
EST-003|billing|estimates estimate_items|PUT /estimates/{id}, POST /estimates/{id}/cancel|New estimate|estimate.create estimate.cancel|ENQ|6,7|NOT_STARTED
EST-004|billing|estimates estimate_items|POST /estimates/{id}/issue|New estimate|estimate.create estimate.read|ESTPRICE|7|NOT_STARTED
EST-005|billing|estimates estimate_items|GET /estimates/{id}/file|Estimate history|estimate.read|ESTPDF|7|NOT_STARTED
EST-006|billing|estimates estimate_items|GET /estimates, GET /estimates/{id}|Estimate history|estimate.read|ENQ|6–8|NOT_STARTED
EST-007|billing/order|estimates estimate_items estimate_conversions|POST /patients/search, POST /patients, POST /bookings|Estimate history|estimate.convert patient.read|CONVERT|8|NOT_STARTED
EST-008|billing/order|estimates estimate_items estimate_conversions|POST /bookings/quote, POST /bookings|Estimate history|estimate.convert price.read|REQUOTE|8|NOT_STARTED
EST-009|billing/order|estimates estimate_items estimate_conversions|POST /bookings|Estimate history|estimate.convert order.create invoice.create|CONVERT|8|NOT_STARTED
EST-010|billing/order|estimates estimate_items estimate_conversions|POST /estimates, GET /estimates/{id}/file|Estimate history|estimate.create estimate.read|ESTISO|6–8,12|NOT_STARTED
TST-001–004|catalog|departments tests test_versions parameters|POST /catalog/departments, POST /catalog/tests, POST /catalog/tests/{id}/versions|Test catalog|catalog.manage catalog.publish|CAT|5|NOT_STARTED
TST-005–008|catalog|parameters reference_ranges|POST /catalog/tests/{id}/versions|Test catalog|catalog.publish|RANGE|5,9|NOT_STARTED
TST-009–010|catalog|specimen_requirements test_versions|POST /catalog/tests/{id}/versions|Test catalog|catalog.publish|CAT|5,9|NOT_STARTED
TST-011–014|catalog|parameters|POST /catalog/tests/{id}/versions|Test catalog|catalog.publish|TYPE|5,9|NOT_STARTED
TST-015|catalog|reference_ranges|POST /catalog/tests/{id}/versions|Test catalog|catalog.publish|CRIT|5,9|NOT_STARTED
TST-016|catalog|test_versions order_items|GET /catalog/tests/{id}/versions|Test catalog|catalog.read|HIST|5,9|NOT_STARTED
TST-017|catalog|packages package_tests|POST /catalog/packages|Test catalog|catalog.manage|PRICE|5|NOT_STARTED
BIL-001–004|billing/catalog|invoices invoice_items prices price_lists|POST /bookings, GET /catalog/prices|Billing|invoice.create price.read|PRICE|5–7|NOT_STARTED
BIL-005–006|billing|invoice_items|POST /bookings/quote, POST /bookings|Reception workspace|discount.apply|DISC|7|NOT_STARTED
BIL-007–009|billing|payments invoices idempotency_records|POST /invoices/{id}/payments|Billing|payment.collect|PAY|7|NOT_STARTED
BIL-010–011|billing/order|refunds adjustments order_items|POST /payments/{id}/refunds, POST /order-items/{id}/cancel|Invoice details, Order list|refund.approve order.cancel|REF|7,8|NOT_STARTED
BIL-012–014|billing|invoices payments refunds prices|GET /invoices/{id}/file, GET /collections, POST /catalog/prices|Invoice details, Collections, Test catalog|invoice.read collections.read price.manage|CLOSE|7|NOT_STARTED
SMP-001–003|specimen|specimens specimen_tests|GET /specimens/{id}/label|Sample collection|sample.label|SCAN|8|NOT_STARTED
SMP-004–007|specimen|specimen_events|POST /specimens/{id}/collect, POST /specimens/{id}/receive|Sample collection|sample.collect sample.receive|SCAN|8|NOT_STARTED
SMP-008–010|specimen|specimens specimen_events|POST /specimens/{id}/reject, POST /specimens/{id}/recollect|Sample collection|sample.reject sample.collect|REJ|8|NOT_STARTED
SMP-011|specimen|specimen_events|GET /specimens/{id}|Sample collection|sample.read|REJ|8|NOT_STARTED
WRK-001–009|laboratory|order_items specimens test_versions|GET /worklist|Laboratory worklist|worklist.read|WORK|9|NOT_STARTED
RES-001–003|laboratory|results result_versions result_values|PUT /order-items/{id}/result-draft|Result entry|result.enter|TYPE|9|NOT_STARTED
RES-004–006|laboratory|result_values reference_ranges|PUT /order-items/{id}/result-draft|Result entry|result.enter|RANGE|9|NOT_STARTED
RES-007|laboratory|critical_events|POST /order-items/{id}/critical-events|Result entry|result.acknowledge|CRIT|9,10|NOT_STARTED
RES-008–009|laboratory|parameters result_values result_versions|PUT /order-items/{id}/result-draft|Result entry|result.enter|TYPE|9|NOT_STARTED
RES-010–011|laboratory|result_events|POST /order-items/{id}/submit, POST /order-items/{id}/return|Verification queue|result.enter result.verify|AUTH|9,10|NOT_STARTED
RES-012–013|laboratory|result_versions result_specimens|GET /order-items/{id}/results|Result entry|result.read|HIST|9|NOT_STARTED
AUT-001–008|laboratory/reporting|verifications authorizations report_amendments|GET /reviews, POST /order-items/{id}/verify, POST /order-items/{id}/authorize, POST /reports/{id}/amendments|Verification queue, Report authorization|result.verify report.authorize report.amend|AUTH,AMD|10,11|NOT_STARTED
RPT-001–003|reporting|report_releases report_artifacts files jobs|POST /orders/{id}/report-releases, GET /reports/{id}/file|Report preview|report.release report.read|PDF|11|NOT_STARTED
RPT-004–007|reporting|template_versions files|POST /files, POST /templates|Organization settings|template.manage|LAY|11|NOT_STARTED
RPT-008–012|reporting|report_results authorizations result_values|GET /reports/{id}/file|Report preview|report.read|LAY|11|NOT_STARTED
RPT-013–014|reporting|report_results template_versions|POST /orders/{id}/report-releases|Report authorization|report.release|PDF|11|NOT_STARTED
RPT-015–016|reporting|report_artifacts report_amendments|POST /reports/{id}/amendments|Report preview|report.amend report.release|AMD|11|NOT_STARTED
DSH-001–009|dashboard|visits invoices payments specimens order_items results report_releases|GET /dashboard|Dashboard|dashboard.read|DASH|12|NOT_STARTED
AUD-001–006|audit|audit_events|GET /audit-events|Audit logs|audit.read|AUD|2–13|NOT_STARTED
BAK-001–008|operations|backup_status files|GET /admin/backups|Administration|backup.read and operator custody|RESTORE|12–14|NOT_STARTED
§5, §8, §10|cross-cutting|jobs audit_events|GET /me, GET /worklist|All workstations|session and scope checks|ISO,KEY,PERF,LAN,RESTORE|1–15|NOT_STARTED

## Coverage limits

- PRD §4 screens map through the workstation contracts including reset, roles, order details and administrative monitoring. §5 reliability and security span all writes. §6 stack maps to [decisions](ARCHITECTURE_DECISIONS.md) and [deployment](DEPLOYMENT_GUIDE.md). §7 exclusions remain outside implementation.
- §8 pilot scenarios use PAT/REC/PRICE, PAY/REF, SCAN/REJ, TYPE/RANGE/CRIT, AUTH/PDF/LAY/AMD, ISO/LAN/RESTORE. §10 requires PERF and KEY timing plus Phase 15 feedback and zero integrity failures. Professional validation and pilot availability remain external gates.
- Backup initiation, retention and restoration are operator procedures, only status has a web route. No machine integration, migration utility or interbranch specimen transfer in P0.
- Q16 and Q20 resolved. Public booking starts in Phase 8. ADR-16 assigns RELEASED to persisted reports. [Clinical and security policies](OPEN_QUESTIONS.md) remain gated.

## Acceptance keys for grouped requirements

Append each suffix separately to its parent with a dot, for example REC-010–011.label. Each child tests one named behavior using the parent row’s module owner, phase, permissions and [scenario oracle](TESTING_STRATEGY.md). Run and record a separate assertion per suffix. Preserve legacy ranges without assigning individual numbers by inference. For new IAM, DSH and AUD groups suffix order follows the numbered PRD. Single IDs retain their own keys. Evidence remains pending until a build records key, owner, scenario, expected and actual result, artifact and disposition.

Parent | Child suffixes | Scenario
---|---|---
ORG-001–007 | profile branding contacts registration currency timezone numbering defaults | ORG
BRN-001–003 | create edit deactivate contacts assign | ORG
BRN-004–006 | pricing templates numbering | BR
BRN-007–008 | deny consolidate | ISO
IAM-001–008 | login recovery lifecycle roles permissions branch switch platform | IAM
PAT-005–006 | visits history | HIST
PAT-007–008 | reuse repeat | REC
REC-001–004 | search register visit doctor | REC
REC-005–007 | search select packages prices | PRICE
REC-008–009 | discount urgent | DISC
REC-010–011 | invoice label | REC
REC-012–013 | status keyboard | KEY
TST-001–004 | tests codes departments parameters | CAT
TST-005–008 | units age sex ranges | RANGE
TST-009–010 | material turnaround | CAT
TST-011–014 | numeric qualitative descriptive calculated | TYPE
BIL-001–004 | invoice individual package branch | PRICE
BIL-005–006 | fixed percentage | DISC
BIL-007–009 | methods partial balance | PAY
BIL-010–011 | refund cancellation | REF
BIL-012–014 | print collections tax | CLOSE
SMP-001–003 | id barcode links | SCAN
SMP-004–007 | collect receive timestamp actor | SCAN
SMP-008–010 | reject reason recollect | REJ
WRK-001–009 | pending department date priority barcode identity deadline overdue entry | WORK
RES-001–003 | manual draft types | TYPE
RES-004–006 | range abnormal critical | RANGE
RES-008–009 | calculation observations | TYPE
RES-010–011 | submit return | AUTH
RES-012–013 | history source | HIST
AUT-001–008 | qualification queue correction actor timestamp enforcement immutability amendment | AUTH,AMD
RPT-001–003 | pdf print download | PDF
RPT-004–007 | logo header footer margins paper | LAY
RPT-008–012 | identity values units ranges flags signer | LAY
RPT-013–014 | combined templates | PDF
RPT-015–016 | preserve amend | AMD
DSH-001–009 | visits collections outstanding specimens tests approvals releases overdue visibility | DASH
AUD-001–006 | patients finance clinical permissions exports integrity | AUD
BAK-001–008 | scheduled manual encryption status retention authorization files restore | RESTORE

## Supporting route checks

Supplement the primary matrix with these scenario assignments. Apply ISO to scoped calls and IAM to public and operator access boundaries. Include success, invalid input and denial for each applicable method. Exercise invoice adjustment and cancellation rollback, receipt access, correction after authorization, failed-job recovery and replay explicitly.

Method and path | Scenario
---|---
GET /auth/csrf | IAM
POST /auth/logout | IAM
POST /auth/lock | IAM
POST /auth/unlock | IAM
POST /auth/reauth | IAM
GET /workspace | ISO
POST /organizations | ORG
GET /organization | ORG
GET /branches | ORG
GET /employees | IAM
POST /employees | IAM
PATCH /employees/{id} | IAM
GET /permissions | IAM
GET /roles | IAM
POST /roles | IAM
GET /patients/{id} | PAT
POST /doctors | REC
GET /catalog/departments | CAT
PATCH /catalog/tests/{id} | CAT
GET /orders | REC
GET /invoices | PAY
GET /invoices/{id} | PAY
GET /payments/{id}/receipt | PAY
POST /invoices/{id}/adjustments | REF
POST /invoices/{id}/cancel | REF
GET /specimens | SCAN
POST /specimens/{id}/events | REJ
POST /order-items/{id}/reopen | AUTH
GET /templates | LAY
GET /reports | PDF
GET /reports/{id} | PDF
GET /admin/jobs | PDF
POST /admin/jobs/{id}/retry | PDF

Phase 2 covers identity and scope enforcement plus foundational events. IAM employee lifecycle, role administration, broader audit commands and application-wide isolation evidence require subsequent phases.

## Phase 5A.1 target — approved design, pending implementation

Map IAM-003–008 to AC01–06 and AC09. Map attribution, replay and invalidation to AC07 and policy safety to AC08. These are design references only. Record test evidence separately before claiming implementation. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Masters architecture traceability

These references supplement existing requirements and retain their status. See [ADR-33](ADR-33.md), the [evidence split](PHASE_5_APPROVALS.md) and [proposed tests](TESTING_STRATEGY.md#configurable-masters-acceptance-plan).

| Capability | Questions and existing decisions | Acceptance cases |
| --- | --- | --- |
| TST-001–008, TST-011–016 test, parameter, formula and version management | Q05, ADR-12, ADR-16 | M01–M04, M07 |
| TST-009–010 specimen and turnaround configuration | Q15b, ADR-12 | M01, M02, M05 |
| TST-017 packages, profiles, rate categories and billing | Q08, Q09, ADR-13, ADR-18, ADR-21 | M01, M02, M06, M07 |
| Report layout and historical evidence | Q04, Q06, Q07, ADR-11 | M02, M07 |
| All Masters actions, scope, lifecycle and audit | ADR-22–25, ADR-31, ADR-32 | M01, M02, M07 and the existing authorization acceptance cases |
