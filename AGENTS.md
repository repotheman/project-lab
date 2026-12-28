# AGENTS.md — LabBuddy Development Instructions

## 1. Project Overview

LabBuddy is a multi-tenant Laboratory Information Management
System (LIMS) for pathology laboratories and diagnostic centers.

The application supports two deployment models:

- LabBuddy Cloud: centrally hosted SaaS.
- LabBuddy Local: on-premises installation accessible over LAN.

Both deployment models must use the same application codebase.

The MVP focuses on complete laboratory operations with manual
result entry. Machine interfacing is explicitly out of scope.

## 2. Source of Truth

Before implementing any feature, read the relevant documentation:

- docs/PRD.md
- docs/SYSTEM_DESIGN.md
- docs/DATABASE_SCHEMA.md
- docs/MULTI_TENANCY.md
- docs/SECURITY_ARCHITECTURE.md
- docs/API_SPECIFICATION.md
- docs/BILLING_ENGINE.md
- docs/REPORT_ENGINE.md
- docs/UI_UX_GUIDELINES.md
- docs/TESTING_STRATEGY.md
- docs/DEPLOYMENT_GUIDE.md
- docs/DEVELOPMENT_ROADMAP.md

Do not assume that a missing document exists.

If documentation is missing, contradictory, or insufficient:

1. Identify the missing requirement or conflict.
2. Explain its implementation impact.
3. Propose a solution.
4. Request approval before making significant architectural,
   clinical, financial, or security-related decisions.

Do not silently modify product requirements.

## 2.1 Configurable laboratory platform

LabBuddy supplies generic software. Authorized laboratory staff maintain
their own clinical, operational and commercial masters. Separate generic
capability, configurable policy, mandatory invariant, customer value
and qualified validation in requirements and acceptance criteria.
Missing customer values do not block generic development. Use clearly
labeled synthetic fixtures in isolated tests, never as production
defaults. Keep unresolved domain choices explicit and fail closed.

Q05, Q15b, Q08 and Q09 require qualified validation of supported engine
semantics and separate approval of each lab's configuration before use.
Do not ask developers to supply real lab data. Continue generic work
within existing approvals. Preserve sections 12, 13 and 26, ADR-32,
draft isolation, inactive tests and the prohibition on live pricing or
formal clinical review without approval. See docs/PHASE_5_APPROVALS.md
and docs/ADR-33.md (approved design, no new authority).

## 2.2 MVP priority

Follow the delivery order in docs/DEVELOPMENT_ROADMAP.md. Advanced
ADR-32 governance is frozen at V28. Preserve code, migrations and
tests. Keep staging disabled. Do not resume enterprise governance
as an MVP prerequisite. ADR-34 is approved for implementation and isolated verification.
Routine permission codes follow its classification and default-deny
rules. Continue synthetic workflow development without live cutover.
Retain live access checks and clinical, financial and release gates.

## 2.3 Self-service acceptance

Develop the backend first. Prioritize business rules, database integrity,
authorization, complete APIs and transactional tests. Keep the frontend
functional and verify routine tasks through the workstation. Schedule the
comprehensive visual redesign after the core backend workflows.

After initial onboarding, authorized lab staff must be able to complete routine
work from the application without developer help, CLI provisioning, manual SQL,
source changes or a support ticket. Reserve operator tools for exceptional
bootstrap and recovery. Never make a job title a substitute for permissions.

Build one usable workflow at a time across storage, API, UI and tests. Let
laboratories configure their own values. Show scope, inheritance, validation,
change impact and recovery from mistakes. Apply permitted branch overrides
and employee restrictions without weakening mandatory safeguards. Avoid
speculative enterprise features and repeated approvals for routine engineering.

Before reporting a workflow complete, demonstrate it with synthetic records
through the workstation and real backend, including reopening saved data and
handling an error. Record usable tasks separately from isolated previews,
remaining engineering, qualified validation and production activation. Keep
sections 2.1, 2.2, 12, 13 and 26 in force.

## 2.4 Fast daily work and pragmatic MVP delivery

