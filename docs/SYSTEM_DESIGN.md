# LabBuddy — MVP System Design

Phase 6 estimate comparison and adoption preserve the original revision and require acknowledgment of the exact replacement proposal. Phase 8 conversion and cancellation preconditions are described in [Phase 6 Reception](PHASE_6_RECEPTION.md).

Reception orchestrates the existing patient directory and registration, branch estimate revisions and a rollback-only order workflow. The booking preview holds visit, order, item and initial status writes on one scoped transaction. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

Deliver each routine laboratory workflow through the existing workstation, scoped services and persistence. No customer-specific code paths or recurring operator intervention. Prefer extending an existing Master over parallel configuration systems. Public-facing controls must reflect actual server capabilities. Keep protected operations unavailable until their release conditions are satisfied.

Parameter Master and Specimen Master own reusable organization draft revisions. Test Master resolves their selected snapshots under the same tenant transaction and persists the exact revision keys alongside existing test-local metadata. Profiles inherit the pinned content through their selected test revisions. See the [staff workflow](TEST_MASTER.md).

**Version:** 0.2.0 | **Status:** Phase 0 architecture baseline, subject to [decision gates](OPEN_QUESTIONS.md)
**Companion:** `docs/PRD.md` v0.2.0  
**Scope:** Manual-entry pathology laboratory workflow; cloud and local deployment.

## Configuration architecture

[ADR-33](ADR-33.md) defines one Masters workspace over the existing modular monolith. Catalog owns department, test, parameter and package definitions. Specimen and laboratory workflows validate compatibility and timing semantics. Catalog rate definitions supply versioned pricing inputs to billing, which owns monetary calculations, transaction snapshots and ledger safeguards. Existing doctor, reporting and identity owners retain their data. Cross-module calls use approved interfaces. Avoid an untyped global settings table or a second authorization engine.

**Write path.** Resolve the authenticated tenant and scope, authorize the precise action under ADR-32, validate structure and dependencies, then append the revision, audit and replay record atomically. Publishing must additionally verify qualified evidence, dependency versions, effective periods and override compatibility. Keep the V21 draft boundary intact. New review and publishing paths require separate approval.

**Read path.** At the defined business event, resolve the exact approved subject and revision, apply permitted branch variation and employee restrictions, and enforce independent qualifications and hard invariants. Pin the result and provenance on dependent records. Historical reads use pinned revisions. Current access is rechecked independently. Arbitrary expressions and implicit fallback to another site, a draft or synthetic data are prohibited.

**Evidence.** Build and exercise generic engines against synthetic cases. Validate the engine's supported modes with qualified reviewers separately from the laboratory's supplied values. Neither a successful calculation nor an approved value alone enables operational use.

## 1. Architecture decisions

| Decision | Choice | Rationale |
|---|---|---|
| Backend | Java 21, Spring Boot modular monolith | Transactional workflows and manageable solo development |
| Frontend | Next.js, TypeScript, Tailwind, shadcn/ui | Desktop-first browser application |
| Database | PostgreSQL, Flyway, JPA/Hibernate | Relational integrity and versioned migrations |
| Tenancy | Shared schema, tenant-scoped records, RLS defense in depth | One codebase and economical hosting |
| API | REST JSON, OpenAPI, generated TypeScript client | Explicit contracts |
| Authentication | Spring Security, server-side sessions | Revocation and offline local authentication |
| Reports | JasperReports and PDFBox | Controlled PDF rendering and letterhead composition |
| Jobs | PostgreSQL-backed durable jobs | Avoid separate queue infrastructure initially |
| Storage | Private filesystem locally; private S3-compatible storage in cloud | Same storage interface, different deployment adapters |
| Deployment | Docker Compose, Nginx, HTTPS | Simple single-server deployment |

No microservices, Redis, Kafka, Kubernetes, Rust agent or analyzer protocol implementation in MVP. These are proposed engineering choices, not customer requirements.

## 2. System context

