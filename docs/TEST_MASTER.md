# Test Master staff guide

Choose your laboratory and branch, then open **Masters → Test Master**. Tests belong to the laboratory. Changes are visible across its branches. If you cannot see the editor, ask your laboratory administrator to check both organization catalog read and management permissions.

## Reuse a parameter

1. Open **Masters → Parameter Master**. Search by code or name and filter by result type.
2. Choose **New parameter**. Enter a unique code, name, result type and any applicable units, display labels, precision, qualitative options and proposed references. Enter a revision reason and save.
3. In Test Master, choose **Configure** and **Choose reusable parameter**. Search by code or name and add the displayed revision. Use the move buttons to arrange it among test-local parameters. Formulas belong to the test draft and can reference its numeric inputs by code.
4. Reopen the test after saving. A pinned parameter shows the definition copied from its selected revision. To adopt a newer revision deliberately, remove the old parameter and add the current revision, then save a new test draft.
5. In Parameter Master, **Edit** creates a new revision, **Duplicate** copies the definition to a new code, and **Usage** shows the saved test revisions and visible profile revisions that use it. **History** can copy an earlier configuration into a new revision. On a conflict, reload the latest entry and review changes before saving.

Reference values are proposed draft metadata. Numeric intervals within identical structured criteria are checked for overlap on reusable parameter save. Clinical matching, age and demographic interpretation, and publication require separate approval.

Open a saved test snapshot and choose **Inspect formulas and preview** to see referenced inputs in evaluation order. Enter synthetic decimal values in the displayed units. Preview values are transient and cannot feed result entry.

## Reuse a specimen

1. Open **Masters → Specimen Master**. Add an organization draft with a unique code, specimen type, container type, paired collection quantity and unit, and separate collection instructions and handling notes.
2. In an inactive test, choose **Configure → Choose reusable specimen**. Search by code or specimen type and add the revision. Select **Add specimen** if the metadata is specific to this test.
3. Save and reopen the test. It retains the original specimen revision. To adopt newer settings, remove the pinned entry and add the newer revision before saving again. Use **History** in Specimen Master to inspect earlier settings and copy them into a new revision.

Specimen drafts describe proposed settings and remain separate from operational collection, routing, compatibility, and rejection.

## Add a test

1. Search by name or code to avoid duplicates. Choose a department or create one under **Departments** first.
2. Enter a unique code, name and department. Check the code carefully. It cannot be changed after creation.
3. Select **Add inactive test**, then **Configure** beside the new code. Enter optional labels and add parameters in report order.
4. Choose the result type and enter units, options and proposed ranges as appropriate. Calculations use parameter codes in brackets and require explicit units. Use only laboratory-approved source material.
5. Add specimen details. Supply both collection quantity and unit or leave both blank. For a turnaround target, supply distinct start and end events and a positive whole duration in minutes or hours.
6. Enter a reason and select **Save new draft revision**. Return to the list and choose **Configure** to check the saved details.

## Correct or reuse a test

- **Edit** changes the catalog name or department. **Configure** starts a revision from the latest saved settings and the current catalog name and department. Older snapshots never change.
- **Drafts** opens history. Choose **View snapshot** to inspect an earlier revision. **Copy into new draft** lets you revise it without overwriting history.
- **Duplicate** copies the latest saved settings to an independent test. Enter a new code and check the name and department. Choose **Create duplicate** and review the labels, units, formulas and ranges in the copy. A test with no saved revisions copies only catalog details. Prices, approvals, packages and patient data are excluded.
- If someone saved another revision, refresh the source and review it before copying. If the code is taken, search for it or choose another. After an interrupted save, retry unchanged before starting another record.

Saving a draft does not make a test available for booking, billing, results or reporting. Clinical review and activation remain unavailable in this release.

## Reference Range Master, Container Master, Clinical Profiles & Turnaround Settings (V41)

- **Reference Ranges** (**Masters → Parameter Master → Reference Ranges**): Create reusable numeric, qualitative, or text reference configurations with structured age/demographic criteria and exact decimals. Pin a reference revision inside a reusable parameter (or inspect inline ranges). Edit saves create a new immutable revision; open **Impact preview** to see every pinned parameter, test, and clinical profile before explicitly adopting a newer revision.
- **Containers** (**Masters → Specimen Master → Containers**): Create reusable container definitions (name, optional material, nominal capacity + unit, closure/storage/handling labels) without hardcoded clinical defaults. Pin a container revision inside **Specimen Master** (existing free-text container labels remain preserved). Open **Usage** to see pinned specimens and tests, **Compare** to inspect two revisions, and **Adopt container #N** on a specimen row to move forward deliberately.
- **Explicit revision adoption in Test Master**: Saved test snapshots display exact pinned revision numbers for parameters, references, specimens, and containers and flag `(newer #N available)`. Click **Adopt latest reusable revisions in new draft**, enter a reason, and save to create a new revision without altering earlier snapshots.
- **Clinical Profiles** (**Masters → Package and Profile Master → Clinical Profiles**): Combine version-pinned tests **and** independent reusable parameters, group them under section headings, reorder entries, compare two revisions, and explicitly adopt newer component revisions. Recursive profile-in-profile nesting is forbidden.
- **Turnaround Settings** (**Settings → Turnaround settings**, requires `turnaround.read` / `turnaround.manage`): Set the organization default target (`SPECIMEN_RECEIVED → REPORT_RELEASED`, positive whole minutes or hours) and control whether branches may override it. Switch to a permitted branch to configure an override or click **Restore organization inheritance**. Hierarchy shown: `Test draft → Branch override → Organization default → Unresolved`. Under V42, branch overrides must target the **current** organization revision while overrides are permitted; if the organization updates its default or disables overrides while you are editing, the server rejects the stale save (`409`/`422`) and displays **Reload latest** so you can refresh before retrying. Disabling overrides falls back to the organization default while keeping prior branch revisions in history; re-enabling resurfaces that prior branch revision until you save a new override or restore inheritance. No working-day calendars, holidays, or operational SLA calculations are active.
