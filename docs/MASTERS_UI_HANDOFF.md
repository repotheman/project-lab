# Phase 5 parallel assignment — Masters workspace presentation

ADR-33 is approved for development. Read [AGENTS.md](../AGENTS.md), [ADR-33](ADR-33.md), [ADR-32](ADR-32.md), [UI guidelines](UI_UX_GUIDELINES.md) and the [roadmap](DEVELOPMENT_ROADMAP.md). Inspect existing catalog, access inspector and organization UI conventions before editing.

## Exclusive ownership

Create files only under apps/web/src/features/masters/. Stop for review if an integration change outside that directory is needed. Other contributors own all backend code, shared components, routes, navigation, authentication, existing editors, pricing preview, documentation and configuration. No dependencies, commits or pushes.

## Deliverable

Build a desktop-first, keyboard-accessible Masters workspace component with typed props. Use the eleven areas in ADR-33. Group related areas, make them searchable, and clearly show organization, selected scope and current lifecycle state. Use existing design conventions. Provide accessible loading, empty, denied, error and stale states, visible focus and keyboard selection. Show the supplied action availability and safe blocked reasons. A selection callback may emit the selected area ID to the parent. Do not navigate or issue requests.

- Use an explicit allowlist of area IDs from the parent. Omitted, unknown or unauthorized areas must disclose no names, counts or details. Do not infer access from titles, roles, counts or branch grants. Clear selection when the scope or authority changes, and hide stale data before rendering.
- No live pricing surface, links, embedded pricing preview, clinical review, activation or publishing controls. Illustrate restricted areas only in isolated, clearly labeled synthetic test fixtures. Never infer financial access from catalog management.
- Use props for any version or policy metadata. Do not implement authorization, formula evaluation, clinical criteria, pricing, tax or override resolution. Do not replace or duplicate the verified clinical editor. Keep the component disconnected from the application shell.
- Follow existing synthetic test conventions. Test filtering, keyboard and focus behavior where supported, omitted items, stale context, denied actions and no disclosure after scope changes. No production information.

Run the isolated tests, pnpm --dir apps/web typecheck and pnpm --dir apps/web build. Inspect the final diff. Report paths, exact commands, results, untested behaviors, assumptions and contract questions. Leave phase sign-off to the senior reviewer.

## Senior review follow-up

The initial isolated shell passed Node tests (10), typecheck and production build. In `masters-workspace.tsx`, local selection checks the scope key synchronously, but controlled selection accepts a bare ID until a later effect asks the parent to clear it. Bind controlled selection to the context that supplied it. On a change of organization, branch, context, authority, policy or allowlist, hide the prior selection on the first render even if the same ID is still allowed and the parent delays clearing it. Preserve valid new selections. Cover stale and denied transitions, unchanged scope and new selections with regression tests. Keep the original file and integration boundaries. Browser interaction has not been verified.

## Correction verification

The synchronous selection reconciliation now retains a stale marker for a carried ID until the parent clears or replaces it or supplies a valid scope binding. Senior rerun passed all 16 presentation tests, typecheck and production build. Browser interactions and integration remain unverified.