```mermaid
flowchart LR
    U[Authorized laboratory staff] --> N[Nginx HTTPS]
    N --> W[Next.js web application]
    N -->|/api/v1| B[Spring Boot modular monolith]
    B --> D[(PostgreSQL)]
    B --> S[Private document storage]
    B --> J[Durable job worker]
    J --> D
    J --> S
    O[Authorized operator] --> K[Backup and restore tooling]
    K --> D
    K --> S
```

Nginx routes UI and API under the same origin. The browser never connects directly to PostgreSQL or storage. Next.js is not a second business backend. The worker runs in the backend deployment initially; a separate worker process is optional later. No external service is required for local login, clinical processing or PDF generation.

## 3. Backend modules and ownership

| Module | Owns | Public operations / dependencies |
|---|---|---|
| identity | Users, credentials, sessions, memberships, roles, grants | Authenticate, resolve actor and scopes |
| organization | Tenants, branches, settings, numbering | Resolve active branch and configuration |
| patient | Demographics, identifiers, referring doctors | Register, search, update, authorized history |
| catalog | Departments, tests, versions, parameters, ranges, packages, prices | Resolve published configuration and pricing |
| order | Visits, orders, order items, status history | Book tests, cancel eligible items; patient/catalog |
| billing | Estimates, invoices, lines, adjustments, payments, refunds | Issue, collect, refund; order/catalog |
| specimen | Samples, test associations, specimen events | Collect, receive, reject, recollect; order |
| laboratory | Result drafts, versions, flags, critical communication, verification and authorization | Enter, submit, verify, authorize; specimen/order/catalog |
| reporting | Template versions, release snapshots, report artifacts, amendments | Render and release; laboratory/order/patient |
| dashboard | Permission-scoped read projections | Aggregate module data without owning clinical records |
| audit | Append-only audit events | Record actor and business changes |
| jobs | Durable job execution and retry metadata | Schedule and claim jobs |

Reception is a UI workflow and application orchestration service, not a second owner of patients or invoices. Worklists are laboratory read models. Backup tooling is operational infrastructure, not an unrestricted database API.

### 3.1 Module boundaries

- Package by business domain, not global controller/service/repository folders.
- Each module exposes application services and immutable DTOs; repositories and JPA entities remain internal.
- Cross-module commands use public interfaces. Do not mutate another module's tables through its repositories.
- Cross-module references use IDs. Database foreign keys remain mandatory even when ORM associations are omitted.
- Use synchronous calls for invariants that must commit together. Use durable jobs/outbox records for asynchronous side effects.
- Avoid cyclic module dependencies. Cross-domain orchestration lives in a dedicated workflow package. Check compiled dependencies with the JUnit architecture tests using the Java 21 JDK.

### 3.2 Phase 3.5 package layout

Keep each business module at the top level. Within it, controller handles Spring MVC, dto/request and dto/response define transport records, service coordinates authorization and transactions, domain owns invariants, repository encapsulates persistence, entity maps database rows and mapper converts to safe responses. Use config, security, operator and exception only where applicable. Group related operations in one service when their transaction and permission rules are shared. Next.js remains the presentation layer.

The organization module exposes administration of membership and role projections through the existing database interface. Identity owns authentication, lookup, sessions and operator identity binding. Neither module calls the other's repositories. Shared tenancy establishes the verified physical connection for JDBC and Hibernate. See [backend guide](BACKEND_ARCHITECTURE.md) for examples and the database function review.

## 4. Repository layout

```text
labbuddy/
  AGENTS.md
  README.md
  docs/
    PRD.md
    SYSTEM_DESIGN.md
    DATABASE_SCHEMA.md
    MULTI_TENANCY.md
    SECURITY_ARCHITECTURE.md
    API_SPECIFICATION.md
  apps/web/
    src/app/
    src/features/
    src/components/
    src/lib/api/
    src/lib/auth/
    tests/
  backend/
    pom.xml
    src/main/java/com/labbuddy/
      identity/
      organization/
      patient/
      catalog/
      order/
      billing/
      specimen/
      laboratory/
      reporting/
      dashboard/
      audit/
      jobs/
      workflow/
      shared/
    src/main/resources/db/migration/
    src/test/
  infrastructure/
    nginx/
    docker/
    backup/
  compose.yaml
  .github/workflows/
```