Both agents should start with the employee's task. Identify the shortest safe path from the current workspace to a visible outcome. Deliver the smallest complete change that supports it. Reuse existing components, APIs, permissions and transactions. Defer speculative abstractions, extra approvals and cosmetic expansion. Fix routine friction as part of delivery.

- Backend agent: support scoped lookup, reuse of saved data and actionable errors. Avoid repeated requests per row and repeated entry of information the server already has. Keep server-side checks authoritative.
- Frontend agent: keep context visible, preserve keyboard flow and remove avoidable navigation. Own the scoped design pilot. Coordinate shared files with the backend agent before editing them.
- Both agents: follow [daily tasks](docs/UI_UX_GUIDELINES.md) and [verification](docs/TESTING_STRATEGY.md). Report the path demonstrated, errors recovered from and remaining friction in existing delivery notes. Run focused checks while iterating and the required regression suites at closure.
- Keep safety, privacy, explicit agreements, MFA, audit and irreversible-action safeguards intact. Never rush clinical judgment. Resolve routine choices independently and group consequential questions under sections 2 and 26.

## 3. Technology Stack

### Frontend

- Next.js
- TypeScript with strict mode
- Tailwind CSS
- shadcn/ui
- TanStack Query
- React Hook Form
- Zod

### Backend

- Java 21
- Spring Boot
- Spring Security
- Spring Data JPA
- Hibernate
- Spring Modulith where appropriate
- Bean Validation
- OpenAPI

### Database

- PostgreSQL
- Flyway migrations
- PostgreSQL Row-Level Security
- PostgreSQL-backed sessions

### Reporting

- JasperReports
- Apache PDFBox

### Infrastructure

- Docker
- Docker Compose
- Nginx
- GitHub Actions
- S3-compatible object storage for cloud deployments
- Private filesystem storage for local deployments

### Testing

- JUnit 5
- Mockito
- Testcontainers
- Playwright

Do not introduce additional frameworks, databases, message
brokers, or infrastructure services without justification
and approval.

## 4. Repository Structure

labbuddy/
  AGENTS.md
  README.md
  docs/
  apps/
    web/
  backend/
  infrastructure/
    docker/
    nginx/
    cloud/
    on-premise/
  .github/
    workflows/

Keep frontend, backend, documentation, and infrastructure
responsibilities clearly separated.

Do not create unnecessary applications or packages.

## 5. General Development Principles

- Prefer correctness over implementation speed.
- Prefer maintainability over clever abstractions.
- Follow SOLID, DRY, KISS, and YAGNI where appropriate.
- Do not introduce abstractions without a concrete need.
- Avoid premature optimization.
- Avoid unnecessary dependencies.
- Do not duplicate business logic.
- Do not hardcode business configurations.
- Keep functions and classes focused.
- Use meaningful names.
- Remove unused imports and dead code.
- Do not leave placeholder implementations in critical paths.
- Never claim a feature works unless it has been verified.

## 6. Backend Architecture

Use a modular monolith.

Organize backend code by business domain rather than creating
one global controller, service, and repository directory.

Expected modules include:

- identity
- organization
- branch
- patient
- catalog
- reception
- order
- billing
- specimen
- laboratory
- result
- authorization
- reporting
- audit
- storage
- jobs
- dashboard

Each module should own its business logic and persistence.

Phase 3.5 package convention (create only packages with real responsibilities):

patient/
  controller/
  service/
  repository/
  entity/
  domain/
  dto/request/
  dto/response/
  mapper/
  exception/

Keep module-specific security, config and offline operator commands
in their owning module. Shared packages hold only cross-cutting code
such as tenancy, error handling and replay. Follow the ownership map
in docs/SYSTEM_DESIGN.md. Use resource-specific controllers and
descriptive Service, Repository, Request and Response names. Keep
request and response records separate from persistence objects.
Extract mappers when conversion is nontrivial. Avoid empty layers
and pass-through interfaces. Tests mirror production packages.

