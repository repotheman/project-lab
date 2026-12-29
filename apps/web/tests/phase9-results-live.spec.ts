import { createHash, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

async function prepareSpecimen(page:Page,reauthenticate:()=>Promise<void>) {
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const post=(path:string)=>page.waitForResponse(response=>new URL(response.url()).pathname.endsWith(path)
    && response.request().method()==='POST');
  const workspace=()=>button('Back to workspace').click();
  const name='Synthetic Phase Nine '+Date.now();
  await button('Patients').click();
  await button('Register patient').click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Birth date').fill('1990-01-20');
  const registration=post('/api/v1/patients');
  await button('Save patient').click();
  expect((await registration).status()).toBe(201);
  const patient=(await (await registration).json()).id;
  await button('← Workspace').click();

  await button('Reception').click();
  await button('New booking').click();
  await button('Find or register a patient').click();
  await page.getByLabel('Find a patient').fill(name);
  await button('Search').click();
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await button('Confirm patient for booking').click();
  await page.getByRole('button',{name:/Add FIXTURE_RESULT ·/}).click();
  await button('Review booking quotation').click();
  const commit=post('/synthetic/bookings');
  await button('Confirm synthetic booking').click();
  expect((await commit).status()).toBe(201);
  const booking=await (await commit).json() as {order:string;invoice:string};
  await workspace();

  const invoices=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/billing/synthetic/invoices'
    && response.request().method()==='GET' && response.ok());
  await button('Billing').click();
  const list=await (await invoices).json() as {id:string;number:string}[];
  const invoice=list.find(line=>line.id===booking.invoice);
  expect(invoice).toBeDefined();
  await button('Open '+invoice!.number).click();
  const outstanding=page.getByText(/^[A-Z_]+\. Outstanding SYN [0-9]+\.[0-9]+$/);
  const amount=(await outstanding.innerText()).split(' ').at(-1)!;
  await button('Add tender').click();
  await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption('CASH');
  await page.getByLabel('Amount 1',{exact:true}).fill(amount);
  const payment=post('/'+booking.invoice+'/payments');
  await button('Record payment').click();
  expect((await payment).status()).toBe(201);
  await expect(page.getByText('PAID. Outstanding SYN 0.00',{exact:true})).toBeVisible();
  await workspace();

  await button('Specimen tracking').click();
  await page.getByLabel('Order identifier',{exact:true}).fill(booking.order);
  const specimens=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/v1/reception/synthetic/specimens' && url.searchParams.get('order')===booking.order
      && response.ok();
  });
  await button('Filter specimens').click();
  const [sample]=await (await specimens).json() as {id:string;sampleNumber:string}[];
  await button(sample.sampleNumber).click();
  for (const state of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED']) {
    if(state==='PROCESSING') await reauthenticate();
    await page.getByRole('combobox',{name:'Specimen action'}).selectOption(state);
    await page.getByLabel('Confirm patient identifier').fill(patient);
    await page.getByLabel('Confirm sample number').fill(sample.sampleNumber);
    const recorded=post('/events/'+state);
    await button('Record specimen action').click();
    expect((await recorded).status()).toBe(201);
    await expect(page.getByRole('region',{name:'Selected specimen'})).toContainText(state+' · Order');
  }
  await workspace();
  return sample.id.replaceAll('-','');
}

