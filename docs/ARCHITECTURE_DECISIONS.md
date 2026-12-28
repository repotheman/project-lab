# Architecture decision register

The owner approved isolated Phase 7 Decisions A–G and D-7 financial classifications. ADR-13 immutable ledger, ADR-17 atomic booking, ADR-21 enquiry estimates, ADR-25 replay, ADR-33 gated financial semantics and ADR-34 bounded authorization remain the basis of the implementation. See the [Phase 7 readiness inventory](PHASE_7_READINESS.md).

The product owner approved the Phase 6 Reception Decisions A–E for isolated engineering. ADR-17 atomic booking and ADR-34 bounded assignment continue to govern. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

A = approved baseline decision or constraint for this assignment under [AGENTS](../AGENTS.md) and explicit instructions. It does not signify production approval or change the proposed status of [system design](SYSTEM_DESIGN.md). P = proposed detail awaiting [decision](OPEN_QUESTIONS.md). Record owner, evidence, review date and superseding ADR before changing status.

ADR and title | Status | Context | Decision | Alternative considered | Advantage | Disadvantage | Consequence | Reconsider when
---|---|---|---|---|---|---|---|---
ADR-01 Modular monolith | A | Booking spans domains | One backend with module APIs | Microservices | Atomic local writes | Shared deployment | Test dependency direction | Independent scaling proven necessary
ADR-02 Monorepo | A | Shared contracts | Separate web, backend, infrastructure and docs in one repo | Split repositories | Coordinated changes | Broader CI | Filter builds by impact | Ownership boundaries change
ADR-03 Spring Boot | A | Clinical transactions | Java 21, Security, JPA and Bean Validation | Separate custom Java stack | Integrated transactions | ORM lifecycle complexity | Explicit DTOs and transaction boundaries | Runtime support changes
ADR-04 Next.js | A | Browser workstations | Strict TypeScript, Tailwind, shadcn/ui, Query, Hook Form and Zod | Server-only forms | Rich keyboard workflow | Stale client risk | Scope caches and use REST OpenAPI | Measured workstation constraints
ADR-05 PostgreSQL | A | Relational integrity | One relational store with Flyway | Document database | Composite FKs and locking | Migration discipline | Test on PostgreSQL | Proven capacity limit
ADR-06 RLS | A | Shared tenant schema | Forced policies plus service authorization | Schema per tenant | Central migrations | Context mistakes | Restricted role and isolation gate | Contractual physical isolation required
ADR-07 Sessions | A | Revocation and offline login | Spring Security and JDBC sessions | Stateless browser tokens | Central invalidation | Database load | CSRF and expiry handling | Session throughput measured
ADR-08 Jobs | A | Rendering must survive restart | Database leases and bounded retries | External broker | Atomic enqueue | Polling contention | Idempotent handlers | Sustained queue lag
ADR-09 Single codebase | A | Cloud and LAN | Same versioned images with configuration | Product forks | Shared fixes | Offline constraints | Test both environments | Incompatible platform requirements
ADR-10 Storage | A | Private PDFs | Filesystem Local, S3-compatible Cloud | Database blobs | Deployment fit | Separate consistency boundary | Verify artifact manifest | Durability requirements change
ADR-11 Released reports | A | Historical evidence | Immutable bytes and linked amendments with JasperReports and PDFBox | Render on demand | Reproducible history | Storage cost | Preserve versions and checksums | Format or retention review, preserve originals
ADR-12 Clinical versions | A | Reference changes | Pin approved definitions and interpretation | Latest-only lookup | Historical meaning | More joins | Append revisions | Clinical governance changes
ADR-13 Ledger | A | Concurrent payments | Decimal postings, locks and immutable reversals | Editable balance | Reconciliation | Correction complexity | Audit atomic commands | Finance policy changes
ADR-14 Analyzer deferral | A | Manual pilot | MANUAL only, preserve typed source boundary | Build Connect now | Smaller pilot scope | Adoption risk | Defer HL7, ASTM, LAN/TCP, serial and both directions | Approved scope and physical analyzer access
ADR-15 Bootstrap | A | RLS before membership discovery | Narrow identity and worker functions | Discovery projection | Current grants | Privilege review | Test discovery before business modules | Security review rejects function trust
ADR-16 Result milestone | A | PRD and design use RELEASED differently | Derive from linked report | Duplicate state on result | Handles combined reports | Extra projection | Q04 and Q06 gate clinical eligibility | Partial release rules known
ADR-17 Booking sequence | A | Roadmap splits phases 6–8 | Build internals in order, expose atomic booking after integration | Approved roadmap reorder | Avoid incomplete visits | Later end-to-end test | Phase 8 requires ledger and specimen integration | Product changes milestones
ADR-18 Money policy | P | Rounding and credits unspecified | Evaluate [billing proposal](BILLING_ENGINE.md) on signed examples | Other allocation and tax methods | Deterministic tests | Local policy dependency | Q08–Q10 before calculations | Finance review
ADR-19 Backup capture | P | Files and database separate | Quiesce writers for first validated capture | Coordinated online snapshot | Simple recovery point | Downtime | Q12 and Q13 benchmark | Availability budget exceeded