Prefer Spring Data JPA for ordinary entity access. Map explicit
tables and columns, UUID identifiers, lazy relationships and @Version
where mutable. Never accept an entity as request input. Use JDBC for
transaction-local scope, session infrastructure, specialized queries,
native locking and audited atomic commands. Both tenant access paths
must join the same scoped transaction. Never use a second connection
for scoped persistence. Keep RLS, constraints and atomic database
invariants in PostgreSQL. Keep use-case orchestration in services.
Run the architecture and regression tests before marking a phase done.

Rules:

- Controllers handle HTTP concerns.
- Application services coordinate use cases.
- Domain logic enforces business invariants.
- Repositories handle persistence.
- Do not expose JPA entities directly through REST APIs.
- Use request and response DTOs.
- Prefer constructor injection.
- Avoid field injection.
- Avoid circular module dependencies.
- Define explicit transaction boundaries.
- Do not access another module's repository directly
  without an approved architectural reason.

## 7. Multi-Tenancy

Multi-tenancy is a mandatory architectural requirement.

Every tenant-owned business record must belong to an
organization.

Branch-specific records must also belong to a branch.

Rules:

- Never trust organization IDs supplied by clients.
- Resolve tenant context from authenticated membership.
- Validate branch access on every relevant operation.
- Enforce tenant isolation at the application layer.
- Enforce tenant isolation at the database layer.
- Use tenant-consistent foreign keys.
- Enable PostgreSQL Row-Level Security where required.
- Use a restricted application database role.
- The runtime role must not bypass RLS.
- Set tenant context safely within database transactions.
- Prevent tenant context leakage through connection pooling.
- Background jobs must establish explicit tenant context.
- Cache keys must include relevant tenant context.
- Storage access must enforce tenant ownership.
- Never return another organization's records.

UUIDs are identifiers, not authorization mechanisms.

Platform administrators must not automatically receive
unrestricted access to clinical records.

Every tenant-owned module requires cross-tenant isolation tests.

## 8. Authentication and Authorization

Use Spring Security with server-side sessions backed
by PostgreSQL.

Requirements:

- Secure password hashing.
- HttpOnly session cookies.
- Secure cookies in HTTPS deployments.
- Appropriate SameSite cookie configuration.
- CSRF protection.
- Session expiration.
- Session invalidation on logout.
- Session fixation protection.
- Login rate limiting.
- Secure password reset mechanisms.
- Explicit permission checks.
- Organization and branch membership validation.

Never rely on frontend visibility for authorization.

All sensitive operations must be authorized by the backend.

Never store passwords, session credentials, or authentication
secrets in frontend localStorage.

## 9. Database Development

PostgreSQL is the primary database.

Rules:

- Use UUIDs for internal entity identifiers.
- Use separate human-readable business identifiers.
- Use Flyway for schema changes.
- Never modify an already-applied migration.
- Create new migrations for schema changes.
- Use foreign keys and appropriate constraints.
- Add indexes based on actual query requirements.
- Use NOT NULL where required by business rules.
- Store timestamps using timezone-aware types.
- Store monetary amounts using NUMERIC and BigDecimal.
- Never use floating-point types for monetary calculations.
- Use explicit optimistic or pessimistic locking where needed.
- Prevent race conditions in business-number generation.
- Prevent cross-tenant foreign-key relationships.
- Avoid unrestricted cascading deletion.
- Do not use Hibernate ddl-auto=update in production.
- Use schema validation in production.

Destructive migrations require explicit approval and a
documented backup and recovery plan.

Do not use soft deletion indiscriminately. Choose lifecycle
states and retention policies according to the domain.

## 10. API Development

Use versioned REST APIs.

Base path:

/api/v1/

Rules:

- Use appropriate HTTP methods.
- Use appropriate HTTP status codes.
- Validate all incoming requests.
- Use consistent request and response contracts.
- Use RFC 9457 Problem Details for API errors.
- Support pagination for collection endpoints.
- Enforce maximum page sizes.
- Allowlist sorting and filtering fields.
- Maintain OpenAPI documentation.
- Do not expose internal exceptions or stack traces.
- Do not expose sensitive clinical information unnecessarily.
- Support idempotency for sensitive retryable operations.
- Protect against mass-assignment vulnerabilities.

