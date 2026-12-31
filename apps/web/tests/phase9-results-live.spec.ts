import { createHash, createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect as playwrightExpect, test, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';

const expect=playwrightExpect.configure({timeout:25000});
async function capture(page:Page,name:string,anchor?:Locator) {
  const destination=process.env.FE_C_SCREENSHOTS;
  if(!destination)return;
  const viewport=page.viewportSize();
  for(const [width,height] of [[1366,768],[1440,900],[1920,1080],[390,844]]){
    await page.setViewportSize({width,height});
    for(const theme of ['Light','Dark']){
      await page.getByRole('radio',{name:theme+' theme',exact:true}).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme.toLowerCase());
      if(anchor)await anchor.scrollIntoViewIfNeeded();
      await page.screenshot({animations:'disabled',path:join(destination,`${name}-${width}x${height}-${theme.toLowerCase()}.png`)});
    }
  }
  await page.getByRole('radio',{name:'Light theme',exact:true}).click();
  if(viewport)await page.setViewportSize(viewport);
}
test.use({actionTimeout:25000,navigationTimeout:25000});
test.beforeEach(async({context,baseURL})=>{
  if(process.env.PHASE13_LOCAL_ONLY!=='true')return;
  expect(baseURL).toBe('http://127.0.0.1:20561');
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===baseURL?route.continue():route.abort('internetdisconnected');
  });
});

