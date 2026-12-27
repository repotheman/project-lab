# Synthetic financial workstation

Use an isolated verification stack with `labbuddy.billing.synthetic-enabled=true` and `labbuddy.reception.synthetic-enabled=true`. Apply migrations and initialize the disposable Phase 6 D-7 fixture, then run [the initial financial fixture](../infrastructure/docker/phase7-finance-fixture.sql) and [the optional discount fixture](../infrastructure/docker/phase7-discount-fixture.sql). The fixture scripts require a database named `phase7_*` and create only test configuration, access and synthetic inputs.

1. Sign in as the synthetic finance verifier, choose Branch A and open **Billing**. Create and save estimate drafts through **Reception**. Choose the saved estimate in Billing, review its quote, confirm issue, then download the PDF.
2. Select a synthetic order and eligible test selections. Review the calculated quote and confirm invoice issue. Reopen it by number using invoice search.
3. Open the issued invoice, add one or more tenders, select their configured methods and enter exact amounts. Record collection and verify the outstanding amount. Download the associated receipt from the transaction history.
4. Use **Re-verify MFA** before a refund, adjustment or cancellation. Enter an independently supplied synthetic approval reference bound to the selected invoice version, amount and affected payment or line. Reopen the original invoice and the correction document in the history.
5. Run **Daily collections** with dates in the selected branch's business calendar. Tender and employee filters limit displayed flows. Opening and outstanding balances show the whole branch when those filters are active.

If a financial request times out, keep the same form values and retry in the same workstation session so the replay key remains stable. If a quotation has changed, review and confirm the current terms. For a revoked or stale session, sign in again and verify the original posting in invoice history before submitting another payment intent.

All generated documents carry a synthetic marker. Q08, Q09, Q10 and Q22 govern qualified validation and operational release.

## Phase 7 V53 senior correction review

For isolated correction acceptance, an operator supplies expiring synthetic evidence tied to the current invoice version, exact amount and original tender or affected line when applicable. The employee verifies MFA and enters the approval reference in Billing. Production approval issuance remains subject to the approved integration and activation decisions. [Correction evidence](PHASE_7_BILLING.md#v53-senior-correction-review)
