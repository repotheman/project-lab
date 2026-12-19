# PostgreSQL design contract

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
O test_versions test_id>tests revision:i name department_id>departments turnaround:interval approved_by>memberships approved_at:t U(test_id,revision)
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
