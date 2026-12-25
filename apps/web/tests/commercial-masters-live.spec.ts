import { createHash, createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';

function totpFor(password: string, suffix: string, stepOffset = 0): string {
  const secret = createHash('sha256').update(password + suffix).digest();
  const step = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const code = ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
  return code;
}

test('live commercial masters round trip, package split, discount ceiling, and MFA-gated employee restrictions', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password) throw new Error('LAB_TEST_PASSWORD is required; run against the seeded disposable stack');
  const suffix = Date.now().toString().slice(-5);
  const deptCode = 'CM' + suffix;
  const t1Code = 'T1' + suffix;
  const t2Code = 'T2' + suffix;

  // 1. Sign in as MFA-enrolled browser-commercial
  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-commercial');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Authenticator code').fill(totpFor(password, ':commercial', 0));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();

  // 2. Verify Masters shows all seven allowed areas
  await page.getByRole('button', { name: 'Masters', exact: true }).click();
  const areas = page.getByRole('navigation', { name: 'Masters areas' });
  await expect(areas.getByRole('button')).toHaveCount(7);

  // 3. Create dept, 2 inactive tests, and 1 clinical draft each via real backend
  await areas.getByRole('button', { name: /Department Master/ }).click();
  await page.getByLabel('Department code').fill(deptCode);
  await page.getByLabel('Department name').fill('Commercial Dept ' + suffix);
  await page.getByRole('button', { name: 'Add department' }).click();
  await expect(page.getByText(`Department ${deptCode} created.`)).toBeVisible();

  await page.getByRole('button', { name: 'Test definitions', exact: true }).click();
  for (const [code, name] of [
    [t1Code, 'Comm Assay One ' + suffix],
    [t2Code, 'Comm Assay Two ' + suffix],
  ]) {
    await page.getByLabel('Test code').fill(code);
    await page.getByLabel('Test name').fill(name);
    await page.getByLabel('Department').nth(1).selectOption({ label: `Commercial Dept ${suffix} (${deptCode})` });
    await page.getByRole('button', { name: 'Add inactive test' }).click();
    await expect(page.getByText(`Test ${code} created as inactive draft.`)).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: code });
    await row.getByRole('button', { name: 'Drafts' }).click();
    await page.getByLabel('Revision reason (required, max 500 characters)').fill('Draft for commercial test');
    await page.getByRole('button', { name: 'Save new draft revision' }).click();
    await expect(page.getByText(/Saved immutable draft revision #1/i)).toBeVisible();
    await page.getByRole('button', { name: 'Back to test definitions' }).click();
  }

  // Return to Masters
  await page.getByRole('button', { name: 'Back to workspace' }).click();
  await page.getByRole('button', { name: 'Masters', exact: true }).click();

  // 4. Package Master: create package, block duplicate test, save, reopen
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Package and Profile Master/ }).click();
  await expect(page.getByRole('heading', { name: 'Package and Profile Master (draft)' })).toBeVisible();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.getByLabel('Package code (immutable)').fill('PKG' + suffix);
  await page.getByLabel('Package name').fill('Wellness Panel ' + suffix);
  await page.getByLabel('Revision reason').fill('Initial panel');
  const testSelect = page.getByLabel('Add test revision');
  await testSelect.selectOption({ label: `${t1Code} · Comm Assay One ${suffix} (rev #1)` });
  await page.getByRole('button', { name: 'Add test' }).click();
  await expect(testSelect.getByRole('option', { name: new RegExp(`^${t1Code}.*already added`) })).toBeDisabled();
  await testSelect.selectOption({ label: `${t2Code} · Comm Assay Two ${suffix} (rev #1)` });
  await page.getByRole('button', { name: 'Add test' }).click();
  await page.getByRole('button', { name: 'Save package revision' }).click();
  await expect(page.getByText(/Saved package draft revision #1/i)).toBeVisible();

  // Reopen Package Master from server and save revision #2
  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Package and Profile Master/ }).click();
  await expect(page.getByText('PKG' + suffix)).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'PKG' + suffix }).getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Package name').fill('Wellness Panel v2 ' + suffix);
  await page.getByLabel('Revision reason').fill('Rename panel revision 2');
  await page.getByRole('button', { name: 'Save package revision' }).click();
  await expect(page.getByText(/Saved package draft revision #2/i)).toBeVisible();

  // Reopen Package Master and confirm both revisions persisted
  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Package and Profile Master/ }).click();
  await expect(page.getByText('Wellness Panel v2 ' + suffix)).toBeVisible();
  await page.getByRole('button', { name: 'Revision history (2)' }).click();
  await expect(page.getByText('Rename panel revision 2')).toBeVisible();
  await expect(page.getByText('Initial panel')).toBeVisible();

  // 5. Price Master: create category, org schedule, bulk save exact decimals, branch override
  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Rate Master/ }).click();
  await page.getByRole('button', { name: 'New category' }).click();
  await page.getByLabel('Category code').fill('WALK' + suffix);
  await page.getByLabel('Category name').fill('Walk-in ' + suffix);
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(page.getByText(`Category WALK${suffix} created.`)).toBeVisible();

  await page.getByRole('button', { name: 'New schedule' }).click();
  await page.getByLabel('Schedule code').fill('ORG' + suffix);
  await page.getByLabel('Schedule name').fill('Org Rates ' + suffix);
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: `Walk-in ${suffix} (WALK${suffix} · CUSTOMER)` });
  await page.getByLabel('Currency label').fill('INR');
  await page.getByRole('button', { name: 'Create schedule' }).click();
  await expect(page.getByText(`Rate schedule ORG${suffix} created.`)).toBeVisible();

  await page.getByLabel('Test branch 1').check();
  await page.getByRole('button', { name: 'Bulk edit' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Bulk revision for ORG${suffix}`) })).toBeVisible();
  const priceFromInput = page.getByRole('textbox', { name: /Effective from/i });
  const initialPriceFrom = await priceFromInput.inputValue();
  expect(initialPriceFrom).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  expect(initialPriceFrom).not.toMatch(/^2027-/);
  expect(Math.abs(Date.now() - Date.parse(initialPriceFrom))).toBeLessThan(120_000);
  await page.getByLabel(`Proposed amount for ${t1Code}`).fill('100.2500');
  await page.getByLabel(`Proposed amount for ${t2Code}`).fill('50.0000');
  await page.getByLabel(/Reason/i).first().fill('Initial org rates');
  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(/Saved draft revision #1/i)).toBeVisible();

  // Reopen Price Master from server, verify exact decimal persisted AND saved effectiveFrom preserved on edit
  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Rate Master/ }).click();
  await page.getByRole('button', { name: /Entries & inheritance/i }).click();
  await expect(page.getByText('100.2500')).toBeVisible();
  await page.getByRole('button', { name: 'Bulk edit' }).click();
  const reopenedPriceFrom = await page.getByRole('textbox', { name: /Effective from/i }).inputValue();
  expect(Date.parse(reopenedPriceFrom)).toBe(Date.parse(initialPriceFrom));
  await page.getByRole('button', { name: /Entries & inheritance/i }).click();

  // Create Branch 1 override schedule, override t1Code only, reopen & verify OVERRIDDEN vs INHERITED
  await page.getByRole('button', { name: 'New schedule' }).click();
  await page.getByLabel('Schedule scope').selectOption('BRANCH');
  await page.getByLabel('Schedule code').fill('BR1' + suffix);
  await page.getByLabel('Schedule name').fill('Branch Rates ' + suffix);
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: `Walk-in ${suffix} (WALK${suffix} · CUSTOMER)` });
  await page.getByLabel('Currency label').fill('INR');
  await page.getByRole('button', { name: 'Create schedule' }).click();
  await expect(page.getByText(`Rate schedule BR1${suffix} created.`)).toBeVisible();
  await page.getByRole('button', { name: 'Bulk edit' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Bulk revision for BR1${suffix}`) })).toBeVisible();
  await page.getByLabel(`Proposed amount for ${t1Code}`).fill('88.5000');
  await page.getByLabel(/Reason/i).first().fill('Branch 1 override');
  await page.getByRole('button', { name: 'Save new draft revision' }).click();
  await expect(page.getByText(new RegExp(`Saved draft revision #1 for BR1${suffix}`, 'i'))).toBeVisible();

  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Rate Master/ }).click();
  await page.getByRole('combobox', { name: 'Schedule', exact: true }).selectOption({ label: `BR1${suffix} · Branch Rates ${suffix} (Branch override · INR · rev #1)` });
  await page.getByRole('button', { name: /Entries & inheritance/i }).click();
  await expect(page.getByText('88.5000')).toBeVisible();
  await expect(page.getByText('50.0000')).toBeVisible();
  await expect(page.getByText(/Overridden: 1/)).toBeVisible();
  await expect(page.getByText(/Inherited: 1/)).toBeVisible();

  // 6. Discount Master: current UTC defaults, invalid interval rejected, BOUNDED_REPLACEMENT ceiling enforced, exact decimals & audit
  await page.getByRole('button', { name: '← Masters' }).click();
  await page.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Billing Settings/ }).click();
  await page.getByRole('button', { name: 'New discount definition' }).click();
  const discFromInput = page.getByRole('textbox', { name: /Effective from/i });
  const initialDiscFrom = await discFromInput.inputValue();
  expect(initialDiscFrom).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  expect(initialDiscFrom).not.toMatch(/^2027-/);
  expect(Math.abs(Date.now() - Date.parse(initialDiscFrom))).toBeLessThan(120_000);
  await page.getByLabel('Code', { exact: true }).fill('BND' + suffix);
  await page.getByRole('combobox', { name: /^Kind/ }).selectOption('FIXED_AMOUNT');
  await page.getByLabel('Name', { exact: true }).fill('Bounded Fix ' + suffix);
  await page.getByLabel('Org default max value').fill('50.00');
  await page.getByLabel('Unit', { exact: true }).fill('INR');
  await page.getByRole('combobox', { name: /^Branch override policy/ }).selectOption('BOUNDED_REPLACEMENT');
  await page.getByLabel('Org max override ceiling (required)').fill('120.00');
  await page.getByRole('checkbox', { name: 'Test branch 1' }).check();
  await page.getByLabel('Reason', { exact: true }).fill('Initial bounded cap');
  // Reversed interval rejected client-side before sending
  await page.getByRole('textbox', { name: /Effective until/i }).fill(initialDiscFrom);
  await page.getByRole('button', { name: 'Create discount' }).click();
  await expect(page.getByText(/End must follow start/i)).toBeVisible();
  await page.getByRole('textbox', { name: /Effective until/i }).fill('');
  await page.getByRole('button', { name: 'Create discount' }).click();
  await expect(page.getByText(new RegExp(`Created discount definition BND${suffix}`))).toBeVisible();
  const newDiscount = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'BND' + suffix, exact: true }) });
  await expect(newDiscount.getByRole('cell', { name: '50.00 INR', exact: true })).toBeVisible();
  await expect(newDiscount.getByRole('cell', { name: '120.00 INR', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Revise / Override' }).click();
  const reopenedDiscFrom = await page.getByRole('textbox', { name: /Effective from/i }).inputValue();
  expect(Date.parse(reopenedDiscFrom)).toBe(Date.parse(initialDiscFrom));
  await page.getByRole('combobox', { name: /^Target scope/ }).selectOption('BRANCH');
  await page.getByLabel(/Max value/i).fill('125.00');
  await page.getByLabel('Reason', { exact: true }).fill('Should exceed cap');
  await page.getByRole('button', { name: 'Save revision' }).click();
  await expect(page.getByText(/exceeds the organization-approved maximum override ceiling/i)).toBeVisible();

  await page.getByLabel(/Max value/i).fill('100.00');
  await page.getByLabel('Reason', { exact: true }).fill('Valid branch override');
  await page.getByRole('button', { name: 'Save revision' }).click();
  await expect(page.getByText(/Saved branch override revision #1/i)).toBeVisible();

  // Effective preview defaults to current UTC ISO (not hardcoded 2027); refresh via Use now so it is >= newly created effectiveFrom
  await page.getByRole('button', { name: 'Effective preview' }).click();
  const previewEventTime = await page.getByRole('textbox', { name: /Event time/i }).inputValue();
  expect(previewEventTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  expect(previewEventTime).not.toMatch(/^2027-/);
  expect(Math.abs(Date.now() - Date.parse(previewEventTime))).toBeLessThan(120_000);
  await page.getByRole('button', { name: 'Use now' }).click();
  await page.getByRole('button', { name: 'Evaluate effective limit' }).click();
  await expect(page.getByText('100.00 INR')).toBeVisible();

  await page.getByRole('button', { name: 'Audit history' }).click();
  await expect(page.getByText('DISCOUNT_DRAFT_CREATED')).toBeVisible();
  await expect(page.getByText('DISCOUNT_BRANCH_OVERRIDE_STAGED')).toBeVisible();

  // 7. Employee Management -> Discount restrictions (fresh MFA + self-relaxation guard)
  await page.getByRole('button', { name: 'Back to workspace' }).click();
  await page.getByRole('button', { name: 'Administration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Employees' })).toBeVisible();

  // Check self row cannot restrict itself
  const selfRow = page.getByRole('row').filter({ hasText: 'Test Commercial Admin' });
  await selfRow.getByRole('button', { name: 'Discount restrictions' }).click();
  await expect(page.getByText(/Self-restriction and self-relaxation are forbidden/i)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Restrict separate employee (Test Employee)
  const empRow = page.getByRole('row').filter({ hasText: 'Test Employee' });
  await empRow.getByRole('button', { name: 'Discount restrictions' }).click();
  // Re-verify MFA with fresh TOTP (since context selection cleared initial login TOTP)
  await page.getByRole('button', { name: 'Re-verify authenticator' }).click();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Authenticator code').fill(totpFor(password, ':commercial', 1));
  await page.getByRole('button', { name: 'Verify MFA' }).click();
  await expect(page.getByText(/Authenticator verified/i)).toBeVisible();

  // Confirm Valid from defaults to current UTC ISO time (not hardcoded 2026-01-01T00:00:00Z)
  const validFromInput = page.getByRole('textbox', { name: /Valid from/i });
  const initialValidFrom = await validFromInput.inputValue();
  expect(initialValidFrom).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  expect(initialValidFrom).not.toBe('2026-01-01T00:00:00Z');
  expect(Math.abs(Date.now() - Date.parse(initialValidFrom))).toBeLessThan(120_000);

  await page.getByLabel(/Max ceiling/i).fill('15.00');
  const restrictionReason = 'Live restriction test ' + suffix;
  await page.getByLabel('Reason', { exact: true }).fill(restrictionReason);
  await page.getByRole('button', { name: 'Add restriction' }).click();
  await expect(page.getByText(/Discount ceiling restriction added/i)).toBeVisible();
  const restrictionRow = page.getByRole('row').filter({
    has: page.getByRole('cell', { name: restrictionReason, exact: true }),
  });
  await expect(restrictionRow.getByRole('cell', { name: '15.00 INR', exact: true })).toBeVisible();

  // Revoke restriction
  await restrictionRow.getByRole('button', { name: 'Revoke', exact: true }).click();
  await page.getByLabel('Revocation reason').fill('Live revocation test');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByText(/Discount restriction revoked/i)).toBeVisible();
  await expect(restrictionRow.getByRole('cell', { name: 'Revoked' })).toBeVisible();

  // Accept unsaved-change prompt when leaving the Administration restriction panel
  page.once('dialog', d => d.accept());
  // 8. Sign out and sign in as package-only user -> sees ONLY Package Master and NO prices!
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByLabel('Username').fill('browser-package-only');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Test branch 1' });
  await page.getByText('Open workspace').click();
  await page.getByRole('button', { name: 'Masters', exact: true }).click();
  const pkgAreas = page.getByRole('navigation', { name: 'Masters areas' });
  await expect(pkgAreas.getByRole('button')).toHaveCount(1);
  await expect(pkgAreas.getByRole('button', { name: /Package and Profile Master/ })).toBeVisible();
  await pkgAreas.getByRole('button', { name: /Package and Profile Master/ }).click();
  await expect(page.getByText(/Proposed draft prices are hidden/i)).toBeVisible();
});