Inside each domain use `api`, `application`, `domain`, `infrastructure` packages where useful. Keep shared code limited to genuinely cross-cutting primitives. Maven and pnpm are proposed defaults; commit lockfiles and Maven wrapper.

## 5. Tenant and branch isolation

Organization is the tenant. Branch is an operational authorization scope, not a separate tenant. Patients and test definitions are organization-wide; visits, orders, invoices, specimens and reports carry an owning branch. Branch pricing and templates may override organization defaults.

1. Authenticate the user and validate active membership on every protected request.
2. Resolve selected organization and branch from the session/request, checking server-side grants; never trust a supplied tenant header alone.
3. Start a database transaction and set transaction-local tenant context before any tenant query.
4. Apply explicit tenant predicates and branch authorization in application services; PostgreSQL RLS provides additional tenant isolation.
5. Clear request context on completion. Transaction-local settings must not leak across pooled connections.

All tenant-owned tables have non-null `organization_id`. Branch-owned rows also carry `branch_id`. Use composite unique keys and foreign keys such as `(organization_id, patient_id)` and `(organization_id, branch_id)` to prevent cross-tenant relationships. Apply branch-consistent composite constraints where relationships must remain in the same branch.

RLS policies deny access if tenant context is missing; enable and force RLS on tenant tables. The runtime database role must not own tables or have BYPASSRLS. Migration/backup roles are separate and unavailable to web requests. Identity bootstrap and tenant discovery need narrowly scoped, explicitly designed queries before tenant context exists. Test background jobs, exports, native SQL and connection reuse. RLS is not a substitute for branch or clinical authorization.

Organization-wide patient search returns minimal identity fields to authorized reception staff. Historical visits/results are filtered by branch and clinical permissions. Platform administration does not grant patient access. Support access, if ever added, must be explicitly authorized and audited.

## 6. Data architecture

### 6.1 Logical model

```mermaid
erDiagram
    ORGANIZATION ||--o{ BRANCH : contains
    ORGANIZATION ||--o{ PATIENT : registers
    USER ||--o{ MEMBERSHIP : holds
    ORGANIZATION ||--o{ MEMBERSHIP : grants
    PATIENT ||--o{ VISIT : attends
    BRANCH ||--o{ VISIT : hosts
    VISIT ||--o{ LAB_ORDER : contains
    LAB_ORDER ||--|{ ORDER_ITEM : requests
    TEST ||--|{ TEST_VERSION : versions
    TEST_VERSION ||--|{ PARAMETER_VERSION : defines
    TEST_VERSION ||--o{ ORDER_ITEM : snapshots
    LAB_ORDER ||--o{ INVOICE : bills
    INVOICE ||--|{ INVOICE_LINE : contains
    INVOICE ||--o{ PAYMENT : receives
    PAYMENT ||--o{ REFUND : reverses
    LAB_ORDER ||--o{ SPECIMEN : collects
    SPECIMEN ||--o{ SPECIMEN_TEST : links
    ORDER_ITEM ||--o{ SPECIMEN_TEST : requires
    ORDER_ITEM ||--o{ RESULT_VERSION : records
    RESULT_VERSION ||--o{ RESULT_VALUE : contains
    LAB_ORDER ||--o{ REPORT_RELEASE : publishes
    REPORT_TEMPLATE ||--|{ TEMPLATE_VERSION : versions
    TEMPLATE_VERSION ||--o{ REPORT_RELEASE : renders
```

This is conceptual, not executable DDL. Detailed cardinalities, adjustments, authorization records, reference range versions, report-result links and indexes belong in `DATABASE_SCHEMA.md`.

### 6.2 Data conventions