Do not introduce GraphQL or gRPC without approval.

## 11. Frontend Development

Build a desktop-first operational interface.

Laboratory employees may use the application continuously
throughout their working day.

Prioritize:

- Fast navigation.
- Keyboard accessibility.
- Efficient data entry.
- Clear information hierarchy.
- Readable tables.
- Predictable interactions.
- Minimal unnecessary clicks.
- Reliable printing workflows.

Rules:

- Use TypeScript strict mode.
- Avoid explicit any unless justified.
- Use reusable components.
- Use TanStack Query for server state.
- Use React Hook Form and Zod for complex forms.
- Keep server state separate from local UI state.
- Do not duplicate backend business rules as authoritative
  frontend logic.
- Handle loading, empty, success, and error states.
- Prevent duplicate form submissions.
- Provide clear validation messages.
- Confirm destructive or irreversible actions.
- Warn users about unsaved changes where appropriate.
- Avoid excessive animations.
- Do not use real patient information in mock data.

Do not build generic dashboard templates at the expense
of laboratory-specific workflows.

## 12. Clinical Data Integrity

Clinical correctness is a critical product requirement.

Never invent medical reference ranges, diagnostic thresholds,
clinical formulas, or authorization requirements.

All clinical configurations must be validated by qualified
laboratory personnel before production use.

Rules:

- Separate patient, visit, order, and specimen identifiers.
- Preserve specimen-to-test relationships.
- Prevent incorrect patient-result associations.
- Version test definitions and reference ranges.
- Preserve the configuration used for historical results.
- Record the source of each result.
- Validate result types and applicable units.
- Preserve result revision history.
- Require appropriate clinical authorization.
- Record critical-result communication where required.
- AUTHORIZED binds to a result revision. RELEASED belongs to a
  persisted report referencing that exact revision.

- Never silently modify released reports.
- Amendments must preserve the original report.
- Record amendment reasons and responsible users.

Do not automatically authorize or release clinical results.

Clinical calculations must use validated, versioned formulas.

Never execute arbitrary user-supplied code as a clinical formula.

## 13. Billing and Financial Integrity

Reception may issue P0 estimates without patient registration.
Keep enquiries outside the ledger and clinical workflow.
Only explicit acceptance through atomic booking may convert an
estimate. Preserve the original and recheck prices and validity.
Follow docs/BILLING_ENGINE.md for confirmation and retry rules.

Billing operations must be transactional and auditable.

Rules:

- Use BigDecimal for monetary calculations.
- Define explicit rounding policies.
- Preserve invoice pricing snapshots.
- Store invoices, payments, and refunds separately.
- Never overwrite historical payment transactions.
- Never silently modify issued invoices.
- Record financial corrections through approved workflows.
- Prevent unauthorized discounts.
- Prevent unauthorized refunds.
- Prevent duplicate payment recording.
- Prevent refunds exceeding eligible amounts.
- Support partial and split payments.
- Calculate outstanding balances consistently.
- Protect concurrent payment operations.
- Distinguish billed amounts from collected amounts.

Tax treatment must be configurable and validated before
commercial deployment.

Do not assume all laboratory services have identical tax
obligations.

## 14. Report Generation

Generate clinical reports on the backend.

Use JasperReports and PDFBox according to the reporting
architecture.

Support:

- Digital letterheads.
- Uploaded PDF letterheads.
- Preprinted letterheads.
- Configurable page margins.
- A4 report layouts.
- Authorized signatory information.
- Versioned report templates.
- Report amendments.

Rules:

- Reports must use authorized clinical data.
- Preserve released report artifacts.
- Preserve the template version used for each report.
- Store reports in private storage.
- Validate access before downloading reports.
- Do not expose reports through public predictable URLs.
- Validate uploaded letterhead files.
- Apply file-size and processing limits.
- Never execute untrusted report templates.
- Do not allow historical reports to change when current
  templates or reference ranges change.

