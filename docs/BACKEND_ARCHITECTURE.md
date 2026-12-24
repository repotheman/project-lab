# Backend architecture

Phase 3.5 standardizes the Java packages inside one Spring Boot application. Follow [module ownership](SYSTEM_DESIGN.md) and [ADR-28](ARCHITECTURE_DECISIONS.md). A branch is managed inside organization. Each module owns its persistence, including any specialized SQL.

## Finding a use case

Start at [EmployeeController](../backend/src/main/java/com/labbuddy/organization/controller/EmployeeController.java) for HTTP binding and response codes. Follow [EmployeeService](../backend/src/main/java/com/labbuddy/organization/service/EmployeeService.java) for employee operations. [AdministrationService](../backend/src/main/java/com/labbuddy/organization/service/AdministrationService.java) coordinates shared scope, authorization and replay. [AdministrationRules](../backend/src/main/java/com/labbuddy/organization/domain/AdministrationRules.java) validates business inputs. DirectoryRepository reads scoped projections. AdministrationRepository invokes the protected write operation. Review the whole path for changes to permissions or retries.

| Package inside a module | Responsibility |
| --- | --- |
| controller | HTTP routes, validation entry points, headers and status |
| dto/request and dto/response | Explicit input allowlists and safe output contracts |
| service | Use cases, permissions and transaction coordination |
| domain | Business rules independent of HTTP and persistence |
| repository | Module-owned queries, locking and writes |
| entity | Internal JPA mappings |
| mapper | Mapping where persistence and transport representations differ |
| exception | Module-specific failures when needed |

Create only the layers a feature uses. Share value types within a module when both directions have identical semantics. Keep constructor dependencies explicit. Call another module through its services. Avoid cycles and references to another module's repositories, controllers, operators or entities.

Identity owns browser security, credentials, session tickets, throttling and offline operator commands. Shared owns the tenant transaction boundary, common HTTP errors, correlation, replay and health checks. Audit owns event persistence. Storage controls private logo bytes. Organization owns the associated metadata and maps it to a public file response.

## Persistence and transaction rules

Use [TenantTransactions](../backend/src/main/java/com/labbuddy/shared/tenancy/TenantTransactions.java) for scoped operations. Resolve the authenticated session and context revision before tenant access. Use the same transaction and connection for the scope settings, authorization, JDBC and Hibernate. Recheck permissions on retries. Never open a separate persistence transaction inside that scope.

Use Spring Data JPA for ordinary entity access. Specify schema mappings, UUIDs, lazy associations and optimistic versions for mutable records. [LogoFile](../backend/src/main/java/com/labbuddy/organization/entity/LogoFile.java) is immutable. LogoWriter persists and flushes new metadata in the caller's transaction. LogoRepository restricts reads by organization, ID and purpose. LogoMapper omits the private key. Database rollback covers metadata only. Private storage has its own lifecycle.

## Review of migrations V1–V8

| Responsibility | Decision |
| --- | --- |
| Constraints, tenant-consistent keys, runtime grants and RLS | Keep database enforcement for every access path, including ORM reads. |
| Login, scope resolution, session checks and directory access | Keep narrow database operations where access must be established before ordinary scoped queries are available. Keep credentials and browser transitions in identity. |
| Administration writes | Retain serialization, delegation limits, last-administrator checks, proof consumption, version changes and atomic audit safeguards in the restricted operation under ADR-26 and ADR-27. |
| Employee and role projections | Existing SQL projections couple result fields to the API. Check DTOs and replayed responses together when changing them. Use a forward migration for changed functions. |

Keep new business calculations and workflow decisions in Java. Reserve JDBC for specialized SQL, session infrastructure, locking and protected commands. No applied migrations changed in this phase.

## Verification

Run `./mvnw verify` from `backend` using a full JDK 21 with `jdeps` and Docker. [ArchitectureTest](../backend/src/test/java/com/labbuddy/ArchitectureTest.java) checks compiled dependencies and package conventions. Review dynamic calls and SQL separately. PostgreSQL integration tests check scope, rollback and authorization. Follow the [testing strategy](TESTING_STRATEGY.md) for browser regressions.

## Patient management

PatientController and DoctorController bind the versioned routes. PatientService handles authorization, replay, numbering and audit. PatientRules checks age and contact semantics. PatientRepository uses JDBC for atomic counter allocation, the organization lock, correlated duplicate projections, revision snapshots and version-checked multi-table replacements. Keep the transaction on the scoped connection. ReceptionGrant is an offline identity operation and has no web controller.

## Catalog management (Phase 5A)

`DepartmentController` and `TestController` bind `/api/v1/catalog/departments` and `/api/v1/catalog/tests`. `CatalogService` enforces explicit organization-scoped `catalog.manage` on mutations (`TenantTransactions.executeOrganization`), allows either branch-scoped or org-scoped `catalog.read` on reads (`executeReadOrOrganization`), uses `IdempotencyService.onceOrganization` (`organization_idempotency_records`), and appends `audit_events` with `changes.scope = "ORGANIZATION"` and selected `branch_id`. `Department` and `TestDefinition` use Spring Data JPA with `@Version` and `updatable = false` on immutable columns (matching PostgreSQL column-level grants); `CatalogRepository` handles parameterized prefix search, sorted `FOR SHARE`/`FOR UPDATE` locking, and active-test deactivation checks on the same scoped transaction. `CatalogGrant` is an offline identity operation with no web controller.

## Phase 5A.1 target — approved design, pending implementation

Keep the decision service in identity, transaction context in shared and actor attribution in audit. Expose reviewed service contracts to administration controllers. Replace direct resolver shortcuts and old grant-list calculations at coordinated cutover. Never authorize from UI projections. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Stage C implementation boundary

The identity/domain classes AuthorityDecision, Delegation and MembershipLifecycle evaluate candidate decisions from trusted projections only. ShadowAccessRepository compares selected catalog and patient permissions inside an existing tenant transaction. Never treat a comparison as a grant. No public endpoint calls it. Membership lifecycle evidence and votes must eventually be assembled from locked server records, never accepted from a client. Current TenantTransactions remains the enforcement path.
