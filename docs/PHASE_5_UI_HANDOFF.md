# Phase 5 implementation agent brief

Build the clinical draft editor and an isolated synthetic pricing comparison component. Submit both for senior review. Read AGENTS.md, ADR-32, UI_UX_GUIDELINES.md, the [draft API](API_SPECIFICATION.md#private-clinical-drafts), [roadmap](DEVELOPMENT_ROADMAP.md) and existing catalog and inspector conventions first.

## Ownership

Edit only apps/web/src/features/catalog/catalog.tsx, new files under apps/web/src/features/catalog/drafts/ and apps/web/src/features/price-draft-preview/, and a new apps/web/e2e/catalog-drafts.spec.ts if that is the configured Playwright directory. If the configured directory differs, use the existing Playwright test directory for that one new test. Do not modify authentication, shared clients, fixtures outside those directories, migrations, backend, documentation, dependencies, build settings or lockfiles. Preserve other work. Do not commit or push.

## Clinical editor

1. Integrate an editor into the existing catalog for inactive tests only when organizationPermissions contains both catalog.read and catalog.manage. Branch permissions cannot satisfy either check. Keep the existing catalog available to permitted readers. The server remains authoritative.
2. Use the existing client, CSRF and context handling for GET and POST /api/v1/catalog/tests/{testId}/drafts. Use scoped TanStack Query keys, React Hook Form and Zod. Do not persist draft data to browser storage. Clear stale state when context or membership changes, on logout or lock, and when access is lost.
3. Show an unmistakable “Draft — unavailable for clinical use” label, immutable history, newest revision, reason and creation time. Editing creates a new revision. Provide test name, department, ordered parameters, optional units, qualitative options, proposed range criteria and display, explicit boundary inclusion, specimen metadata and turnaround notes. Preserve exact decimal input without floating-point arithmetic. Never prefill medical content or calculate interpretation.
4. Validate form structure, handle empty and error states, support keyboard use, warn on unsaved edits and prevent double submission. Retain the same idempotency key only for an identical retry. On conflict preserve unsaved edits safely in the current context and require reloading before a new submission. Never automatically overwrite a newer version.
5. No formal review requests, returns, withdrawals, approval, publication, activation, clinical calculations or operational use. Do not create a new workstation route.

## Pricing preview

Create a separate read-only, props-only component using the private price draft DTO shape. Compare proposed organization and branch revisions, currency, effective dates, amounts and exact definition revision references. Use clearly labeled synthetic test data only. Never resolve a winning price or apply taxes, rounding, discounts or currency conversion. No live route, fetch, catalog import, navigation, pricing permission inference or operational workflow.

## Verification and report

Run pnpm --dir apps/web typecheck and pnpm --dir apps/web build. Add isolated synthetic tests using existing tooling. Run targeted Playwright in Chromium and Edge against a disposable stack if available. Check dual-grant visibility, branch-only denial, draft history, stale revisions, changed context, duplicate submission and the absence of pricing and approval controls. Report the exact commands, results, tests not run, file paths and contract questions. Leave phase sign-off to the senior reviewer.

## Senior review follow-up

Edit only `apps/web/src/features/catalog/drafts/`, `apps/web/tests/catalog-drafts.spec.ts` and a new `apps/web/tests/catalog-drafts-live.spec.ts`. The initial tests pass with mocked endpoints. The conflict banner currently enables rebase from cached history as soon as a POST returns 409. Copying a snapshot or resetting the form can also clear the conflict. Require a successful page-zero GET started after the conflict before accepting a new base revision. Keep save disabled and preserve current edits if that request fails. Ensure reset, snapshot copy and pagination cannot bypass the reload gate. Clear the conflict and any draft data on access loss or a context change.

Add Playwright checks for a conflict on an older history page, immediate rebase and alternate controls before reload, a failed reload, and a delayed double-submit. Assert network calls and the revision sent after successful rebase. Use synthetic fixtures and the current draft API. Keep changes inside the assigned files. Run typecheck, the production build, the isolated draft suite and the targeted Chromium/Edge tests. Report whether browser endpoints were mocked and include the exact commands and results. Leave pricing, authentication, backend, fixtures outside the test file and documentation to the senior reviewer.

In the live spec, follow `catalog.spec.ts` and use the seeded `browser-catalog` account on a disposable stack. Create an inactive synthetic test, append one draft containing an exact high-precision decimal, reopen its history and verify the snapshot displays the same decimal and revision. Keep the mocked suite independent of the live spec. Report any environment blocker and leave the backend contract unchanged.

## Follow-up accepted

The senior review independently reproduced seven mocked draft cases and the live exact-decimal case in Chromium and Edge using the V24 backend. This verifies the private editor and its retry behavior. Qualified clinical workflow and publication decisions remain open.

## Next parallel task

Build an isolated, read-only policy comparison component under `apps/web/src/features/policy-preview/` only. Use synthetic, typed props to display the organization revision, branch override and exact parent provenance, effective time, resolved field value, and approved override mode. Follow the existing access inspector conventions for loading, empty, unavailable and stale states. Treat the resolved values and decisions as inputs from the backend contract. Use artificial non-clinical examples.

Add isolated rendering tests for inherited defaults, exact-parent provenance, stale and unavailable states, and mixed override modes. Keep the component unrouted and free of network calls, publication controls, workflow or price calculation, and permission inference. Edit only the assigned directory. Run the isolated tests, typecheck and the production build. Report exact commands, results, changed files and contract questions.