- UUID internal identifiers; separate human-readable patient, visit, sample, invoice and report numbers. Allocate numbers transactionally using scoped counters; never `MAX+1`. Do not promise gapless numbering without legal validation.
- `timestamptz` for instants; branch timezone for local business dates. Store date of birth separately from estimated age and its observation date.
- PostgreSQL `numeric` and Java `BigDecimal` for money and quantitative results. Define precision and rounding in domain policy. Serialize money and precision-sensitive numbers as decimal strings in JSON.
- Published test/parameter/range/template versions are immutable. Snapshot ordered test version, prices, demographics relevant to interpretation, selected ranges and report display data at appropriate workflow boundaries.
- Use optimistic version columns for mutable records; row locks for competing payment/refund/numbering and release operations. Never use blanket soft deletion for financial or clinical history; use explicit lifecycle transitions.
- Index tenant-first access paths for patient search, branch worklists, invoice status, specimen barcode and job claims. Add unique constraints for scoped identifiers and idempotency keys.

## 7. Core workflow and transaction boundaries

```mermaid
sequenceDiagram
    participant R as Reception
    participant A as Backend
    participant D as PostgreSQL
    participant T as Technician
    participant P as Authorized clinician
    participant W as Report worker
    R->>A: Register/reuse patient
    A->>D: Commit patient and audit
    R->>A: Confirm booking with idempotency key
    A->>D: Commit visit, order, invoice and planned specimens
    R->>A: Record payment
    A->>D: Commit payment and audit
    T->>A: Collect/receive specimen
    A->>D: Commit specimen events
    T->>A: Save and submit results
    A->>D: Commit result version
    P->>A: Verify and authorize exact version
    A->>D: Commit authorization
    P->>A: Request release
    A->>D: Commit immutable snapshot and job
    W->>D: Claim job
    W->>W: Render and store PDF
    W->>D: Commit artifact metadata and release status
```

Booking validates tenant, branch, patient, active test versions, pricing and discount permissions; server computes totals. Patient registration may be separate. Payments are separate commands so a failed payment does not erase a valid booking. Recording a payment must not imply a payment gateway settlement. Repeated requests with the same key and payload return the original outcome; different payloads with the same key are rejected.

**Optional enquiry.** Billing owns branch estimates and prices them through the same catalog and calculation services used for booking. Reception may save or issue one before patient selection. The PDF uses trusted backend rendering without a clinical release. Accept through the existing booking command with an estimate reference. Lock, revalidate and link it within the booking commit per [billing](BILLING_ENGINE.md). No independent conversion endpoint or payment side effect.

ADR-16 assigns RELEASED to persisted reports only. Derive the milestone per included revision, keeping any newer draft separate.

### 7.1 State transitions

| Aggregate | Main transitions / rules |
|---|---|
| Estimate | DRAFT → ISSUED → CONVERTED, expiry and cancellation per billing |
| Order item | BOOKED → IN_PROGRESS → COMPLETED; cancellation guarded by specimen/result/financial state |
| Invoice lifecycle | DRAFT → ISSUED; cancellation only through permitted reversal/adjustment workflow |
| Payment status | UNPAID / PARTIALLY_PAID / PAID derived from net financial records; credits are not payments |
| Specimen | PENDING_COLLECTION → COLLECTED → RECEIVED → PROCESSING → PROCESSED; rejection and recollection preserve history |
| Result | DRAFT → SUBMITTED → VERIFIED → AUTHORIZED; correction creates a new version and invalidates prior approval for the new version |
| Report | PENDING_RENDER → RELEASED or FAILED; amendment creates a new release linked to original |

Order completion and report release are distinct. Report status may be derived for reception. Whether partial release, same-user verification/authorization and release with outstanding payment are permitted must be validated with laboratory policy. Do not silently impose a payment gate on clinical release.

### 7.2 Clinical invariants

