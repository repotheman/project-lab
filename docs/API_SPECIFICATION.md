# REST contract proposal

## V89 isolated synthetic reporting routes

The current [reporting implementation](PHASE_11_ENGINEERING.md) exposes the following subset under `/api/v1/reports` only with reporting and clinical synthetic flags. The target worker and release routes described later remain design requirements. Use the active context revision on every call, CSRF on POST and an idempotency key on template save and report request.

| Method and suffix | Contract |
| --- | --- |
| GET collection | Branch history with q, order, patient and zero-based page. Patient filtering returns released records only. |
| GET /ready | Authorized candidates with current blockers. Search by q, paginate by page. |
| GET /settings | Current organization and branch template versions. |
| POST /settings/preview and POST /settings | Preview a sample, then save the reviewed digest with expected template ID and scope. INHERIT restores branch inheritance. |
| POST /preview | Review exact item and result pairs for one order as marked PNG pages. Include previous report and reason for an amendment. |
| POST collection | Confirm with previewDigest and fresh MFA. HTTP 202 returns the durable request ID. |
| POST /{id}/generate | Only the original requester may claim or resume. On 403 FRESH_MFA_REQUIRED reauthenticate and resume the same ID. History exposes requester and awaitingMfa flags for the current session. |
| GET /{id}/file | Download a released immutable PDF. Use print=true for scoped inline printing. |

The isolated Phase 7 API uses `/api/v1/billing/synthetic` with the existing session, context, CSRF and replay headers. It includes `POST /quote`, estimate quote and issue at `/estimates/{id}/quote` and `/estimates/{id}/issue`, and issued estimate retrieval at `GET /estimates/{id}`. Authorized staff can list `/orders`, `/methods` and `/invoices`, issue a fixture invoice, inspect invoice details and paginated events, post payments, refunds, adjustments and cancellations, read `/collections` and retrieve private PDFs at `/files/{id}`. Use the estimate flag on estimate downloads. Amounts are exact decimal strings and the invoice version is required for settlement and corrections. See [Phase 7 engineering review](PHASE_7_BILLING.md).

Reusable parameter drafts use `GET /api/v1/catalog/parameters` with `q`, `kind` and zero-based `page`, and `GET /api/v1/catalog/parameters/{id}/revisions` or `/usage` with `page`. Each returns up to 25 records. `POST /api/v1/catalog/parameters` creates a code with expected revision zero. `POST /api/v1/catalog/parameters/{id}/revisions` appends to the expected current revision. Both require a reason, CSRF, context revision and idempotency key. Test draft parameters can supply `sourceRevision`. The server resolves the tenant's saved definition and takes formula configuration from the test revision.

`GET /api/v1/catalog/tests/{testId}/drafts/{draftId}/formula-preview` returns dependencies, units and evaluation order from the saved draft. `POST` to that route accepts `{"values":{"PARAMETER_CODE":"1.2500"}}` with CSRF and returns transient exact decimal strings. Both require the two explicit organization catalog grants and the active context revision.

`GET /api/v1/catalog/specimens` lists current reusable specimen drafts by code or material with `q` and zero-based `page`. `GET /api/v1/catalog/specimens/{id}/revisions` lists history. `POST` on the collection creates a draft with expected revision zero. `POST` on `/{id}/revisions` revises the same code with an expected revision, reason and idempotency key. The `definition` stores material, container, quantity and unit, collection instructions and handling notes. Test draft specimens can submit only a `sourceRevision` to copy the selected metadata. All operations require both explicit organization catalog grants.

Optional Test Master `timing` accepts distinct `startEvent` and `endEvent` strings and exactly one of `minutes` or `hours`. The duration is a positive integer string of up to nine digits. Draft snapshots retain the submitted unit.

Phase 1 introduced GET /api/v1/health as a read-only infrastructure probe on the development origin. No credentials, body, parameters or replay key. Return 200 with {"status":"UP"} when the migrated marker is readable, otherwise 503 with {"status":"DOWN"}. This probe uses a fixed health payload outside the business Problem Details contract. GET /internal/live and optional GET /internal/openapi are for direct internal access only. Phase 2 sessions and Phase 3 organization administration are also available. Other routes remain denied.

Base /api/v1/ (append paths below without duplicating slash). Spring DTOs, JSON UTF-8, generated OpenAPI client planned. No entity binding. Each row inherits the following contract, including error and concurrency rules. [Schema](DATABASE_SCHEMA.md) supplies enum literals. [Questions](OPEN_QUESTIONS.md) gate unresolved actions.

## Contract shared by all routes

- P public, U authenticated principal, I isolated identity/operator interface (never expose provisioning on public ingress), O selected organization, B selected branch, C explicit authorized branches within one organization defaulting to selected branch. + requires all grants. Follow [scope resolution](MULTI_TENANCY.md), require X-Context-Revision from Session on O/B/C, reauthorize every replay. Organization administration requires organization authority. Clinical decisions also require qualified assignment. Require patient.notes for restricted notes, discount.apply for discounts and invoice.correct for financial cancellation adjustments. Dashboard sections require underlying read grants. Never accept tenant ownership fields.
- {id} is the preceding resource UUID. GET fields are query parameters, other fields JSON body except multipart. — empty. ? optional, others required, PATCH accepts nonempty subset. Reject unknown fields, blank required strings, malformed UUIDs, unsupported enums, invalid dates, duplicate IDs, oversized collections and forbidden fields. Validate referenced IDs in scope. RFC 3339 timestamps with offset, YYYY-MM-DD business dates in branch zone, half-open from/to, reject inverted intervals. Money and precise numeric values are plain decimal strings, no exponent or nonfinite values.
- [] means paged {items,page,size,total} after authorization. Optional page zero-based default 0, size 1–100 default 25, sort createdAt or -createdAt with id tie-break (directory lists also name, worklist dueAt, permissions code only). Default newest first except permissions by code. Only listed filters, exact match except q/name prefix. Mask search and barcode parameters from logs.
- Default success 200, explicit override in row, 204 empty. GET and patient search/quote are read-only consistent snapshots without replay keys. PDF application/pdf private no-store. Require CSRF header on unsafe methods. Login, reset, recovery, context, lock, unlock, reauthentication and logout use locked session/token transitions, no automatic retry, recheck state after disconnect. Other mutations require Idempotency-Key UUID, including uploads and provisioning (operator journal before tenant creation). Serialize by scope, actor, method and canonical path plus key, hash normalized payload and expected versions. Same hash returns original status and safe DTO reconstructed from immutable references or protected stored response, different hash 409. Recheck rights before replay. Never persist reset secrets in replay data.
- Mutable targets including nested commands require expectedVersion integer in body (0 for first draft). Use invoice version for payment/refund, order version for item cancellation and releases including amendments, result version for clinical changes, employee version for grants. For immutable original or rejected parent lock it and check child uniqueness. Creation without parent uses unique constraints. Append by code under locked parent or scoped unique revision. Resolve replay before stale checks. Lock and recheck business state, audit in same transaction. See [billing](BILLING_ENGINE.md) and [release](REPORT_ENGINE.md).
- Every route can return 400 malformed/missing headers, 403 CSRF or grant failure, 422 invalid fields/domain policy, 429 throttle, 500 sanitized failure or 503 dependency outage. Protected calls add 401 expired session, 404 absent or concealed target, 409 context conflict. All writes add 409 duplicate, stale version, ineligible transition or replay mismatch. Use [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) application/problem+json with stable code, correlationId and optional errors array of field/code pairs. No patient data. Retry uncertain writes only with original key.

### Version and permission details

For branches, employees, roles, patients, tests, invoices, specimens and jobs use the named resource version. Organization settings use the configuration version. For price publication, packages and templates supply the latest revision of the scoped series as expectedVersion, zero on first publication. Return version on Order, Result, Invoice, Employee, Organization, Test, Branch, Role, Patient, Specimen and Job. Report and order projections expose orderVersion for release commands. The invoice detail supplies invoice version for refunds. Commands returning only a child DTO require a fresh parent read before the next write. Return the new context revision after selection. For patient search use only documented criteria and paging fields in the JSON body.