test('finds the specimen and submits its reopened manual result',async({page,baseURL})=>{
  test.setTimeout(240_000);
  const password=process.env.LAB_TEST_PASSWORD;
  const psql=process.env.BOOKING_TEST_PSQL;
  const database=process.env.BOOKING_TEST_DB;
  const seededBarcode=process.env.PHASE9_TEST_BARCODE;
  const isolatedGateway=database==='phase9_synthetic_final' && baseURL==='http://127.0.0.1:19983' ||
    ['phase9_synthetic_v73','phase9_synthetic_v75','phase9_synthetic_v76'].includes(database??'') && baseURL==='http://127.0.0.1:19985';
  const pgPort=database==='phase9_synthetic_v75' || database==='phase9_synthetic_v76'?'55493':'55489';
  if (!isolatedGateway || !password || !psql)
    throw new Error('Use the isolated Phase 9 browser gateway');
  const key=createHash('sha256').update(password+':d7owner').digest();
  async function otp() {
    const previous=Number(execFileSync(psql!,['-XAt','-h','127.0.0.1','-p',pgPort,'-U','postgres',
      '-d',database!,'-c',"SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-owner'"],
    {encoding:'utf8'}).trim());
    while(previous>=Math.floor(Date.now()/30_000)+1) await new Promise(resolve=>setTimeout(resolve,400));
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.max(previous+1,Math.floor(Date.now()/30_000))));
    const digest=createHmac('sha1',key).update(counter).digest();
    return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
  }
  await page.goto('/login');
  await page.getByLabel('Username').fill('d7-owner');
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(await otp());
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
  await page.getByRole('button',{name:'Open workspace'}).click();
  const barcode=seededBarcode ?? await prepareSpecimen(page,async()=>{
    await page.getByRole('button',{name:'Re-verify MFA',exact:true}).click();
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByLabel('Authenticator code').fill(await otp());
    const response=page.waitForResponse(result=>new URL(result.url()).pathname==='/api/v1/auth/reauth');
    await page.getByRole('button',{name:'Verify MFA',exact:true}).click();
    expect((await response).status()).toBe(200);
  });
  await page.getByRole('button',{name:'Laboratory worklist'}).click();
  await page.getByLabel('Patient, test, order or barcode').fill(barcode);
  await page.getByRole('button',{name:'Find tests'}).click();
  const open=page.getByRole('button',{name:'Open FIXTURE_RESULT'});
  await expect(open).toBeVisible();
  if(database==='phase9_synthetic_v76')
    await expect(page.getByRole('row').filter({has:open})).toContainText('Ready for result entry');
  const opening=performance.now();
  await open.click();
  const form=page.getByRole('region',{name:'Result entry'});
  await expect(form).toContainText(seededBarcode?'RECEIVED':'PROCESSED');
  await expect(form.getByLabel('Synthetic numeric value')).toBeFocused();
  console.log(`Synthetic result opening took ${Math.round(performance.now()-opening)} ms`);
  const stale=process.env.PHASE9_VERIFY_CONFLICT==='true' ? await page.context().newPage() : undefined;
  if(stale) {
    await stale.goto('/workspace');
    await stale.getByRole('button',{name:'Laboratory worklist'}).click();
    await stale.getByLabel('Patient, test, order or barcode').fill(barcode);
    await stale.getByRole('button',{name:'Find tests'}).click();
    await stale.getByRole('button',{name:'Open FIXTURE_RESULT'}).click();
    await expect(stale.getByLabel('Synthetic numeric value')).toBeFocused();
  }
  await form.getByLabel('Synthetic numeric value').fill('25.00');
  await form.getByLabel('Synthetic numeric value').press('Enter');
  await expect(form.getByLabel('Synthetic option')).toBeFocused();
  await form.getByRole('button',{name:'Save draft'}).click();
  await expect(form.getByRole('status').filter({hasText:'DRAFT revision 1'})).toBeVisible();
  if(stale) {
    const conflicting=stale.getByLabel('Synthetic numeric value');
    await conflicting.fill('8.00');
    await stale.getByRole('button',{name:'Save draft'}).click();
    await expect(stale.getByRole('alert').filter({hasText:'The draft or specimen changed'})).toBeVisible();
    await expect(conflicting).toHaveValue('8.00');
    stale.once('dialog',dialog=>dialog.accept());
    await stale.getByRole('button',{name:'Reload latest'}).click();
    await expect(conflicting).toHaveValue('25.00');
    await stale.close();
  }
  await form.getByRole('button',{name:'Return to worklist'}).click();
  await expect(page.getByLabel('Patient, test, order or barcode')).toHaveValue(barcode);
  await page.getByRole('button',{name:'Open FIXTURE_RESULT'}).click();
  await expect(form.getByLabel('Synthetic numeric value')).toHaveValue('25.00');
  await expect(form.getByText('CRITICAL',{exact:true})).toBeVisible();
  await form.getByRole('button',{name:'Submit for verification'}).click();
  await expect(form.getByLabel('Synthetic option')).toBeFocused();
  await form.getByLabel('Synthetic option').selectOption('A');
  await form.getByLabel('Synthetic description').fill('Synthetic description');
  await form.getByLabel('Clinical observations').fill('First synthetic line\nSecond synthetic line');
  await form.getByRole('button',{name:'Save draft'}).click();
  await expect(form.getByRole('status').filter({hasText:'DRAFT revision 2'})).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());
  await form.getByRole('button',{name:'Submit for verification'}).click();
  await expect(form.getByRole('status').filter({hasText:'SUBMITTED revision 3'})).toBeVisible();
  await expect(form.getByRole('button',{name:'Save draft'})).toHaveCount(0);
  await form.getByRole('button',{name:'Show revision history'}).click();
  await expect(form.getByText('DRAFT revision 1',{exact:true})).toBeVisible();
  if(database==='phase9_synthetic_v76') {
    await form.getByRole('button',{name:'Return to worklist'}).click();
    await expect(page.getByRole('row').filter({has:open})).toContainText('Submitted for verification');
  }
});