- Results must reference the correct ordered test, patient context and acceptable specimen; reject cross-tenant or mismatched associations.
- Numeric, qualitative and text values are typed; missing values are not zero. Validate configured units and applicable ranges. If no unambiguous range exists, flag configuration for review rather than inventing one.
- Age-dependent interpretation uses the approved reference event (proposed specimen collection time); preserve inputs and chosen range. Formula evaluation uses a restricted expression model, never arbitrary code execution.
- Critical values require documented communication/acknowledgment according to approved lab policy. Do not infer medical advice from flags.
- Authorizations bind to immutable result versions. Concurrent changes invalidate stale approval requests. Released PDFs and their snapshots are immutable; corrections create traceable amendments.

### 7.3 Financial invariants

Invoice lines retain original price, discount and tax snapshots. Issued invoices are corrected through recorded adjustments or legally appropriate credit notes, not destructive edits. Payments and refunds are append-only business records; lock affected balances during changes and prevent duplicate or excessive refunds. Distinguish invoice totals, collections, refunds and outstanding amounts. Any overpayment/credit handling requires explicit policy. Detailed allocation, rounding and tax rules belong in `BILLING_ENGINE.md`.

## 8. API design

Use `/api/v1`, JSON, OpenAPI, generated TypeScript types/client. Illustrative routes (final contract pending):

| Method | Route | Purpose |
|---|---|---|
| POST | /auth/login | Create session |
| POST | /auth/logout | Revoke session |
| GET | /me | Actor, memberships and allowed scopes |
| POST | /context | Select authorized organization/branch |
| GET/POST | /patients | Search/register |
| GET | /catalog/tests | Published catalog |
| POST | /bookings | Transactional booking |
| POST | /invoices/{id}/payments | Record payment |
| POST | /payments/{id}/refunds | Authorized refund |
| POST | /specimens/{id}/collect | Collection event |
| POST | /specimens/{id}/reject | Rejection event |
| GET | /worklist | Scoped work queue |
| PUT | /order-items/{id}/result-draft | Save draft with expected version |
| POST | /order-items/{id}/submit | Submit exact version |
| POST | /order-items/{id}/verify | Verify exact version |
| POST | /order-items/{id}/authorize | Authorize exact version |
| POST | /orders/{id}/report-releases | Request release (202) |
| GET | /reports/{id}/file | Authorized PDF stream |

Use stable error codes and RFC 9457 problem details, field validation errors, correlation IDs, bounded pagination and allowlisted sorting. Return 401 for unauthenticated requests, 403 for forbidden operations, 404 for inaccessible resources where existence disclosure is unsafe, 409 for stale state/conflicts, 422 for domain validation. Never expose stack traces or patient details in error logs. Require idempotency keys for booking, payments, refunds and release requests. Scope keys by tenant and operation/actor as appropriate. Use expected versions or `If-Match` for concurrent edits.

## 9. Frontend architecture

Next.js App Router with feature-oriented modules. Use TanStack Query for server state, React Hook Form and Zod for forms, generated API client for transport. Backend validation remains authoritative. Use server rendering selectively; patient data must never enter shared Next.js caches, static generation, analytics or persistent browser storage. Authenticated responses use private/no-store caching policy. Clear query caches on logout or context change; include tenant/branch in query keys.

Desktop shell: sidebar, branch selector, global patient search (permission scoped), task queues and user menu. Reception prioritizes keyboard navigation, fast test search, visible pricing and explicit booking confirmation. Laboratory screens show sample identity and test context throughout entry. Authorization screens display exact versions, abnormal flags and correction history. Avoid optimistic UI for payments, authorization and release; display committed server state. Provide loading, empty, permission-denied, conflict and retry states.

Printing: browser PDF printing for A4 and supported label formats; no silent printing or native printer agent in MVP. Validate physical printer dimensions and margins with pilot hardware. Local fonts/assets must be bundled; no CDN dependency.

## 10. Report pipeline and storage

1. Validate authorization of every included result version and resolve approved template version.
2. Persist immutable release snapshot and job in one transaction; return pending status.
3. Worker renders using trusted bundled Jasper templates, configured branding and embedded fonts. PDFBox composes approved PDF backgrounds; preprinted mode uses calibrated margins.
4. Write PDF to private storage using deterministic release-scoped key; verify checksum and size. Mark RELEASED only after durable storage succeeds and metadata commits.
5. Retries reconcile existing artifacts safely; orphaned artifacts are cleaned only after verifying they are unreferenced. Never overwrite released files. Downloads recheck tenant, branch and report permission.