Use organization authority for organization-wide settings, employee lifecycle, shared roles, branch creation and organization defaults. Branch grant replacement uses employee.manage in the target branch and the delegation checks in [security](SECURITY_ARCHITECTURE.md). Booking and quote require catalog.read and price.read, booking also requires patient.read. Gate review queues by result.verify, report.authorize or report.release according to the requested stage. A patient.create caller without patient.read receives a duplicate warning without candidate details. Clinical return, reopen and release follow [report rules](REPORT_ENGINE.md).

## Endpoint inventory

Method and path | Scope and permission | Input | Success DTO | Purpose and additional checks
---|---|---|---|---
GET /auth/csrf|P public|—|Token(token)|Create or refresh CSRF token, throttle anonymous sessions
POST /auth/login|P public|login,password,otp?|Session|Authenticate active account, generic 401 on mismatch
POST /auth/logout|U session|—|204|Invalidate current session even after membership loss
POST /auth/lock|U session|—|204|Lock workstation until verified unlock
POST /auth/unlock|U session|password,otp?|Session|Verify credentials, rotate session
POST /auth/reauth|U session|password,otp?|Session|Renew recent authentication
GET /workspace|B workspace.read|—|Workspace|Validate X-Context-Revision and return authorized branch label
POST /auth/reset|P public|code,newPassword|204|Consume valid unused code, generic 422 otherwise
GET /me|U session|—|Session|List own active memberships and granted branches only
POST /context|U session|membershipId,branchId|Session|Select active pair, reject revoked selection
Operator provision command|I organization.provision|verified operator, evidence, request key, host, laboratory, branch, owner|Organization and user references|No HTTP handler. See deployment guide.
GET /organization|O organization.read|—|Organization|Show profile and defaults, redact management fields
PATCH /organization|O organization.manage|Profile|Organization|Change settings, check timezone, currency continuity and number collisions
GET /branches|O branch.read|active?|Branch[]|List granted branches only
POST /branches|O branch.manage|BranchInput,managerId|201 Branch|Create unique code and authorized initial grant
PATCH /branches/{id}|B branch.manage|BranchInput|Branch|Edit selected branch, block unsafe deactivation with open work
GET /employees|O employee.manage|active?|Employee[]|List memberships, omit credentials
GET /employees/{id}/access|O employee.manage + role.manage across active branches|X-Context-Revision|EmployeeAccessResponse|Inspect current organization grants and selected branch role sources in one scoped read. Foreign or absent employee returns 404. No target branch or organization parameter.
POST /employees|O employee.manage|login,displayName,identityProofRef|201 Employee|Enroll verified identity, prevent duplicate membership or account takeover
PATCH /employees/{id}|O employee.manage|active,displayName|Employee|Deactivate membership or edit profile, protect last manager
PUT /employees/{id}/roles|B employee.manage|roleIds|Employee|Replace selected branch grants only, empty revokes, prohibit self-escalation
GET /permissions|O role.manage|—|Permission[]|List delegable codes
GET /roles|O role.manage|—|Role[]|List organization roles
POST /roles|O role.manage|name,permissionCodes|201 Role|Create unique role with delegable permissions
PUT /roles/{id}|O role.manage|name,permissionCodes|Role|Replace role after checking all affected grants
POST /patients/search|O patient.read|name?,mobile?,patientNo?,page?,size?,sort?|PatientSummary[]|Find minimal matches, require one normalized criterion, mark potential duplicates
POST /patients|O patient.create|PatientInput,duplicateReason?|201 Patient|Allocate patient number, 409 possible duplicate until reviewed
GET /patients/{id}|O patient.read|—|Patient|Read demographics, gate notes separately
PATCH /patients/{id}|O patient.update|PatientInput|Patient|Correct demographics with audit, preserve historical snapshots
GET /patients/{id}/visits|B visit.read|from?,to?|Visit[]|List selected branch visits for exact patient
GET /patients/{id}/reports|B report.read|from?,to?|Report[]|Return only released history for exact patient
GET /doctors|O patient.read|name?|Doctor[]|Find active referring doctors
POST /doctors|O doctor.manage|name,contact|201 Doctor|Register validated contact
GET /catalog/departments|O catalog.read|q?,active?,page?,size?,sort?|Department[]|List departments (branch or org catalog.read)
POST /catalog/departments|O(explicit) catalog.manage|code,name|201 Department|Create unique normalized department code, org-scoped replay
PATCH /catalog/departments/{id}|O(explicit) catalog.manage|expectedVersion,name?,active?|Department|Update name or toggle active; block deactivation with active tests
GET /catalog/tests|O catalog.read|q?,departmentId?,active?,page?,size?,sort?|Test[]|Find available codes and inactive stubs (branch or org catalog.read)
POST /catalog/tests|O(explicit) catalog.manage|code,name,departmentId|201 Test|Reserve unique normalized code inactive (active department required)
POST /catalog/tests/{id}/duplicate|O(explicit) catalog.read + catalog.manage|code,name,departmentId,expectedRevision|201 Test|Copy latest saved configuration into a new inactive identity. Supply X-Context-Revision and Idempotency-Key. Zero means no saved configuration. A changed revision or duplicate code returns 409. An unavailable source or target department returns 404.
PATCH /catalog/tests/{id}|O(explicit) catalog.manage|expectedVersion,name?,departmentId?,active?|Test|Edit name or active department; reject active=true (409 CLINICAL_APPROVAL_REQUIRED)
POST /catalog/tests/{id}/versions|O catalog.publish|Definition|201 Definition|Publish validated immutable configuration, require qualified approval
GET /catalog/tests/{id}/versions|O catalog.read|revision?|Definition[]|Read exact historical definitions
GET /catalog/packages|O catalog.read|q?|Package[]|Find selectable packages
POST /catalog/packages|O catalog.manage|code,name,testVersionIds|201 Package|Append revision, require unique active components
GET /catalog/prices|B price.read|effectiveAt?|PriceList[]|Resolve scoped and default lists, flag missing price
POST /catalog/prices|B price.manage|scope,currency,effectiveAt,entries|201 PriceList|Publish revision, require organization authority for default
GET /catalog/price-drafts/branches|O/B price.read|—|BranchOption[]|Minimal active org branches for eligible-branch selectors (V33 draft-only)
GET /catalog/price-drafts/items|O/B price.read|—|PriceableItem[]|Latest clinical drafts (and packages only with package.read)
GET /catalog/price-drafts/categories|O/B price.read|kind?,q?,active?,page?,size?|Category[]|List draft price categories
POST /catalog/price-drafts/categories|O(explicit) price.read+price.manage+MFA|kind,code,name|201 Category|Create category with org replay & audit
PATCH /catalog/price-drafts/categories/{id}|O(explicit) price.read+price.manage+MFA|expectedVersion,name?,active?|Category|Update category metadata
GET /catalog/price-drafts/schedules|O/B price.read|branchId?,orgOnly?,categoryKind?,categoryId?,currency?,active?,q?,page?,size?,sort?|Schedule[]|List org defaults (and matching branch overrides for branch readers)
POST /catalog/price-drafts/schedules|O(explicit) or B price.read+price.manage+MFA|code,name,description?,branchId?,categoryKind,categoryId,currency|201 Schedule|Create draft schedule identity
PATCH /catalog/price-drafts/schedules/{listId}|O(explicit) or B price.read+price.manage+MFA|expectedVersion,name?,description?,active?|Schedule|Update schedule metadata
POST /catalog/price-drafts/schedules/{listId}/preview|O(explicit) or B price.read+price.manage|BulkRevision|BulkPreview|Dry-run diff and overlap check (no write)
POST /catalog/price-drafts/schedules/{listId}/revisions|O(explicit) or B price.read+price.manage+MFA|BulkRevision|201 Saved|Atomic bulk draft revision append with overlap/stale/replay guards
GET /catalog/price-drafts/schedules/{listId}/history|O/B price.read|page?,size?|Revision[]|Immutable draft schedule revisions
GET /catalog/price-drafts/compare|O/B price.read|branchId,orgRevisionId,branchRevisionId?,q?,departmentId?|InheritedEntry[]|Inherited vs overridden comparison (exact decimals)
GET /catalog/package-drafts|O/B package.read|kind?,active?,q?,page?,size?,sort?|Summary[]|List draft packages and profiles
GET /catalog/package-drafts/available-tests|O/B package.read|—|AvailableTest[]|Minimal metadata for inactive tests with clinical drafts
POST /catalog/package-drafts|O(explicit) package.read+package.manage|kind,code,name,description?,reason,definitionRevisions|201 Saved|Create draft package/profile; rejects duplicate test identity
POST /catalog/package-drafts/{groupId}/revisions|O(explicit) package.read+package.manage|expectedRevision,name,reason,definitionRevisions|201 Saved|Append immutable composition revision
PATCH /catalog/package-drafts/{groupId}|O(explicit) package.read+package.manage|expectedVersion,description?,active?|Summary|Update package metadata
GET /catalog/package-drafts/{groupId}/history|O/B package.read|page?,size?|RevisionDetail[]|History; proposedPrices included only when price.read is held
GET /catalog/package-drafts/revisions/{revisionId}/preview|O/B package.read|standalone?|RevisionDetail|Configuration preview and overlap warnings (prices gated on price.read)
GET /catalog/package-drafts/{groupId}/diff|O/B package.read|from,to|ComponentDiff[]|Component diff between revisions
GET /billing/discount-drafts|O/B discount.read or discount.restrict|q?,kind?,active?,page?,size?,sort?|Summary[]|List draft discount definitions
GET /billing/discount-drafts/branches|O/B discount.read or discount.restrict|—|BranchOption[]|Minimal active org branches for discount selectors
POST /billing/discount-drafts|O(explicit) discount.read+discount.manage+MFA|CreateDiscount|201 Saved|Create org definition with maxOverrideValue for BOUNDED_REPLACEMENT
POST /billing/discount-drafts/{definitionId}/revisions|O(explicit) or B discount.read+discount.manage+MFA|ReviseDiscount|201 Saved|Append org revision or bounded branch override
GET /billing/discount-drafts/{definitionId}/history|O/B discount.read or discount.restrict|branchId?,page?,size?|Revision[]|Immutable discount revisions
GET /billing/discount-drafts/{definitionId}/audit|O/B discount.read or discount.restrict|limit?|AuditEntry[]|Scoped discount draft/restriction audit events
POST /billing/discount-drafts/{definitionId}/preview|O/B discount.read or discount.restrict|PreviewEffective|EffectivePreview|Preview resolved org/branch/employee limit (no invoice math)
GET /billing/discount-drafts/restrictions|O/B discount.read or discount.restrict|definitionId?,membershipId?|Restriction[]|List employee discount restrictions and revocation state
POST /billing/discount-drafts/{definitionId}/restrictions|O(explicit) or B discount.restrict+freshTOTP|AddRestriction|201 Saved|Add employee tightening restriction; blocks self-targeting
POST /billing/discount-drafts/restrictions/{restrictionId}/revoke|O(explicit) or B discount.restrict+freshTOTP|RevokeRestriction|200 Saved|Append revocation record; blocks self-relaxation