## Approved baseline additions — 2026-12-18

The product owner approved ADR-16, ADR-17, Q16, Q20 and P0 estimates in this review. Clinical and financial policies remain separately gated.

ADR and title | Status | Context | Decision | Alternative | Advantage | Disadvantage | Consequence | Reconsider when
---|---|---|---|---|---|---|---|---
ADR-20 Requirements | A | Legacy group meanings unknown | Preserve groups and add child acceptance keys plus IAM, DSH and AUD IDs | Renumber existing requirements | Historical continuity | Additional mappings | Version matrix with PRD | Source owners supply individual meanings
ADR-21 Estimates | A | Enquiries before registration | Billing owns branch estimates and converts through atomic booking | Require upfront registration | No phantom patients or debt | Snapshot and expiry checks | Test retries, privacy and repricing | Approved commercial terms change
ADR-22 Scope | A | Repeated discovery adds work | Discover at selection, validate current access in transactions | Session-only grants | Prompt revocation | Database check | Benchmark before caching | High latency
ADR-23 Staff login | A | Shared workstations | Trusted hostname aliases, PostgreSQL sessions, Argon2id, offline TOTP and lock | Global login names | Local operation | Secure key custody | Reauthenticate sensitive actions | Pilot security review
ADR-24 Roles | A | Staff cover several duties | Branch role union (employee exceptions added by ADR-32) | Personal overrides | Predictable delegation | More templates | Keep clinical qualifications separate | Phase 3 review
ADR-25 Retries | A | Lost acknowledgments | Atomic scoped key and digest plus permanent business constraints | Response cache alone | Avoid duplicate writes | Retention controls | Reauthorize on replay | Before each sensitive command

## Source reconciliation

The [PRD](PRD.md) uses 12 indicative sprints and the [roadmap](DEVELOPMENT_ROADMAP.md) uses 16 numbered phases including discovery and pilot, plus the Phase 3.5 backend checkpoint. Trace by phase without equating estimates. Treat AGENTS module examples as capabilities following system design §3 ownership: organization includes branch, laboratory includes result and authorization, reporting uses storage, reception orchestrates. Preserve that distinction when reviewing package layout.

Sequential delivery governs the first full slice in Phase 11. Booking is exposed in Phase 8 only. Workers fulfill explicit human release decisions. Organization-wide patient identity coexists with branch-filtered visits and estimates. Future analyzer integration remains deferred.

## Approved Phase 3 decisions · 18 December 2026

**ADR-26 — Administrative scope.** Approved by the product owner. Require the relevant permission in every active branch for shared administration. Use a restricted database operation to inspect grants across sites, serialize writes within the organization and protect the last active administrator. V10 couples assignment to exercise. ADR-32 replaces that rule on cutover. A separate organization administrator flag would introduce a second grant model. Revisit if consolidated administration requires a dedicated authority.

**ADR-27 — Verified staff binding.** Approved by the product owner. An offline operator verifies evidence and binds a global account to a laboratory and login. Enrollment consumes a single-use reference. A browser cannot link an arbitrary user UUID. No public provisioning endpoint. This requires access to an authorized operator, including for local installations. Revisit after enrollment drills.