Store template assets and released reports with tenant-scoped opaque keys, checksum, MIME type, size and version metadata. No public buckets or guessable patient filenames. Validate uploaded PDF/image size and type, reject active/unsafe content, isolate rendering resources and do not accept arbitrary executable Jasper templates. Report release snapshots contain sensitive data and require the same access controls as results.

## 11. Durable jobs and failure handling

Use a job table with tenant, type, payload reference, status, attempts, next run, lease expiry and last safe error. Workers claim bounded batches with `FOR UPDATE SKIP LOCKED`, commit claims quickly, perform external work outside the claim transaction, then finalize with lease ownership checks. Recover expired leases; bounded exponential backoff and terminal failed state with authorized retry. At-least-once execution requires idempotent handlers. Job discovery across tenants must use a narrow privileged claim mechanism, then execute each job under its tenant context; no unrestricted clinical reads.

| Failure | Behavior |
|---|---|
| Browser/network interruption | Show uncertain outcome; retry same idempotency key |
| Database unavailable | Fail safely; do not accept uncommitted clinical writes |
| PDF rendering failure | Keep report pending/failed; no release until artifact exists |
| Storage unavailable | Retry durable job; no broken released report |
| Concurrent result edit | Reject stale version and reload |
| Local internet outage | Continue LAN workflow; external services not required |
| Local server failure | Workstations unavailable until recovery; restore tested backup |

## 12. Security baseline

Use same-origin secure HttpOnly session cookies, CSRF protection for mutations, session rotation on login/context privilege changes, inactivity and absolute expiry, rate limiting and strong password hashing (Argon2id). Persist sessions in PostgreSQL for restart recovery. Recheck membership/permissions after revocation; do not rely on stale client grants. Local password reset must work through authorized administrator-assisted recovery without email dependency. Require offline-compatible TOTP for privileged accounts in both modes. See ADR-22–25 for alias, session and retry decisions.

TLS for cloud and local LAN (trusted local certificate setup); restrict firewall access and do not expose database ports publicly. Secrets outside Git, least-privilege database/storage credentials, encrypted backups and appropriate disk/storage encryption. Audit significant mutations in the same transaction; protect audit table against runtime update/delete and restrict audit reads. Record safe change metadata; avoid unrestricted PHI copies. No patient data in application logs, telemetry or third-party crash tools. Define retention, access/export procedures and incident response before pilot. Indian privacy/clinical/tax compliance needs qualified review; architecture alone does not certify compliance.

## 13. Deployment topology

| Component | Cloud | Local |
|---|---|---|
| UI/API | Containerized on hosted server | Same images on lab server |
| Database | Private PostgreSQL, managed preferred | PostgreSQL on persistent local volume |
| Storage | Private object storage | Protected persistent filesystem |
| TLS | Public trusted certificate | Local trusted certificate and hostname |
| Connectivity | Internet | LAN; internet optional |
| Backups | Encrypted separate failure domain | Encrypted external/offsite destination as approved |

Local deployment uses one authoritative server, not one database per workstation. Prefer a supported Linux server initially; Windows-host deployment requirements remain unvalidated. Remote branches use cloud or secure VPN access to a central server; no public port forwarding or offline multi-master sync. Separate development, staging and production configuration. Seed synthetic data only outside authorized production migration.

CI builds immutable versioned images, runs tests, scans dependencies and publishes artifacts. Flyway runs once per deployment with a dedicated migration role; runtime startup validates schema. Use tested upgrade procedures, pre-upgrade backups and compatible migrations. Rollback may require restore for incompatible schema changes; never assume reverting an image reverses database changes. Health endpoints expose minimal liveness/readiness data without secrets.

## 14. Backup, recovery and observability