Commercial draft monetary and decimal response fields (`previousAmount`, `proposedAmount`, `organizationAmount`, `branchAmount`, `ProposedPrice.amount`, `orgMaxValue`, `maxValue`, `maxOverrideValue`, and `ceiling`) serialize as plain decimal JSON strings via `BigDecimal.toPlainString()` to preserve exact scale and avoid scientific notation or IEEE-754 float parsing.
POST /estimates|B estimate.create|EstimateInput|201 Estimate|Save branch draft without patient registration
GET /estimates|B estimate.read|estimateNo?,state?,from?,to?|EstimateSummary[]|Look up scoped history by exact number, effective state or creation date
GET /estimates/{id}|B estimate.read|—|Estimate|Read original terms and permitted conversion reference
PUT /estimates/{id}|B estimate.create+estimate.read|EstimateInput|Estimate|Replace draft only, 409 after issue
POST /estimates/{id}/issue|B estimate.create+estimate.read|quoteDigest|Estimate|Allocate number once, require configured validity and matching current quote
POST /estimates/{id}/cancel|B estimate.cancel+estimate.read|reason|Estimate|Require nonblank reason and unconverted active or expired document
GET /estimates/{id}/file|B estimate.read|disposition|PDF|Private inline or attachment for issued snapshot, 409 unissued, 503 rendering unavailable
POST /bookings/quote|B price.read|Selection or estimateId,estimateVersion|Quote|Resolve versions and discounts, reject missing or ambiguous policy
POST /bookings|B order.create+invoice.create|patientId,doctorId?,priority,Selection or estimateAcceptance,quoteDigest|201 Booking|Commit walk-in visit through invoice and planned samples, 409 if quote changed
GET /orders|B order.read|patientId?,from?,to?,priority?|Order[]|List branch bookings with progress
GET /orders/{id}|B order.read|—|Order|Show items, events and report status without result values
POST /order-items/{id}/cancel|B order.cancel|reason,approvalRef?|Order|Cancel eligible item and reconcile affected charges atomically
GET /invoices|B invoice.read|state?,paymentStatus?,from?,to?|Invoice[]|List invoices with balances
GET /invoices/{id}|B invoice.read|—|Invoice|Read snapshot, adjustments, tenders and refunds
GET /invoices/{id}/file|B invoice.read|—|PDF|Print issued document with lifecycle marking
POST /invoices/{id}/payments|B payment.collect|tenders|201 Settlement|Record positive unique tenders atomically within balance
GET /payments/{id}/receipt|B invoice.read|—|PDF|Print committed receipt only
POST /payments/{id}/refunds|B refund.approve|amount,reason,approvalRef|201 Refund|Check eligible amount and authority under invoice lock
POST /invoices/{id}/adjustments|B invoice.correct|lines,reason,approvalRef|201 Adjustment|Apply authorized signed deltas to original lines, reject invalid totals
POST /invoices/{id}/cancel|B invoice.cancel|reason,approvalRef|Invoice|Reverse eligible lines, block unresolved settlements
GET /collections|C collections.read|date,branchIds?|Collections|Reconcile by method and business date
GET /specimens|B sample.read|state?,barcode?,from?,to?|Specimen[]|Collection queue or exact scan
GET /specimens/{id}|B sample.read|—|Specimen|Track linked items, replacements and events
GET /specimens/{id}/label|B sample.label|—|PDF|Print configured label only for eligible sample
POST /specimens/{id}/collect|B sample.collect|Scan|Specimen|Require pending sample and matching patient
POST /specimens/{id}/receive|B sample.receive|Scan|Specimen|Require collected identity and correct branch
POST /specimens/{id}/reject|B sample.reject|Scan,reason|Specimen|Require eligible state, stop dependent work
POST /specimens/{id}/recollect|B sample.collect|reason|201 Specimen|Create single linked replacement for rejected sample
POST /specimens/{id}/events|B sample.process|Scan,state,reason?|Specimen|Advance processing or approved cancellation/disposal only
GET /worklist|B worklist.read|q?,departmentId?,from?,through?,urgent?,page?|Task[]|List scoped synthetic items, active samples and configured deadlines
GET /worklist/departments|B worklist.read|—|Department[]|List departments represented across the scoped synthetic worklist
GET /order-items/{id}/result-draft|B result.read|—|ResultView|Read current draft, configuration and specimen evidence
GET /order-items/{id}/results|B result.read|page?|ResultRevision[]|Read exact item history and flags
POST /order-items/{id}/result-preview|B result.enter|Draft, submission?|Evaluation|Validate candidate values and compute configured flags and outputs without saving
PUT /order-items/{id}/result-draft|B result.enter|expectedRevision,specimens,values,observations?|ResultView|Append a validated manual revision with an idempotency key
POST /order-items/{id}/submit|B result.enter|expectedRevision,specimens|ResultView|Submit the exact complete saved draft with an idempotency key
POST /order-items/{id}/critical-events|B result.acknowledge|revision,valueId,action,recipient,occurredAt,details|201 CriticalEvent|Record communication or acknowledgment against flagged value
GET /reviews|B result.read|state,departmentId?|Review[]|Queue submitted or verified versions within review authority
POST /order-items/{id}/return|B result.verify|revision,reason|Result|Return submitted version for new draft with reason
POST /order-items/{id}/verify|B result.verify|revision|Result|Verify exact submitted revision with qualification checks
POST /order-items/{id}/authorize|B report.authorize|revision|Result|Bind signer to verified revision after clinical gates
POST /order-items/{id}/reopen|B report.amend|revision,reason,originalReportId?|Result|Start correction revision, preserve prior authorization and released evidence
POST /files|B template.manage|multipart file,purpose=LOGO,scope=BRANCH or ORGANIZATION|201 File|PNG up to 512 KiB. Default requires all-site authority. PDF deferred to Phase 11.
GET /files/{id}|B template.manage|—|image/png|Audited private preview of a scoped logo.
GET /templates|B template.read|scope?|Template[]|List accessible template versions
POST /templates|B template.manage|name,scope,mode,layout,logoId?,backgroundId?|201 Template|Append approved version by name, validate assets and margins, default requires organization authority
POST /orders/{id}/report-releases|B report.release|ReleaseInput|202 Report|Freeze eligible authorized set and queue once
GET /reports|B report.read|orderId?,state?,from?,to?|Report[]|List scoped history and progress
GET /reports/{id}|B report.read|—|Report|Poll release state and amendment links
GET /reports/{id}/file|B report.read|disposition|PDF|Preview inline or download attachment, 409 unless released, 503 unavailable
POST /reports/{id}/amendments|B report.amend+report.release|ReleaseInput,reason|202 Report|Link new authorized snapshot to released original
GET /dashboard|C dashboard.read|date,branchIds?|Metrics|Return only independently permitted metrics
GET /audit-events|C audit.read|from,to,actorId?,action?,entityId?,branchIds?|AuditEvent[]|Restrict organization events to organization authority
GET /admin/jobs|B jobs.read|state?|Job[]|Return safe job summaries
POST /admin/jobs/{id}/retry|B jobs.retry+report.release|reason|202 Job|Revalidate failed release and enqueue same target
GET /admin/backups|O backup.read|—|BackupStatus|Read sanitized last check, no paths or restore credentials

