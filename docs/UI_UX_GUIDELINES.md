# Laboratory workstation design

## Everyday task design

Use the [PRD task targets](PRD.md) and [verification plan](TESTING_STRATEGY.md). Give the most common permitted action a clear label and predictable position. Keep less frequent options available on demand. Avoid extra screens to view or re-enter information already available.

- Reception: start with search or a registration-free enquiry. Support name, mobile and patient ID, then test name, code and configured aliases. Register inline or return to the same selection after authorized doctor creation. Keep selections, overlap warnings, total and next action visible. Continue from confirmed booking to payment and labels without reselecting the patient. Keep payment separate from booking.
- Keyboard and scanner: use logical Tab order, visible focus and predictable Enter selection. A scan or repeated Enter must never silently commit a charge, collect the wrong specimen or release a report. Keep pointer alternatives. Restore focus after an inline action or error.
- Worklists: show patient identifiers, specimen and test together. Preserve filters when returning to the queue. Move between result fields by keyboard. Show pinned units, applicable validated ranges and calculated values alongside inputs. Flag exceptions with text as well as color. Keep saving, submitting, reviewing and authorizing distinct.
- Reports: make the release state and revision explicit. Let authorized staff retrieve, print or download the correct released document without regenerating it.
- Recovery: use plain language to say what failed and what to do next. Preserve safe inputs on validation errors. Clear sensitive state on context loss. Avoid success dialogs for routine saves. Keep required confirmations, identity checks and explicit review of changed terms.

Keep core work backend-first. Improve routine usability now. The [scoped frontend pilot](FRONTEND_DESIGN_PILOT.md) runs separately from comprehensive redesign.

Reception reuses patient search and registration. Staff confirm the patient before booking preview, review ordered synthetic tests and reopen drafts by visible identifier. See the [Reception staff guide](RECEPTION_STAFF_GUIDE.md).

Desktop-first proposal for Chrome and Edge. Optimize repetitive reception tasks and deliberate clinical review. [API](API_SPECIFICATION.md) defines permissions and validation. [Billing](BILLING_ENGINE.md) and [reporting](REPORT_ENGINE.md) own calculations and eligibility. No real patient fixtures.

## Shell and interaction rules

- Persistent organization and branch selector, staff identity and session menu above a compact left navigation. Group reception/patients/orders, billing/collections, samples, worklist/reviews, reports, catalog, settings and administration. Open role-relevant queues directly. Keep branch and task visible during scans. Confirm context change with dirty forms, clear scoped caches and suppress stale responses.
- Bundle local sans font with validated script coverage. Proposed 16px body, 14px dense grid, 20px section title and 24px page title, 1.5 line height, tabular numerals. Use 4/8/12/16/24px spacing, persistent labels above fields, related controls grouped and primary commit at bottom right.
- White surfaces (`#FFFFFF` / `#FAFAFA`), `#111111` primary text, `#000000` primary action with `#FFFFFF` text, `#6BFF91` selective brand accent, `#14472A` success, `#6E5000` caution, `#B8220D` critical text (`#FE432A` border/non-text accent), `#59606A` secondary text. Locally bundled `Inter` with tabular numerals. See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for verified contrast ratios and [FRONTEND_ROADMAP.md](FRONTEND_ROADMAP.md) for the FE-A through FE-E rollout. Test contrast on actual backgrounds, visible focus ring, text plus icon for every state, no color-only flags. Use semantic headings, live status summaries and linked field errors. Support zoom, keyboard-only and screen reader review.
- Sticky table headers, stable row identity, server pages and sorting, labeled filters, explicit clear, numeric columns aligned right. Never silently shift selection on refresh. On smaller screens stack panels, retain identity and action context, scroll wide tables within labeled regions. Never hide units, flags or balances.
- Search with explicit Enter or debounced prefix, cancel obsolete queries, no PHI in browser history. Show masked candidates and require confirmation even for one match. Slash focuses permitted search outside inputs. Arrows navigate candidates, Enter selects, Tab moves fields, Escape closes noncommitting layers and restores focus. No global Enter to charge, authorize or release. Display shortcuts, avoid browser conflicts.
- Keep reads in scoped TanStack Query, edits in local forms. React Hook Form and Zod mirror input constraints. Show skeleton on first load, distinguish empty from denied, preserve filters on retry. Announce saved server version. Disable duplicate submits. Timeout means unknown outcome, reconcile using same key. On stale state show differences and reload without blind overwrite. Warn on dirty navigation and restore focus to first invalid field. On expiry remove sensitive content and require login.
- Confirm irreversible actions with identity, amount/version, effect and explicit verb. Default focus on cancel. Require reasons where specified. Clinical banner shows patient number, name, age context, sample number, test and revision. Show missing as missing, exact precision, range and flags inline. Show currency and distinct billed, collected, refunded and outstanding fields. Never infer clinical clearance from payment.