Back up PostgreSQL plus report/template artifacts and required configuration. Coordinate a consistent recovery point using a controlled write pause for the initial local backup approach, or a validated snapshot/manifest strategy. Encrypt backups, separate them from the primary disk, verify checksums, monitor failures and test restoration into an isolated environment. Restore must verify report references, checksums, financial balances and tenant isolation. Keep encryption keys recoverable separately. Proposed pilot targets: RPO 24 hours and RTO 4 hours, subject to laboratory approval; cloud PITR may improve RPO. No guarantee until tested.

Collect structured redacted logs, correlation IDs, request latency/error rates, DB pool metrics, job backlog/failures, storage capacity and backup age. Restrict operational dashboards. Use synthetic health checks and avoid patient identifiers in metric labels. Proposed benchmark: 10 concurrent staff, 200 visits/day, 100k historical patients; validate with pilot and measure p95 routine API latency below 500 ms and routine PDF generation below 5 seconds. These are test assumptions, not measured capacity.

## 15. Future machine integration boundary

MVP enables only MANUAL result source. Preserve source provenance and a domain command that accepts typed result values, ordered test identity and specimen identity. Future analyzer adapters will map raw messages into that command, enforce idempotency, handle unmatched specimens and pass through the same validation/authorization flow. Do not build HL7/ASTM parsers, DLL loaders, device licensing, agent endpoints or speculative driver tables now. LabBuddy Connect will be separately specified after physical analyzer access and authorized documentation are available.

## 16. Testing and release gates

| Layer | Required coverage |
|---|---|
| Unit | State transitions, money, ranges, calculations, permissions |
| Integration | Real PostgreSQL via Testcontainers; migrations, RLS, composite FKs, rollback, concurrency, idempotency |
| Architecture | Module dependency rules |
| API | OpenAPI contract, invalid input, unauthorized object access |
| E2E | Playwright: patient → booking → payment → specimen → results → approval → PDF |
| Reports | Approved fixtures, page breaks, units, fonts, letterhead calibration, amendment preservation |
| Security | Cross-tenant/branch access, CSRF, session revocation, upload validation, exports, pooled connection isolation |
| Operations | Internet-disconnected local workflow, restart/job recovery, backup restore, upgrade rehearsal |

Follow [roadmap](DEVELOPMENT_ROADMAP.md) phases sequentially. Test Phase 6 order internals in rollback fixtures, Phase 7 billing against synthetic orders and Phase 8 complete booking including planned specimens. No public partial booking. First vertical slice in Phase 11: one tenant and branch, receptionist and authorized clinician, one clinically approved test configuration, patient booking, invoice/payment, specimen barcode, manual results, authorization and PDF. Then expand to the full P0 PRD. No real clinical deployment until qualified staff validate test configurations, reports and workflows, security review passes and restore is demonstrated.

## 17. Open decisions and implementation order

Pending: actual clinical approval/critical-result policies, partial reports, invoice cancellation and tax treatment, barcode hardware, local server OS and certificate setup, migration needs, retention, workload and recovery targets. Clinical configuration must be approved by qualified staff. Customer willingness to use manual-entry MVP remains unvalidated.

[Architecture decisions](ARCHITECTURE_DECISIONS.md) distinguish approved constraints from proposals. The [Phase 0 review](PHASE_0_REVIEW.md) records downstream gates. No future feature is authorized by a design example.

## Phase 3 boundary

The identity module runs standalone operator provisioning, the organization module handles authenticated administration and storage handles private PNG files. The web API cannot run the operator command. Use the existing runtime pool and transaction-local scope for administration, serialize writes per laboratory, and execute permission-sensitive changes through the restricted database operation. See [ADR-26 and ADR-27](ARCHITECTURE_DECISIONS.md) and the [operator workflow](DEPLOYMENT_GUIDE.md).

## Phase 5A.1 target — approved design, pending implementation

Identity resolves scoped rights for the entire monolith. Organization coordinates access changes. Each domain enforces its own policy and immutable safety rules. One verified connection carries resolution, mutation, replay and audit. Compare old and new decisions before switching every consumer together. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Isolated manual-order rehearsal