## 15. Audit Logging

Audit significant clinical, financial, and administrative
operations.

Audit events should identify:

- Organization.
- Branch where applicable.
- Responsible user.
- Action.
- Entity type.
- Entity identifier.
- Timestamp.
- Relevant changes.
- Correlation identifier where applicable.

Rules:

- Audit logs must be append-only for normal application users.
- Audit events must be protected from unauthorized access.
- Do not store passwords or authentication credentials.
- Minimize sensitive patient information in audit payloads.
- Critical audit events must be committed consistently
  with their associated business operations.

Application logs and audit logs serve different purposes.

## 16. Privacy and Security

Treat all patient and clinical information as sensitive.

Rules:

- Never commit credentials or secrets.
- Use environment-based configuration.
- Provide .env.example with placeholders only.
- Do not log patient records or clinical results unnecessarily.
- Do not use production patient data in development.
- Do not expose database ports publicly.
- Use parameterized queries.
- Validate file uploads.
- Apply appropriate security headers.
- Restrict CORS to approved origins.
- Enforce least-privilege access.
- Protect against SQL injection, XSS, CSRF, SSRF, and IDOR.
- Encrypt sensitive backups.
- Use HTTPS in production.
- Keep dependencies updated and reviewed.

Do not claim compliance with DPDP, NABL, ISO 15189,
or other regulatory frameworks without appropriate
professional validation.

## 17. Background Jobs

Use database-backed background jobs for the MVP.

Do not introduce Redis, Kafka, RabbitMQ, or another message
broker unless approved.

Background jobs must support:

- Explicit tenant context.
- Persistent job state.
- Bounded retries.
- Failure recording.
- Idempotent execution.
- Safe concurrent processing.
- Recovery after application restart.

Do not rely exclusively on in-memory queues for critical
clinical or financial operations.

## 18. Cloud and On-Premises Deployment

Both deployment modes must use the same application codebase.

Rules:

- Deployment-specific behavior must use configuration
  and infrastructure adapters.
- Local deployment must operate without internet access.
- Do not require cloud APIs for core local workflows.
- Do not require third-party authentication services.
- Do not require external CDNs for essential assets.
- Store local reports using private filesystem storage.
- Use S3-compatible private storage for cloud deployments.
- Provide database and report backup mechanisms.
- Test restoration procedures.
- Avoid deployment-specific business logic duplication.

Distributed offline synchronization between independent
branch servers is outside the MVP.

## 19. Future Machine Integration

Machine interfacing is outside the MVP.

Do not implement:

- HL7 communication engines.
- ASTM communication engines.
- Serial port communication.
- Analyzer drivers.
- Vendor DLL integration.
- Bidirectional analyzer communication.
- LabBuddy Connect desktop applications.

However, result management must support future result sources:

- MANUAL
- ANALYZER
- EXTERNAL_LAB
- API

Only MANUAL is enabled during the MVP.

Future integrations must use the same validated result
ingestion and clinical authorization workflows.

Do not create unnecessary machine integration infrastructure
before it is required.

## 20. Testing Requirements

Every implemented feature must include appropriate tests.

### Backend

- Unit tests for domain logic.
- Integration tests for persistence.
- Testcontainers with PostgreSQL.
- API validation tests.
- Authorization tests.
- Tenant isolation tests.
- Transaction and concurrency tests where applicable.

Do not use H2 as a substitute for PostgreSQL when testing
RLS, constraints, locking, or PostgreSQL-specific behavior.

### Frontend

- Component tests where appropriate.
- Form validation tests.
- Error handling tests.
- Playwright end-to-end tests for critical workflows.

### Critical workflows

- Patient registration.
- Estimate issue, private printing and single booking conversion.

- Returning-patient lookup.
- Test booking.
- Invoice generation.
- Partial payments.
- Refund authorization.
- Specimen collection and rejection.
- Result entry.
- Clinical authorization.
- Report generation.
- Report amendments.
- Cross-tenant access prevention.
- Unauthorized branch access prevention.
- Backup restoration.