~~~text
Branch / Reception                         Staff
Patient search  → confirmed patient number and visit context
Test or package search     Selected items       Charge summary
Department / priority      Version / price      Discount / tax
Referring doctor           Required samples     Confirm booking
                                        Payment → labels
~~~

## Screen contracts

Primary action precedes secondary actions. Permissions indicate entry or specific action, combine with row scope and conditional grants in the API. Last column adds screen-specific behavior to the common states above.

Screen and purpose | Primary users and grants | Layout and components | Primary / secondary | Validation and keyboard | Loading and failure
---|---|---|---|---|---
Login and reset | Staff, public authentication | Centered login, password reveal, recovery code form | Sign in / reset, choose context | Required fields, Enter submits login only | Busy button, generic failure and throttle timer
Dashboard, triage today | Managers and staff, dashboard.read | Date and granted branches over queue counts and separate money rows | Open filtered queue / change date | Reject unauthorized branch, Tab through counts | Per-section loading, unavailable distinct from zero
New estimate, price enquiry | Reception, estimate.create with catalog.read and price.read | Optional name and mobile above searchable basket and totals | Save draft / issue with estimate.read, discard unsaved | Tab past contact fields, keyboard selection, confirm terms and validity | Show repricing, block missing settings, retain draft on failure
Estimate history, reuse terms | Reception, estimate.read | Number, date and state filters, original preview beside current terms | Print or download / cancel with estimate.cancel, convert with estimate.convert and booking grants | Enter opens detail only, reason for cancellation, explicit agreement and changed or expired terms confirmation | Handle empty results, stale quote and already converted link without resubmitting
Reception workspace, walk-in | Reception, patient.read and order.create | Search, confirmed patient, doctor, priority, basket and totals | Confirm with invoice.create / new estimate before registration, register, find order | Require identity and current quote, slash then arrows | Refresh quote, retain basket on conflict
Patient registration, establish identity | Reception, patient.create | Demographics, observed age alternative, contacts, duplicate panel | Register / reuse match | Birth date XOR observed age, mobile policy, Tab by group | Checking matches, focus duplicate warning
Patient directory, locate returning patient | Reception, patient.read | Name, mobile and number search over masked grid | Open profile / new registration | Require criterion, arrows and Enter | Cancel obsolete search, suggest broader search on empty
Patient profile, review history | Staff, patient.read | Identity header, contacts, visits and released reports tabs | New visit / edit with patient.update | Gate visit.read, report.read and patient.notes, arrow tabs | Load tabs independently, stale edit comparison
Test selection, assemble order | Reception, catalog.read and price.read | Search results beside package expansion and priced basket | Add / remove, mark urgent | Detect overlap and stale prices, Enter adds focused row | Block confirmation on missing price
Order list and detail, track work | Reception, order.read | Filter grid, selected items and event timeline | Inspect progress / cancel with order.cancel | Reason and financial check, Tab to confirmation | Preserve order on failed cancellation
Billing, collect payment | Cashier, invoice.read and payment.collect | Balance banner, method rows, reference and total | Record split / print receipt | Positive amounts and approved discount only, Tab between legs | Freeze tender IDs during retry, display committed balance
Invoice details, reconcile charges | Cashier, invoice.read | Frozen lines, adjustments, receipts and refund history | Print / refund or correct with refund.approve or invoice.correct | Show eligible amount and require reason, focus cancel | Reload version after race, no optimistic changes
Collections, close day | Accountant, collections.read | Date, branch and method grid with totals | Reconcile / inspect permitted invoices | Separate currencies, Tab to date | Flag missing branches and failed totals
Sample collection, track tubes | Phlebotomist, sample.read | Queue, scan field, identity, required material and event timeline | Collect with sample.collect / label, receive, reject or recollect per grant | Match patient and barcode, scanner Enter looks up only | Disable actions on mismatch, show prior rejection
Laboratory worklist, prioritize pending tests | Technician, worklist.read | Department, date, urgent, overdue and barcode filters above deadlines | Open item / refresh | Preserve scan focus, Enter opens selected item | Show last refresh, overdue text, empty department state
Result entry, capture values | Technician, result.read and result.enter | Sticky identity, parameter grid, units, ranges, observations, flags | Save draft / submit, record critical event with result.acknowledge | Tab through editable values, calculated rows read-only, no blank-to-zero | Show saving revision, preserve unsaved values on conflict for review
Verification queue, review submission | Reviewer, result.read and result.verify | Queue beside exact revision, specimen history and communication panel | Verify / return with reason | Require current revision and clinical gates, arrows select only | Lock decisions pending response, reload changed version
Report authorization, sign exact result | Qualified signer, result.read and report.authorize | Patient banner, comparisons, reviewer, flags and signer preview | Authorize / reopen with report.amend, separately request release with report.release | Explicit version confirmation, Tab to critical evidence | Disable stale decisions, show pending render separately
Report preview and history, deliver approved PDF | Staff, report.read | Revision list, original links, mode, page preview and tray guidance | Print / download, amend with grants | Confirm patient and paper, keyboard-accessible file action | Poll pending state, show failure without broken preview
Test catalog, publish configuration | Catalog staff, catalog.read and catalog.manage | Department tree, test versions, parameters, requirements, packages and prices | Publish with catalog.publish / compare, toggle, price with price.manage | Validate units, criteria ambiguity and approval, arrow tabs | Keep published version visible on failed publication
Employee management, control access | Owner, employee.manage | Directory, membership switch, branch grant matrix and role editor | Assign / deactivate, edit roles with role.manage | Preview effective changes, prevent escalation, Space toggles | Refresh grants on conflict, deny unauthorized role panel
Organization settings, configure defaults | Owner, organization.manage | Profile, contact, numbering, currency, timezone and letterhead tabs | Save / upload with template.manage, inspect version | Validate file and margins, Tab through preview controls | Separate validation progress, retain old default on failure
Branch management, configure location | Owner, branch.manage | Branch list, contact form, sequence, template and price overrides | Create or update / deactivate | Check code and unresolved work, confirm in target context | Show inherited defaults, explain blocked deactivation
Audit logs, investigate changes | Auditor, audit.read | Date, actor, action and entity filters, grid and safe change drawer | Inspect / clear filters | Validate interval, Escape restores row | Paged loading, conceal forbidden detail
Administration, monitor recovery | Operators, backup.read or jobs.read | Backup age and failed job list in separate panels | Inspect / retry eligible job with jobs.retry and report.release | Reason and target confirmation, no browser restore | Unknown age warning and terminal failure guidance