### Estimate contracts

All routes inherit branch, CSRF, replay, error and validation rules. POST /bookings/quote remains read-only. Add optional estimateValidity to BranchInput (positive duration set by authorized branch administrator, no implicit default). Estimate writes use expectedVersion of the estimate for update, issue and cancellation. Creation has no parent. Require catalog.read and price.read for selection and current pricing. Apply discount.apply whenever a discount is requested.

- EstimateInput contains Selection plus optional enquiryName and enquiryMobile. Validate supplied contact format, never require patientId. EstimateSummary(id,version,estimateNo?,state,createdAt,expiresAt?,currency,total). Estimate adds selection, optional contacts, issuedAt?, immutable quoted lines, gross, discount, tax, quoteDigest, orderId? and cancellationReason?. List filters include effective EXPIRED.
- For conversion preview pass estimateId and estimateVersion instead of Selection to POST /bookings/quote with estimate.read and estimate.convert. Quote adds estimateId, estimateVersion, expired, termsChanged and reviewDigest binding original and current terms. Return 422 for unavailable components. Never accept client totals.
- For conversion replace Selection in POST /bookings with estimateAcceptance {estimateId,estimateVersion,reviewDigest,agreed,confirmExpired,confirmChanged}. Retain patientId, priority, optional doctorId and current quoteDigest. Require estimate.read and estimate.convert in addition to normal booking permissions. agreed must be true and applicable flags explicitly true. Reject mixed input or missing confirmations (422), stale preview, already converted or cancelled estimate (409), concealed foreign branch (404). Booking adds estimateId on conversion. [Billing](BILLING_ENGINE.md) defines locks and replay.

Example synthetic draft input

~~~json
{"items":[{"testVersionId":"00000000-0000-4000-8000-000000000005"}]}
~~~

## DTO dictionary

Use camelCase. Named objects below specify exposed fields, not arbitrary JSON. Include id and createdAt for resources, version for mutable resources. Mini projections embedded in other resources omit private fields. Required configuration schemas must be approved before publishing OpenAPI.

- Session(userId, contextRevision, membershipId?, branchId?, scopes[{organizationId,organizationName,membershipId,branchId,branchName,displayName,authorizationVersion,privileged,permissions}],lockSeconds,idleSeconds). Each scope is one allowed pair. Group by membershipId for the picker. Workspace(branchId,branchName). Token(token) is for CSRF only. Organization(name,contact,registration,accreditation,currency,timezone,numbering,logoId?,defaultTemplateId?,mobileRequired) uses Profile of same fields. BranchInput(code,name,contact,timezone,active,templateId?,numbering). Branch adds identity. Contact contains phone, address and optional email. Numbering contains kind, prefix and period rules. Employee(displayName,active,roleIds), Role(name,permissionCodes), Permission(code). User IDs are server verified, no password in employee DTO.
- PatientInput(fullName,birthDate OR age{value,unit,observedOn},sex?,contacts[{kind,value}],doctorId?,restrictedNotes?). Apply organization mobile policy. PatientSummary(patientNo,fullName,ageDisplay,maskedMobile?,possibleDuplicate), Patient adds authorized input fields. Visit(visitNo,patientId,doctorId?,orderIds), Doctor(name,contact).
- Department(code,name), Test(code,departmentId,active,currentVersionId?), Definition(name,departmentId,turnaroundSeconds,parameters[{code,label,kind,unit?,options?,formula?,ranges[{criteria,limits,critical?,display}]}],requirements[{material,instructions}],approvalRef). Output includes revision and child IDs. Package(code,name,revision,testVersionIds). PriceList(scope,currency,effectiveAt,entries[{testVersionId OR packageId,amount,taxPolicy}]). Scope ORGANIZATION or BRANCH. Validate positive duration, approved typed rule sets and complete dependencies. No executable strings.
- Selection(items[{testVersionId OR packageId}],discount?{kind,value,approvalRef}). At least one distinct selection. Quote(currency,lines,gross,discount,tax,total,quoteDigest). Booking(visitId,orderId,invoiceId,specimenIds). Order(orderNo,visitId,priority,items[{id,testVersionId,state,dueAt}],events,reportStatus).
- Invoice(invoiceNo,orderId,state,currency,lines,total,adjustments,payments,refunds,outstanding,paymentStatus). Price lines expose label,gross,discount,tax,total. Adjustment(lines[{lineId,delta}],reason). Settlement(payments[{id,receiptNo,tenderId,method,amount,reference?}],invoiceVersion,outstanding,paymentStatus). Request tenders omit server id and receiptNo. Refund(paymentId,amount,reason,invoiceVersion,outstanding). Collections(date,branchId,currency,billed,collected,refunded,net,outstanding,byMethod) per branch in a branches array.
- Scan(barcode,patientId,occurredAt). Specimen(sampleNo,orderId,patientId,material,itemIds,state,replacesId?,events[{state,actorId,occurredAt,reason?}]). Task(itemId,patientSummary,sampleNo,testName,departmentId,priority,dueAt,overdue). Result(itemId,revision,state,authorizationId?,source,specimenIds,values,observations?,events). Input values [{parameterId,numericValue OR textValue,unit?}], output adds valueId, flags, range display and calculated rows. CriticalEvent(valueId,action,occurredAt,actorId). Review includes Task and Result plus decision history. For authorized versions expose authorizationId, signer, orderVersion and eligibility to qualified release reviewers. Include AUTHORIZED as a review filter for report.release holders with result.read.
- File(mime,bytes,sha256), Template(name,scope,revision,mode,layout,logoId?,backgroundId?). Layout contains margins in mm, approved header/footer and style choices. ReleaseInput(templateVersionId,authorizationIds) nonempty. Report(reportNo,orderId,state,templateVersionId,originalReportId?,releasedAt?). disposition inline or attachment. Never expose keys.
- Metrics(branches[{branchId,date,visits,billed,collected,refunded,net,outstanding,pendingSamples,pendingTests,pendingApprovals,releasedReports,overdueTests}]) omit unauthorized fields. AuditEvent(branchId?,actorId,action,entityType,entityId,changes,correlationId). Job(kind,state,attempts,nextRun,errorCode?). BackupStatus(outcome,checkedAt,completedAt?).

