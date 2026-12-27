# Phase 7 engineering review

Phase 7 generic financial engineering is **COMPLETE** through V53 for isolated synthetic development. Phase 8 is **READY FOR DEVELOPMENT** and awaits the [consolidated senior assignment](PHASE_8_READINESS.md). Implementation has not started.

Senior review accepted SR-01 through SR-09 after inspecting refund replay, native Maven and A–S HTTP logs and browser evidence. The reviewer independently reran 52/52 frontend tests. The 149 native backend passes exclude Docker Testcontainers `AuthorityUpgradeTest`, which remains outstanding. Q05, Q15b, Q08, Q09, Q10 and Q22, production authorization cutover and operational activation remain open. Keep delivery backend-first with functional workstation tests and defer visual redesign.

V51 provides branch-scoped document identities, counters, synthetic policies, invoice versions, immutable postings, tender uniqueness, balance guards and private PDF storage. V52 pins exact price and configuration revisions in immutable lines and links each covered service. V53 requires expiring synthetic approval evidence bound to an invoice version, operation, amount and affected tender or line. Additive migrations preserve V1–V50 and introduce no role grants or administrator assignment scopes.

The financial API accepts decimal strings. The backend calculates quotes from the Phase 6 synthetic allowlist and explicit policy rows. Confirmation compares a server-generated digest. Partial and split collection, refunds, corrections and cancellation use a scoped invoice lock and immutable events. Replay and business uniqueness guard different failure modes. Posted amounts are distinct from receivable state. Report balance fields retain their branch meaning when flow filters are applied.

