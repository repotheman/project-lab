# Synthetic booking and specimen workstation

Use the independently provisioned disposable branch, authenticated employee and approved test fixtures. Production clinical and financial workflows retain their existing gates.

## Booking and estimate conversion

1. In **Patients**, register a synthetic patient or find the existing identity for a returning visit.
2. In **Reception**, select **New booking**, confirm the patient and choose approved synthetic services. Add a referring doctor or urgency when applicable.
3. For an estimate, save the enquiry in Reception and issue it in **Billing**. Reopen it in Reception and choose **Prepare estimate conversion**.
4. Compare **Original issued estimate** with **Proposed booking**. Expand the configuration and pricing references and specimen requirements as needed. Record agreement and any displayed changed-terms or expiry confirmation.
5. Confirm the booking. Reopen the order in **Order history** and the invoice in **Billing**. Use Billing to collect the amount.
6. If the quote changed, review it again. If the response was interrupted, keep the form open and retry the same confirmation.
7. If an original selection is withdrawn or superseded, reopen the estimate in Reception and choose **Compare saved selections**. Review the proposed current selections, choose an eligible alternative for any unresolved service and create a linked replacement draft. Open the replacement in Billing to review pricing and issue it. Reopen it in Reception for conversion and record changed terms and any required expiry acknowledgment.
8. If an enquiry draft includes a clinical profile, reopen the draft in Reception. Review its components, remove the profile and explicitly add the eligible priced tests or packages the employee intends to quote. Save the next draft revision, then review its quotation in Billing. Billing loads the current revision for that review. The earlier revision retains the clinical profile for review.

## Specimen tracking

1. Open **Collect sample** from the booking or open **Specimen tracking**. Scan the specimen label or search for the patient by name, mobile or patient number. The queue shows authorized patient names, sample labels and custody status. Use the status, urgency and planning date filters to narrow the queue.
2. Download or print the private specimen label. Select **Reprint label**, re-verify MFA and enter a reason to use the archived label. Check recorded deliveries under **Label history**.
3. Check the patient number against the patient’s paperwork. A successful scan confirms the current sample label. When opening a specimen from the queue, enter the number printed on the label. The specimen panel shows the actions available for its current state.
4. Re-verify MFA for processing or rejection. Choose an approved synthetic rejection reason and record the note. Plan a replacement from a rejected item and collect and receive it under its new identifier.
5. Review specimen history and follow the original or replacement link. Open the **Laboratory worklist** from the selected specimen to see the associated test requirements.

## Cancellation

1. Open the booking under **Order history**. Choose **Entire order** or a standalone service under **Cancellation scope**.
2. Check the affected services, projected financial correction and outstanding balance. If specimen or financial work already exists, inspect the respective history before proceeding with an approved correction workflow.
3. A separate employee with `invoice.cancel.approve` opens the same order and cancellation scope, checks the correction, verifies MFA, then chooses **Issue approval for another employee**. Enter the submitting employee’s login and issue the approval. Tell that employee the approval is ready. It is valid for five minutes and applies to the reviewed invoice version, amount, order and selected service.
4. The named employee verifies MFA, chooses **Find my approval**, enters a reason and confirms **Record cancellation**. Reopen the order to view the posting and outstanding balance.
5. Package components and repeated partial cancellation remain blocked pending approved allocation and follow-on correction rules.

## Disposable verification

Apply the [booking fixture](../infrastructure/docker/phase8-booking-fixture.sql) on a disposable Phase 8 database with Phase 7 synthetic catalog and financial fixtures installed. The [native runner](../infrastructure/docker/phase8-booking-check.mjs) expects PostgreSQL on loopback port 55487, API port 19940, database `phase8_booking_verify` and `BOOKING_TEST_PSQL`, `BOOKING_TEST_PGPORT`, `BOOKING_TEST_DB` and `LAB_TEST_PASSWORD`. The populated review clone uses `phase8_final_review_v63` on PostgreSQL port 55489 and API port 19949. The [live browser test](../apps/web/tests/phase8-booking-live.spec.ts) uses a disposable loopback gateway.

Use two distinct, verified and MFA-enabled test employees with scoped authorities for `--approval`, `--approval-item` and the interactive approval case. The HTTP and browser flows obtain new approval evidence through the application. Use the V70 senior review fixture for legacy rejection and historical replay. Q14 covers physical printing and media.

For the specimen authorization case on a reused V69 sprint database, run `psql -v ON_ERROR_STOP=1 -f infrastructure/docker/phase8-specimen-access-fixture.sql` against the isolated database. The fixture creates a new staff member with workspace access. Use D-7 to grant `sample.read`, sign in and open the specimen queue, then restrict the permission and confirm that the open tab’s request fails. Revoke the grant through the same administration screen. Use the dedicated V50-to-V69 Reception fixture with its original price proposal for the keyboard adoption check.

Run the rollback runner alone against its disposable fixture so write counts measure only that run. Run `--historical-group` after cases that expect the original fixture requirements, because the new booking retains the added grouping reference.
