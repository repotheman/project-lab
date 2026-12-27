import { createHash, createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

function currentTotpStep(): number {
  return Math.floor(Date.now() / 1000 / 30);
}

function totpAtStep(password: string, suffix: string, step: number): string {
  const secret = createHash('sha256').update(password + suffix).digest();
  const counter = BigInt(step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(counter);
  const hmac = createHmac('sha1', secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}

async function signInAtStep(page: Page, baseUrl: string, username: string, password: string, branchLabel: string, totpSuffix: string, step: number) {
  await page.goto(baseUrl + '/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const usedStep=Math.max(step,currentTotpStep()-(Date.now()%30000>27000 ? 0 : 1));
  await page.getByLabel('Authenticator code').fill(totpAtStep(password, totpSuffix, usedStep));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: branchLabel });
  await page.getByText('Open workspace').click();
  await expect(page.getByRole('heading', { name: branchLabel })).toBeVisible();
  return usedStep;
}

/**
 * SR-07: Complete visible workstation permission assignment & revocation acceptance
 * for Decision A & B codes through Administration -> Employees -> Manage Access.
 * ZERO page.evaluate(), ZERO direct API mutations, ZERO manual SQL.
 */
test('SR-07 visible Manage Access assignment, exercise, and immediate revocation for Decision A & B permissions', async ({ browser, baseURL }) => {
  const password = process.env.LAB_TEST_PASSWORD;
  if (!password || !baseURL) throw new Error('Seed the isolated Phase 5 integrated stack');

  const ownerCtx = await browser.newContext({ baseURL });
  const ownerPage = await ownerCtx.newPage();
  const empCtx = await browser.newContext({ baseURL });
  const empPage = await empCtx.newPage();

  try {
    // 1–4. Sign in as authorized administrator -> Administration -> Employees -> Manage Access.
    const ownerStep1 = await signInAtStep(ownerPage, baseURL, 'p5-owner', password, 'Integrated Branch A1', ':p5owner', currentTotpStep()-1);
    await ownerPage.getByRole('button', { name: 'Administration', exact: true }).click();
    await ownerPage.getByRole('button', { name: 'Employees', exact: true }).click();
    await ownerPage.getByRole('row').filter({ hasText: 'Phase 5 Settings Target' }).getByRole('button', { name: 'Manage Access', exact: true }).click();
    await expect(ownerPage.getByRole('heading', { name: /Manage Access · Phase 5 Settings Target/ })).toBeVisible();

    // 5. Locate each of the 4 Decision A/B permissions in Effective permissions; verify all start "Not granted".
    const searchBox = ownerPage.getByLabel('Search effective permissions');
    const codes = ['billing.settings.read', 'billing.settings.manage', 'turnaround.read', 'turnaround.manage'] as const;
    for (const code of codes) {
      await searchBox.fill(code);
      const row = ownerPage.getByRole('row').filter({ hasText: code });
      await expect(row).toBeVisible();
      await expect(row).toContainText('Not granted');
    }

    // 8. Complete fresh MFA via visible Re-verify MFA prompt before mutating access.
    await ownerPage.getByRole('button', { name: 'Re-verify MFA' }).click();
    await ownerPage.getByLabel('Password', { exact: true }).fill(password);
    await ownerPage.getByLabel('Authenticator code').fill(totpAtStep(password, ':p5owner', Math.max(ownerStep1 + 1, currentTotpStep() - 1)));
    await ownerPage.getByRole('button', { name: 'Verify MFA' }).click();
    await expect(ownerPage.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();

    // 6. Assign ordinary permissions (ORG and Branch A1) with Protected assignment mode UNCHECKED.
    await ownerPage.getByRole('button', { name: 'Additional permissions', exact: true }).click();
    const protectedBox = ownerPage.getByRole('checkbox', { name: /Protected assignment mode/i });
    await expect(protectedBox).not.toBeChecked();

    const grantViaUi = async (scopeValue: 'ORG' | 'BRANCH', code: string) => {
      await ownerPage.getByRole('combobox', { name: 'Scope' }).selectOption(scopeValue);
      await ownerPage.getByRole('combobox', { name: /^Permission \(/ }).selectOption(code);
      await ownerPage.getByLabel('Reason', { exact: true }).fill(`SR-07 visible grant ${code} ${scopeValue}`);
      await ownerPage.getByRole('button', { name: 'Add individual grant' }).click();
      await expect(ownerPage.getByText(`Granted ${code} to Phase 5 Settings Target.`)).toBeVisible();
    };

    for (const code of ['turnaround.read', 'turnaround.manage', 'billing.settings.read'] as const) {
      await grantViaUi('ORG', code);
      await grantViaUi('BRANCH', code);
    }

    // Confirm protected billing.settings.manage is NOT offered until Protected assignment mode is enabled.
    await ownerPage.getByRole('combobox', { name: 'Scope' }).selectOption('ORG');
    await expect(ownerPage.getByRole('combobox', { name: /^Permission \(/ }).locator('option[value="billing.settings.manage"]')).toHaveCount(0);

    // 7 & 9. Enter Protected assignment mode and assign protected billing.settings.manage (ORG + BRANCH).
    await protectedBox.check();
    await grantViaUi('ORG', 'billing.settings.manage');
    await grantViaUi('BRANCH', 'billing.settings.manage');

    // 10. Inspect Effective permissions: confirm all 4 codes show Allowed.
    await ownerPage.getByRole('button', { name: 'Effective permissions', exact: true }).click();
    for (const code of codes) {
      await searchBox.fill(code);
      const row = ownerPage.getByRole('row').filter({ hasText: code });
      await expect(row).toContainText('Allowed');
    }

    // 11–13. Sign in as employee, open authorized Settings, save and reopen permitted draft settings.
    const empStep1 = await signInAtStep(empPage, baseURL, 'p5-settings', password, 'Integrated Branch A1', ':p5settings', currentTotpStep()-1);
    await empPage.getByRole('button', { name: 'Settings', exact: true }).click();
    await empPage.getByRole('button', { name: 'Turnaround settings' }).click();
    await empPage.getByLabel('Duration', { exact: true }).fill('24');
    await empPage.getByLabel('Change reason').fill('SR-07 org turnaround default');
    await empPage.getByRole('button', { name: 'Save organization turnaround default' }).click();
    await expect(empPage.getByText(/Saved organization turnaround default revision #1/)).toBeVisible();

    await empPage.getByLabel('Branch duration').fill('12');
    await empPage.getByLabel('Override reason').fill('SR-07 branch turnaround override');
    await empPage.getByRole('button', { name: 'Save branch turnaround override' }).click();
    await expect(empPage.getByText(/Saved Integrated Branch A1 turnaround override revision #1/)).toBeVisible();

    await empPage.getByRole('button', { name: '← Settings' }).click();
    await empPage.getByRole('button', { name: 'Billing settings' }).click();
    await empPage.getByRole('button', { name: 'Verify MFA for writes' }).click();
    await empPage.getByLabel('Password', { exact: true }).fill(password);
    const empStep2 = Math.max(empStep1 + 1, currentTotpStep() - 1);
    await empPage.getByLabel('Authenticator code').fill(totpAtStep(password, ':p5settings', empStep2));
    await empPage.getByRole('button', { name: 'Verify MFA' }).click();
    await expect(empPage.getByText(/Fresh MFA verified/)).toBeVisible();

    await empPage.getByLabel('Permit branch-level billing settings overrides').check();
    await empPage.getByLabel('Estimate label',{exact:true}).fill('Synthetic organization estimate');
    await empPage.getByLabel('Proposed estimate validity duration').fill('12');
    await empPage.getByLabel('Estimate validity unit').selectOption('HOURS');
    await empPage.getByLabel('Change reason (required)').fill('SR-07 org billing draft');
    await empPage.getByRole('button', { name: 'Save organization billing settings' }).click();
    await expect(empPage.getByText(/Saved organization billing settings revision #1/)).toBeVisible();

    await empPage.getByLabel('Estimate note (optional)').fill('SR-07 branch billing draft');
    await empPage.getByLabel('Estimate label',{exact:true}).fill('Synthetic branch estimate');
    await empPage.getByLabel('Change reason (required)').fill('SR-07 branch billing override');
    await empPage.getByRole('button', { name: 'Save Integrated Branch A1 billing override' }).click();
    await expect(empPage.getByText(/Saved Integrated Branch A1 billing settings override revision #1/)).toBeVisible();

    // Reopen saved Billing settings to confirm persistence.
    await empPage.getByRole('button', { name: '← Settings' }).click();
    await empPage.getByRole('button', { name: 'Billing settings' }).click();
    await expect(empPage.getByText(/Effective scope for Integrated Branch A1: BRANCH_OVERRIDE/)).toBeVisible();
    await expect(empPage.getByLabel('Estimate label',{exact:true})).toHaveValue('Synthetic branch estimate');
    await expect(empPage.getByLabel('Proposed estimate validity duration')).toHaveValue('12');
    await expect(empPage.getByLabel('Estimate validity unit')).toHaveValue('HOURS');
    if (process.env.LAB_RECEPTION_SETTINGS_ACCEPTANCE==='true') {
      const stale=await empCtx.newPage();
      await stale.goto(baseURL+'/workspace');
      await stale.getByRole('button',{name:'Settings',exact:true}).click();
      await stale.getByRole('button',{name:'Billing settings'}).click();
      await expect(stale.getByLabel('Estimate label',{exact:true})).toHaveValue('Synthetic branch estimate');
      await stale.getByLabel('Change reason (required)').fill('Synthetic stale parent request');
      // Keep the older form's data in place while a different tab changes the parent.
      await stale.route('**/api/v1/billing/settings**',route=>{
        if(route.request().method()==='GET') return route.abort();
        return route.continue();
      });
      await empPage.getByLabel('Estimate label',{exact:true}).fill('Synthetic organization estimate');
      await empPage.getByLabel('Change reason (required)').fill('Advance the synthetic organization revision');
      await empPage.getByRole('button',{name:'Save organization billing settings'}).click();
      await expect(empPage.getByText(/Saved organization billing settings revision #2/)).toBeVisible();
      const staleReply=stale.waitForResponse(response=>response.request().method()==='POST' &&
        response.url().endsWith('/billing/settings/branch'));
      await stale.getByRole('button',{name:'Save Integrated Branch A1 billing override'}).click();
      const rejected=await staleReply;
      expect(rejected.status()).toBe(409);
      expect((await rejected.json()).code).toBe('BILLING_SETTINGS_PARENT_STALE');
      await stale.close();
    }
    await empPage.getByLabel('Change reason (required)').fill('Return to the synthetic organization proposal');
    await empPage.getByRole('button',{name:'Restore organization inheritance'}).click();
    await expect(empPage.getByText(/Restored organization billing settings inheritance/)).toBeVisible();
    await expect(empPage.getByLabel('Estimate label',{exact:true})).toHaveValue('Synthetic organization estimate');
    if (process.env.LAB_RECEPTION_SETTINGS_ACCEPTANCE==='true') {
      await empPage.getByRole('button',{name:'Back to workspace',exact:true}).click();
      await empPage.getByRole('button',{name:'Change location',exact:true}).click();
      await empPage.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Integrated Branch A2'});
      await empPage.getByText('Open workspace').click();
      await empPage.getByRole('button',{name:'Settings',exact:true}).click();
      await empPage.getByRole('button',{name:'Billing settings'}).click();
      await expect(empPage.getByText(/Effective scope for Integrated Branch A2: ORGANIZATION_DEFAULT/)).toBeVisible();
      await expect(empPage.getByLabel('Estimate label',{exact:true})).toHaveValue('Synthetic organization estimate');
      await empPage.getByRole('button',{name:'Back to workspace',exact:true}).click();
      await empPage.getByRole('button',{name:'Change location',exact:true}).click();
      await empPage.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Integrated Branch A1'});
      await empPage.getByText('Open workspace').click();
      await empPage.getByRole('button',{name:'Settings',exact:true}).click();
      await empPage.getByRole('button',{name:'Billing settings'}).click();
    }

    // 14. Revoke all 4 permissions strictly through visible Manage Access -> Additional permissions UI.
    await ownerPage.getByRole('button', { name: 'Additional permissions', exact: true }).click();
    await protectedBox.check();
    for (const code of codes) {
      while (true) {
        const activeRow = ownerPage.getByRole('row')
          .filter({ hasText: code })
          .filter({ has: ownerPage.getByRole('cell', { name: 'Active', exact: true }) })
          .first();
        if ((await activeRow.count()) === 0) break;
        await activeRow.getByRole('button', { name: 'Revoke', exact: true }).click();
        await activeRow.getByLabel('Revocation reason').fill(`SR-07 visible revoke ${code}`);
        await activeRow.getByRole('button', { name: 'Confirm', exact: true }).click();
        await expect(ownerPage.getByText(`Revoked individual grant ${code}. Active sessions revoked.`)).toBeVisible();
      }
    }

    // Confirm Effective permissions now shows "Not granted" for all 4 codes.
    await ownerPage.getByRole('button', { name: 'Effective permissions', exact: true }).click();
    for (const code of codes) {
      await searchBox.fill(code);
      const row = ownerPage.getByRole('row').filter({ hasText: code });
      await expect(row).toContainText('Not granted');
    }

    // 15. Immediate enforcement against the still-open employee session.
    const staleWritePromise = empPage.waitForResponse(r =>
      r.request().method() === 'POST' && r.url().endsWith('/api/v1/billing/settings/organization'));
    await empPage.getByLabel('Change reason (required)').fill('Should be rejected after visible revoke');
    await empPage.getByRole('button', { name: 'Save organization billing settings' }).click();
    const staleWrite = await staleWritePromise;
    expect([401, 403, 409]).toContain(staleWrite.status());

    // 16. Verify unauthorized backend operations are rejected on the invalidated session AND after fresh sign-in.
    const invalidatedTat = await empCtx.request.get(`${baseURL}/api/v1/catalog/turnaround-settings`);
    const invalidatedBill = await empCtx.request.get(`${baseURL}/api/v1/billing/settings`);
    expect([401, 403]).toContain(invalidatedTat.status());
    expect([401, 403]).toContain(invalidatedBill.status());

    const freshCtx = await browser.newContext({ baseURL });
    const freshPage = await freshCtx.newPage();
    try {
      const empStep3 = Math.max(empStep2 + 1, currentTotpStep() - 1);
      await signInAtStep(freshPage, baseURL, 'p5-settings', password, 'Integrated Branch A1', ':p5settings', empStep3);
      await expect(freshPage.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
      const freshMe = await (await freshCtx.request.get(`${baseURL}/api/v1/me`)).json();
      const deniedTat = await freshCtx.request.get(`${baseURL}/api/v1/catalog/turnaround-settings`, {
        headers: { 'X-Context-Revision': freshMe.contextRevision },
      });
      const deniedBill = await freshCtx.request.get(`${baseURL}/api/v1/billing/settings`, {
        headers: { 'X-Context-Revision': freshMe.contextRevision },
      });
      expect(deniedTat.status()).toBe(403);
      expect(deniedBill.status()).toBe(403);
    } finally {
      await freshCtx.close();
    }
  } finally {
    await ownerCtx.close();
    await empCtx.close();
  }
});