## Workstation acceptance

Run new and returning bookings without mouse, time returning booking through billing against proposed 60-second target. Test branch switch with dirty result, focus after validation, repeat scanner input, shared terminal logout, high zoom and grayscale printing. Preview exact released bytes. Use browser dialog for A4 and calibrated label stock. Cancelled print must not change lifecycle. Validate reprints against original identifier and audit stream requests.

### From enquiry to booking

Keep “New estimate” alongside patient search. Distinguish saving from issuing and clearly label non-invoice printouts. Offer patient lookup or registration only when proceeding. Confirm identity independently of enquiry contacts. Reuse original selections, show prior and current item prices, availability, tax, discount and total differences. Show expiry in branch time. Require explicit agreement before conversion, with separate expiry and changed-terms acknowledgments. On a stale preview refresh and clear confirmations. On uncertain submission reuse the same key and show the linked order only with permission. Never collect money from estimate screens.

## Phase 2 workstation

Use host-specific username, password and optional authenticator code. Skip unambiguous pickers. Hide protected content on lock, expiry, access loss and employee switch. Clear scoped data before changing context. Show only permitted navigation. Require password and applicable MFA to unlock. Use a separate code reset form. Future dirty work requires a reviewed preservation policy before lock.

## Administration workspace

Start from the active laboratory and branch. The Administration menu groups Lab profile, Branches, Employees and Roles by permission. Display the selected branch while reviewing access. Switch location before editing another site. Show the union of selected role permissions before confirmation. Never expose credentials in the employee list. Use the one-time proof from the identity operator. The initial workspace-only templates require review. Branding preview is private. Uploading the logo and applying it to a profile are separate actions.

## Patient directory and correction

Select Patients in the authorized workspace. Search by name prefix, mobile or patient number. Open the identity header to confirm a match. Use Add contact for mobile, email and address entries. On a duplicate warning review the candidates before entering a distinct-record reason. Preserve unsaved values when an edit conflicts and compare the current profile before reloading. Clinical history becomes available only with the corresponding integrations and branch permissions.

## Phase 5A.1 target — approved design, pending implementation

In Administration show Can perform and Can assign separately. Scope role choices to the target employee and branch. Preview changes and restored rights, explain effective denials, and display the independent reviewer requirement. Sole owners can request eligible self-changes but cannot apply them. Follow contract §5. See [ADR-32](ADR-32.md) and [implementation contracts](AUTHORIZATION_CONTRACTS.md).

Separate emergency suspension, ordinary deactivation and reviewed reactivation. Show restored organization and branch effects before approval. Distinguish pending independent review from a denial. Never infer self-request eligibility from a risk tier alone. Do not present shadow comparisons as current access.

## Masters workspace

Routine tasks must be discoverable without ongoing vendor assistance. In Test Master, search or filter the list before adding a new code. Configure reopens the latest revision using the current catalog name and department. Drafts shows prior snapshots and explicit copying. Duplicate offers an independent code and department, shows the source revision and requires a fresh review if that revision changes. Explain which data is excluded and keep unapproved configurations inactive.

