import { createHash, createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

async function scoped(page: Page, path: string, body?: object, revision?: string) {
  return page.evaluate(async ({ path, body, revision }) => {
    const context = revision ?? (await (await fetch('/api/v1/me')).json()).contextRevision;
    const headers: Record<string, string> = { 'X-Context-Revision': context };
    if (body) {
      const { token } = await (await fetch('/api/v1/auth/csrf')).json();
      Object.assign(headers, {
        'X-CSRF-TOKEN': token,
        'Idempotency-Key': crypto.randomUUID(),
        'Content-Type': 'application/json',
      });
    }
    const result = await fetch('/api/v1/' + path, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: result.status, json: await result.json().catch(() => null) };
  }, { path, body, revision });
}

function totpFor(password: string, suffix: string, stepOffset = 0): string {
  const secret = createHash('sha256').update(password + suffix).digest();
  const step = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 15;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

test('D-7 Option C real-browser acceptance scenarios A–E', async ({ browser }) => {
  test.setTimeout(180_000);
  const configuredPassword = process.env.LAB_TEST_PASSWORD;
  if (!configuredPassword) throw new Error('LAB_TEST_PASSWORD is required');
  const password = configuredPassword;
  const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:18080';

  const ownerCtx = await browser.newContext({ baseURL });
  const ownerPage = await ownerCtx.newPage();

  // Helper to re-verify MFA inline whenever prompted
  const maybeReauth = async (page: typeof ownerPage, offset: number) => {
    const verifyBtn = page.getByRole('button', { name: 'Verify MFA' });
    if (await verifyBtn.isVisible().catch(() => false)) {
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByLabel('Authenticator code').fill(totpFor(password, ':d7owner', offset));
      await verifyBtn.click();
      await expect(page.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();
    }
  };

  // Sign in as verified sole administrator (ZERO patient/price/discount/package exercise grants!)
  await ownerPage.goto('/login');
  await ownerPage.getByLabel('Username').fill('d7-owner');
  await ownerPage.getByLabel('Password', { exact: true }).fill(password);
  await ownerPage.getByLabel('Authenticator code').fill(totpFor(password, ':d7owner', 0));
  await ownerPage.getByRole('button', { name: 'Sign in' }).click();
  await ownerPage.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: 'Branch A' });
  await ownerPage.getByText('Open workspace').click();

  // Confirm owner has NO operational Patients or Masters buttons!
  await expect(ownerPage.getByRole('button', { name: 'Patients', exact: true })).toHaveCount(0);
  await expect(ownerPage.getByRole('button', { name: 'Masters', exact: true })).toHaveCount(0);

  // Open Administration -> Employees
  await ownerPage.getByRole('button', { name: 'Administration', exact: true }).click();
  await ownerPage.getByRole('button', { name: 'Employees', exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Employees' })).toBeVisible();

  async function enroll(name: string, login: string, proof: string) {
    await ownerPage.getByRole('button', { name: 'Add employee' }).click();
    await ownerPage.getByLabel('Display name').fill(name);
    await ownerPage.getByLabel('Staff login').fill(login);
    await ownerPage.getByLabel('Verification reference').fill(proof);
    await ownerPage.getByRole('button', { name: 'Enroll employee' }).click();
    await expect(ownerPage.getByRole('row').filter({ hasText: name })).toBeVisible();
  }
  await enroll('D7 Enrolled Staff', 'd7-enrolled', '11111111-1111-4111-8111-111111111111');
  await enroll('D7 Alt Account', 'd7-alt-owner', '22222222-2222-4222-8222-222222222222');
  const directory = (await scoped(ownerPage, 'employees')).json;
  const membership = (login: string) => directory.items.find((row: { login: string }) => row.login === login).id;
  const alphaId = membership('d7-staff-a');
  const ownerId = membership('d7-owner');
  const altId = membership('d7-alt-owner');
  const ownerSession = (await scoped(ownerPage, 'me')).json;
  const branchA = ownerSession.branchId;
  const protectedWithoutFreshMfa = await scoped(ownerPage, 'access/employees/' + alphaId + '/grants', {
    code: 'price.manage', protectedMode: true, reason: 'Previous branch MFA context',
  });
  expect(protectedWithoutFreshMfa.status).toBe(403);
  expect(protectedWithoutFreshMfa.json.code).toBe('FRESH_MFA_REQUIRED');

  // Open Roles & Permissions (automatically renders D-7 RolesPermissions!)
  await ownerPage.getByRole('button', { name: 'Roles', exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Roles & Permissions' })).toBeVisible();
  await ownerPage.getByRole('button', { name: 'Re-verify MFA' }).click();
  await maybeReauth(ownerPage, 1);

  // Create custom role (ordinary permissions only)
  await ownerPage.getByRole('button', { name: 'Create role' }).click();
  await ownerPage.getByLabel('Role name').fill('Reception Desk D7');
  await ownerPage.getByLabel('Description (optional)').fill('Ordinary reception duties');
  await ownerPage.getByRole('checkbox', { name: /\(patient\.read\b/ }).check();
  await ownerPage.getByRole('checkbox', { name: /\(patient\.create\b/ }).check();
  await ownerPage.getByLabel('Change reason').fill('Scenario A custom role');
  await ownerPage.getByRole('button', { name: 'Save role' }).click();
  await expect(ownerPage.getByText('Created custom role Reception Desk D7.')).toBeVisible();

  // Assign custom role to d7-enrolled at Branch A via Manage Access
  await ownerPage.getByRole('button', { name: 'Employees', exact: true }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'D7 Enrolled Staff' }).getByRole('button', { name: 'Manage Access' }).click();
  await ownerPage.getByRole('button', { name: 'Branch access' }).click();
  await ownerPage.getByLabel('Change reason').fill('Assign Branch A');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('row').filter({ hasText: 'Branch A' }).getByRole('button', { name: 'Assign branch' }).click();
  await expect(ownerPage.getByText('Branch access granted for Branch A.')).toBeVisible();

  await ownerPage.getByRole('button', { name: 'Assigned roles' }).click();
  await ownerPage.getByLabel(/Reception Desk D7/).first().check();
  await ownerPage.getByLabel('Change reason').first().fill('Assign custom role');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('button', { name: 'Save branch roles' }).click();
  await expect(ownerPage.getByText(/Branch roles updated for D7 Enrolled Staff/i)).toBeVisible();

  // Verify newly enrolled employee can sign in & use Patients (but NOT Administration/Masters!)
  const enrolledCtx = await browser.newContext({ baseURL });
  const enrolledPage = await enrolledCtx.newPage();
  await enrolledPage.goto('/login');
  await enrolledPage.getByLabel('Username').fill('d7-enrolled');
  await enrolledPage.getByLabel('Password', { exact: true }).fill(password);
  await enrolledPage.getByRole('button', { name: 'Sign in' }).click();
  // Single assigned branch (Branch A) auto-opens the workspace without a branch picker.
  await expect(enrolledPage.getByRole('button', { name: 'Patients', exact: true })).toBeVisible();
  await expect(enrolledPage.getByRole('button', { name: 'Administration', exact: true })).toHaveCount(0);
  await expect(enrolledPage.getByRole('button', { name: 'Masters', exact: true })).toHaveCount(0);
  // Backend rejects unauthorized commercial endpoint with real X-Context-Revision (strict 403!)
  const deniedPrice = await enrolledPage.evaluate(async () => {
    const me = await fetch('/api/v1/me').then(r => r.json());
    return fetch('/api/v1/catalog/price-drafts/schedules', {
      headers: { 'X-Context-Revision': me.contextRevision },
    }).then(r => r.status);
  });
  expect(deniedPrice).toBe(403);
  await enrolledCtx.close();

  // --- Scenario E (self-escalation check on alternate same-person account!) ---
  await ownerPage.getByRole('button', { name: 'Cancel', exact: true }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'D7 Alt Account' }).getByRole('button', { name: 'Manage Access' }).click();
  await expect(ownerPage.getByText(/Viewing your own access \(read-only\)/i)).toBeVisible();
  const indirect = await scoped(ownerPage, 'access/employees/' + altId + '/grants', {
    branchId: branchA, code: 'patient.create', protectedMode: false, reason: 'Attempt hidden alternate grant',
  });
  expect(indirect.status).toBe(403);
  expect(indirect.json.code).toBe('SELF_TARGET_FORBIDDEN');

  // --- Scenario B: Commercial Masters assignment without owner exercise, employee saves draft, immediate revocation ---
  await ownerPage.getByRole('button', { name: 'Cancel', exact: true }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'D7 Staff Alpha' }).getByRole('button', { name: 'Manage Access' }).click();
  // Assign Branch A & Branch B for Scenarios B & C
  await ownerPage.getByRole('button', { name: 'Branch access' }).click();
  await ownerPage.getByLabel('Change reason').fill('Enable Branch A');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('row').filter({ hasText: 'Branch A' }).getByRole('button', { name: 'Assign branch' }).click();
  await expect(ownerPage.getByText('Branch access granted for Branch A.')).toBeVisible();
  await ownerPage.getByLabel('Change reason').fill('Enable Branch B');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('row').filter({ hasText: 'Branch B' }).getByRole('button', { name: 'Assign branch' }).click();
  await expect(ownerPage.getByText('Branch access granted for Branch B.')).toBeVisible();

  // Assign Reception Desk D7 to BOTH Branch A and Branch B (sets up Scenario C!)
  await ownerPage.getByRole('button', { name: 'Assigned roles' }).click();
  await ownerPage.getByLabel(/Reception Desk D7/).first().check();
  await ownerPage.getByLabel('Change reason').first().fill('Bind Alpha A');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('button', { name: 'Save branch roles' }).click();
  await expect(ownerPage.getByText(/Branch roles updated for D7 Staff Alpha at Branch A/i)).toBeVisible();
  await ownerPage.getByLabel('Branch view').selectOption({ label: 'Branch B' });
  await ownerPage.getByLabel(/Reception Desk D7/).first().check();
  await ownerPage.getByLabel('Change reason').first().fill('Bind Alpha B');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('button', { name: 'Save branch roles' }).click();
  await expect(ownerPage.getByText(/Branch roles updated for D7 Staff Alpha at Branch B/i)).toBeVisible();

  // Grant org-scoped price.read + protected price.manage to D7 Staff Alpha
  await ownerPage.getByRole('button', { name: 'Additional permissions' }).click();
  await ownerPage.getByRole('combobox', { name: 'Scope' }).selectOption('ORG');
  await ownerPage.getByRole('combobox', { name: /^Permission \(/ }).selectOption('price.read');
  await ownerPage.getByLabel('Reason').fill('Scenario B price.read');
  await ownerPage.getByRole('button', { name: 'Add individual grant' }).click();
  await expect(ownerPage.getByText('Granted price.read to D7 Staff Alpha.')).toBeVisible();
  await ownerPage.getByLabel(/Protected assignment mode/i).check();
  await ownerPage.getByRole('combobox', { name: 'Scope' }).selectOption('ORG');
  await ownerPage.getByRole('combobox', { name: /^Permission \(/ }).selectOption('price.manage');
  await ownerPage.getByLabel('Reason').fill('Scenario B protected price.manage');
  await ownerPage.getByRole('button', { name: 'Add individual grant' }).click();
  await expect(ownerPage.getByText('Granted price.manage to D7 Staff Alpha.')).toBeVisible();
  const commercial = [
    { code: 'package.read', protectedMode: false, route: 'catalog/package-drafts' },
    { code: 'discount.read', protectedMode: false, route: 'billing/discount-drafts' },
    { code: 'package.manage', protectedMode: false },
    { code: 'discount.manage', protectedMode: true },
  ];
  const commercialGrants = [];
  for (const { code, protectedMode } of commercial) {
    const grant = await scoped(ownerPage, 'access/employees/' + alphaId + '/grants', {
      code, protectedMode, reason: 'Synthetic commercial assignment',
    });
    expect(grant.status).toBe(201);
    commercialGrants.push({ id: grant.json.id, protectedMode });
  }

  // --- Scenario C: Restrict patient.create in Branch A ONLY; verify explanation, A denied, B allowed ---
  await ownerPage.getByLabel('Branch view').selectOption({ label: 'Branch A' });
  await ownerPage.getByRole('button', { name: 'Permission restrictions' }).click();
  await ownerPage.getByRole('combobox', { name: 'Scope' }).selectOption('BRANCH');
  await ownerPage.getByRole('combobox', { name: 'Permission to DENY' }).selectOption('patient.create');
  await ownerPage.getByLabel('Reason').fill('Scenario C Branch A block');
  await ownerPage.getByRole('button', { name: 'Add DENY restriction' }).click();
  await expect(ownerPage.getByText(/Added explicit DENY on patient\.create/i)).toBeVisible();

  // Inspect effective permissions at Branch A (Denied) and Branch B (Allowed)
  await ownerPage.getByRole('button', { name: 'Effective permissions' }).click();
  await expect(ownerPage.getByRole('row').filter({ hasText: 'patient.create' })).toContainText('Denied');
  await expect(ownerPage.getByRole('row').filter({ hasText: 'patient.create' })).toContainText('Branch DENY');
  await ownerPage.getByLabel('Branch view').selectOption({ label: 'Branch B' });
  await expect(ownerPage.getByRole('row').filter({ hasText: 'patient.create' })).toContainText('Allowed');

  // Sign in as D7 Staff Alpha in a separate browser context (Price Master + Scenario C)
  const alphaCtx = await browser.newContext({ baseURL });
  const alphaPage = await alphaCtx.newPage();
  async function signInAlpha(branch: string, otpOffset: number) {
    await alphaPage.goto('/login');
    await alphaPage.getByLabel('Username').fill('d7-staff-a');
    await alphaPage.getByLabel('Password', { exact: true }).fill(password);
    await alphaPage.getByLabel('Authenticator code').fill(totpFor(password, ':d7staffa', otpOffset));
    await alphaPage.getByRole('button', { name: 'Sign in' }).click();
    await chooseBranch(branch);
  }
  async function chooseBranch(branch: string) {
    await alphaPage.getByRole('combobox', { name: 'Branch', exact: true }).selectOption({ label: branch });
    await alphaPage.getByText('Open workspace').click();
    await expect(alphaPage.getByRole('button', { name: 'Patients', exact: true })).toBeVisible();
  }
  async function createPatient(name: string, date: string) {
    await alphaPage.getByRole('button', { name: 'Patients', exact: true }).click();
    await alphaPage.getByRole('button', { name: 'Register patient' }).click();
    await alphaPage.getByLabel('Full name').fill(name);
    await alphaPage.getByLabel('Birth date').fill(date);
    await alphaPage.getByRole('button', { name: 'Save patient' }).click();
    await expect(alphaPage.getByRole('heading', { name })).toBeVisible();
  }
  await signInAlpha('Branch A', 0);
  await alphaPage.getByRole('button', { name: 'Patients', exact: true }).click();
  await expect(alphaPage.getByRole('button', { name: 'Register patient' })).toHaveCount(0);
  const synthetic = Date.now().toString().slice(-9);
  const denied = await scoped(alphaPage, 'patients', {
    fullName: 'Denied D7 ' + synthetic, birthDate: '1990-01-01', contacts: [],
  });
  expect(denied.status).toBe(403);
  for (const { route } of commercial) {
    if (route) expect((await scoped(alphaPage, route)).status).toBe(200);
  }
  const staleTab = await alphaCtx.newPage();
  await staleTab.goto('/login');
  const staleRevision = (await scoped(staleTab, 'me')).json.contextRevision;
  await alphaPage.getByRole('button', { name: '← Workspace' }).click();
  await alphaPage.getByRole('button', { name: /change location/i }).click();
  await chooseBranch('Branch B');
  expect((await scoped(staleTab, 'patients', {
    fullName: 'Stale D7 ' + synthetic, birthDate: '1990-01-01', contacts: [],
  }, staleRevision)).status).toBe(409);
  await createPatient('Synthetic D7 Branch B ' + synthetic, '1991-02-01');
  await alphaPage.getByRole('button', { name: '← Workspace' }).click();

  // Verify Scenario B: Alpha opens Masters -> Rate Master, creates category & schedule, saves & reopens
  await alphaPage.getByRole('button', { name: 'Masters', exact: true }).click();
  await alphaPage.getByRole('navigation', { name: 'Masters areas' }).getByRole('button', { name: /Rate Master/ }).click();
  await alphaPage.getByRole('button', { name: 'New category' }).click();
  await alphaPage.getByLabel('Category code').fill('D7CAT');
  await alphaPage.getByLabel('Category name').fill('D7 Walkin');
  await alphaPage.getByRole('button', { name: 'Create category' }).click();
  await expect(alphaPage.getByText('Category D7CAT created.')).toBeVisible();
  await alphaPage.getByRole('button', { name: 'New schedule' }).click();
  await alphaPage.getByLabel('Schedule code').fill('D7ORG');
  await alphaPage.getByLabel('Schedule name').fill('D7 Org List');
  const category = alphaPage.getByRole('combobox', { name: 'Category', exact: true });
  await category.selectOption({ label: await category.getByRole('option', { name: /D7 Walkin/ }).innerText() });
  await alphaPage.getByLabel('Currency label').fill('INR');
  await alphaPage.getByRole('button', { name: 'Create schedule' }).click();
  await expect(alphaPage.getByText('Rate schedule D7ORG created.')).toBeVisible();
  // Reload from backend and confirm the saved draft schedule reopens!
  await alphaPage.getByRole('button', { name: 'Reload prices' }).click();
  await expect(alphaPage.getByRole('combobox', { name: 'Schedule' }).locator('option:checked')).toContainText(/D7ORG.*D7 Org List/);

  // Owner revokes price.manage immediately -> Alpha's existing session MUST lose access (401)!
  await ownerPage.getByRole('button', { name: 'Additional permissions' }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'price.manage' }).getByRole('button', { name: 'Revoke' }).click();
  await ownerPage.getByLabel('Revocation reason').fill('Scenario B immediate revoke');
  await ownerPage.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(ownerPage.getByText('Revoked individual grant price.manage. Active sessions revoked.')).toBeVisible();

  const revokedStatus = await alphaPage.evaluate(async () => {
    const me = await fetch('/api/v1/me').then(r => r.status);
    return me;
  });
  expect(revokedStatus).toBe(401);
  for (const { id, protectedMode } of commercialGrants) {
    expect((await scoped(ownerPage, 'access/grants/' + id + '/revoke', {
      expectedVersion: 0, protectedMode, reason: 'Revoke synthetic commercial grant',
    })).status).toBe(200);
  }

  // Restore by removing Scenario C restriction and verifying restored effective explanation
  await ownerPage.getByLabel('Branch view').selectOption({ label: 'Branch A' });
  await ownerPage.getByRole('button', { name: 'Permission restrictions' }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'patient.create' }).getByRole('button', { name: 'Remove restriction' }).click();
  await ownerPage.getByLabel('Removal reason').fill('Scenario C restore');
  await ownerPage.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(ownerPage.getByText('Removed restriction on patient.create. Active sessions revoked.')).toBeVisible();
  await ownerPage.getByRole('button', { name: 'Effective permissions' }).click();
  await expect(ownerPage.getByRole('row').filter({ hasText: 'patient.create' })).toContainText('Allowed');
  await signInAlpha('Branch A', 1);
  for (const { route } of commercial) {
    if (route) expect((await scoped(alphaPage, route)).status).toBe(403);
  }
  await createPatient('Synthetic D7 Branch A ' + synthetic, '1992-03-01');
  await alphaCtx.close();

  // --- Scenario D: Shared role safety (rejects uncovered Branch B protected edit atomically, then allows authorized update!) ---
  await ownerPage.getByRole('button', { name: 'Roles', exact: true }).click();
  await ownerPage.getByRole('row').filter({ hasText: 'Reception Desk D7' }).getByRole('button', { name: 'Edit' }).click();
  await ownerPage.getByLabel(/Protected assignment mode/i).check();
  await ownerPage.getByRole('checkbox', { name: /\(patient\.update\b/ }).check();
  await ownerPage.getByLabel('Change reason').fill('Should fail on Branch B');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('button', { name: 'Save changes' }).click();
  await expect(ownerPage.getByText(/lack explicit bounded assignment authority/i)).toBeVisible();
  const rolesAfterRejection = (await scoped(ownerPage, 'access/roles')).json;
  const unchanged = rolesAfterRejection.find((role: { name: string }) => role.name === 'Reception Desk D7');
  expect(unchanged.version).toBe(0);
  expect(unchanged.permissionCodes).not.toContain('patient.update');
  // Authorized shared-role edit (rename without uncovered permission change) succeeds across all bindings
  await ownerPage.getByRole('checkbox', { name: /\(patient\.update\b/ }).uncheck();
  await ownerPage.getByLabel('Role name').fill('Reception Desk D7 Revised');
  await ownerPage.getByLabel('Change reason').fill('Authorized shared role update');
  ownerPage.once('dialog', d => d.accept());
  await ownerPage.getByRole('button', { name: 'Save changes' }).click();
  await expect(ownerPage.getByText(/Updated role Reception Desk D7 Revised/i)).toBeVisible();
  await expect(ownerPage.getByRole('row').filter({ hasText: 'Reception Desk D7 Revised' })).toContainText('3');

  // Audit history reflects all changes cleanly!
  await ownerPage.getByRole('button', { name: 'Access change history' }).click();
  await expect(ownerPage.getByText('CREATE_ROLE')).toBeVisible();
  await expect(ownerPage.getByText('UPDATE_ROLE')).toBeVisible();
  await expect(ownerPage.getByText('ADD_RESTRICTION')).toBeVisible();
  await expect(ownerPage.getByText('REMOVE_RESTRICTION')).toBeVisible();
  await expect(ownerPage.getByText('REVOKE_EMPLOYEE_PERMISSION', { exact: true })).toHaveCount(5);

  const delegate = await browser.newContext({ baseURL });
  const delegatePage = await delegate.newPage();
  await delegatePage.goto('/login');
  await delegatePage.getByLabel('Username').fill('d7-limited');
  await delegatePage.getByLabel('Password', { exact: true }).fill(password);
  await delegatePage.getByLabel('Authenticator code').fill(totpFor(password, ':d7limited'));
  await delegatePage.getByRole('button', { name: 'Sign in' }).click();
  await expect(delegatePage.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const lastAdmin = await scoped(delegatePage, 'access/employees/' + ownerId + '/restrictions', {
    branchId: branchA, code: 'branch.manage', protectedMode: true, reason: 'Attempt sole-administrator removal',
  });
  expect(lastAdmin.status).toBe(409);
  expect(lastAdmin.json.code).toBe('LAST_EFFECTIVE_ADMIN');
  await delegate.close();

  await ownerCtx.close();
});
