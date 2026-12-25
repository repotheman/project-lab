# ADR-33 — Configurable laboratory Masters and release gates

**Approved by the product owner for Phase 5 development.** The owner has directed that customer values must not block generic development. This decision specifies the workspace, versioning and validation approach. It does not approve new privileges, workflows, production configuration, clinical interpretation or financial semantics. [ADR-32](ADR-32.md) continues to govern access. The [roadmap](DEVELOPMENT_ROADMAP.md) distinguishes implementation from activation.

## Responsibility boundary

The approved self-service criterion applies to every Master. Lab staff maintain their own values after onboarding through permission-controlled screens. Developer tools are reserved for setup, recovery and isolated verification. A private simulation or database table alone does not satisfy a routine user task. Record development, qualified validation, customer approval and activation independently.

LabBuddy supplies configurable software for independent organizations on Cloud and Local. Each laboratory maintains its own masters through authorized staff. A new tenant starts without executable clinical rules or billable prices. Missing configuration disables only the dependent action with an actionable explanation. It never selects another lab's configuration, a sample or an implicit zero.

Split each requirement into the following parts. Track each separately in design, acceptance tests and release reviews.

| Class | Decision owner | Delivery evidence |
| --- | --- | --- |
| Generic capability | Engineering | Editor, typed storage, validation, resolver, migration and tests with synthetic fixtures |
| Configurable policy | Product and domain owners define supported choices. Lab administrators select allowed modes. | Defined semantics, bounds, scope and conflict behavior for each supported option |
| Mandatory invariant | Engineering and security | Server and database enforce isolation, integrity, exact revisions, audit and fail-closed behavior under concurrency. No policy can disable them. |
| Laboratory value | Authorized customer staff | Tenant-specific versioned data, provenance, effective period and permitted branch variation supplied during onboarding or later maintenance |
| Validation requirement | Qualified clinical or financial reviewers | Independent evidence for the engine and separate approval for the customer's exact configuration and intended scope |

For example, a range editor and interval checker can ship to a synthetic test environment without a laboratory's reference limits. Which event defines age and what a boundary means require a supported, validated contract. A laboratory chooses an allowed policy and supplies its ranges. A qualified reviewer validates that revision before it can influence a result.

## Masters workspace

Use one desktop-first Masters entry with domain-owned pages. Reuse existing catalog, doctor, settings and access components. Do not create parallel sources of truth. These approved capabilities require explicit permission mapping before exposure.

| Page | Managed data and scope | Authorization boundary |
| --- | --- | --- |
| Department Master | Organization codes, names, lifecycle and dependent tests | Catalog read and edit under existing rules. Check references before retirement. |
| Test Master | Single or multi-parameter definitions, departments, section order, presentation and version history | Existing draft grants for private edits. Separate qualified approval, publication and activation. |
| Parameter Master | Optional reusable parameter definitions, units, result kinds, dependencies, range bands and thresholds | Pin a parameter revision in a test. Local parameters need no shared record. Shared edits require impact review. |
| Specimen Master | Materials, containers, instructions, requirements, sharing and routing proposals | Separate configuration from collection, rejection and validation of compatibility. |
| Package and Profile Master | Test groupings, component revisions and overlap choices | Distinguish clinical presentation from commercial bundling. No implied price or duplicate charge. |
| Rate Master | Organization schedules, authorized branch overrides, customer and corporate categories, dated test and package entries | Distinct read, edit and publication controls. No catalog fallback. |
| Billing Settings | Tax classifications, supported tax basis, scale, rounding, discount bounds and payment methods | Protected changes with finance review. No payment or refund authority implied. |
| Turnaround Time | Events, calendars, targets and eligible site variations | Validated clock semantics. Never trigger automatic authorization or release. |
| Doctor Master | Referring doctor identity, contacts and availability | Preserve doctor.manage boundaries. No implicit patient or report access. |
| Report Template Master | Approved layouts, ordering, presentation, assets and branch variants | Template editing cannot sign, alter released reports or change result meaning. |
| Roles and Permissions | Templates, custom roles, employee rules, mandates, effective access and history | Use ADR-32 administration. No title grants or self-escalation. |

Every page shows the active lab, scope, state, revision and effective dates where applicable. Provide search, keyboard editing, validation feedback, dependency impact, version comparison and audit history within the viewer's authority. Enforce distinct read, edit, review, publish, activate and retire actions as appropriate. Do not infer one action from another. Reuse existing codes where exact. New operation mappings require review before exposure. Retain the existing draft API and pricing isolation.

## Ownership, lifecycle and historical integrity

1. Resolve tenant and branch from verified membership. Use tenant-consistent keys, forced RLS, one scoped transaction, monotonic versions and constrained write paths. Never infer organization authority from branch coverage.
2. Separate stable identities from immutable revisions. Draft saves create a new revision with expected version, actor, reason, scope, timestamp and replay key. Directory-only masters may retain optimistic edits and audited retirement where no historical decision depends on a revision.
3. The versioned lifecycle runs from draft to independent review, approved revision, scheduled or immediate activation, then retirement. A returned draft is revised with new evidence. Withdrawal cannot erase history. Validate review authority, independence, qualifications, policy revision, dependency versions and evidence again before activation. Formal review and activation are still disabled.
4. Lock affected subjects in stable order. Reject overlapping effective revisions for the same exact scope and selection key. Use inclusive starts and exclusive ends. Resolve one approved organization default and eligible override bound to its exact parent. Validate all affected branches and employee constraints before change. Missing, stale, ambiguous or incompatible required configuration blocks the affected operation.
5. In the same commit, record audit, replay result and relevant invalidations. Preserve prior revisions. Roll back by publishing a separately reviewed successor. Recheck live access on every new operation, including replay and download.
6. Pin order items to the exact test, parameter, specimen, package and turnaround revisions used. Results retain selected bands, formula and input revisions, units and interpretation context. Invoices retain category, rate, price, discount, tax, rounding and allocation snapshots. Reports retain the authorized result revisions, presentation and template versions, signer evidence and immutable artifact. Corrections and amendments link to originals. Never recompute history using today's masters.