Use [ADR-33](ADR-33.md) for the eleven master areas. Group them by workflow so the user can reach a related master without losing the current draft. Keep laboratory, branch or organization scope, revision, effective dates and lifecycle status visible. Show inherited values, permitted overrides, employee restrictions, and the exact source of the effective value. Indicate which fields are locked and why. A title alone must never determine actions.

Label synthetic cases and unpublished drafts persistently, including previews and printouts. Distinguish a missing customer value from an unsupported option, an unvalidated engine, absent permission and a pending approval. Offer a permitted setup action where available. Show changed dependencies and historical impact before a new revision. Preserve keyboard navigation, accessible errors, conflict recovery and unsaved-change safeguards.

Reuse existing editors. The approved navigation design does not expose the private pricing preview, unapproved review controls or restricted master data. Never use client-calculated eligibility as authorization.

The workstation Masters entry uses the [Masters presentation brief](MASTERS_UI_HANDOFF.md) with a session-specific allowlist for departments and tests. Selecting an area opens the existing catalog editor. The original Catalog shortcut remains available. Do not import synthetic fixture exports, private simulators or pricing into workstation navigation.

In Administration, show organization grants separately from current branch role sources. Distinguish proposed additions and removals from saved grants. Hide the previous inspection while refreshing and on any scope mismatch or access error. Copying a role starts an independently named role with no bindings. The backend checks authority again at save.

### D-7 Option C — Centralized Access Management UI

When `access_org_config.bounded_assignment` is enabled for the active organization, **Administration** surfaces:

- **Employees → Manage Access** (`manage-access.tsx`): 5-tab panel (**Effective permissions**, **Assigned roles**, **Branch access**, **Additional permissions**, **Permission restrictions**) kept outside the legacy employee dirty-tracking `<fieldset>`, with inline fresh-TOTP MFA re-verification (`access-reauth.tsx`), explicit **Protected assignment mode** toggle, read-only banner for self/linked alternate accounts, change previews, required reasons, and inline revoke/remove confirmation.
- **Roles & Permissions** (`roles-permissions.tsx`): 4-tab panel (**Roles**, **Role assignments / impact**, **Assignment authority**, **Access change history**) grouping permissions by module with human-readable labels, scope badges, reserved permissions disabled, diff previews, inline deactivate/reactivate, and duplicate-submission guards. Legacy V8 `Roles` stays available for un-enrolled labs, and the `Assign roles` button now gates on `employee.manage` rather than `role.manage`.

See [ACCESS_MANAGEMENT.md](ACCESS_MANAGEMENT.md) for the staff guide.

### V41 Masters & Settings workstation integration

- **Tabbed reuse without duplicate shells:** **Parameter Master** (`Parameters | Reference Ranges`), **Specimen Master** (`Specimens | Containers`), **Package and Profile Master** (`Commercial Packages | Clinical Profiles`), and **Billing Settings** (`Discount Master | Billing Settings`) reuse the existing 11 logical Masters areas and default tabs.
- **Settings hub:** Top-level **Settings** navigation groups **Laboratory settings**, **Branch settings**, **Turnaround settings**, and **Billing settings**, gated independently by server-authorized capabilities.
- **MFA-safe state persistence:** `<BillingSettings>` keys on `${scope.membershipId}:${scope.branchId}` so inline fresh-TOTP verification (`AccessReauthPrompt`) preserves unsaved metadata edits and confirmation notices across `contextRevision` rotation while still clearing state on branch or user switch.
- **Visual redesign status:** Comprehensive frontend visual redesign remains explicitly deferred until the core laboratory workflows are complete.

### Synthetic clinical review

Keep the active patient, order, specimen and exact revision visible while reviewing values. Enter opens a focused queue row. Back restores the queue filters and selected control. A recorded action stays associated with the revision the reviewer examined. Returning or amending requires a reason and routes the technician through the existing laboratory worklist for an explicit new draft and submission. Display any unresolved prerequisite and prompt for TOTP only when the protected request needs it. [Phase 10 workstation steps](PHASE_10_ENGINEERING.md)


## Theme Selection (FE-A.1)

- Staff can switch between **Light** (`Sun`), **Dark** (`Moon`), and **System** (`Monitor`) modes at any time from the compact `ThemeToggle` radiogroup in the application header, authentication screens, and system status page.
- Switching updates immediately without reloading or discarding unsaved form input, and synchronizes across open tabs.
- Only the non-sensitive preference key `labbuddy-theme` (`light`, `dark`, or `system`) is persisted locally. No credentials, session details, employee identifiers, or patient data are ever written to browser storage.
- Printed clinical reports, invoices, estimates, receipts, and barcode labels always remain white-paper optimized regardless of theme.