## Synthetic payment exchange

POST /api/v1/invoices/00000000-0000-4000-8000-000000000001/payments with session, context, CSRF and unique replay key.

~~~json
{"expectedVersion":2,"tenders":[{"tenderId":"00000000-0000-4000-8000-000000000002","method":"CASH","amount":"40.00"}]}
~~~

201 for an invoice with 100.00 due

~~~json
{"payments":[{"id":"00000000-0000-4000-8000-000000000003","receiptNo":"DEMO-1","tenderId":"00000000-0000-4000-8000-000000000002","method":"CASH","amount":"40.00"}],"invoiceVersion":3,"outstanding":"60.00","paymentStatus":"PARTIALLY_PAID"}
~~~

409 for a different command using stale state

~~~json
{"type":"urn:labbuddy:stale-version","title":"Reload the invoice","status":409,"code":"STALE_VERSION","correlationId":"00000000-0000-4000-8000-000000000004"}
~~~

Backup execution and restore remain controlled operator procedures per [deployment](DEPLOYMENT_GUIDE.md).

## Phase 2 transport

Use X-CSRF-TOKEN from GET /auth/csrf on all unsafe methods. Fetch again after rotation. Host is matched against provisioned laboratory hosts. Recovery issuance is an offline operator command, never a public HTTP endpoint. No replay keys for authentication, workstation or context transitions. Send X-Context-Revision with selected-scope requests and switching. Lock returns 423 on protected reads. Return 401 for expired or obsolete sessions, 403 for denied grants and 409 for stale tabs. Session selection uses membershipId and branchId only. A session with no selected pair can only select context or manage authentication.

Q21 uses a stable UUID per intent, scoped by organization, branch, actor and operation. Hash canonical inputs including expected version. Return only a reauthorized immutable reference. Reject different payloads, expired retries and stale pending releases. Default response window 24 hours, metadata 30 days, no automatic deletion without retention approval. Retain durable uniqueness in financial and clinical records.

The first request after authorization-version change terminates the selected session. Request a new login to pick any remaining authorized scope. Stale revisions return 409, unassigned pairs return 403 and domain data remains unavailable until a pair is selected. Membership and branch selectors share one server ticket per browser session. Recovery and MFA issuance instructions are in the [operator guide](DEPLOYMENT_GUIDE.md).

## Phase 3 transport

Use the existing session cookie, CSRF, context revision, idempotency and paging contracts. PATCH bodies use expectedVersion. Branch creation requires active=true, an existing administrative manager membership ID, code, name, time zone and contact. The initial manager must already hold all owner grants throughout the organization. The acting owner is also assigned. Branch editing operates on the selected active site. Numbering is a list of distinct uppercase kind and prefix pairs with period CONTINUOUS, YEARLY or MONTHLY. Empty initial settings do not establish any billing or clinical default. Employee creation takes the single-use identityProofRef UUID. Returned roleIds refer to the selected branch. Empty roleIds removes that branch's assignments. Sensitive changes need recent authentication. Employee, role and branch IDs are scoped UUIDs. Invalid or reused verification evidence returns 403. The directory exposes no credential or global account identifier.

File POST accepts multipart purpose LOGO, scope BRANCH or ORGANIZATION and one file. The returned immutable id can be previewed with an authenticated GET and selected as logoId on the organization only for an organization-scoped upload. No public object URL or path. Profile and report template selection remain separate.

## Java transport contracts

Resource controllers bind explicit request records and return response records. Keep entity fields and private storage keys out of public responses. Phase 3.5 separates employee, role and permission routes in generated OpenAPI. Regenerate and review client code that depends on generated operation IDs or schema names. Preserve versioned paths, JSON fields, context headers and replay keys.

## Phase 4 implementation details

Use full replacement demographics on PATCH with expectedVersion and both patient.read and patient.update. Omitted restricted notes remain unchanged for staff without patient.notes. Authorized editors can clear notes with null. Creation without patient.read returns identifiers and version only. Contact kinds are MOBILE, EMAIL and ADDRESS. Age units are YEARS, MONTHS and DAYS. Search by name prefix, normalized mobile or exact patientNo. Return the observation context or DOB and at most four trailing mobile digits.

A 409 POSSIBLE_DUPLICATE rolls back the write. Readers receive a review value bound to the actor, organization, proposed identity and matching records. Review candidates using search, then resubmit with review, duplicateReason and a fresh key. Changed matches require renewed review. Create-only callers must refer the case to a reader with write privileges. Doctors support page and size. Doctor contact accepts optional phone and email. History endpoints remain scheduled for Phases 8 and 11.

## Phase 5A catalog transport details

- `Session.scopes` adds `organizationPermissions` (explicit `organization_role_grants` codes only) alongside branch `permissions`.
- `GET /catalog/departments` and `GET /catalog/tests` accept either branch-scoped or org-scoped `catalog.read`. Query params: `q` (case-insensitive prefix on `code` or `name`), `active`, `page` (default `0`), `size` (`1–100`, default `25`), `sort` (`createdAt`, `-createdAt`, `name`, `-name`). Tests also accept `departmentId`.
- `POST`/`PATCH` on `/catalog/departments` and `/catalog/tests` require **explicit** organization-scoped `catalog.manage` and use organization-scoped idempotency (`organization_idempotency_records`, safe across branch switches).
- Business codes (`departments.code`, `tests.code`) are normalized (`trim().toUpperCase(Locale.ROOT)`), validated against `^[A-Z0-9_-]{1,24}$`, unique per organization, and immutable (unknown property `code` on `PATCH` returns `400`).
- `POST /catalog/tests` always creates inactive tests (`active: false`); unknown `active` field on `POST` returns `400`. `PATCH /catalog/tests/{id}` with `active: true` returns `409 CLINICAL_APPROVAL_REQUIRED`. Department deactivation checks for active tests (`409 DEPARTMENT_HAS_ACTIVE_TESTS`) and assigning/moving a test to an inactive department returns `422`.
- Generic configuration and synthetic validation do not require customer data. Q05, Q15b, Q08 and Q09 govern validated semantics and local approval. Publication, evaluation and live pricing require separate release authorization. Future Definition.approvalRef maps to test_versions.approval_ref alongside approved_by and approved_at.

## Phase 5A.1 target — approved design, pending implementation

Section 4 of the contracts defines access and policy endpoints, payloads, status codes and review transitions. Existing V10 endpoints remain current. After cutover GET /permissions must derive delegable choices from mandates. Use the scoped assignable-role projection for branch administration. Legacy routes cannot bypass new checks. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

## Private clinical drafts

The only draft operations currently exposed are GET and POST /api/v1/catalog/tests/{testId}/drafts. Both require a verified active context, X-Context-Revision and **both** explicit organization grants catalog.read and catalog.manage. Branch grants do not qualify. POST also requires CSRF and Idempotency-Key. The service rechecks grants before replay. All data remains unapproved. No price or clinical decision route is exposed.

GET returns 200 with items, page, size and total. Use zero-based page and size 1–25 (default 10). Newest revision first. The page and total come from the same database snapshot. For this contiguous revision history, total is also the current revision, including on an empty page. Each item has id, testId, revision, reason, definition and createdAt. POST returns 201 with that same immutable record. Submit expectedRevision 0 for the first snapshot, otherwise the latest revision. The reason must be nonblank and at most 500 characters. Include the entire definition on each save. The server enforces a 128 KiB limit on the serialized request and test identifier.

Synthetic example for an existing inactive test and active department

