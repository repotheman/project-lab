# Phase 5 decisions and evidence gates

**Approved for candidate checks only. No live permission is enabled.** The current registry contains 15 baseline codes. Preserve V10 scopes during migration. A tier describes the candidate assignment risk. The operation may require stronger controls. Approval of this table alone cannot activate any code.

## ADR-32 assignment review

“Owner” means eligibility to request an ordinary, bounded branch grant for the verified sole administrator. It never means automatic exercise, self-approval or delegation. Require fresh MFA, a verified independent reviewer for that code and branch, and a new decision for each change. “No” excludes the ordinary self-request path. R3 and R4 require protected governance. No permission implies a mandate.

| Code | Candidate tier | Owner | Reason and boundary |
| --- | --- | --- | --- |
| workspace.read | R1 | Yes | Selected branch workspace only. |
| organization.read | R1 | No | Reads shared settings, outside the initial reception scope. |
| organization.manage | R4 | No | Shared organization controls. |
| branch.read | R2 | No | Existing projection can show multiple branches. |
| branch.manage | R4 | No | Closure or reopening can change effective access. |
| employee.manage | R4 | No | Identity lifecycle and assignments. |
| role.manage | R4 | No | Shared role changes affect other people. |
| template.manage | R3 | No | Shared presentation assets can affect clinical reports. |
| patient.read | R2 | Yes | Returning patient lookup. Retain privacy filters and separate restricted notes. |
| patient.create | R2 | Yes | Reception intake. Duplicate review still applies. |
| patient.update | R3 | No | Demographic corrections can affect clinical evaluation. |
| patient.notes | R3 | No | Restricted information. |
| doctor.manage | R2 | No | Shared referring doctor directory maintenance. |
| catalog.read | R1 | Yes | Selected branch read only. No implicit organization grant. |
| catalog.manage | R3 | No | Shared organization edits. Separate publication authority remains mandatory. |

All other entries in [the inventory matrix](PERMISSION_MATRIX.csv) retain their existing unavailable, reserved or operator-only status. Never infer authority for a new operation from a similar title. Review every new operation separately. No downgrade of any current authentication requirement is proposed.

## Verifier staging scope

On 21 December 2026, the product owner approved membership-based staging using existing sessions and TOTP, independently verified account-to-person enrollment through offline bootstrap and recovery, and a separate scoped reviewer appointment. This approval covers the private verifier implementation. Production permission cutover remains a separate approval. See the [trusted verifier boundary](AUTHORIZATION_CONTRACTS.md#trusted-verifier-boundary).

## Engineering, validation and onboarding

Customer values are not development prerequisites. Generic configuration, validation harnesses and isolated simulations may use labeled synthetic fixtures. The platform team must define supported behavior and obtain qualified validation for engine correctness. Customer staff separately configure and approve actual revisions. A successful simulation does not authorize a live action.

| Question and current state | Build and test generically | Independent engine validation | Customer onboarding and revision approval |
| --- | --- | --- | --- |
| Q05 open | Typed parameters, interval validation, reference selection cases, safe formula parser and dependency graph | Qualified reviewers verify age event, sex applicability, boundaries, units, critical handling, formula precision and failure cases | Laboratory supplies tests, units, criteria, ranges, thresholds and formulas and approves the exact versions |
| Q15b open | Material and workflow definitions, allowed transition checks, event and calendar simulations | Laboratory specialists validate sharing, custody, rejection, recollection, disposal and clock behavior | Site selects validated routes, containers, compatibility, deadlines and calendars |
| Q08 open | Decimal input, tax mode and precision configuration, synthetic calculation and reconciliation cases | Accountant and tax reviewers validate supported inclusive, exclusive, exempt, mixed and rounding methods | Customer sets currency, classifications, actual rates, exemptions and supported rounding policy |
| Q09 proposed | Dated rates and category matching, branch conflicts, package composition, simulated discounts, payments and reversals | Finance reviewers verify precedence, overlap, allocation, eligibility, duplicate capture and cancellation behavior | Customer approves categories, rate lists, packages, methods, limits, credit terms and reviewer assignments |

For each engine record version, supported options, expected and actual results, independent reviewer, validation scope and unresolved exceptions. For each lab record organization, eligible branch, effective interval, revision, dependencies, approver and evidence reference. Require both records, current authorization and release readiness before production use. Changes outside the validated envelope require renewed review.

The [Masters architecture](ADR-33.md) is approved for development. **Decisions A and B (25 December 2026)** approve `billing.settings.read` (`ORDINARY`), `billing.settings.manage` (`PROTECTED`, MFA), `turnaround.read` (`ORDINARY`), and `turnaround.manage` (`ORDINARY`) as default-deny permissions under D-7 Option C / ADR-34 with zero automatic grants or assignment-scope expansion. **Formal Phase 5 engineering closure (25 December 2026):** senior architectural review accepted **V38–V42** (including V38 continuity, V41 Masters/Settings, SR-06 `V42`, SR-07 visible Manage Access acceptance, SR-08 clean native PG 18.6 / Chromium / Edge verification, and the integrated 22-step workflow) for continued synthetic development; **Phase 6 is `READY FOR DEVELOPMENT` (not implemented)**. `AuthorityUpgradeTest` under Docker Testcontainers remains unexecuted (`/var/run/docker.sock` `permission denied`). Clinical drafts need both explicit organization grants. **`Q05`, `Q15b`, `Q08`, `Q09`**, new clinical review paths, publication, test activation, operational pricing, global authorization cutover, and production activation remain separately gated. No customer-specific defaults or credentials are provided here.