## Phase 3.5

**ADR-28 — Module-local backend layers.** Approved by the product owner. Organize controllers, services, repositories, domain rules, entities and transport records inside the owning business module. Use Spring Data JPA for ordinary entities and JDBC for specialized operations on the same scoped connection. Retain database safeguards under ADR-26 and ADR-27. This adds package boundaries and requires transaction interoperability tests. See the [implementation guide](BACKEND_ARCHITECTURE.md).

## ADR-29 — Phase 4 patient identity

Product owner approval, 2026-12-19, for the registration and duplicate portion of Q15. Require a full name and either a birth date or nonnegative whole age in YEARS, MONTHS or DAYS with observation date. Reject future dates. Keep sex, restricted notes, email, address and referral optional. Honor the lab's mobile requirement. Referring doctors require a name and allow a phone and email. These demographics do not establish clinical reference criteria.

Flag shared normalized mobile numbers or a matching normalized name with the same DOB or complete observed age tuple. Require explicit review and a reason before saving distinct records. Never merge automatically. Suppress candidate details and review capability for create-only callers. Separate clinical and specimen decisions remain open.

## ADR-30 — Initial patient reception access

Approved by the product owner on 2026-12-19. The existing owner and administrative delegation boundaries remain unchanged. An independently authorized operator may bind a verified active non-privileged employee to the Patient reception role at one existing assigned branch. Grant only workspace.read, patient.read, patient.create, patient.update and doctor.manage. Reject role drift and wrong-lab binding. Record the operator reference, evidence, subject, branch and request correlation. No grant of notes, visit or report access.

## ADR-31 — Phase 5A explicit organization-scoped catalog authority

Approved by the product owner on 2026-12-19. Departments and test definitions are organization-owned resources. Do not derive organization-wide catalog management authority from branch-scoped grants across every active branch (`covers_sites`).

- Introduce `organization_role_grants(organization_id, membership_id, role_id, granted_by, granted_at)` for explicit organization-scoped role assignments, with forced ticket-bound RLS, `bump_authority()` invalidation trigger, and no runtime DML.
- Offline operator provisioning (`CATALOG` mode in `Provisioning` / `CatalogGrant`) may bind a verified active non-privileged employee to the `Catalog manager` role with `workspace.read`, `catalog.read` and `catalog.manage` only. Require operator reference, independent verification evidence, documented laboratory approval UUID, transactional execution, and audit record (`GRANT_CATALOG_MANAGER`, `scope: ORGANIZATION`). Exclude `catalog.publish`, `price.read`, `price.manage`, clinical, financial and administrative permissions.
- Branch-scoped `catalog.read` permits reading the shared catalog. Branch-scoped `catalog.manage` never authorizes modifying organization-wide departments or tests.
- Standardize catalog codes as uppercase `^[A-Z0-9_-]{1,24}$` using locale-independent normalization, enforce uniqueness per organization, and keep codes immutable at the database privilege level.
- Use dedicated `organization_idempotency_records` keyed by `(organization_id, actor_id, operation, request_key)` so retries from another branch return the original outcome without duplicating records, while preserving branch-scoped `idempotency_records` untouched. Audit events preserve `organization_id`, selected `branch_id`, and `"scope": "ORGANIZATION"` in `changes`.
- **Recorded architectural issue — recurring delegation deadlock:** Under ADR-26 (`covers_sites`), existing owners cannot assign newly seeded operational permissions they do not personally exercise. Before subsequent operational modules (Phases 5B–11), design an explicit delegation authority model separating the right to *assign/delegate* a permission (e.g., `role.assign:<domain>` or explicit delegable-permission registries authorized by lab governance) from the right to *exercise* that operational permission. ADR-32 subsequently approved the design. Private implementation has progressed through V25. Live cutover is pending. This gate applies to dependent operational use, not synthetic development.
- ADR-32 CON-06 resolves the schema mapping. Qualified evidence validation remains open.
- **ADR-31 compliance review (2026-12-19):** Verified against `AGENTS.md` (§§6–10, §12, §15, §26), ADR-22–30, `SECURITY_ARCHITECTURE.md`, and `MULTI_TENANCY.md`. Confirmed forced ticket-bound RLS on all four V10 tables, strict separation between `organization_role_grants` and branch `role_grants`, immediate revocation via `bump_authority()` / `authorization_version`, column-level immutability (`code`, `tests.active`), deterministic lock order (`departments` sorted UUID -> `tests`), single-connection `TenantTransactions` + JPA/JDBC interoperability, `granted_by = NULL` for offline operator actions, and zero runtime escalation or owner permission drift. Low/non-blocking observations: (1) `CatalogGrant` intentionally allows reusing one `labApproval` UUID across multiple approved staff while keeping `evidence_ref` unique per verification; (2) `CatalogGrant` increments `authorization_version` both via `bump_authority()` trigger on insert and explicitly (harmless double-bump on first insert); (3) `CatalogGrant` interactive console prompts remain manually untested; (4) `catalog.manage` is non-privileged by design (no MFA requirement) — revisit if governance later elevates catalog writes to step-up/privileged authority alongside `catalog.publish`.