The workflow module exercises a single manual item using a scoped patient identifier, exact test and rate revisions, precomputed amount, separate payments, specimen linkage and revision-bound decisions. It consumes synthetic rights and qualification sets in tests. It has no Spring route, live authorization, tax policy, persistent report release or ledger. Only the test harness renders synthetic HTML. Use [ADR-34](ADR-34.md) for MVP access boundaries and retain ADR-16 for the production release lifecycle.

## D-7 Option C — Centralized Bounded Access (V36)

For organizations opted in via `access_org_config.bounded_assignment = true`, the `organization` module exposes `/api/v1/access/**` (`AccessManagementController`, `AccessManagementService`, `AccessManagementRepository`) backed by V36 forced-RLS private tables and `SECURITY DEFINER` PostgreSQL functions (`change_access`, `check_access_replay_scope`, `list_assignment_scopes`, `inspect_employee_access`, `access_role_impact`, `access_change_history`). Cross-module bootstrap/recovery stays inside `identity/operator/AccessSetup.java` (`ACCESS_SCOPE` mode in `Provisioning.java`). Zero per-module CLI provisioning commands and zero silent global cutover: un-enrolled organizations retain V8 compatibility. See [ACCESS_MANAGEMENT.md](ACCESS_MANAGEMENT.md).

## V41 Masters & Settings Architecture (25 December 2026)

- **`catalog` module** owns Reference Range Master (`ReferenceRangeDraft*`), Container Master (`ContainerDraft*`), reusable Parameter & Specimen Masters (`ParameterDraft*`, `SpecimenDraft*`), Test Master revision pins/diffs (`ClinicalDraft*`), Clinical Profile presentation & independent parameter selection (`PackageDraft*`), and Turnaround Settings (`TurnaroundSettings*`).
- **`billing` module** owns Generic Billing Settings (`BillingSettings*`: draft payment methods, currency/tax-category metadata, workflow flags, linked rate/discount metadata, branch override eligibility, restore inheritance, and non-operational decimal-echo simulation).
- **Workstation integration** (`workstation.tsx`) preserves the 11 logical Masters areas and default tabs (`Parameters | Reference Ranges`, `Specimens | Containers`, `Commercial Packages | Clinical Profiles`, `Discount Master | Billing Settings`), enables `Turnaround settings` and `Billing settings`, and surfaces a server-permission-gated **Settings** hub (`Laboratory settings`, `Branch settings`, `Turnaround settings`, `Billing settings`). `<BillingSettings>` keys on `${scope.membershipId}:${scope.branchId}` so inline MFA re-verification preserves drafts and notices across `contextRevision` rotation.

## Phase 8 synthetic engineering

The synthetic booking coordinator owns the visit and order transaction. It validates patient and doctor references, obtains quote and estimate evidence through existing module services, calls the ambient V51–V53 invoice writer, and pins specimen requirements before commit. Specimen lifecycle mutations serialize on the order before the specimen. Coordinated cancellation observes that lock order and obtains the financial lock before posting the reversal. [Phase 8 engineering](PHASE_8_ENGINEERING.md)

## Synthetic laboratory worklist and manual results

The laboratory module consumes the scoped Phase 8 booked item, specimen requirements and active replacement evidence. The same order lock coordinates specimen lifecycle mutations and append-only result revisions. The service evaluates configured values in the tenant transaction and commits the revision, audit and replay evidence together. Clinical verification is a separate Phase 10 assignment. [Phase 9 engineering and acceptance](PHASE_9_ENGINEERING.md)
## Laboratory clinical review boundary

The laboratory module owns the synthetic settings, queue, exact clinical decisions, corrective links and read-only eligibility assessment. It uses the same transaction-local scope and order lock as result entry and specimen custody. Reporting will consume the exact scoped decision and eligibility contract after Phase 11 assignment. [Phase 10 engineering](PHASE_10_ENGINEERING.md)