Never disable or weaken a failing test merely to make
the build pass.

## 21. Git and Version Control

Rules:

- Keep changes focused on the assigned task.
- Do not overwrite unrelated user changes.
- Inspect the working tree before modifying files.
- Do not revert changes made by the user.
- Do not force-push.
- Do not rewrite Git history without approval.
- Do not commit secrets.
- Do not commit generated build artifacts.
- Do not commit or push unless requested.

Use conventional commit messages when commits are requested.

Examples:

feat(patient): implement patient registration
fix(billing): prevent duplicate payment recording
test(tenant): verify cross-tenant isolation
docs: update system architecture
refactor(reporting): simplify template resolution

## 22. Dependency Management

- Prefer stable, maintained dependencies.
- Pin dependency versions through appropriate lockfiles
  or dependency management.
- Review licensing compatibility for commercial software.
- Avoid dependencies with unclear maintenance status.
- Do not introduce unnecessary packages.
- Do not upgrade unrelated dependencies.
- Do not perform major framework upgrades without approval.

## 23. Task Execution Workflow

For every development task:

1. Read the relevant documentation.
2. Inspect the existing implementation.
3. Identify affected modules.
4. Identify security and data integrity implications.
5. Define acceptance criteria.
6. Prepare a concise implementation plan.
7. Implement the smallest complete solution.
8. Add or update tests.
9. Run relevant verification commands.
10. Review the changes.
11. Update documentation where necessary.
12. Report the actual implementation status.

Do not stop after producing a plan when implementation
has been requested.

Continue through implementation and verification unless
blocked by missing requirements, permissions, or tooling.

Do not claim tests passed if they were not executed.

## 24. Definition of Done

A feature is complete only when:

- Acceptance criteria are satisfied.
- Relevant business rules are enforced.
- Backend authorization is implemented.
- Tenant isolation is verified.
- Input validation is implemented.
- Error handling is implemented.
- Database migrations are included where necessary.
- Relevant tests pass.
- No unrelated changes are introduced.
- Documentation is updated.
- Remaining limitations are explicitly disclosed.

A working UI alone does not constitute a completed feature.

## 25. MVP Scope Restrictions

Do not implement the following without explicit approval:

- Machine interfacing.
- Radiology management.
- Advanced inventory management.
- Quality control management.
- Patient portals.
- Doctor portals.
- WhatsApp automation.
- Commercial licensing automation.
- Accounting software integrations.
- Distributed offline synchronization.
- Microservices.
- Kubernetes.
- Advanced analytics.
- Drag-and-drop report designers.

Focus on the complete MVP laboratory workflow.

## 26. Approval Boundaries

Request explicit approval before:

- Changing the technology stack.
- Changing the tenancy architecture.
- Changing authentication architecture.
- Introducing new infrastructure services.
- Making destructive database changes.
- Changing clinical authorization rules.
- Changing financial calculation rules.
- Expanding MVP scope.
- Accessing production environments.
- Using real patient data.
- Deploying publicly.
- Purchasing external services.

Routine implementation decisions within approved
requirements do not require repeated approval.

## 27. Completion Reporting

After completing a task, provide:

### Implemented
What was actually implemented.

### Files Changed
Important files added or modified.

### Verification
Commands executed and their actual results.

### Database Changes
Migrations and schema changes, if applicable.

### Security Considerations
Authorization, tenant isolation, and sensitive-data handling.

### Limitations
Known issues, assumptions, and unverified behavior.

### Next Steps
Remaining work and recommended follow-up tasks.

Be accurate and concise.

Never conceal incomplete work or unresolved failures.

## 28. Product Priority

When requirements compete, prioritize:

1. Patient safety and clinical correctness.
2. Security and tenant isolation.
3. Financial and data integrity.
4. Reliability and recoverability.
5. Laboratory workflow efficiency.
6. Maintainability.
7. Performance.
8. Visual polish.

LabBuddy is clinical operational software, not a generic
CRUD application.

Correctness is mandatory.