## ADR-32 — Employee access, delegation and laboratory policies

**Accepted by the product owner on 19 December 2026.** [ADR-32](ADR-32.md) amends ADR-24 and ADR-26 with scoped employee grants, deny precedence and independent bounded delegation. It preserves explicit ADR-31 organization scope. Standard and sole-admin governance, system-owned permission codes, lab-owned roles, typed audit actors, risk-based assurance and bounded policies are approved. [Implementation contracts](AUTHORIZATION_CONTRACTS.md) define cutover. V10 behavior remains until implementation.

ADR-32 clarifications CON-03–06 approved 19 December 2026. Four risk tiers, independent suspension and restoration controls, typed branch-optional organization audit events and future clinical approval evidence are binding design decisions. See [ADR-32](ADR-32.md).

ADR-32 employee restriction addendum accepted. See [the governing decision](ADR-32.md) and [approved boundaries](ADR-32_REVIEW_PROPOSAL.md). The 15-code table is approved for candidate checks only. Draft infrastructure may proceed separately from clinical interpretation, financial evaluation and production activation.

## ADR-33 — Configurable laboratory Masters and release gates

**Approved for development by the product owner.** [Design and delivery plan](ADR-33.md). Customer data belongs to onboarding and revision management. Generic capabilities can be developed without customer values. No prior ADR status, clinical authority, money rule, role mapping or migration changes through this cross-reference.

| Existing decision | Impact of the correction |
| --- | --- |
| ADR-01–10 and ADR-22–25 | Retain domain ownership, common Cloud and Local code, PostgreSQL isolation, session checks, scoped replay and restricted deployment. Masters is a workspace within this architecture. |
| ADR-11, ADR-12 and ADR-16 | Versioned customer configuration and typed formulas must preserve result authorization, report release and historical meaning. |
| ADR-13, ADR-17, ADR-18 and ADR-21 | Keep ledger invariants and atomic booking. Exercise configurable decimal options on synthetic data. ADR-18 remains proposed. Customer rate choices cannot authorize an unvalidated method. |
| ADR-15, ADR-26–32 | Keep bootstrap restrictions, module boundaries, patient safeguards, explicit organization catalog grants, independent delegation, qualifications and candidate-only cutover status. No module-specific operator command. |
| ADR-14, ADR-19 and ADR-20 | Analyzer work stays deferred. Include revision history in recovery evidence and preserve existing traceability identifiers. |

## ADR-34 — MVP access and laboratory delivery

[ADR-34](ADR-34.md) approved for MVP implementation and isolated verification. The owner has already frozen advanced ADR-32 development at V28. Preserve staged code and migrations without enabling them. The [delivery order](DEVELOPMENT_ROADMAP.md#delivery-order) takes priority over older governance sequencing. Existing operational controls stay in place.

## Phase 8 synthetic engineering

The product owner approved D1–D6 for isolated Phase 8 engineering. ADR-17, ADR-21, ADR-25, ADR-33 and ADR-34 govern atomic booking, estimate agreement, replay, qualified policy boundaries and scoped authorization. V44 remains the separate rollback-only preview path. [Phase 8 engineering](PHASE_8_ENGINEERING.md)
