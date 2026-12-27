# Reception in the isolated Phase 6 workstation

Use the disposable laboratory and synthetic records. Ask the lab administrator for the appropriate branch permissions if Reception is unavailable.

## Enquiries and draft estimates

1. Open **Reception** and stay in **Enquiries and estimates**. Search by code, name or configured test short name. Use the department filter to narrow to tests in a department. Add the needed tests, packages or profiles. The selected list keeps your order. If a test appears in more than one selection, remove one of the overlapping selections.
2. Enter an optional draft note and select **Save draft estimate**. The displayed identifier is for draft lookup. No patient is required.
3. From **Draft Estimates**, reopen the draft, adjust the selections or note and save a new revision. Expand **Estimate revision history** to review an earlier version.
4. To cancel a saved draft, supply a reason and confirm. The cancelled draft remains in history. Use **Estimate status** to find it.

If a draft changed since you opened it, open the current revision before saving again. After a connection failure, retry the same details to check the outcome. Leaving with unsaved changes prompts you to confirm.

## Booking preview

1. Select **New booking**. Find an existing patient by name, mobile or patient number, or select **Register patient** to use the standard registration form. Review any duplicate warning before entering a distinct synthetic patient. Confirm the patient in the profile view.
2. Add the proposed synthetic tests. Select an optional referring doctor and mark urgency if needed.
3. Select **Run synthetic booking preview**. Review the listed items and **BOOKED** preview status. The visit, order and items roll back. Any standalone patient registration remains saved.
4. If the patient or selection is unavailable, review the branch and the chosen records. Changing a confirmed patient clears the previous booking selections.

Authorized staff can open **Estimate settings** from Reception to review organization defaults and branch overrides. Writes use the protected Billing Settings workflow and require current authenticator verification. With rate access, the selection shows the proposed exact amount and revision. If a proposal changes after saving, the older estimate keeps its original reference and shows a review message. Confirmed booking and billing actions remain gated.

Use **Created from**, **Created through** and **Created by me** to find drafts. The dates refer to creation days in the active branch's configured zone. Authorized managers can also enter an original creator account ID. Open a saved draft and select **Compare saved selections** to review current configurations and permitted prices. Use **Adopt current** and confirm to create a new revision with that exact proposal.

## Reproduce the isolated verification

Apply migrations through V50 to a fresh disposable PostgreSQL database. Using the existing synthetic test password and encryption key, load the D-7 browser fixture, then run `reception-browser-fixture.sql`, `reception-composition-fixture.sql`, `reception-price-fixture.sql` and `reception-access-fixture.sql` in that order. The access fixture creates the second lab for isolation checks and runs last. Set `labbuddy.reception.synthetic-enabled=true` on the disposable API and open the workstation through its local proxy. Use the fixture employee `d7-staff-b` in Branch A for the workstation checks.

Set `BASE_URL` to that proxy and run `pnpm exec playwright test reception-live.spec.ts reception-access-live.spec.ts --workers=1` from `apps/web`. The access test changes grants through the workstation, so start that test on a fresh fixture. After a synthetic patient is registered, run `reception-rollback-check.sql` against the same disposable database to check the internal status sequence and verify that it leaves no operational rows.