PDFBox embeds Noto fonts and preserves shaped text through marked content. Text wraps to page width and unsupported characters return an explicit error. The first archived byte stream supplies subsequent private reprints. Finance file access is reauthorized before delivery and rendering occurs outside ledger locks. Bundled font notices accompany the assets. [Noto font license](https://github.com/notofonts/noto-fonts/blob/main/LICENSE)

## Acceptance ledger

| ID | Required demonstration | Evidence |
| --- | --- | --- |
| A | Registration-free estimate issue and print | Native HTTP and the expanded Chromium and Edge runs reached draft save, reopen, issue and private print. The browsers verified no new patients, visits, orders, invoices or ledger events. |
| B | Historical estimate and PDF preservation | Native HTTP advanced both price and tax revisions. Chromium and Edge advanced the synthetic policy and reprinted identical PDF bytes. |
| C | Multi-item invoice and line pins | Native HTTP issued a two-line invoice and verified both relational lines. |
| D | Full payment and receipt | Chromium and Edge paid a separate invoice in full through Billing. Native HTTP settled the full outstanding amount and retrieved the receipt. |
| E | Partial then final collection | Chromium and Edge made two partial payments, settled the remainder and reopened the original receipt. Native HTTP verified PARTIALLY_PAID followed by PAID. |
| F | Atomic split payment | Native HTTP committed two tenders and returned two distinct events. Chromium and Edge settled the remainder using cash and UPI in one payment. |
| G | Invalid split leaves zero postings | Native HTTP rejected an unsupported method. Chromium and Edge rejected an overpayment and verified unchanged balance, visible receipts and immutable event count. |
| H | Independent concurrent payment requests | Native HTTP produced HTTP 201 and 409 from two concurrent requests and an exact zero balance. |
| I | Replay, changed payload and permanent tender identity | Native HTTP verified same-key results, changed-payload conflict and different-key tender duplicate rejection. |
| J | Discount authority, limits and restrictions | Native HTTP checked fixed and percentage discounts, organization defaults, branch overrides, exact employee ceilings, restriction removal, digest invalidation and denial of incompatible currency, precision, negative, excessive, stale, unauthorized and multi-line inputs. |
| K | Refund cap, replay and concurrency | Native HTTP verified MFA, approval binding, partial refunds and the remaining cap. The senior regression verified concurrent retry as one immutable posting, conflicts for changed invoice, tender, amount and approval, historical replay compatibility, and replay denial after refund authority was withdrawn. |
| L | Immutable documents and controlled corrections | Both browsers used fresh MFA and independently provisioned evidence for a partial refund and its remaining balance. They rejected an excessive refund, downloaded the refund PDF, posted a signed adjustment, reprinted the unchanged invoice, rejected ineligible cancellation and cancelled a separate eligible invoice. Native HTTP verified the same financial constraints. |
| M | PDF extraction, reprint and cross-scope denial | Embedded font extraction and pagination passed. Native HTTP denied access from unauthorized sibling and foreign-lab sessions. Concurrent browser downloads returned identical bytes with one archive row. Restored authorized PDF matched its archived SHA-256. |
| N | Reconcile daily posted flows | Native HTTP posted in SYN and INR, checked gross collections, billed amounts, signed adjustments, cancellations, refunds, later-day refunds and outstanding balances against immutable postings. It checked actor, tender and currency filters, selected-branch totals and denial. The populated restore matched both collection totals and PDF bytes. |
| O | D-7 assignment, restriction, revocation, stale session and MFA | Chromium and Edge exercised visible grant, restriction, stale access rejection and revocation. Final native HTTP rejected the exact payment replay after revoking the synthetic collection grant and confirmed the posting count stayed constant. Native HTTP also rejected refunds without fresh MFA or bound approval evidence. |
| P | Posting and audit rollback | Native HTTP injected audit failure and verified that neither document count nor invoice version advanced. |
| Q | Exact decimal, precision and rounding | Native HTTP verified exact strings, the configured rounding result and rejection of excess tender precision. |
| R | Quote changes require fresh confirmation | Native HTTP received HTTP 409 after a selected price revision changed and again after a tax policy revision changed. Removing an applicable restriction also changed the quote digest with the quoted amount held constant. |
| S | Invoice boundary participates in an ambient transaction | Native HTTP injected a deferred outer commit failure. Invoice and document writes rolled back and the original key succeeded on retry. |

## Verification record

Earlier runs are historical. The [final correction evidence](#senior-correction-evidence-files) supersedes preliminary test counts and coverage gaps.

- Native PostgreSQL Maven `verify -Dtest=*,!AuthorityUpgradeTest` passed 149 tests with zero failures, errors or skips in a fresh disposable database after the estimate hydration and quote metadata fixes. The final availability route change then compiled and packaged with `verify -Dtest=ArchitectureTest,FinancialPdfTest`, which passed four tests. `phase7-native-final.log`, `phase7-backend-final-targeted.log`
- The final packaged backend passed `node infrastructure/docker/phase7-finance-check.mjs` on a separately restored and migrated PostgreSQL fixture. The run included availability, historical price and PDF preservation, rejection of stale price and policy confirmations, and replay denial after collection authority was withdrawn. `phase7-release-http.log`, `phase7-resume-migrate.log`
- `node infrastructure/docker/phase7-finance-check.mjs --date-scope` posted collection and refund on different branch-local dates through the API and verified isolation from an authorized sibling reporting session. `phase7-date-scope.log`
- Populated V50→V53 preserved six estimates and eight revisions. Repeat migration applied zero changes. A populated restore retained 32 financial documents, six PDF files and 22 lines with 22 service links. Restored HTTP reconciliation and archived PDF retrieval passed. `phase7-v53-populated.log`, `phase7-v53-restore.log`, `phase7-v53-restore-http.log`
- All synthetic financial tables enforced forced RLS and denied runtime deletion. An unscoped runtime session returned zero financial documents and zero approval rows. A small 32-document grouping probe ran in 0.312 ms with sequential scans. This measures the database probe and leaves representative production-volume performance unverified. `phase7-rls-performance.log`
- A separate native catalog check found all eight expected finance classifications, zero finance role grants and zero finance assignment scopes in the verification database before applying the finance fixture. `phase7-resume-permissions.log`
- A separate rolled-back 5,000-document fixture used the branch/business-date index and ran the grouped probe in 5.817 ms. It measures the document aggregation alone. `phase7-v53-volume-plan.log`
- Frontend unit and SSR tests passed 52/52. The final isolated webpack build and strict TypeScript passed. Webpack reported dependency tracing warnings from the local dependency junction. `phase7-unit.log`, `phase7-build-final.log`, `phase7-tsc-final.log`
- Chromium and Microsoft Edge each passed the live finance scenario. Both issued a synthetic invoice, recorded a partial payment, reopened the invoice, downloaded the receipt, and exercised visible D-7 grant, restriction and revocation with a stale-session denial. Chromium also passed 18 affected regression tests, including the three live Reception cases and mocked catalog cases. `phase7-chromium-candidate.log`, `phase7-edge.log`, `phase7-chromium-regression.log`
- `AuthorityUpgradeTest` tried to initialize its PostgreSQL container. Testcontainers reported “Could not find a valid Docker environment.” No container-backed assertions ran. `phase7-testcontainers.log`

## Closure checklist

- [x] Record the senior-approved synthetic scope and Phase 7 status.
- [x] Record native Maven, migration, populated restore, browser evidence and remaining acceptance variants.
- [x] Verify the refund target, discount variants and two-branch reporting through the native API.
- [x] Verify the expanded Chromium and Edge workstation runs on the final production build.
- [ ] Run the PostgreSQL Testcontainers authority upgrade on a host with an available Docker provider.
- [x] Senior engineering acceptance recorded for V53 synthetic scope only.

Qualified decisions for Q08, Q09, Q10 and Q22, approved per-lab configuration, production authorization cutover and production financial activation remain open. Visual redesign remains deferred. [Phase 8 readiness](PHASE_8_READINESS.md)

The synthetic workflow uses explicit fixture policies and operator-issued correction evidence. Operational self-service setup, official numbering and document terms, approved multi-line discount allocation, and additional Unicode scripts require their applicable design and validation. The PDF renderer rejects unsupported text explicitly.

## V53 senior correction review

The native and browser evidence below applies to isolated synthetic laboratories. This review adds no migration and preserves V1–V53. The acceptance ledger above retains prior evidence for comparison.

| Finding | Correction and verification |
| --- | --- |
| SR-01 | V53 returned HTTP 201 and the original immutable refund when the same key targeted another tender on the same invoice. The canonical request now includes invoice and tender IDs within the tenant, branch and actor replay scope. The corrected API replayed the identical result, returned 409 for changed invoice, tender, amount and approval, and left the event count unchanged. Concurrent retry while the original outcome was pending produced one posting. The API denied replay after refund authority was removed. A genuine pre-fix reservation replayed only its original refund. Finance authorization, fresh MFA and invoice visibility precede replay. Existing approval and tender cap constraints remain authoritative. Other mutations already include their target in the operation identity or request digest. |
| SR-02 | Real Chromium and Edge exercised a registration-free enquiry with a test and package, saved and reopened it, issued the estimate and extracted the private PDF text. Both reprinted identical bytes after a synthetic policy revision and verified patient, visit, order, invoice and event counts stayed constant. |
| SR-03 | Both browsers recorded two partial payments, settled the exact remainder with cash and UPI, reopened a saved receipt and collected another invoice in full through the workstation. An invalid split returned 422 and left the authoritative balance, visible receipt list and immutable event count unchanged. |
| SR-04 | Both browsers verified fresh MFA, applied a partial refund and the eligible remainder, rejected excess, downloaded the private refund PDF, applied an adjustment, preserved the original invoice PDF and verified cancellation acceptance and denial. The workstation keeps the selected tender stable across history refresh. A separate privileged fixture connection issues expiring evidence bound to invoice version, operation, amount and the applicable tender or line. Runtime correction verifies and consumes the evidence transactionally. |
| SR-05 | The two-branch native check posted independently in SYN and INR. It compared branch business dates, gross collections, billed totals, outstanding balances, a later-day refund, a signed adjustment and cancellation against immutable documents. It verified actor, method and currency filters, authorized branch selection and cross-branch denial. |
| SR-06 | Fixed discounts now require the quote currency. Applicable employee restriction IDs are part of the quote digest and immutable issue snapshot. The final native API probe passed fixed and percentage variants, default and override caps, employee ceilings, invalid input, policy removal, quote invalidation and unauthorized application. |
| SR-07 | Chromium and Edge both exercised concurrent first downloads, returned identical PDF bytes, and verified one archive row per document. Native HTTP returned an explicit unsupported-text error for estimate, invoice, receipt and refund PDFs. Every retry returned the original posting, with one new document per operation, the expected immutable event count and zero failed archives. Historical reprint and authorized native restoration evidence are recorded above. |
| SR-08 | The clean native PostgreSQL build ran 149 tests with zero failures, errors or skips. The full A–S HTTP runner passed against the clean final package on a separately seeded populated V50→V53 upgrade. The restored fixture served the original private PDF and matched branch-currency reconciliation. Authenticated testing with synthetic routes disabled returned 404 for availability, invoices and quotation. The separate Testcontainers run stopped before PostgreSQL initialization with `Could not find a valid Docker environment`. All 52 frontend unit and SSR tests, strict TypeScript and the webpack production build passed. The full final finance Playwright scenario passed once on Chromium and once on Edge. |
| SR-09 | Senior review accepted the synthetic engineering record. Release gates remain separate. |

The final senior decision is separate from Q08 and Q09 qualified engine and configuration validation, Q10 official document numbering, Q22 legal and tax document decisions, production authorization cutover, production activation, and future Phase 8 booking integration.

### Senior correction evidence files

Disposable evidence logs are under `.local/sr-d7`.

| Checks | Log files |
| --- | --- |
| Original V53 reproduction, corrected replay and legacy reservation | `phase7-sr01-original.log`, `phase7-sr01-full-final.log`, `phase7-sr01-legacy.log` |
| Two-branch reconciliation and discount variants | `phase7-sr05-filter-final.log`, `phase7-sr06-current.log`, `phase7-sr06-denial.log` |
| Rendering failure, populated restore and disabled routes | `phase7-sr07-failure.log`, `phase7-sr08-restore-final.log`, `phase7-sr08-disabled-final.log` |
| Java verification and Docker attempt | `phase7-sr-native-final.log`, `phase7-sr-testcontainers.log` |
| Full final A–S HTTP run on populated upgrade and repeat migration | `phase7-sr-acceptance-migrate.log`, `phase7-sr-acceptance-final.log`, `phase7-sr-acceptance-repeat.log` |
| Frontend unit and SSR, typecheck and production build | `phase7-sr-web-unit-final.log`, `phase7-sr-tsc-ui-final.log`, `phase7-sr-web-build-final.log` |
| Final workstation runs and affected Reception regression | `phase7-sr-chromium-production.log`, `phase7-sr-edge-production.log`, `phase7-sr-reception.log` |
| Catalog, catalog drafts, foundation and Reception adoption | `phase7-sr-catalog-final.log`, `phase7-sr-affected.log`, `phase7-sr-adoption-final.log` |
| Rendering errors after all four posting types | `phase7-sr07-all-postings.log` |
| Restored authorization and migration state | `phase7-sr-restore-rls.log`, `phase7-resume-migrate.log` |

The affected regression runs passed 11 catalog-draft cases, four foundation cases, the real catalog case on a separately seeded catalog fixture, three live Reception cases and the Reception adoption scenario. The first catalog attempt used the finance fixture without the standard catalog account and the first schema-only catalog clone lacked the seeded permission rows. The catalog rerun used its proper account and permissions. The adoption fixture selects the revision entry for the exact test, so adding another test to the price list does not generate an invalid fixture reference.