```json
{
  "expectedRevision": 0,
  "reason": "Synthetic configuration exercise",
  "definition": {
    "name": "Synthetic panel",
    "department": "00000000-0000-4000-8000-000000000001",
    "parameters": [{
      "code": "EXAMPLE",
      "label": "Synthetic parameter",
      "kind": "NUMERIC",
      "unit": {"code": "demo", "label": "Synthetic unit"},
      "options": [],
      "ranges": []
    }],
    "specimens": [{"material": "Synthetic material", "instructions": "Draft only"}],
    "turnaroundReviewNote": null
  }
}
```

Use NUMERIC, QUALITATIVE or DESCRIPTIVE. QUALITATIVE needs unique nonblank options. Others use an empty list. Unit is optional. Each proposed range has criteria and display text, optional numeric lower and upper with matching explicit includeLower and includeUpper flags, and an optional criticalReviewNote. No clinical matching, formula evaluation or threshold decisions occur. See [DraftData](../backend/src/main/java/com/labbuddy/catalog/dto/DraftData.java).

Optional extensions to the same private draft request and snapshot follow. Omitting them preserves old drafts.

| Field | Structural validation on save |
| --- | --- |
| definition.shortName, definition.reportLabel | Optional nonblank draft labels, up to 64 and 160 characters respectively. No automatic report layout or publication. |
| specimens[].quantity, specimens[].quantityUnit | Both absent or a positive plain decimal string and a nonblank unit. Preserve decimal precision. No implicit conversion or inferred specimen compatibility. |
| definition.timing | Nonblank, distinct startEvent and endEvent labels and positive minutes as a string of up to nine digits. No clock is started. |
| specimens[].container | Nonblank proposal label. No compatibility inference. |
| parameters[].formula | Restricted [arithmetic grammar](CATALOG_SIMULATION.md), NUMERIC with a unit. References resolve only within this revision to numeric parameters with explicit units. Invalid compilation returns 400 and rolls back the revision, audit and replay reservation. |
| ranges[].purpose | REFERENCE or CRITICAL. Missing purpose remains unspecified. |
| ranges[].applicability | Optional nonblank sex criterion and/or minAge or maxAge as whole nonnegative digit strings of up to nine digits. Supply ageUnit (DAYS, MONTHS or YEARS) exactly when bounds exist. Minimum cannot exceed maximum. |

These fields are review metadata only. There is no price, package, formal review, publication or activation endpoint in this change.

Handle 400 for invalid fields, 403 for missing authority, 404 for concealed or unavailable targets, 409 for stale context, revision or key conflicts, and 413 for oversized payloads. Reload before resubmitting a changed proposal. Never infer approval from creation. No production release or order workflow reads these records.

## Masters contract boundary

[ADR-33](ADR-33.md) adds no live endpoint. Preserve the existing private clinical draft contract, including both explicit organization grants. Keep pricing private. Future domain-specific commands must derive tenant, actor and authority from the authenticated session. Separate draft validation from qualified approval and operational activation. Validate expected revision, effective period, dependency references and replay keys. Never accept a client assertion of qualification, approval or activation. Synthetic previews must never issue an estimate, start a workflow or write to the ledger.

## MVP access status and D-7 Option C endpoints (V36)

V37 keeps the enrollment payload unchanged. Only an offline operator proof can carry an independently verified person UUID into enrollment. Bounded access inspection and changes can return `403 VERIFIED_PERSON_REQUIRED` when a person is unresolved. Legacy access administration returns a denial when bounded history requires operator recovery.

[ADR-34](ADR-34.md) supersedes the proposed mandatory enterprise administration endpoints for MVP sequencing. V29 remains private staging. Under approved D-7 Option C (V36), organizations explicitly opted in via `access_org_config.bounded_assignment = true` expose `/api/v1/access/**` (all mutations require `X-Context-Revision`, CSRF, `Idempotency-Key`, fresh TOTP `<= 300s`, nonblank `reason`, and replay-scope revalidation via `check_access_replay_scope()`):

| Method and path | Scope & permission | Purpose |
| --- | --- | --- |
| `GET /access/permissions` | `role.manage`, `employee.manage`, or `workspace.read` | Returns `{boundedAssignment, permissions}` with catalog metadata and caller's own org/branch assignment actions. |
| `GET /access/assignment-scopes` | `role.manage`, `employee.manage`, or `workspace.read` | Lists explicit bounded assignment scopes (`administratorId` query optional; non-admin inspects self only). |
| `GET /access/roles` | `role.manage` or `employee.manage` | Lists template and custom roles using extended `access_role_view` (legacy `GET /roles` preserves V8 4-field JSON). |
| `GET /access/roles/{roleId}/impact` | `role.manage` (all active branches) | Enumerates every branch & org binding including inactive, suspended, and dormant memberships. |
| `POST /access/roles` | `role.manage` + fresh TOTP + `GRANT` scopes | `201` Creates custom role (`protectedMode` required for protected codes; reserved/unknown rejected). |
| `PUT /access/roles/{roleId}` | `role.manage` + fresh TOTP + exact binding scopes | `200` Updates custom role atomically across all bindings (`expectedVersion` CAS; templates immutable). |
| `POST /access/roles/copy` | `role.manage` + fresh TOTP + `GRANT` scopes | `201` Copies a template or custom role into an independent custom role with zero bindings. |
| `PATCH /access/roles/{roleId}/active` | `role.manage` + fresh TOTP + exact binding scopes | `200` Deactivates or reactivates a custom role with last-admin and MFA guards. |
| `GET /access/employees/{employeeId}/effective` | `employee.manage`, `role.manage`, or self | Returns deterministic effective permissions (`branchId` optional), sources, explanations, grants, and restrictions. |
| `POST /access/employees/{employeeId}/branches` | `employee.manage` + fresh TOTP | `200` Grants or removes branch membership (removal requires `REVOKE` authority over remaining branch codes). |
| `PUT /access/employees/{employeeId}/branch-roles` | `employee.manage` + fresh TOTP + diff scopes | `200` Replaces branch role bindings (`expectedVersion` CAS, `protectedMode`, target MFA check). |
| `PUT /access/employees/{employeeId}/org-roles` | `employee.manage` + fresh TOTP + diff scopes | `200` Replaces organization role bindings (`expectedVersion` CAS, `protectedMode`, target MFA check). |
| `POST /access/employees/{employeeId}/grants` | `employee.manage` + fresh TOTP + `GRANT` scope | `201` Adds individual org or branch `ALLOW` grant. |
| `POST /access/grants/{grantId}/revoke` | `employee.manage` + fresh TOTP + `REVOKE` scope | `200` Revokes individual grant (`expectedVersion` CAS) and evicts target tickets immediately. |
| `POST /access/employees/{employeeId}/restrictions` | `employee.manage` + fresh TOTP + `RESTRICT` scope | `201` Adds explicit org or branch `DENY` restriction (org `DENY` allowed for `BRANCH`-only codes). |
| `POST /access/restrictions/{restrictionId}/remove` | `employee.manage` + fresh TOTP + `RELAX` + `GRANT` | `200` Removes `DENY` restriction only when both `RELAX` and restored `GRANT` scopes are held. |
| `GET /access/history` | `role.manage` or `employee.manage` | Lists scoped access audit events via `access_change_history()` (`limit` 1–100; optional `membershipId`, `roleId`). |

Frontend commercial API Zod schemas (`price-draft-preview/api.ts`, `discount-draft-preview/api.ts`, `package-draft-preview/api.ts`) strictly enforce plain decimal **strings** (`exactDecimalString`) and reject JSON numbers to prevent IEEE-754 precision loss.

## V41–V42 Masters, Profile Presentation, Turnaround Settings & Generic Billing Settings

