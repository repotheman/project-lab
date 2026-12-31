# PostgreSQL design contract

The [isolated reporting implementation](PHASE_11_ENGINEERING.md) uses V84 synthetic_report_templates and synthetic_reports with forced RLS, immutable settings versions and a leased pending state. V85 adds synthetic_release_queue. V86 restricts write scope through a fixed-search-path function. V87 protects amendment lineage. V88 schedules scoped recovery under forced RLS. V89 exposes recovery diagnostics to the authorized requester. The target deployment schema below remains distinct from this local implementation.

V51–V53 add isolated synthetic financial policies, scoped numbering, immutable documents and posting events, line and service references, archived PDF bytes and expiring correction evidence. Invoice version is the mutable concurrency marker. Forced ticket-bound RLS applies to these tables. V44 still rejects a committed preview visit. See the [Phase 7 engineering review](PHASE_7_BILLING.md).

V49 indexes scoped history by creation time and original creator. V50 adds a forced-RLS synthetic withdrawal table with tenant-consistent foreign keys. Withdrawals block new selection while historical estimates retain their references.

V43 adds branch estimate identities and append-only draft revisions and item pins. V44 adds visit, order, item and status tables and rejects committing a preview visit. V45 and V46 pin exact synthetic composition and price sources. V47 adds alias and department search snapshots. V48 retains older allowlisted revisions for saved drafts while new selections use the latest allowlisted revision. See [Phase 6 Reception](PHASE_6_RECEPTION.md).

V38 requires an active verified person binding for the last effective administrator of a bounded lab. V39 stores reusable parameter identities in `parameter_drafts` and append-only metadata in `parameter_draft_revisions`. Each Test Master snapshot keeps its resolved parameter content. Tenant-consistent foreign keys in `test_draft_parameter_pins` bind the snapshot to the precise reusable revision. A trigger records pins in the draft transaction, including copies made by test duplication.

V40 applies the same revision model to `specimen_drafts`, `specimen_draft_revisions` and `test_draft_specimen_pins`. The test snapshot retains exact quantity strings, units, container, collection instructions and handling. The pin foreign key enforces tenant-consistent lineage.

V37 adds `operator_journal.verified_access_person_id` and `access_people.verified`. The verified person, proof, evidence and membership are tenant-bound through the existing journal and membership keys. V36 account-derived rows remain as unverified provenance until independently verified. Verified rows cannot be replaced by access administration. The mode guard prevents updating or deleting a committed enabled `access_org_config` row to restore legacy delegation. See the [V37 senior review](PHASE_5_D7_SENIOR_REVIEW.md).

Phase 1 applies only [V1](../backend/src/main/resources/db/migration/V1__foundation.sql), a read-only public.foundation_version view for readiness. [Development bootstrap](../infrastructure/docker/init.sql) provisions lab_migrator and lab_runtime separately. The restricted runtime has schema usage and SELECT on the marker, with no access to migration history. All domain objects below are future migrations.

Proposed logical schema for [system design §§5–11](SYSTEM_DESIGN.md). Review before Flyway. SQL examples illustrate constraints only. [Open decisions](OPEN_QUESTIONS.md) gate policy-dependent fields.

## Reading the dictionary

Each line expands to a table. G global, O organization, B branch, S organization with optional branch override or context. All have id uuid primary key (server allocated), created_at timestamptz default now(). O/B/S include organization_id uuid referencing organizations.id and unique (organization_id,id). B/S add branch_id uuid referencing branches within organization, nullable only for S, and unique (organization_id,branch_id,id). branches.id is the branch key. organizations.id is itself the tenant discriminator. M adds updated_at timestamptz default now() maintained on writes and version bigint default 0 checked nonnegative, increment with compare-and-set. Tenant business writes carry created_by uuid referencing users (system work preserves initiating actor), changes also identify actor in audit.

Unmarked columns are text NOT NULL without defaults. ? nullable, :u uuid, :t timestamptz, :d date, :i integer, :n numeric finite, :j jsonb schema-checked object, :b boolean. >table means uuid FK. U(...) unique prefixed by owner keys (S includes nullable branch with NULLS NOT DISTINCT semantics, except explicit org-only constraints). No cascading business deletes. Lists in braces are text CHECK sets. Business numbers immutable, nonblank. JSON stores frozen display/policy inputs, never replaces ownership FKs.

**FK expansion is mandatory**. Global targets use id. O targets use (organization_id, target_id). B targets use (organization_id, branch_id, target_id). S targets require organization match plus constraint trigger checking branch is null or matches caller row, including on any scope change. O may only select global-within-org S defaults. Freeze scope keys. Authorship by users is global identity only, validate active membership at command time. Add parent UNIQUE tuples matching every extended FK below.