async function prepareSpecimen(page:Page,reauthenticate:()=>Promise<void>) {
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const post=(path:string)=>page.waitForResponse(response=>new URL(response.url()).pathname.endsWith(path)
    && response.request().method()==='POST');
  const name='Synthetic Phase Nine '+Date.now();
  await button('Patients').click();
  await button('Register patient').click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Birth date').fill('1990-01-20');
  const registration=post('/api/v1/patients');
  await button('Save patient').click();
  expect((await registration).status()).toBe(201);
  const {patientNo}=await (await registration).json();
  await button('← Workspace').click();

  await button('Reception').click();
  await page.getByLabel('Search by name, mobile or patient number').fill(name);
  await page.getByRole('option',{name:new RegExp(name)}).click();
  await page.getByLabel('Urgent',{exact:true}).check();
  await page.getByLabel('Search tests or packages').fill('FIXTURE_RESULT');
  await button('Add Synthetic result fixture').click();
  await button('Review booking').click();
  const commit=post('/synthetic/bookings');
  await button('Confirm booking').click();
  expect((await commit).status()).toBe(201);
  const booking=await (await commit).json() as {order:string;invoice:string};
  const invoiceDetail=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/invoices/'+booking.invoice)
    && response.request().method()==='GET' && response.ok());
  await button('Collect payment').click();
  const invoice=await (await invoiceDetail).json() as {balance:{due:string}};
  const amount=invoice.balance.due;
  await button('Add tender').click();
  await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption('CASH');
  await page.getByLabel('Amount 1',{exact:true}).fill(amount);
  const payment=post('/'+booking.invoice+'/payments');
  await button('Record payment').click();
  expect((await payment).status()).toBe(201);
  await expect(page.getByText('PAID',{exact:true})).toBeVisible();
  await button('Back to workspace').click();

  await button('Reception').click();
  await page.getByRole('tab',{name:"Today's bookings"}).click();
  const bookingRow=page.getByRole('row').filter({hasText:name});
  await expect(bookingRow).toContainText('Urgent');
  const scopedQueue=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/v1/reception/synthetic/specimens'&&url.searchParams.get('order')===booking.order;
  });
  await bookingRow.getByRole('button',{name:'Sample',exact:true}).click();
  expect((await scopedQueue).status()).toBe(200);
  await expect(page.getByText('Showing specimens for the selected booking',{exact:true})).toBeVisible();
  await page.getByLabel('Find a patient',{exact:true}).fill(patientNo);
  const specimens=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/v1/reception/synthetic/specimens' && url.searchParams.has('patient')
      && response.ok();
  });
  await page.getByRole('button',{name:name+' · '+patientNo,exact:true}).click();
  let [sample]=await (await specimens).json() as {id:string;sampleNumber:string}[];
  await page.getByLabel('Specimen barcode').fill(sample.id.replaceAll('-','').toUpperCase());
  const scanned=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/specimens/scan'));
  await button('Find specimen').click();
  expect((await scanned).status()).toBe(200);
  await expect(page.getByRole('region',{name:'Selected specimen'}).getByText(name,{exact:true})).toBeVisible();
  await expect(page.getByText('Barcode matched this specimen.',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Confirm sample number')).toHaveCount(0);
  await capture(page,'specimen-collection',page.getByRole('region',{name:'Selected specimen'}).getByRole('heading',{level:3}));
  await page.getByText('Specimen labels',{exact:true}).click();
  const label=post('/'+sample.id+'/label');
  await button('Download specimen label').click();
  const labelBytes=await (await label).body();
  expect(labelBytes.subarray(0,5).toString()).toBe('%PDF-');
  const {contextRevision}=await (await page.request.get('/api/v1/me')).json();
  const scope={'X-Context-Revision':contextRevision};
  const work=await page.request.get('/api/v1/worklist?'+new URLSearchParams({q:sample.sampleNumber}),{headers:scope});
  expect(work.status()).toBe(200);
  const [item]=await work.json() as {item:string;submitAllowed:boolean}[];
  expect(item.submitAllowed).toBe(false);
  const {token}=await (await page.request.get('/api/v1/auth/csrf')).json();
  const invalid=await page.request.post('/api/v1/order-items/'+item.item+'/submit',{
    headers:{...scope,'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID()},
    data:{expectedRevision:1,specimens:[sample.id]},
  });
  expect(invalid.status()).toBe(409);
  expect((await invalid.json()).code).toBe('RESULT_SPECIMEN_UNAVAILABLE');
  await page.getByLabel('Confirm patient number').fill('PAT-WRONG');
  await button('Record collection').click();
  await expect(page.getByRole('alert')).toContainText('The patient number does not match');
  async function record(state:string,expected:string) {
    const actions:Record<string,string>={COLLECTED:'Record collection',RECEIVED:'Record receipt',
      PROCESSING:'Start processing',PROCESSED:'Complete processing',REJECTED:'Reject specimen',recollect:'Plan replacement specimen'};
    const action=page.getByRole('combobox',{name:'Specimen action',exact:true});
    if(await action.isVisible())await action.selectOption(state);
    await page.getByLabel('Confirm patient number').fill(patientNo);
    const sampleNumber=page.getByLabel('Confirm sample number');
    if(await sampleNumber.isVisible())await sampleNumber.fill(sample.sampleNumber);
    if(state==='REJECTED'){
      await page.getByRole('combobox',{name:'Rejection reason',exact:true}).selectOption('SYN_VERIFY');
      await page.getByLabel('Reason or note',{exact:true}).fill('Synthetic collection verification');
    }
    if(state==='recollect')await page.getByLabel('Reason or note',{exact:true}).fill('Synthetic replacement verification');
    const recorded=post(state==='recollect'?'/recollect':'/events/'+state);
    await button(actions[state]).click();
    if(state==='REJECTED'||state==='recollect')await page.getByRole('dialog').getByRole('button',{
      name:state==='REJECTED'?'Reject specimen':'Plan replacement specimen',exact:true,
    }).click();
    const response=await recorded;
    expect(response.status()).toBe(201);
    await expect(page.getByRole('region',{name:'Selected specimen'}).getByText(
      expected,{exact:true}).first()).toBeVisible();
    return response;
  }
  await record('COLLECTED','Collected');
  await record('RECEIVED','Received');
  await reauthenticate();
  await page.getByRole('combobox',{name:'Label action',exact:true}).selectOption('reprint-label');
  await page.getByLabel('Reprint reason',{exact:true}).fill('Synthetic label reprint verification');
  const reprint=post('/'+sample.id+'/label');
  await button('Print specimen label').click();
  const printedLabel=await reprint;
  expect(printedLabel.status()).toBe(200);
  expect((await printedLabel.body()).equals(labelBytes)).toBe(true);
  await button('Label history').click();
  await expect(page.getByText(/Reprinted · .*Synthetic label reprint verification/)).toBeVisible();
  await record('REJECTED','Rejected');
  const original=sample;
  sample=await (await record('recollect','Pending collection')).json();
  expect(sample.sampleNumber).not.toBe(original.sampleNumber);
  await button('Open original specimen').click();
  await expect(page.getByRole('region',{name:'Selected specimen'}).getByText(original.sampleNumber,{exact:true})).toBeVisible();
  await button('Open replacement specimen').click();
  await expect(page.getByRole('region',{name:'Selected specimen'}).getByText(sample.sampleNumber,{exact:true})).toBeVisible();
  await record('COLLECTED','Collected');
  await record('RECEIVED','Received');
  await record('PROCESSING','Processing');
  await record('PROCESSED','Processed');
  await capture(page,'specimen-tracking');
  await button('Open laboratory worklist').click();
  await expect(page.getByLabel('Patient, test, order or barcode')).toHaveValue(sample.sampleNumber);
  await expect(button('Open FIXTURE_RESULT')).toBeVisible();
  return sample.id.replaceAll('-','');
}

test('finds the specimen and submits its reopened manual result',async({page,baseURL})=>{
  test.setTimeout(240_000);
  const password=process.env.LAB_TEST_PASSWORD;
  const psql=process.env.BOOKING_TEST_PSQL;
  const database=process.env.BOOKING_TEST_DB;
  const feC=process.env.REPORT_TEST_FIXTURE==='fe-c-disposable'&&database==='labbuddy_fe_c'&&baseURL==='http://127.0.0.1:21961';
  const reporting=feC||(process.env.REPORT_TEST_FIXTURE==='phase11-disposable' &&
    database==='labbuddy' && baseURL==='http://127.0.0.1:20561');
  const clinical=reporting || database==='phase10_final'&&baseURL==='http://127.0.0.1:19991' ||
    database==='phase10_v83_final'&&baseURL==='http://127.0.0.1:19997' ||
    database==='phase10_delivery'&&baseURL==='http://127.0.0.1:19998';
  if (clinical) test.setTimeout(480_000);
  const seededBarcode=process.env.PHASE9_TEST_BARCODE;
  const isolatedGateway=database==='phase9_synthetic_final' && baseURL==='http://127.0.0.1:19983' ||
    ['phase9_synthetic_v73','phase9_synthetic_v75','phase9_synthetic_v76'].includes(database??'') && baseURL==='http://127.0.0.1:19985' || clinical;
  const pgPort=feC?'21958':reporting?'20558':clinical || database==='phase9_synthetic_v75' || database==='phase9_synthetic_v76'?'55493':'55489';
  if (!isolatedGateway || !password || !psql)
    throw new Error('Use the isolated Phase 9 browser gateway');
  function credential(login:string) {
    const value=reporting?process.env['SYNTHETIC_'+login.replaceAll('-','_').toUpperCase()]:password;
    if(!value)throw Error('Missing synthetic employee credentials');
    return value;
  }
  if(reporting && (seededBarcode||process.env.PHASE10_BROWSER_MODEL==='COMBINED'))
    throw Error('The complete reporting test starts with registration and uses independent review');
  async function otp(login='d7-owner') {
    const key=createHash('sha256').update(credential(login)+(reporting?':d7owner':':'+login.replace('-',''))).digest();
    const previous=Number(execFileSync(psql!,['-XAt','-h','127.0.0.1','-p',pgPort,'-U','postgres',
      '-d',database!,'-c',"SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='"+login+"'"],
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
  if(seededBarcode)await page.getByRole('button',{name:'Laboratory worklist',exact:true}).click();
  await page.getByLabel('Patient, test, order or barcode').fill(barcode);
  await page.getByRole('button',{name:'Find tests'}).click();
  const open=page.getByRole('button',{name:'Open FIXTURE_RESULT'});
  await expect(open).toBeVisible();
  if(!seededBarcode)await expect(page.getByRole('row').filter({has:open})).toContainText('Urgent');
  await capture(page,'laboratory-worklist');
  if(database==='phase9_synthetic_v76')
    await expect(page.getByRole('row').filter({has:open})).toContainText('Ready for result entry');
  const opening=performance.now();
  await open.click();
  const form=page.getByRole('region',{name:'Result entry'});
  await expect(form).toContainText('Ready');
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
  await expect(form.getByRole('status').filter({hasText:'Draft revision 1'})).toBeVisible();
  if(stale) {
    const conflicting=stale.getByLabel('Synthetic numeric value');
    await conflicting.fill('8.00');
    const save=stale.getByRole('button',{name:'Save draft'});
    if(await save.isEnabled())await save.click();
    await expect(stale.getByRole('alert').filter({hasText:/The draft or specimen changed|A newer revision is available/})).toBeVisible();
    await expect(conflicting).toHaveValue('8.00');
    await stale.getByRole('button',{name:'Reload latest'}).click();
    await stale.getByRole('dialog').getByRole('button',{name:'Discard and reload'}).click();
    await expect(conflicting).toHaveValue('25.00');
    await stale.close();
  }
  await form.getByRole('button',{name:'Return to worklist'}).click();
  await expect(page.getByLabel('Patient, test, order or barcode')).toHaveValue(barcode);
  await expect(open).toBeFocused();
  await page.getByRole('button',{name:'Open FIXTURE_RESULT'}).click();
  await expect(form.getByLabel('Synthetic numeric value')).toHaveValue('25.00');
  await expect(form.getByText('CRITICAL',{exact:true})).toBeVisible();
  await expect(form.getByRole('row').filter({hasText:'Synthetic numeric value'})).toContainText('Synthetic critical band');
  await capture(page,'result-entry');
  await form.getByRole('button',{name:'Submit for verification'}).click();
  await expect(form.getByLabel('Synthetic option')).toBeFocused();
  await form.getByLabel('Synthetic option').selectOption('A');
  await form.getByRole('button',{name:'Return to worklist'}).click();
  const discard=form.getByRole('dialog',{name:'Discard unsaved changes?'});
  await expect(discard.getByRole('button',{name:'Cancel'})).toBeFocused();
  await discard.getByRole('button',{name:'Cancel'}).click();
  await expect(form.getByLabel('Synthetic option')).toHaveValue('A');
  await form.getByLabel('Synthetic description').fill('Synthetic description');
  await form.getByLabel('Clinical observations').fill('First synthetic line\nSecond synthetic line');
  await form.getByRole('button',{name:'Save draft'}).click();
  await expect(form.getByRole('status').filter({hasText:'Draft revision 2'})).toBeVisible();
  await form.getByRole('button',{name:'Submit for verification'}).click();
  await form.getByRole('dialog').getByRole('button',{name:'Submit for verification'}).click();
  await expect(form.getByRole('status').filter({hasText:'Submitted revision 3'})).toBeVisible();
  await expect(form.getByRole('button',{name:'Save draft'})).toHaveCount(0);
  await form.getByRole('button',{name:'Show revision history'}).click();
  await expect(form.getByText('DRAFT revision 1',{exact:true})).toBeVisible();
  if(database==='phase9_synthetic_v76') {
    await form.getByRole('button',{name:'Return to worklist'}).click();
    await expect(page.getByRole('row').filter({has:open})).toContainText('Submitted for verification');
  }
  if(clinical) {
    const combined=process.env.PHASE10_BROWSER_MODEL==='COMBINED';
    const reviewerLogin=combined?'d7-staff-b':'d7-limited';
    const extra=await page.context().browser()!.newContext({baseURL});
    const signatoryContext=await page.context().browser()!.newContext({baseURL});
    async function openReview(tab:Page,login:string,stage:string,revision:number) {
      tab.once('pageerror',error=>console.log('Clinical browser error: '+error.message));
      await tab.goto('/login');
      await tab.getByLabel('Username').fill(login);
      await tab.getByLabel('Password',{exact:true}).fill(credential(login));
      await tab.getByLabel('Authenticator code').fill(await otp(login));
      await tab.getByRole('button',{name:'Sign in',exact:true}).click();
      const picker=tab.getByRole('combobox',{name:'Branch',exact:true});
      await expect(picker.or(tab.getByRole('heading',{name:'Branch A',exact:true}))).toBeVisible();
      if(await picker.isVisible()) {
        await picker.selectOption({label:'Branch A'});
        await tab.getByRole('button',{name:'Open workspace'}).click();
      }
      await tab.getByRole('button',{name:'Clinical review',exact:true}).click();
      const queue=tab.getByRole('region',{name:'Synthetic clinical review',exact:true});
      try {
        await expect(queue).toBeVisible();
        await queue.getByRole('combobox',{name:/^Queue/}).selectOption(stage);
      } catch(error) {
        console.log('Clinical workspace headings: '+(await tab.getByRole('heading').allTextContents()).join(' | '));
        console.log('Clinical workspace alerts: '+(await tab.getByRole('alert').allTextContents()).join(' | '));
        throw error;
      }
      await tab.getByLabel('Patient, test, order or barcode').fill(barcode);
      await tab.getByRole('button',{name:'Find results'}).click();
      const result=tab.getByRole('button',{name:'Review FIXTURE_RESULT',exact:true});
      await expect(result).toBeVisible();
      await result.focus();
      await result.press('Enter');
      const review=tab.getByRole('region',{name:'Review result'});
      await expect(review.getByRole('heading',{name:/FIXTURE_RESULT/})).toBeFocused();
      await expect(review).toContainText('SUBMITTED revision '+revision);
      await expect(review).toContainText('CRITICAL');
      await expect(review).toContainText(/50(?:\.00)? · Calculated/);
      await capture(tab,stage==='PENDING_AUTHORIZATION'?'authorization':'clinical-review');
      if(process.env.PHASE10_FORMULA_CHECK==='true') {
        await review.getByText('Calculation evidence',{exact:true}).click();
        await expect(review.getByText('[VALUE] * 2',{exact:true})).toBeVisible();
        await expect(review.getByText(/Grammar draft-arithmetic-v1/)).toBeVisible();
      }
      return review;
    }
    async function decide(tab:Page,login:string,label:string,mfaExpired=false) {
      const button=tab.getByRole('button',{name:label,exact:true});
      const click=async()=>{
        const response=tab.waitForResponse(entry=>new URL(entry.url()).pathname.endsWith('/clinical-decisions')
          &&entry.request().method()==='POST',{timeout:30_000});
        await button.click({timeout:15_000});
        await tab.getByRole('dialog').getByRole('button',{name:label,exact:true}).click();
        return await response;
      };
      let result=await click();
      if(mfaExpired)expect(result.status()).toBe(403);
      if(result.status()===403) {
        expect((await result.json()).code).toBe('FRESH_MFA_REQUIRED');
        await tab.getByLabel('Password',{exact:true}).fill(credential(login));
        await tab.getByLabel('Authenticator code').fill(await otp(login));
        const reauth=tab.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/auth/reauth'
          &&response.request().method()==='POST');
        await tab.getByRole('button',{name:'Verify MFA',exact:true}).click();
        expect((await reauth).status()).toBe(200);
        await expect(tab.getByLabel('Authenticator code')).toHaveCount(0);
        result=await click();
      }
      expect(result.status()).toBe(200);
    }
    try {
      const reviewer=await extra.newPage();
      const review=await openReview(reviewer,reviewerLogin,'PENDING_VERIFICATION',3);
      if(feC){
        const critical=review.getByRole('group',{name:/Critical parameter Synthetic numeric value/});
        await expect(critical.getByRole('button',{name:'Record synthetic communication'})).toBeDisabled();
        await expect(critical).toContainText('No active qualification covers this test, action and workflow.');
      }
      console.log('Reviewer opened exact submitted revision in the workstation');
      await review.getByLabel('Decision reason').fill('Synthetic browser correction');
      await decide(reviewer,reviewerLogin,'Return for correction');
      await expect(review.getByRole('status')).toContainText('Return for correction recorded for revision 3');
      await form.getByRole('button',{name:'Return to worklist'}).click();
      await expect(page.getByRole('row').filter({has:open})).toContainText('Returned for correction');
      await open.click();
      await expect(form).toContainText('Synthetic browser correction');
      await expect(form.getByLabel('Synthetic numeric value')).toHaveValue('25.00');
      await form.getByLabel('Synthetic description').fill('Corrected synthetic description');
      await form.getByRole('button',{name:'Save draft'}).click();
      await expect(form.getByRole('status').filter({hasText:'Draft revision 4'})).toBeVisible();
      await form.getByRole('button',{name:'Submit for verification'}).click();
      await form.getByRole('dialog').getByRole('button',{name:'Submit for verification'}).click();
      await expect(form.getByRole('status').filter({hasText:'Submitted revision 5'})).toBeVisible();
      console.log('Technician saved and resubmitted the linked corrective revision');
      await review.getByRole('button',{name:'Back to queue',exact:true}).click();
      await expect(reviewer.getByLabel('Patient, test, order or barcode')).toHaveValue(barcode);
      await reviewer.getByRole('button',{name:'Review FIXTURE_RESULT',exact:true}).click();
      await expect(review).toContainText('SUBMITTED revision 5');
      await review.getByRole('button',{name:'Load previous result revisions',exact:true}).click();
      await expect(review.getByRole('row').filter({hasText:'Synthetic description'}))
        .toContainText('Corrected synthetic description');
      if(combined) {
        await decide(reviewer,reviewerLogin,'Verify and authorize');
        await expect(review.getByRole('status')).toContainText('Verify and authorize recorded for revision 5');
        await expect(review.getByText('Eligible for report release',{exact:true})).toBeVisible();
        return;
      }
      await decide(reviewer,reviewerLogin,'Verify');
      await expect(review.getByRole('status')).toContainText('Verify recorded for revision 5');
      console.log('Reviewer verified the corrected revision');
      const signatory=await signatoryContext.newPage();
      const signing=await openReview(signatory,'d7-staff-a','PENDING_AUTHORIZATION',5);
      console.log('Independent signatory opened the verified revision');
      const expireMfa=feC&&process.env.FE_C_CHECK_EXPIRED_MFA==='true';
      if(expireMfa){
        // Expire only the synthetic signer's latest ticket in the disposable fixture.
        execFileSync(psql!,['-XAt','-h','127.0.0.1','-p',pgPort,'-U','postgres','-d',database!,'-v','ON_ERROR_STOP=1','-c',[
          "UPDATE auth_tickets SET totp_verified_at=clock_timestamp()-interval '15 minutes'",
          'WHERE id=(SELECT id FROM auth_tickets WHERE user_id=(SELECT user_id FROM memberships',
          "WHERE login='d7-staff-a') ORDER BY last_activity DESC LIMIT 1)",
        ].join(' ')],{encoding:'utf8'});
      }
      await decide(signatory,'d7-staff-a','Authorize',expireMfa);
      await expect(signing.getByText('Eligible for report release',{exact:true})).toBeVisible();
      console.log('Independent authorization satisfied exact synthetic report eligibility');
      if(reporting){
        const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
        await click('Return to worklist');
        await click('Back to workspace');
        await click('Reports');
        const search=page.getByLabel('Search patient, order or specimen');
        const ready=page.waitForResponse(r=>r.url().includes('/reports/ready?q=SYN-')&&r.ok());
        await search.fill(barcode);
        expect(await (await ready).json()).toHaveLength(1);
        const selection=page.getByRole('checkbox',{name:/Synthetic Phase Nine/});
        await expect(selection).toHaveCount(1);
        await capture(page,'report-list');
        await selection.check();
        await click('Preview report');
        await expect(page.getByRole('img',{name:/Unreleased preview page 1 /})).toBeVisible();
        await page.getByRole('region',{name:'Review before release'}).scrollIntoViewIfNeeded();
        await capture(page,'report-preview');
        await click('Release report');
        await page.getByRole('dialog').getByRole('button',{name:'Release report',exact:true}).click();
        await expect(page.getByText('Report released.',{exact:true})).toBeVisible();
        const history=page.waitForResponse(r=>r.url().includes('/reports?')&&new URL(r.url()).searchParams.get('q')?.startsWith('SYN-')===true);
        await page.getByLabel('Search patient, report or specimen').fill(barcode);
        expect(await (await history).json()).toHaveLength(1);
        await expect(page.getByRole('button',{name:'Download',exact:true})).toHaveCount(1);
        await capture(page,'report-history');
        const archived=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/file?print=false')),click('Preview PDF')]);
        expect(archived[0].status()).toBe(200);
        await expect(page.getByRole('region',{name:'Archived report preview'})).toBeVisible();
        await click('Close preview');
        const [download]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/file?print=false')),click('Download')]);
        await expect(page.getByText(/^Downloaded SYN-/)).toBeVisible();
        const [print]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/file?print=true')),click('Print')]);
        expect(download.status()).toBe(200);
        expect(print.status()).toBe(200);
        const pdf=await print.body();
        expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
        expect(pdf.equals(await download.body())).toBe(true);
        console.log('New registration through reviewed release and byte-identical print passed');
        if(feC){
          const pair=execFileSync(psql!,['-XAt','-h','127.0.0.1','-p',pgPort,'-U','postgres','-d',database!,'-c',[
            'SELECT original.number,successor.number FROM synthetic_reports successor',
            'JOIN synthetic_reports original ON original.id=successor.previous',
            "JOIN branches ON branches.id=successor.branch_id AND branches.name='Branch A'",
            "WHERE successor.state='RELEASED' AND original.state='RELEASED' ORDER BY successor.created_at DESC LIMIT 1",
          ].join(' ')],{encoding:'utf8'}).trim();
          expect(pair).toMatch(/^\d+\|\d+$/);
          const [original,successor]=pair.split('|');
          const archiveSearch=page.getByLabel('Search patient, report or specimen');
          await archiveSearch.fill('SYN-'+successor);
          const successorRow=page.getByRole('row').filter({has:page.getByText('SYN-'+successor,{exact:true})});
          await expect(successorRow).toContainText('Amendment');
          await expect(successorRow).toContainText('Released');
          await archiveSearch.fill('SYN-'+original);
          const originalRow=page.getByRole('row').filter({has:page.getByText('SYN-'+original,{exact:true})});
          await expect(originalRow).toContainText('Superseded');
          await expect(originalRow.getByRole('button',{name:'Download',exact:true})).toBeVisible();
        }
      }
      if (process.env.PHASE10_BROWSER_ACCESS==='true') {
        const identity=async(tab:Page)=>(await (await tab.request.get('/api/v1/me')).json()) as {
          contextRevision:string;branchId:string;membershipId:string;
        };
        async function postScoped(tab:Page,endpoint:string,data:object,revision?:string) {
          const {token}=await (await tab.request.get('/api/v1/auth/csrf')).json();
          return tab.request.post('/api/v1/'+endpoint,{data,headers:{
            'X-CSRF-TOKEN':token,'Idempotency-Key':randomUUID(),
            'X-Context-Revision':revision??(await identity(tab)).contextRevision,
          }});
        }
        async function administer(endpoint:string,data:object) {
          let response=await postScoped(page,endpoint,data);
          if(response.status()===403&&(await response.json()).code==='FRESH_MFA_REQUIRED') {
            expect((await postScoped(page,'auth/reauth',{password,otp:await otp()})).status()).toBe(200);
            response=await postScoped(page,endpoint,data);
          }
          return response;
        }
        const before=await identity(reviewer);
        const verified=await (await reviewer.request.get('/api/v1/clinical-review/queue?stage=AUTHORIZED&q='+barcode,
          {headers:{'X-Context-Revision':before.contextRevision}})).json() as {item:string;result:string}[];
        expect(verified).toHaveLength(1);
        const target=verified[0];
        const detail=await (await reviewer.request.get('/api/v1/order-items/'+target.item+'/clinical-review',
          {headers:{'X-Context-Revision':before.contextRevision}})).json() as {workflow:{id:string}};
        const employee='access/employees/'+before.membershipId;
        const changed=await administer(employee+'/restrictions',{
          branchId:before.branchId,code:'result.verify',protectedMode:true,reason:'Synthetic browser restriction',
        });
        expect(changed.status()).toBe(201);
        const {id}=await changed.json() as {id:string};
        try {
          const stale=await postScoped(reviewer,'order-items/'+target.item+'/clinical-decisions',{
            action:'VERIFY',resultId:target.result,workflowId:detail.workflow.id,
          },before.contextRevision);
          expect([401,403,409]).toContain(stale.status());
          expect((await stale.json()).code).not.toBe('CLINICAL_ALREADY_AUTHORIZED');
          await expect(review).toHaveCount(0,{timeout:30_000});
        } finally {
          await page.context().clearCookies();
          await page.goto('/login');
          await page.getByLabel('Username').fill('d7-owner');
          await page.getByLabel('Password',{exact:true}).fill(password!);
          await page.getByLabel('Authenticator code').fill(await otp());
          await page.getByRole('button',{name:'Sign in',exact:true}).click();
          await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
          await page.getByRole('button',{name:'Open workspace'}).click();
          await expect(page.getByRole('heading',{name:'Branch A',exact:true})).toBeVisible();
          const admin=await identity(page);
          const inspection=await page.request.get('/api/v1/'+employee+'/effective?branchId='+before.branchId,
            {headers:{'X-Context-Revision':admin.contextRevision}});
          expect(inspection.status()).toBe(200);
          const access=await inspection.json() as {restrictions:{id:string;version:number}[]};
          const restored=await administer('access/restrictions/'+id+'/remove',{
            expectedVersion:access.restrictions.find(entry=>entry.id===id)!.version,
            protectedMode:true,reason:'Restore synthetic browser restriction',
          });
          expect(restored.status()).toBe(200);
        }
        await reviewer.context().clearCookies();
        await openReview(reviewer,'d7-limited','AUTHORIZED',5);
        console.log('Stale browser clinical review was denied and reopened after authorized restriction removal');
      }
    } finally {
      await extra.close();
      await signatoryContext.close();
    }
  }
});