All V41–V42 endpoints stay under `/api/v1/`, enforce `X-Context-Revision`, CSRF + `Idempotency-Key` on writes, tenant-consistent RLS, optimistic `expectedRevision` (`409` on conflict), and append-only revision history. Operational billing, clinical activation, and Q05/Q15b/Q08/Q09 rules remain disabled. Under **V42 (SR-06)**, `POST .../branch` on both Turnaround and Billing Settings validates under a domain advisory lock that `parentRevision` is the **current** organization revision and that branch overrides are currently permitted (`404 *_PARENT_NOT_FOUND` on missing/cross-tenant parent, `422 *_PARENT_INVALID` on branch-scoped parent, `422 *_BRANCH_INACTIVE`, `422 *_OVERRIDE_NOT_ALLOWED` when disabled, `409 *_PARENT_STALE` when superseded). Existing disable/re-enable read resolution is unchanged: disabling falls back to `ORGANIZATION_DEFAULT` while retaining immutable branch history; re-enabling resurfaces that prior branch revision until replaced against the current org revision or cleared via `POST .../branch/restore` (which stays allowed even when overrides are disabled). Responses use RFC 9457 `application/problem+json`.

| Method and path | Permission & scope | Purpose |
| --- | --- | --- |
| `GET/POST /catalog/references`, `POST /catalog/references/{id}/revisions`, `GET /catalog/references/{id}/history\|impact\|compare` | `catalog.read` + `catalog.manage` (explicit org) | Standalone Reference Range Master drafts, revision history, parameter/test/profile impact preview, and two-revision diff. |
| `GET/POST /catalog/containers`, `POST /catalog/containers/{id}/revisions`, `GET /catalog/containers/{id}/history\|usage\|compare` | `catalog.read` + `catalog.manage` (explicit org) | Standalone Container Master drafts, revision history, specimen/test usage, and two-revision diff. |
| `GET /catalog/parameters/{id}/compare`, `GET /catalog/specimens/{id}/usage\|compare`, `GET /catalog/tests/{testId}/drafts/compare` | `catalog.read` + `catalog.manage` (explicit org) | Two-revision diffs and usage; test draft responses enrich `pinSummary` (parameter, reference, specimen, container pinned/latest revisions). |
| `GET /catalog/package-drafts/available-parameters`, `GET /catalog/package-drafts/{groupId}/profile-diff` | `package.read` / `package.manage` (org for writes) | Clinical `PROFILE` independent reusable parameter selection and `presentation` sections (rejected on `PACKAGE` with `422`); no recursive nesting. |
| `GET /catalog/turnaround-settings`, `POST .../organization`, `POST .../branch`, `POST .../branch/restore`, `GET .../compare` | `turnaround.read` / `turnaround.manage` (org or matching branch) | Org default target, org-enabled branch override, restore inheritance, test-specific targets, diff, and scoped audit projection. |
| `GET /billing/settings`, `POST .../organization`, `POST .../branch`, `POST .../branch/restore`, `GET .../compare`, `POST .../simulate` | `billing.settings.read` / `billing.settings.manage` (**fresh TOTP ≤ 300s** on writes) | Generic payment/currency/tax-category metadata drafts, branch override eligibility, restore inheritance, diff, audit projection, and non-operational simulation echoing plain decimal strings verbatim with open Q08/Q09 gates listed. |

The private synthetic order rehearsal is not an implementation of the planned booking, payment, result or report endpoints.
## Phase 6 isolated Reception API

These routes require explicit isolated configuration, bounded authorization, authentication and the current `X-Context-Revision`. Write requests require CSRF. Each estimate mutation also requires an `Idempotency-Key`.

Reception patient confirmation uses `GET /api/v1/patients/{id}?receptionSelection=true`. This projection requires `patient.read` and omits contact details, referral and restricted notes.

| Method and route | Authorization and behavior |
| --- | --- |
| `GET /api/v1/reception/catalog` | Branch `catalog.read` plus `estimate.create` or `order.create`. Search allowlisted synthetic tests by `q` and optional `department`. Package and profile projections also require existing package read access. Synthetic exact-decimal proposals require price read access. Results use zero-based `page`. |
| `GET /api/v1/reception/estimates` | Requires `estimate.read`. Filters by `id`, `state`, `createdFrom`, inclusive `createdThrough`, `mine`, `employee` and zero-based `page` with up to 25 rows. Dates use the selected branch's zone with organization and UTC fallbacks. Employee matches the original creator. Filtering on another account also requires employee management. |
| `GET /api/v1/reception/estimates/{id}/revisions` | `estimate.read`; lists revisions in descending order. |
| `POST /api/v1/reception/estimates` | `estimate.create` plus branch `catalog.read`; expected revision zero and ordered synthetic configuration UUIDs. |
| `POST /api/v1/reception/estimates/{id}/revisions` | `estimate.create`, `estimate.read` and branch `catalog.read`; appends against the expected draft revision. |
| `POST /api/v1/reception/estimates/{id}/cancel` | `estimate.cancel` and `estimate.read`; expected revision and nonblank reason. |
| `GET /api/v1/reception/estimates/{id}/changes` | Requires `estimate.read` and `catalog.read`. Accepts `expectedRevision` and returns configuration and visible price differences for the saved selections. |
| `POST /api/v1/reception/estimates/{id}/adopt` | Requires `estimate.create`, `estimate.read` and `catalog.read`. Accepts `expectedRevision`, `originalSelection`, `currentSelection` and the displayed `proposedPriceRevision` or null. Returns 201 for an immutable revision. Version or proposal changes return 409. |
| `POST /api/v1/reception/booking-preview` | `order.create`, `patient.read` and branch `catalog.read`; checks patient, optional doctor, urgency and ordered fixture selections. Returned UUIDs describe a transaction that rolled back. |

## Phase 7 V53 senior correction review

For a synthetic refund POST, an identical authorized retry returns the original immutable event. Reusing the key with a changed invoice, payment, amount or approval within the same tenant, branch and actor scope returns HTTP 409. The quote response includes the applied restriction IDs so that a restriction change can invalidate a reviewed quote even if the amount is unchanged. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)

## Phase 8 synthetic engineering

The actual routes use `/api/v1/reception/synthetic`. They require the synthetic server settings, an explicitly provisioned branch and active branch permissions.

The Billing workstation uses `GET /api/v1/reception/estimates?id={id}` to read the current draft revision during review. Estimate issuance still validates the expected revision and quote digest. Only eligible priced tests and packages may be issued. A saved clinical profile remains in the draft history when the employee replaces it with priced selections.

| Method and route suffix | Contract |
| --- | --- |
| GET `/bookings/availability` | Report whether the scoped employee can review a synthetic booking. |
| GET `/orders/{id}/cancel?item={id}` | Review current cancellation eligibility and return the exact invoice version, correction amount, optional financial line and projected outstanding balance. Omit the item for full cancellation. |
| POST `/orders/{id}/cancel/approval` | Issue five-minute V53 evidence for the reviewed amount, current invoice version, selected order or item and named submitter. Requires fresh MFA, order and invoice read access and `invoice.cancel.approve`. Distinct verified people are required. |
| GET `/orders/{id}/cancel/approval?item={id}` | Find current evidence addressed to the signed-in executor for the reviewed scope. Requires fresh MFA and current execution authority. |
| POST `/estimates/{id}/successors` | Create a linked draft with the source revision and explicitly reviewed selection IDs. Requires estimate create and read access and applicable catalog and pricing grants. Issue and book the replacement through the existing routes. |
| POST `/bookings/quote`, `/bookings` | Review exact selection, patient, optional doctor, urgency and optional issued estimate revision. Confirm the digest with idempotency and estimate agreement. Return visit, order and invoice IDs. |
| GET `/orders`, `/orders/{id}`, `/patients/{id}/visits` | Scoped history. Invoice references require invoice read. Lists use zero-based paging. |
| POST `/orders/{id}/cancel` | Full or standalone-item cancellation against an unpaid original invoice. New requests require the expected invoice version, reason, protected execution authority and independent evidence bound to the exact order, item and executor. V70 rejects unbound evidence. Authorized exact historical replays may return the stored outcome within the existing replay window. |
| GET `/specimens`, `/specimens/{id}`, `/specimens/scan`, `/specimens/{id}/events` | Scoped queue filters for state, sample number, order, patient, urgency and planning timestamps. `from` is inclusive and `before` is exclusive. Exact barcode lookup and immutable event history use distinct routes. |
| POST `/specimens/{id}/events/{state}`, `/specimens/{id}/recollect` | Confirm patient, order, sample number and expected version. Rejection references a configured reason. Recollection seals one successor. |
| GET `/specimens/rejection-reasons`, `/specimens/{id}/label-history` | Configured synthetic reasons and paged label delivery history under their respective permissions. |
| POST `/specimens/{id}/label` | Deliver private versioned PDF. Reprint uses the archived bytes and requires fresh MFA and reason. |
| GET `/orders/{id}/items/{item}/readiness` | Synthetic specimen blockers and pinned configuration identity. |