## Clinical configuration engine

Test Master supports lab codes and names, department, numeric, textual (DESCRIPTIVE), qualitative and calculated parameters, units, display order, range criteria by age and sex, explicit boundary inclusion, critical thresholds, specimen links and timing policy. Keep criteria structured for evaluation. Existing draft free text is descriptive only. Never auto-convert it to executable criteria. Validate references and types, ambiguous ranges, gaps requiring review and unit compatibility. Missing required facts produce a blocked or review-required outcome. No guessed age, sex, range or threshold.

**Approved restricted formula design.** Parse a bounded expression grammar into a typed expression tree. Bind identifiers to stable parameter revisions in the same approved definition. Allow only explicitly supported arithmetic and typed functions with documented unit and precision semantics. Reject unknown syntax, duplicate or missing parameters, nonnumeric operands, incompatible units, cycles and excessive complexity. Validate the dependency graph before saving an executable revision and evaluate in dependency order with bounded decimal arithmetic. Reject division by zero, unsupported precision, overflow and unavailable inputs without manufacturing a value. No scripts, reflection, arbitrary calls, queries, I/O or dynamic code execution. Pin expression version, input revisions and evaluation evidence. Synthetic parser and graph tests do not certify clinical correctness.

## Rate and billing configuration engine

Represent organization price lists and allowed branch variations by currency, category, effective period, exact test or package revision and parent version. Customer and corporate category assignment must be explicit and authorized. Validate duplicates, stale overrides, gaps, overlapping schedules and conflicting categories. Do not silently select a cheapest entry, customer category, fallback or branch precedence. A validated selection policy must yield exactly one applicable rate or block pricing.

Support typed tax classification, inclusive and exclusive modes, supported currency precision, rounding mode and stage, discounts, approval limits, payment methods, and package overlap and allocation options. Use BigDecimal and NUMERIC with explicit decimal input, preserve intermediate precision and record posted amounts and policy revisions. Validate sum conservation, nonnegative eligible amounts, independent refund caps and retry uniqueness. No executable customer code. Revalidate estimates at booking. No draft may feed estimates, orders, invoices or collections. [Billing proposals](BILLING_ENGINE.md) remain examples for validation.

## Delivery and evidence

- **Proceed under existing approvals.** Extend isolated metadata, validation, version history, dependency checks, synthetic fixtures, negative tests and private projections. Keep V1–V25 unchanged. Use the existing permission boundaries. No new production rights.
- **Approved development sequence.** Deliver Masters navigation in authorized slices, reusable revision contracts, structured parameter and specimen drafts, profile composition, a restricted expression prototype and isolated rate/category and settings simulations. Plan additive migrations with upgrade, rollback and isolation tests. Significant new clinical, financial or security choices still need approval.
- **Before claiming engine correctness.** Validate each supported semantic option with qualified reviewers and independently specified expected cases, including negative, boundary, concurrency and historical replay scenarios. Unsupported options stay unavailable. Record engine version, scope, reviewer and evidence.
- **Per customer before activation.** Authorized lab staff supply actual values, validate local workflows and obtain required approval for each configuration revision. Verify tenant isolation, permissions, qualification, audit, historical pinning and recovery. Require separate release authorization. Revalidate affected revisions after changes. Never ship synthetic fixtures as defaults.

See the [evidence register](PHASE_5_APPROVALS.md), [outstanding requirements](OPEN_QUESTIONS.md) and [acceptance strategy](TESTING_STRATEGY.md). Approval covers architecture and generic implementation only. It does not close Q05, Q15b, Q08 or Q09, switch live authorization or grant access to operational pricing.

## Approved Decisions A & B — Settings permission mappings (25 December 2026)

- **Decision A (Billing Settings):** `billing.settings.read` (`ORDINARY`, org or permitted branch) and `billing.settings.manage` (`PROTECTED`, MFA-required, org or permitted branch). Configuration metadata drafts and non-operational simulations only; Q08/Q09 remain open and zero operational financial authority is granted.
- **Decision B (Turnaround Settings):** `turnaround.read` (`ORDINARY`, org or permitted branch) and `turnaround.manage` (`ORDINARY`, org or permitted branch). Org controls whether branches may override defaults. Preserves existing test-specific turnaround metadata. No working-day calendars, holiday rules, urgency policies, or operational SLA calculations.

V41 (`V41__phase5_settings_and_masters.sql`) implements the generic draft Reference Range Master, Container Master, Clinical Profile independent parameter/presentation support, Turnaround Settings, and Generic Billing Settings (plus non-operational decimal-echo simulation) under these approved boundaries. Clinical/financial validation (Q05/Q15b/Q08/Q09), lab configuration approval, and operational activation remain separately gated.

## Phase 5 implementation boundary

The first implementation is a set of private catalog domain checks. See the [engineering contract](CATALOG_SIMULATION.md). These checks preserve the private draft schema and expose no API. The Masters shell has a [separate presentation assignment](MASTERS_UI_HANDOFF.md). Neither the approved design nor a successful simulation confers permission to publish or interpret a result.