~~~mermaid
erDiagram
    patients ||--o{ visits : attends
    visits ||--o{ orders : opens
    orders ||--|{ order_items : includes
    test_versions ||--o{ order_items : pins
    orders ||--o{ specimens : plans
    specimens ||--o{ specimen_tests : supports
    order_items ||--o{ specimen_tests : needs
    order_items ||--o| results : owns
    results ||--|{ result_versions : preserves
    result_versions ||--o{ report_results : cited
    report_releases ||--|{ report_results : combines
    orders ||--o{ invoices : billed
    invoices ||--|{ invoice_items : charges
    invoices ||--o{ payments : receives
    payments ||--o{ refunds : reverses
~~~

## Identity and configuration

~~~
G M users password_hash active:b security_epoch:i
G M recovery_tokens user_id>users digest expires_at:t used_at:t? U(digest)
G M login_limits bucket window_start:t attempts:i U(bucket)
G permissions code U(code)
G M organizations name active:b
O M branches code name contact:j timezone active:b U(code)
O M memberships user_id>users display_name active:b U(user_id)
O M roles name U(name)
O role_permissions role_id>roles permission_id>permissions U(role_id,permission_id)
B branch_memberships membership_id>memberships U(membership_id)
B role_grants branch_membership_id>branch_memberships role_id>roles U(branch_membership_id,role_id)
O M organization_config organization_profile:j currency timezone numbering:j mobile_required:b logo_id>files? default_template_id>template_versions? U()
B M branch_config template_id>template_versions? numbering:j U()
S M business_sequences kind period prefix next_value:bigint U(kind,period)
~~~

Normalize login before uniqueness. Profile includes contact, registration, accreditations and branding. Positive counters, lock scoped row (upsert first), increment with issuance. Patient counter organization-wide, visit/order/invoice/report branch-specific, sample number unique organization-wide even with branch prefixes. Prevent format/reset collisions by final unique constraints. Revoke grants transactionally with audit, retain inactive identities. Protect organizations with RLS on id.

Spring Session owns JDBC semantics for SPRING_SESSION (PRIMARY_ID char(36) PK, SESSION_ID char(36) unique, CREATION_TIME, LAST_ACCESS_TIME, EXPIRY_TIME bigint, MAX_INACTIVE_INTERVAL int, PRINCIPAL_NAME varchar(100) nullable) and SPRING_SESSION_ATTRIBUTES (SESSION_PRIMARY_ID char(36) FK with session-only cascade, ATTRIBUTE_NAME varchar(200), ATTRIBUTE_BYTES bytea, composite PK on first two). Use pinned [vendor PostgreSQL schema](https://docs.spring.io/spring-session/reference/configuration/jdbc.html) via Flyway, including expiry and principal indexes. No tenant clinical payload, no ORM ownership. Dedicated authentication access per [tenancy](MULTI_TENANCY.md).

## Patient, catalog and booking

~~~
O M patients patient_no full_name birth_date:d? age_value:i? age_unit? observed_on:d? sex? restricted_notes? doctor_id>doctors? U(patient_no)
O patient_contacts patient_id>patients kind{MOBILE,EMAIL,ADDRESS} value normalized U(patient_id,kind,normalized)
O M doctors name contact:j active:b
B visits visit_no patient_id>patients doctor_id>doctors? demographics:j U(visit_no)
O M departments code name active:b U(code)
O M tests code department_id>departments active:b U(code)
O test_versions test_id>tests revision:i name department_id>departments turnaround:interval approved_by>memberships approved_at:t approval_ref:uuid U(test_id,revision)
O parameters test_version_id>test_versions code label kind{NUMERIC,QUALITATIVE,DESCRIPTIVE,CALCULATED} unit? options:j? formula:j? U(test_version_id,code)
O reference_ranges parameter_id>parameters criteria:j limits:j critical:j? display
O specimen_requirements test_version_id>test_versions material instructions
O packages code revision:i name U(code,revision)
O package_tests package_id>packages test_version_id>test_versions U(package_id,test_version_id)
S price_lists currency effective_at:t revision:i U(currency,revision)
S prices price_list_id>price_lists test_version_id>test_versions? package_id>packages? amount:n tax_policy:j U(price_list_id,test_version_id,package_id)
B M orders order_no visit_id>visits priority{ROUTINE,URGENT} U(order_no)
B M order_items order_id>orders test_version_id>test_versions package_id>packages? due_at:t? state{BOOKED,IN_PROGRESS,COMPLETED,CANCELLED}
B order_events order_id>orders item_id>order_items? action reason?
~~~

Require birth date XOR complete nonnegative observed age tuple. Validate applicable sex/mobile and observation chronology, review possible duplicates without unique phone constraint. Published definitions and children append-only. Positive revisions and turnaround. Validate approved criteria boundaries, units, option sets, formula dependencies and specimen compatibility before publication. Latest approved revision per active code selectable, revalidate package components. Prices require exactly one target, matching list scope and nonnegative amount, use separate partial unique indexes per target. Pin department for historical worklists. Derive order progress from items, append events. Same-order checks apply to events.

## Billing estimates and conversion

~~~
B M estimates estimate_no? state{DRAFT,ISSUED,CONVERTED,CANCELLED} enquiry_name? enquiry_mobile? currency issued_at:t? expires_at:t? quote_digest? gross:n discount:n tax:n total:n snapshot:j cancellation_reason?
B estimate_items estimate_id>estimates position:i test_version_id>test_versions? package_id>packages? price_id>prices? gross:n discount:n tax:n total:n snapshot:j U(estimate_id,position)
B estimate_conversions estimate_id>estimates order_id>orders invoice_id>invoices reviewed_digest accepted_at:t confirmed_expiry:b confirmed_change:b U(estimate_id) U(order_id) U(invoice_id)
~~~

Add positive estimate_validity:interval to branch_config (nullable until configured, block issue without it). No patient FK required on estimates. Derive EXPIRED per [billing](BILLING_ENGINE.md) without mutating the issued document. Unique partial index on (organization_id,branch_id,estimate_no) where number present. All issuance fields absent for drafts, complete for ISSUED and CONVERTED including expires_at > issued_at. CANCELLED requires reason and preserves prior issuance fields if any. Use independent ESTIMATE counter. Validate finite nonnegative totals and line sums, discount ≤ gross, positive positions, exactly one target per line and matching price reference required on issue. Snapshot all monetary components, package membership and branding.

Allow line replacement under draft parent lock only. Seal snapshots, contacts and lines at issue, including against late inserts. Allow only lifecycle metadata changes thereafter. Conversion requires a same-branch invoice with matching order via extended composite FK. Deferred checks enforce exactly one conversion iff CONVERTED and only eligible prior states. Inherit actor and audit fields, no duplicate patient details in conversion. Index scoped created_at,id for history and state,expires_at for effective status. Apply forced RLS and scoped FK tests at creation. Migrate estimate headers and items after catalog, conversion links after ledger. No report_artifacts or clinical report number allocation for estimates.

## Financial ledger and samples

~~~
B M invoices order_id>orders invoice_no currency state{DRAFT,ISSUED,CANCELLED} issued_at:t? total:n snapshot:j U(invoice_no)
B invoice_items invoice_id>invoices order_id>orders price_id>prices gross:n discount:n tax:n total:n snapshot:j
B invoice_item_tests invoice_item_id>invoice_items order_id>orders item_id>order_items U(invoice_item_id,item_id)
B adjustments invoice_id>invoices line_id>invoice_items delta:n reason approval:j
B payments invoice_id>invoices receipt_no tender_id:u method{CASH,UPI,CARD,BANK_TRANSFER} amount:n reference? business_date:d U(receipt_no) U(tender_id)
B refunds payment_id>payments amount:n reason approved_by>memberships business_date:d
B M specimens order_id>orders sample_no material replaces_id>specimens? state{PENDING_COLLECTION,COLLECTED,RECEIVED,PROCESSING,PROCESSED,REJECTED,CANCELLED,DISPOSED}
B specimen_tests order_id>orders specimen_id>specimens item_id>order_items requirement_id>specimen_requirements U(specimen_id,item_id,requirement_id)
B specimen_events specimen_id>specimens state occurred_at:t reason?
~~~

Enforce (organization_id,sample_no) unique, single direct successor per rejected specimen, same order on replacement. Extend FKs with order_id across specimen links and invoice links, invoice_id across adjustment lines. Validate requirement belongs to ordered version and package coverage exactly once under order lock. State event checks mirror specimen enum, rejection requires nonblank reason. Use created_by for recorder and occurred_at for event time. Enforce positive tenders/refunds, nonzero adjustments, nonnegative totals, discount between zero and gross. See [ledger](BILLING_ENGINE.md) for aggregate checks and policy dependencies.

## Clinical and reporting

~~~
B M results item_id>order_items current_revision:i state{DRAFT,SUBMITTED,VERIFIED,AUTHORIZED} U(item_id)
B result_versions result_id>results revision:i item_id>order_items source{MANUAL} interpretation:j observations? reason? U(result_id,revision)
B result_specimens version_id>result_versions item_id>order_items link_id>specimen_tests U(version_id,link_id)
B result_values version_id>result_versions parameter_id>parameters numeric_value:n? text_value? unit? range_id>reference_ranges? flags:j U(version_id,parameter_id)
B result_events version_id>result_versions action{SAVE,SUBMIT,RETURN,REOPEN} reason?
B verifications version_id>result_versions reviewer_id>memberships U(version_id)
B authorizations version_id>result_versions verifier_record_id>verifications signer_id>memberships credentials:j U(version_id)
B critical_events value_id>result_values action{COMMUNICATED,ACKNOWLEDGED} recipient occurred_at:t details
S files storage_key storage_version mime bytes:bigint sha256 U(storage_key)
S report_templates name U(name)
S template_versions template_id>report_templates revision:i mode{DIGITAL,PDF,PREPRINTED} layout:j background_id>files? logo_id>files? U(template_id,revision)
B M report_releases order_id>orders report_no template_version_id>template_versions state{PENDING_RENDER,FAILED,RELEASED} snapshot:j released_at:t? U(report_no)
B report_results release_id>report_releases authorization_id>authorizations U(release_id,authorization_id)
B report_artifacts release_id>report_releases file_id>files U(release_id) U(file_id)
B report_amendments original_id>report_releases replacement_id>report_releases reason U(replacement_id)
~~~

Use deferred FK (results.id,current_revision) to result_versions(result_id,revision) with branch/tenant prefix. Extend result and specimen link references with item_id, verification reference with version_id. Constraint triggers validate parameter version matches item, range belongs to parameter, report authorizations resolve to same order, amendment chain has same order and no cycles, artifact file has exact branch, template children match parent scope. Values require exactly one typed payload, omit absent draft rows. created_at timestamps decisions. Positive file sizes, globally unique opaque storage_key, validated checksum. Require released_at and artifact iff RELEASED via deferred checks. Deny snapshot edits and any mutation of released rows or immutable children. [Release protocol](REPORT_ENGINE.md) defines locks and failure recovery.

## Operations

~~~
S audit_events actor_id>users action entity_type entity_id:u changes:j correlation_id:u
S idempotency_records actor_id>users operation request_key:u digest response_refs:j protected_response:bytea? U(actor_id,operation,request_key)
S M jobs kind target_id:u state{READY,RUNNING,FAILED,DONE} attempts:i next_run:t lease_token:u? lease_until:t? error_code? U(kind,target_id)
O backup_status completed_at:t? outcome checked_at:t
~~~

Polymorphic audit identifiers are historical facts without navigation rights. Report jobs require branch and protected same-branch release reference via constraint trigger. Attempts nonnegative, both lease fields iff RUNNING. Backup status is sanitized operator projection only. Separate platform authentication/security log for pre-context events.

For replay store status and immutable response references in response_refs. When a mutable projection cannot be reconstructed exactly, retain only the required encrypted DTO in protected_response subject to ADR-25. Serialize concurrent first use by inserting the scoped key inside the command transaction before side effects, then completing the record before commit. Rollback releases the reservation. A conflicting insert waits for the first outcome and must compare digest before returning it.

For S rows use a non-null organization plus optional branch, with a separate organization FK even when composite branch checks are skipped by NULL. Enforce scope immutability also for referenced defaults. Require exactly one organization_config per provisioned tenant and one branch_config per provisioned branch. New business records take explicit initial states from the workflow, never implicit approval defaults.

## Representative SQL

~~~sql
CREATE TABLE orders (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL, visit_id uuid NOT NULL, order_no text NOT NULL,
 priority text NOT NULL CHECK (priority IN ('ROUTINE','URGENT')),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), version bigint NOT NULL DEFAULT 0 CHECK(version >= 0),
 UNIQUE(organization_id,branch_id,id), UNIQUE(organization_id,branch_id,order_no),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,branch_id,visit_id) REFERENCES visits(organization_id,branch_id,id)
);
CREATE TABLE payments (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 branch_id uuid NOT NULL, invoice_id uuid NOT NULL, receipt_no text NOT NULL,
 tender_id uuid NOT NULL, method text NOT NULL CHECK(method IN ('CASH','UPI','CARD','BANK_TRANSFER')),
 amount numeric NOT NULL CHECK(amount > 0 AND amount < 'Infinity'::numeric),
 reference text, business_date date NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,branch_id,id),
 UNIQUE(organization_id,branch_id,receipt_no), UNIQUE(organization_id,branch_id,tender_id),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,branch_id,invoice_id) REFERENCES invoices(organization_id,branch_id,id)
);
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
~~~

Attach [policies](MULTI_TENANCY.md) before grants. Append-only tables permit INSERT/SELECT only, guard immutable columns on mutable parents with triggers. Restrict nested changes to published sets including late inserts (seal aggregate at transaction completion).

## Access paths and rollout

Prefix indexes with organization then branch for branch queries. Add lower(full_name) text_pattern_ops for prefix lookup, contacts(kind,normalized), visits(patient_id,created_at), order_items(state,due_at), test_versions(department_id,id), specimens(state,created_at), invoices(state,issued_at), payments(business_date,method) and (invoice_id), refunds(payment_id), results(state,updated_at), audit_events(created_at,id), jobs(state,next_run) and running lease expiry for recovery. Verify planner choices under RLS and realistic skew. Index child FK lookups used for joins and locking.

Flyway order: privileged role setup separately → identity/session → organization, memberships and RLS bootstrap → audit, counters, replay and jobs → files and configuration → patients/catalog → visits/orders → ledger → samples → results → templates/releases and deferred default-template FKs → operational projections. Apply policies and negative tests with each tenant table. Validate ORM, upgrade from prior snapshot, never edit applied migrations. Retention by approved class and legal hold only, preserve referenced versions, ledger, audit, artifacts and replay evidence together. Expire sessions and tokens separately. No automatic clinical purge.

Registration commits independently. Booking locks active configuration and commits visit, order, invoice and specimen plan together. For competing changes lock order then sorted affected children, counters in fixed kind order, recheck state, commit audit and replay outcome atomically. Retry deadlocks with bounded same-key replay. Never hold locks across printing or storage I/O.

## Phase 2 physical mapping

Flyway V2 is authoritative for identity columns. Login aliases are unique within organizations and point to a membership. The authentication pool owns no tenant objects. Spring Session JDBC holds only session attributes and a random ticket reference. Server tickets bind identity epoch, selected membership, branch, authorization version, context revision, lock, activity and absolute limits. Membership and role changes invalidate old authority. Separate global security events from scoped append-only audit. Replay stores a SHA-256 digest and immutable outcome reference, never raw request bodies.

V2 adds the identity graph, session storage, transaction resolver, role and branch links, login counters, recovery digests, security and audit events and idempotency references. V3 adds attribution for recovery subjects. V4 allows resolver row locks under forced RLS with an always-false update check and seals completed replay references. V5 adds a restrictive ticket policy to all nine tenant tables. A valid ticket, context revision, actor, organization and branch must match. An inactive account, changed epoch or stale organization authority fails the check. Host and account lookup, Spring Session and security events are global infrastructure with separate grants. Phase 2 audit and replay rows require an explicit branch. Expand their scope with a later migration before organization-wide business commands. No retention purge is active.

## Phase 3 physical mapping

V6 adds versioned branch, membership and role records, organization_config, files and audit change details. Preexisting branches have no verified code or contact until edited. Configuration starts unset. V7 adds the permitted branch directory projection and branch logo inserts. V8 adds the isolated operator_journal, protected admin_receipts and administrative operations. No credential hash or MFA seed enters a receipt. Request fingerprints include expected versions. The existing replay record references a protected immutable receipt for exact replay within 24 hours. Receipts contain administrative data and need the Q11 retention review. All new tenant-linked tables have forced RLS. Operator journal access is reserved for offline provisioning and the restricted consumption operation.

Logo keys use a server-generated organization directory and UUID filename. The SHA-256 digest and length cover the canonical PNG. Historical files stay immutable. A failed transaction removes its newly created private file where possible. Check for orphaned objects after a crash before cleanup. Numbering rules configure series only. Introduce and lock counters before the first issuing module, and enforce continuity once dependent rows exist. Before introducing open work add the corresponding branch deactivation guards. No report template foreign key until Phase 11.

## Java persistence mappings

The [database responsibility review](BACKEND_ARCHITECTURE.md) covers V1–V8. Flyway owns schema evolution. LogoFile maps immutable file metadata. Reads constrain organization and purpose alongside the primary key. Flush inserts inside the scoped transaction. Use forward migrations for any change to protected functions or their response projections.

## V9 — Patient directory

Doctors, patient counters, patients, contacts and immutable patient revisions use forced RLS with verified ticket context. Patient IDs and doctor links are organization-consistent. Number issuance uses a transactional counter per organization and period. PATIENT numbering supports continuous, yearly and monthly series in the organization timezone. With no configuration use continuous PAT and UTC. No reset on prefix change. The organization advisory lock serializes demographic writes and duplicate checks. Monitor contention at pilot load.

Keep revision snapshots and duplicate reasons private. Audit events contain references and action names. Contact replacements, optimistic version changes, snapshots, replay outcome and audit commit together. No automated retention or purge pending Q11.

## V10 — Phase 5A catalog foundation

Adds `catalog.read` and `catalog.manage` permission codes (unassigned by default), `organization_role_grants`, `organization_idempotency_records`, `departments` and `tests` with forced ticket-bound RLS and restricted runtime grants.

- `organization_role_grants` stores explicit organization-level role bindings (`organization_id`, `membership_id`, `role_id`, `granted_by`, `granted_at`), fires `bump_authority()`, grants `SELECT` only to `lab_resolver` and `lab_runtime`, and adds `available_organization_grants(actor, selected)` and `verify_organization_scope(ticket, expected, needed)` owned by `lab_resolver`.
- `organization_idempotency_records` is keyed by `(organization_id, actor_id, operation, request_key)` with `origin_branch_id`, reuses `keep_replay_result()`, and leaves branch-scoped `idempotency_records` unchanged.
- `departments` (`O`, `M`) enforces `code ~ '^[A-Z0-9_-]{1,24}$'`, unique `(organization_id, code)`, nonblank `name` (`<= 120`), `active`, `version`, and `UPDATE(name, active, version, updated_at)` column-level runtime grant (immutable `code`, no `DELETE`).
- `tests` (`O`, `M`) enforces `code ~ '^[A-Z0-9_-]{1,24}$'`, unique `(organization_id, code)`, nonblank draft/display `name` (`<= 160`), composite FK `(organization_id, department_id)` to `departments`, `active boolean NOT NULL DEFAULT false CHECK (NOT active)`, and `UPDATE(name, department_id, version, updated_at)` column-level runtime grant (immutable `code` and inactive-only state in Phase 5A, no `DELETE`). Phase 5B replaces `CHECK (NOT active)` with an approved-version guard after Q05 and Q15b.
- CON-06 resolved at design level. Preserve approval_ref alongside signer and time. Validate evidence ownership, lifecycle and qualified approval under Q05 before publication. No test_versions table is created in stage C.

## Phase 5A.1 target — approved design, pending implementation

Use the additive relations, tenant keys, constrained operator attribution and migration sequence in contract §2. Keep V1–V10 immutable. Backfill role revisions without creating mandates. Preserve prior event identities. Test compatibility before any guarded actor constraint transition. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Phase 5A.1-C storage checkpoint

| Migration | Behavior and access boundary |
| --- | --- |
| [V11](../backend/src/main/resources/db/migration/V11__authority_baseline.sql) | authority_registry separates V10 baseline, dormant codes and the reserved refund.approve. No permission is activated. Unclassified operations fail closed in candidate evaluation. authority_role_baseline and authority_binding_baseline capture roles and both binding scopes once at upgrade. Forced RLS limits inspection to the migration role. They are not live revision bindings. |
| [V12](../backend/src/main/resources/db/migration/V12__typed_audit_actors.sql) | Historical events retain stored identifiers with LEGACY semantics. New rows require exactly one employee, operator or system identity. A branch target requires branch_id. An organization event can retain its origin branch or omit it. Employee runtime writes retain the V2/V5 scope checks. Private operator rows reference the same organization, request, operator, evidence and beneficiary in operator_journal at commit. |
| [V13](../backend/src/main/resources/db/migration/V13__candidate_authority_rules.sql) | employee_permission_rules and delegation_mandates are staged only. Tenant-consistent keys, validity, typed ceilings, version checks and monotonic organization invalidation apply. Runtime has no table access. change_id is provenance only until the change journal and its composite FK exist. Do not populate these tables for actual administration. |
| [V14](../backend/src/main/resources/db/migration/V14__authority_shadow_projection.sql) | shadow_access_rules reads the current verified ticket's own live roles and applicable employee rules at one database timestamp using a restricted resolver. No target identity parameter. Only the operator-independent role and rule comparison is exposed, never mandate contents. |
| [V15](../backend/src/main/resources/db/migration/V15__pin_legacy_role_revisions.sql) | Captures current roles, including empty roles, as immutable LEGACY revision 1 under table locks. role_revision_entries retain each code at BINDING scope. legacy_role_pins preserve explicit branch or organization assignments. Forced RLS permits migration-role inspection only after capture. |
| [V16](../backend/src/main/resources/db/migration/V16__candidate_access_reviews.sql) | Private governance_config and governance_reviewers plus immutable access_changes, access_review_evidence, access_approvals and access_outcomes. Composite keys bind proofs to the same organization, proposal and verified person. Only a new bounded branch ALLOW is represented. |
| [V17](../backend/src/main/resources/db/migration/V17__review_eligibility.sql) | candidate_branch_grant defaults to false. A classified BASELINE operation needs explicit eligibility. A new reviewer appointment advances the organization authority version. |
| [V18](../backend/src/main/resources/db/migration/V18__verified_owner_previews.sql) | Private owner_grant_previews store exact branch, user, membership, person, operation, evidence, version and time bounds. The immutable preview ID is reused as the proposal ID. No runtime access or default enrollment. |
| [V19](../backend/src/main/resources/db/migration/V19__employee_policy_restrictions.sql) | Scoped membership restrictions with typed ceilings, choice subsets or added checks, validity, reason and change references. Separate append-only revocations. Both insert paths advance the organization version. No runtime writer. |
| [V20](../backend/src/main/resources/db/migration/V20__candidate_risk_classification.sql) | Candidate checks only. Fifteen baseline tiers and four owner request candidates. No live assignment or mandate. |
| [V21](../backend/src/main/resources/db/migration/V21__isolated_catalog_drafts.sql) | Clinical draft snapshot keyed by organization, test and revision with author, reason, department and typed configuration serialized as JSONB. Private price list identity pins organization and optional branch. Dated price revisions reference clinical draft IDs via tenant-safe entry keys. Numeric amounts have no imposed rounding. Entries may only be added in the revision creation transaction. No live pricing privileges. |
| [V22](../backend/src/main/resources/db/migration/V22__ticket_totp_evidence.sql) | Nullable identity-owned TOTP evidence timestamp and exact ticket context revision. No evidence is backfilled. |
| [V23](../backend/src/main/resources/db/migration/V23__governance_person_enrollment.sql) | Private person enrollment for an existing organization account. One active binding per account. Enrollment and revocation link to exact operator journal records and advance the organization's authorization version. |
| [V24](../backend/src/main/resources/db/migration/V24__verified_governance_intake.sql) | Adds tenant-and-person-consistent enrollment references to private owner previews and reviewer evidence. Prior fixture records retain null references. No application-role grants. |
| [V25](../backend/src/main/resources/db/migration/V25__staged_mandated_grant_receipts.sql) | Private append-only receipt joins an exact candidate branch grant to its mandate, issuer and beneficiary enrollments through organization-consistent keys. Unique preview and request keys protect replay. No application-role grants. |

Reconcile edits after V15 and pin final approved revisions under lock before cutover. The existing branch and organization grant tables are still authoritative. V11 does not imply approval of risk classifications or owner allowlist entries.

## Masters persistence requirements

[ADR-33](ADR-33.md) specifies design goals only. Preserve V1–V25 and the existing private draft relationships. Future design should distinguish stable organization-owned identities, immutable content revisions, scoped branch overrides pinned to exact parents, approval evidence and effective intervals. Bind every dependent revision with tenant-consistent keys. Prevent concurrent overlapping active intervals for the same selection key. Store typed expressions and dependency revisions separately from descriptive notes.

Maintain separate engine validation and laboratory approval references. Carry exact clinical, pricing, package, policy and presentation version references and posted snapshots into dependent records. Do not promote V21 draft references into operational foreign keys. No generic JSON setting, role label or nullable approval field may bypass a hard constraint.

### V26 private protected reviews

`protected_grant_requests` references an immutable access change, exact mandate and both verified enrollments within one organization. It retains mandate version, issuer epoch and verification time under forced RLS with migrator select/insert only. `access_review_evidence.reviewer_epoch` allows prior protected votes to be rechecked without rewriting historical rows. No registry change, runtime privilege or production grant.

### V27 shared role candidate history

`staged_role_changes` stores the requester, verified enrollment, role, source authority version, before/after code arrays and reason. `staged_role_effects` records one affected membership, nullable branch for organization scope, code, direction, verified enrollment and both mandate identities and versions per delta. Tenant-composite keys and forced RLS restrict this append-only evidence to private staging. The change ID correlates to ROLE_CHANGE_STAGED. Insertion invalidates the organization version transactionally. Live role assignments and grants are untouched.

### V28 continuity and unbound role revisions

Private forced-RLS tables store explicitly verified organization appointments in governance_custodians and append withdrawal evidence in custodian_withdrawals. Neither table assigns permissions. Inserts bump organization authority. Time-based eligibility is recomputed independently of version changes. Suspended appointments cannot be revived by editing history. Unbound_role_drafts stores the verified actor enrollment, authority version, immutable name and code list, tenant request key and consecutive revision. It has no grant or assignment relation. Drafts do not bump live authority.

### V32 — commercial draft masters

Additive private staging for Price, Discount and Package Draft Masters. Zero grants to `lab_runtime`, `lab_identity` or `lab_resolver`. Forced PostgreSQL RLS with `lab_migrator`-only policies. V1–V31 remain unchanged and no commercial or financial defaults are seeded.

- `commercial_staging_receipts` records idempotent replay keys (`organization_id`, `actor_id`, `operation`, `request_key`), SHA-256 canonical payload digests (auto-generated IDs excluded when omitted) and target `entity_id`.
- `price_draft_categories` adds tenant-owned `CUSTOMER` / `CORPORATE` category identities (immutable `code`, mutable `name`/`active` with optimistic `version`). `price_draft_list_meta` attaches schedule `code`, `name`, `description`, `branch_id`, `category_kind`, `category_id`, `currency` and `active` 1:1 to V21 `price_draft_lists`; `validate_price_list_meta()` enforces scope agreement.
- `discount_draft_definitions` stores immutable `code` and `kind` (`PERCENTAGE` / `FIXED_AMOUNT`). `discount_draft_revisions` stores immutable monotonic revisions keyed by `(organization_id, definition_id, branch_id, revision)` (`UNIQUE NULLS NOT DISTINCT`), `override_mode` (`LOCKED`, `TIGHTEN_ONLY`, `BOUNDED_REPLACEMENT`), unit checks (`PERCENT` with `0..100` for `PERCENTAGE`; non-`PERCENT` for `FIXED_AMOUNT`) and effective windows. `discount_draft_eligible_branches` seals eligible branches on unlocked org revisions. `validate_discount_draft_revision()` enforces parent scope, eligible branch, matching unit, window containment and `TIGHTEN_ONLY` narrowing.
- `discount_draft_restrictions` and append-only `discount_draft_restriction_revocations` stage employee-level `CEILING`, `SUBSET` and `ADD_CHECKS` restrictions mapped to `EmployeePolicy.Restriction` without altering frozen V11/V19/V20 `authority_registry`.
- `composition_draft_identities` attaches immutable `code`, `kind`, mutable `description`/`active` and optimistic `version` to V30 `composition_draft_revisions`. `guard_composition_unique_test()` forbids inserting two clinical revisions of the same `test_id` within one composition revision.

### V31 — categorized price proposals

The self-service Test Master update reuses the existing tests and clinical_draft_revisions tables. Short name, report label and paired specimen quantity and unit are optional fields in immutable definition JSON. No migration or history rewrite. Duplication locks the inactive source and checks the latest revision, validates the active target department and creates the new test, optional revision one, audit events and replay receipt in one transaction. No clinical approval, price, package assignment or result follows the copy.

Private price revisions can carry an exact category kind (CUSTOMER or CORPORATE), category UUID and optional parent revision. Earlier proposals remain uncategorized. Category IDs are synthetic references within the organization, with no customer assignment or external category lookup. The price_draft_eligible_branches and price_draft_packages tables have tenant-consistent keys, forced RLS, migrator-only policies and a creation-transaction seal. Profiles cannot be priced. A categorized branch proposal must use an eligible branch and match its organization parent on category, currency, item revision and contained time window. Comparison requires an explicit revision pair. No fallback, winning tariff, tax treatment, allocation or publication is inferred.

### V30 — private profile and package drafts

The staging repository appends named revisions to composition_draft_revisions under the organization lock with an expected revision, stable kind, author and reason. Ordered composition_draft_members reference the exact clinical revision through tenant-consistent foreign keys. A creation-transaction guard seals the member set at commit. Both tables force RLS and allow migrator inspection and insertion only. The audit event COMPOSITION_DRAFT_STAGED commits with the revision. No runtime grant, pricing linkage, assignment or publication follows. V1–V29 are unchanged.

### V29 — isolated ADR-34 access

V29 seeds only a permission classification list. The mvp_permissions table defaults to disabled. Missing or unclassified codes are unavailable. No existing grants, staged evidence, people or authority rows are copied. mvp_people binds verified organization memberships to a natural person. mvp_assignment_scopes records explicit operator-approved assignment actions by administrator, code and exact branch or organization. The latest decision wins for that exact key. Empty branch scope is never a wildcard.

mvp_employee_changes and mvp_change_codes retain each reviewed action, role snapshot or individual source, affected code and matching assignment references. The latest event for an exact source determines its contribution. RESTRICT and RELAX use a separate stream from positive grants. Revoking one source never revokes an unrelated source. All tenant rows use forced RLS, composite foreign keys, append-only migrator access and no runtime grants. The existing organization version trigger invalidates contexts on change. There is no live resolver switch.

## V33 Commercial Draft Masters Runtime (24 December 2026)

Additive migration `V33__commercial_draft_masters_runtime.sql` preserves V1–V32 immutable and keeps V28 frozen:

- Seeds 7 unassigned permissions (`price.read`, `price.manage`, `discount.read`, `discount.manage`, `discount.restrict`, `package.read`, `package.manage`) and classifies them in `mvp_permissions` (`enabled = false`; `ORDINARY` for read-only + `package.manage`, `PROTECTED` for `price.manage`, `discount.manage`, `discount.restrict`). Zero auto-grants; `authority_registry` untouched.
- Adds nullable `max_override_value numeric` on `discount_draft_revisions` with finite/nonnegative/mode/range CHECK constraints and updates `validate_discount_draft_revision()` to reject `BOUNDED_REPLACEMENT` branch overrides exceeding `parent.max_override_value`.
- Updates `lab_resolver`-owned `available_scopes()` to flag `price.manage`, `discount.manage`, and `discount.restrict` as `privileged` (forcing MFA enrollment at login/context switch), and adds `has_enrolled_mfa()`, `has_fresh_totp(integer)`, `verify_fresh_totp_scope(uuid, uuid, text, integer, boolean)`, and `commercial_active_branches()`.
- Grants `lab_runtime` `SELECT, INSERT` (plus column-level `UPDATE` only on mutable metadata `price_draft_categories`, `price_draft_list_meta`, `composition_draft_identities`; zero `DELETE` anywhere) under forced ticket-bound RLS policies on V21/V30/V31/V32 commercial draft tables. `commercial_staging_receipts` remains strictly `lab_migrator`-only.
- Adds SELECT-only `commercial_read_clinical_drafts` policy on `clinical_draft_revisions` for `package.read` / `price.read` reference access and restrictive `rt_author_no_self` INSERT policies on `discount_draft_restrictions` and `discount_draft_restriction_revocations` requiring fresh TOTP (≤ 300s), `created_by = lab.actor`, and subject `user_id <> lab.actor`.

## V34 Discount Audit Projection (24 December 2026)

Additive migration `V34__discount_audit_projection.sql` keeps `audit_events` strictly write-only for `lab_runtime` (zero direct `SELECT` table grant) and adds `discount_draft_audit(target_definition uuid, max_rows integer)` (`SECURITY DEFINER`, `SET search_path = pg_catalog`, `REVOKE ALL FROM PUBLIC, lab_identity, lab_resolver`, `GRANT EXECUTE TO lab_runtime`). It enforces `valid_runtime_scope()`, `lab.org`, `discount.read` or `discount.restrict` (org or matching branch + org-scoped events), and `entity_type IN ('discount_draft', 'discount_restriction')`.

## V35 Discount Audit Execution Grant & Policy Cleanup (24 December 2026)

Additive migration `V35__discount_audit_execute.sql` preserves V1–V34 immutable and fixes a `42501` privilege error in V34's `lab_migrator`-owned `discount_draft_audit`:

- Grants `lab_migrator` `EXECUTE` (via `SET ROLE lab_resolver`) on the three read-only scope helpers `public.valid_runtime_scope()`, `public.verify_organization_scope(uuid, uuid, text)`, and `public.verify_scope(uuid, uuid, text)` without widening `lab_runtime`, `lab_identity`, or `lab_resolver`.
- Drops V33's unused `discount_audit_read` `FOR SELECT` policy on `public.audit_events` so `audit_events` remains strictly write-only for `lab_runtime` (verified zero table and column `SELECT` privileges).

## V36 Centralized, Bounded Permission Assignment — D-7 Option C (24 December 2026)

Additive migration `V36__centralized_bounded_access.sql` preserves V1–V35 immutable, keeps V28 enterprise governance frozen, and leaves V29 private `mvp_*` tables unexposed to `lab_runtime`:

- **Roles extension:** Adds `description`, `active` (default `true`), and `is_template` (default `false`; backfilled `true` for the 9 seeded standard templates where `created_by IS NOT NULL`). Legacy `role_view()` keeps its exact 4-field JSON shape; D-7 uses `access_role_view(org, rid)`.
- **`access_permission_catalog`:** Read-only metadata catalog of all 36 seeded permissions (`ORDINARY` 8 assignable, `PROTECTED` 14 assignable + 5 unimplemented non-assignable, `RESERVED` 9 non-assignable). Unclassified rows fail closed as `RESERVED` (`assignable = false`). `lab_runtime` holds `SELECT` only.
- **`access_org_config`:** Explicit per-organization D-7 opt-in (`bounded_assignment boolean NOT NULL DEFAULT false`) with `bump_authority` trigger and forced RLS. Zero existing organizations are silently cut over. `lab_runtime` holds `SELECT` only.
- **Private forced-RLS D-7 tables (zero direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` for `lab_runtime`):**
  - `access_people`: membership-to-verified-`person_id` mapping for same-person alternate-account checks.
  - `access_assignment_scopes`: append-only, non-wildcard, exact `(organization_id, administrator_id, branch_id, code, action)` allowlist (`GRANT`, `REVOKE`, `RESTRICT`, `RELAX`) written strictly by verified setup/recovery operators (`AccessSetup` / `ACCESS_SCOPE` mode). New branches receive zero automatic scopes.
  - `employee_permission_grants`: individual `ALLOW` grants (org or exact branch) with partial unique active indexes, composite tenant FKs, `bump_authority` trigger, and revocation audit columns.
  - `employee_permission_restrictions`: explicit `DENY` restrictions (org `DENY` applies everywhere; branch `DENY` applies locally) with `relax_authority_id` and `restore_authority_id` audit links.
- **Unified resolver:** Updates `lab_resolver`-owned `available_organization_grants`, `available_scopes`, `verify_organization_scope`, and `verify_fresh_totp_scope` to union active role grants + active individual `ALLOW` grants minus active `DENY` restrictions (inactive roles grant nothing; assignment scopes never enter exercise union).
- **Controlled `SECURITY DEFINER` API & replay guard:** `change_access(cmd, body, correlation)` (11 commands serialized on org advisory lock `310`, fresh TOTP ≤ 300s, same-person check, ordinary/protected separation, last-admin guard, immediate target `auth_tickets` eviction, atomic `audit_events` persistence), `check_access_replay_scope(cmd, body)` (revalidates bounded assignment scope + fresh TOTP + same-person guard before idempotent replay returns any cached receipt), `list_assignment_scopes`, `inspect_employee_access`, `access_role_impact`, and `access_change_history` (`audit_events` remains zero-`SELECT` for `lab_runtime`).
- **Legacy path enforcement:** Updates `delegable_codes()` and `change_administration()` so D-7-enrolled organizations strictly enforce `access_assignment_scopes`, fresh TOTP, and same-person checks across legacy `/roles`, `/employees/{id}/roles`, `PATCH /employees/{id}`, and `ADD_BRANCH` (zero auto-scopes on new branches), while un-enrolled labs retain V8 compatibility.

## V37–V40 Continuity and Reusable Clinical Drafts

- **V37 (`V37__verified_access_and_cutover_guard.sql`):** Explicit verified person enrollment (`VERIFY` / `ACCESS_SCOPE` `UNCHANGED`) and forward-only bounded-mode recovery guard.
- **V38 (`V38__verified_last_administrator.sql`):** Requires a verified person binding for bounded last-administrator continuity (accepted by senior review for isolated development).
- **V39 (`V39__reusable_parameter_drafts.sql`):** Organization-owned `parameter_drafts`, append-only `parameter_draft_revisions`, and `test_draft_parameter_pins` under forced ticket-bound RLS (`catalog.read` + `catalog.manage` org).
- **V40 (`V40__reusable_specimen_drafts.sql`):** Organization-owned `specimen_drafts`, append-only `specimen_draft_revisions`, and `test_draft_specimen_pins` under forced ticket-bound RLS.

## V41 Settings, Reference Ranges, Containers, and Profile Presentation (25 December 2026)

Additive migration `V41__phase5_settings_and_masters.sql` preserves V1–V40 immutable, keeps V28 frozen, and keeps V29 `mvp_*` disabled (`enabled = false`):

- **Decisions A & B permissions:** Seeds `billing.settings.read` (`ORDINARY`), `billing.settings.manage` (`PROTECTED`, `requires_mfa = true`), `turnaround.read` (`ORDINARY`), and `turnaround.manage` (`ORDINARY`) into `permissions`, `mvp_permissions` (`enabled = false`), and `access_permission_catalog` (total catalog = 40 codes). Zero automatic grants or admin assignment-scope expansion. Updates `lab_resolver`-owned `available_scopes()` for `'billing.settings.manage'` and adds `sync_role_privileged_billing_settings()` trigger on `role_permissions`.
- **Reference Range Master:** `reference_range_drafts`, append-only `reference_range_draft_revisions`, `parameter_draft_reference_pins`, and `test_draft_reference_pins` with `pin_reusable_references` triggers and forced ticket-bound RLS (`catalog.read` + `catalog.manage` org + restrictive `author`).
- **Container Master:** `container_drafts`, append-only `container_draft_revisions`, `specimen_draft_container_pins`, and `test_draft_container_pins` with `pin_reusable_container`/`pin_reusable_containers` triggers and forced RLS. Existing free-text specimen `container` labels stay preserved unchanged.
- **Clinical Profiles & presentation:** Extends `composition_draft_revisions` with nullable `presentation jsonb` (`<= 65536` object), adds `profile_draft_parameter_pins` with `guard_profile_parameter_pin()` trigger (`kind = 'PROFILE'`, same transaction) and forced RLS, and adds SELECT-only `package_read_parameter_drafts` / `package_read_parameter_draft_revisions` RLS policies for `package.read` (no write bypass; zero recursive nesting).
- **Turnaround Settings:** Append-only `turnaround_settings_config` (`branch_id NULL` org default vs branch override / `inherited = true` restore), `turnaround_scope_guard` trigger, forced RLS, and `SECURITY DEFINER` helpers `turnaround_active_branches()`, `turnaround_test_targets()`, and `turnaround_settings_audit(uuid, integer)` (`audit_events` remains zero-`SELECT` for `lab_runtime`).
- **Generic Billing Settings:** Append-only `billing_settings_config` (forced RLS requiring `has_fresh_totp(300)` for writes, `billing_settings_scope_guard` trigger), `SECURITY DEFINER` helpers `billing_settings_active_branches()`, `billing_settings_reference_options()` (minimal `{kind, id, code, name, active}` — zero prices/ceilings), and `billing_settings_audit(uuid, integer)`. No tax calculation, rounding, invoice, payment, or refund columns exist.

## V42 Settings Current Organization Parent Enforcement — SR-06 (25 December 2026)

Additive migration `V42__settings_current_org_parent.sql` preserves V1–V41 strictly immutable and replaces `validate_turnaround_settings_revision()` and `validate_billing_settings_revision()` (preserving trigger bindings and `REVOKE ALL ... FROM PUBLIC`):

- Both acquire `pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || ':<domain>', 0))` at entry (matching `repository.lockDomain(org)` — transaction advisory locks are re-entrant, so service and trigger serialize cleanly without deadlock).
- Organization rows (`branch_id IS NULL`) and inheritance-restoration rows (`inherited = true`) return immediately after locking; restore continues to succeed even when overrides are disabled.
- Active branch overrides require an active branch (`*_BRANCH_INACTIVE`), an existing same-org parent row (`*_PARENT_NOT_FOUND` on absent/cross-tenant parent), `requested.branch_id IS NULL` (`*_PARENT_INVALID`), `current_org.branch_override_allowed = true` (`*_OVERRIDE_NOT_ALLOWED`), and `current_org.id = requested.id` (`*_PARENT_STALE`) where `current_org` is the latest `branch_id IS NULL` revision ordered by `revision DESC LIMIT 1`.
- Historical rows remain immutable; read resolution is unchanged (disable falls back to `ORGANIZATION_DEFAULT`, re-enable resurfaces prior immutable branch revision until replaced or restored).

## Phase 7 V53 senior correction review

The V53 senior corrections preserve V1–V53. Refund replay continues using tenant, branch, actor and operation-scoped persistence. Historic reservations are read in that scope, and archived files retain their one-row-per-document constraint. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)

## Phase 8 synthetic engineering

V68 registers `invoice.cancel.approve` and rechecks the issuer’s effective branch grant on use. V69 stores append-only source and root links for synthetic replacement estimates. A unique conversion index covers the root of the lineage, including conversions saved before V69. The database derives the root and rejects reparenting an issued estimate.

V64 adds validated composite foreign keys to bind each booked item to the invoice for its order, each cancelled item to its recorded order and each conversion patient to the patient on its booked order. The existing deferred financial evidence checks stay in force.

V65 evaluates the existing scope and permission functions once per statement in the three specimen read policies touched by the queue. Row-level organization and branch checks still apply to each stored row.

V66 adds optional order, item, issuer and submitter provenance to V53 financial approvals. A scoped issuance function derives and verifies the correction against the original invoice and current specimen state. Triggers bind use to the named submitter and the coordinated order cancellation. Existing operator evidence retains its original schema semantics.

V54–V63 add isolated visit, order and item identities, relational financial coverage, versioned specimen requirements, plans, event and replacement history, private label archives, coordinated cancellation evidence and read-only readiness. Composite constraints bind organization, branch, patient, visit, order and item. Deferred triggers verify completeness and grouping, and seal booking and cancellation rows. Historical transaction identifiers survive restoration. Readiness uses the requirements recorded with the order. [Phase 8 engineering](PHASE_8_ENGINEERING.md)

## Synthetic result revisions

V71 adds `synthetic_result_revisions` with branch-qualified order-item ownership, exact clinical revision, actor, state, timestamp and immutable MANUAL evidence. A scoped key sequences revisions. The evidence records selected requirements and specimens, versioned configuration, typed values, observations, flags and formula inputs and outputs. V72 compares stored specimen evidence to active requirements and binds submission to the saved manual payload. V73 uses the patient revision as of booking for applicable demographics. V74 narrows barcode lookup using existing keys. V75 validates the recorded configuration and exposes departments in the scoped worklist. V76 adds a scoped worklist query that returns active specimen requirements from the existing custody evidence alongside the separate result lifecycle. RLS restricts results to authorized branch staff. [Phase 9 engineering and acceptance](PHASE_9_ENGINEERING.md)
## Isolated clinical review records

V77–V83 append organization defaults and branch workflow versions, individually verified synthetic qualification evidence, exact revision decision records, and corrective result links. The decision record owns reviewer identity, workflow/qualification references, timestamp and correlation. Authorization references verification on the same scoped revision. Return and amendment leave the predecessor immutable and gate creation of the next draft. Combined review produces two decisions in the same locked transaction. Forced RLS and runtime grants restrict reading and deny direct decision or qualification writes. Clinical decision inserts and their audit entries commit together. The queue uses pinned custody summaries, while opening and deciding recheck current specimen eligibility. [Phase 10 engineering](PHASE_10_ENGINEERING.md)

### V90–V91 synthetic operations

V90 adds forced-RLS backup_status and synthetic_report_retries with scoped foreign keys and one successor per failed job. Fixed-search-path operations_day and operations_monitor expose scoped projections only. V91 explicitly converts both local midnights from timestamp without time zone before applying the branch zone. Financial measures use posted business dates. No existing migration or role grant changes.