## Isolated synthetic Phase 9 routes

| Route | Behavior |
| --- | --- |
| GET `/api/v1/worklist` | Scoped queue. Accepts `q`, `departmentId`, UTC `from` and `through`, `urgent` and zero-based `page`. Returns at most 25 rows with a separate result lifecycle and pinned `requirements` array. Each requirement includes material, sample number, custody state, and entry and submission eligibility. `REPLACEMENT_PENDING` distinguishes a replacement awaiting collection. |
| GET `/api/v1/order-items/{id}/result-draft` | Current item context, applicable specimen evidence, field metadata and saved revision. |
| GET `/api/v1/order-items/{id}/results` | Descending immutable revision history with zero-based pagination. |
| POST `/api/v1/order-items/{id}/result-preview` | Validate supplied values and evaluate restricted calculations. Optional `submission=true` checks required values and applicable references. |
| PUT `/api/v1/order-items/{id}/result-draft` | Save eligible manual values and observations using the expected revision, reviewed specimen identifiers and idempotency key. |
| POST `/api/v1/order-items/{id}/submit` | Submit the exact saved draft after checking current eligibility, revision and values. Requires the expected revision, reviewed specimen identifiers and idempotency key. |

Enable the synthetic results and booking settings on the isolated stack. Each request uses the active branch context revision. Worklist, result read and result mutation require their corresponding D-7 codes and permitted patient, order and specimen context.

The preview response includes field and configuration errors alongside any safely interpretable values. An applicable critical warning remains explicit when reference configuration is unresolved. Save and submit return `422` for invalid values or required configuration, with the rejected operation leaving its revision and replay reservation unchanged.
## Isolated synthetic clinical review

Phase 10 routes require all three synthetic booking, result-entry and clinical-review switches, selected tenant and branch, and an eligible synthetic site. Review data needs branch `result.read`, `patient.read`, `order.read` and `sample.read`. Requests use the active context revision. Commands require CSRF protection, fresh TOTP and current action-specific permissions and qualifications.

| Method and path under `/api/v1` | Contract |
| --- | --- |
| GET `/clinical-review/availability`, `/clinical-review/departments` | Scoped availability and filter choices. |
| GET `/clinical-review/queue` | Search `q`, `stage`, `departmentId`, `from`, `through`, `urgent` and zero-based `page`. Pages contain at most 25 rows. Dates use UTC. Stages are pending verification, pending authorization, returned and authorized. |
| GET `/order-items/{id}/clinical-review` | Exact current revision, linked custody context, configured policy, action blockers, decisions and synthetic eligibility. |
| GET `/order-items/{id}/clinical-decisions` | Scoped decision history, paged by 25. |
| POST `/order-items/{id}/clinical-decisions` | Idempotency key and body with `action`, `resultId`, `workflowId`, optional `reason` and optional `parameterCode`. Accepted actions include verify, authorize, combined, return, amend, communicate and acknowledge. Return, amendment and communication require reasons. Communication and acknowledgment require a critical parameter. Returns the decision and exact revision identifiers. |
| GET `/order-items/{id}/synthetic-report-eligibility?resultId={id}` | Exact revision identifier, `synthetic`, `eligible` and blocker codes. No artifact is created. |
| GET, PUT `/clinical-review/settings` | Current effective workflow and scoped version history. A write requires scope, expected version, explicit model, return, eligibility and acknowledgment choices, optional synthetic recipient, and a reason. Organization defaults require site-wide administrative authority. |

Clients should reload decision or policy conflicts, preserve the examined revision for retries, and request fresh TOTP on `FRESH_MFA_REQUIRED`. Switching branches revokes the previous context. A returned or amendment-requested submission is edited through the existing result-draft API, which links its corrective draft to the exact decision. [Phase 10 engineering](PHASE_10_ENGINEERING.md)

### Phase 12 isolated dashboard and administration

GET /dashboard defaults to the selected branch and its local date. branchIds may name the selected branch once. Use the existing context switch for another branch. A foreign or mixed selection fails in full. Money is an array of decimal strings grouped by currency within each branch. Unauthorized measures are omitted. GET /audit-events accepts a half-open UTC interval up to 93 days, optional actorId, entityId and exact action. Audit and jobs use zero-based page and 25 rows. Jobs support PENDING, RELEASED or FAILED. GET /admin/backups returns UNKNOWN without evidence. POST /admin/jobs/{id}/retry requires jobs.read, jobs.retry and all current report rights including fresh MFA, with a reason up to 250 characters and an idempotency key. A 202 response contains the successor id. See [verification](PHASE_12_ENGINEERING.md).

### FE-C synthetic laboratory integration

Under `/api/v1/reception/synthetic/specimens`, use existing session, branch and context revision headers. All operations remain synthetic-only.

- `GET /bookings?state=PENDING_COLLECTION&page=0` returns up to 25 whole bookings. Optional filters are `order`, `patient` (internal UUIDs from authorized selections), `q` (patient name prefix or patient number), `urgent`, `state`. State selects bookings with at least one matching current specimen. The returned specimen list includes every current specimen for each booking. Use `?order=...` after booking or scanning. Requires sample.read, patient.read and order.read.
- Each booking has `order, patient, patientNumber, patientName, bookedAt, urgent, collected, total, specimens`. Each specimen has `id, sampleNumber, state, version, material, container, tests` (service names), `labelIssued, collectedAt, receivedAt, processedAt`. Label status is null without sample.label. Counts exclude cancelled and superseded samples. Rejected samples awaiting replacement remain outstanding. Show patient number and booking time for identification. Never derive a barcode or business number from the internal keys.
- `POST /labels` with JSON `{"order":"...","specimens":["...","..."]}` issues one private PDF in request order for 1–25 distinct eligible specimens on one booking. Requires sample.read, sample.label, CSRF and Idempotency-Key. Retry with the same body and key. All pages succeed together. Reprints require the existing individual endpoint, reason and fresh MFA. A PDF response does not confirm physical printing. Preview the returned bytes locally.
- Result detail and clinical review's nested result add `entryBlocker` and `submissionBlocker` (null or a reason code), plus `collectedAt, receivedAt, processedAt` per specimen. Use the submitted revision's recordedAt for submission. Missing timestamps stay absent. Neither readiness hint grants authority.
- Material and container name come from the pinned revisions and may be null. Use the existing scan endpoint with the actual scanned label. Use the returned order to load the group and match the exact specimen. Keep independent identity confirmation, version checks and explicit custody transitions.
- `GET /api/v1/worklist?bucket=READY|DRAFTS|SUBMITTED|WAITING` accepts one optional bucket. Omit for all. V93 applies this before zero-based 25-item paging. Cancellation takes precedence (WAITING), then submitted revisions, then drafts. Remaining items are READY for specimen-based entry or WAITING. Show the actual status on each row. SUBMITTED includes items with subsequent clinical decisions. READY does not guarantee a valid parameter configuration. Read the detail before enabling actions.
- Result hints include `ORDER_CANCELLED`, `RESULT_CONFIGURATION_REQUIRED`, `RESULT_ALREADY_SUBMITTED`, `RESULT_SPECIMEN_UNAVAILABLE` and `RESULT_DRAFT_REQUIRED`. Explain the next action in staff language. The server validates the actual command independently.
- Integration check: run `node infrastructure/docker/phase-lab-workflow-check.mjs` against an isolated synthetic D7 owner fixture at 127.0.0.1:22959 with LAB_FIXTURE=disposable-lab-workflow and both SYNTHETIC_D7_OWNER and SYNTHETIC_D7_LIMITED supplied privately. Seed both branches, all buckets and at least two pending multi-specimen bookings with unissued labels on the first page. The check issues synthetic labels.
