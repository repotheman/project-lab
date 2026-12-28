import { execFileSync } from 'node:child_process';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function tabTo(page: Page, control: Locator) {
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  for (let step=0; step<60; step++) {
    if (await control.evaluate(element=>element===document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

test('staff filter, reopen after refresh, compare and explicitly adopt a newer proposal',async({page,baseURL})=>{
  const password=process.env.LAB_TEST_PASSWORD;
  const database=process.env.RECEPTION_TEST_DATABASE;
  const psql=process.env.RECEPTION_TEST_PSQL;
  const gateway=new URL(baseURL ?? 'http://invalid');
  const phase7=database==='phase7_sr_edge' && gateway.port==='19933';
  const phase6=Boolean(database && /^phase6_final_v\d+$/.test(database) && gateway.port==='19914');
  const phase8=(database==='phase8_sprint_reception' && gateway.port==='19961') ||
    (database==='phase8_sprint_reception_edge' && gateway.port==='19970');
  if (!password || !psql || gateway.hostname!=='127.0.0.1' || (!phase6 && !phase7 && !phase8)) {
    throw new Error('Use the isolated final Reception browser stack');
  }
  const databasePort=phase8?'55489':phase7?'55487':'55482';
  await page.goto('/login');
  await tabTo(page,page.getByLabel('Username'));
  await page.keyboard.insertText('d7-staff-b');
  await tabTo(page,page.getByLabel('Password',{exact:true}));
  await page.keyboard.insertText(password);
  await tabTo(page,page.getByRole('button',{name:'Sign in'}));
  await page.keyboard.press('Enter');
  await tabTo(page,page.getByRole('button',{name:'Reception',exact:true}));
  await page.keyboard.press('Enter');
  await tabTo(page,page.getByRole('button',{name:/Add FIXTURE_ASSAY/}));
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Proposed 10\.2500/)).toBeVisible();
  await tabTo(page,page.getByLabel('Estimate note'));
  await page.keyboard.insertText('Synthetic explicit price adoption');
  await tabTo(page,page.getByRole('button',{name:'Save draft estimate'}));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved draft revision 1.')).toBeVisible();
  const title=page.getByRole('heading',{name:/^Estimate [0-9a-f-]{36}$/});
  const id=(await title.innerText()).slice(9);

  // The fixture loader advances the approved synthetic proposal while the staff draft stays saved.
  execFileSync(psql,['-h','127.0.0.1','-p',databasePort,'-U','postgres','-d',database!,'-v','ON_ERROR_STOP=1','-c',`
    INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
    SELECT f.organization_id,f.branch_id,f.test_revision,newer.id,2 FROM reception_fixture_prices f
    JOIN price_draft_revisions original ON (original.organization_id,original.id)=(f.organization_id,f.price_revision)
    JOIN price_draft_revisions newer ON (newer.organization_id,newer.list_id)=(original.organization_id,original.list_id)
    JOIN reception_fixture_tests t ON (t.organization_id,t.branch_id,t.configuration_revision)=
      (f.organization_id,f.branch_id,f.test_revision)
    JOIN price_draft_entries e ON (e.organization_id,e.revision_id,e.definition_revision)=
      (newer.organization_id,newer.id,f.test_revision)
    WHERE t.code='FIXTURE_ASSAY' AND f.generation=1 AND newer.revision=2
  `],{stdio:'pipe'});
  await page.reload();
  await tabTo(page,page.getByRole('button',{name:'Reception',exact:true}));
  await page.keyboard.press('Enter');
  await tabTo(page,page.getByLabel('Find by draft identifier'));
  await page.keyboard.insertText(id);
  const day=new Date().toISOString().slice(0,10);
  await page.getByLabel('Created from').fill(day);
  await page.getByLabel('Created through').fill(day);
  await tabTo(page,page.getByLabel('Created by me'));
  await page.keyboard.press('Space');
  await tabTo(page,page.getByRole('button',{name:'Find estimate'}));
  await page.keyboard.press('Enter');
  await tabTo(page,page.getByRole('button',{name:'Open '+id+' · DRAFT'}));
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Proposed 10\.2500/)).toBeVisible();
  await tabTo(page,page.getByRole('button',{name:'Compare saved selections'}));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved proposal 10.2500 SYN')).toBeVisible();
  await expect(page.getByText('Current proposal 12.5000 SYN')).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());
  await tabTo(page,page.getByRole('button',{name:'Adopt current FIXTURE_ASSAY'}));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved draft revision 2.')).toBeVisible();
  await expect(page.getByText(/Proposed 12\.5000/)).toBeVisible();
});
