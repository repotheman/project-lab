import { createHash, createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect as playwrightExpect, test, type Page } from '@playwright/test';

const expect=playwrightExpect.configure({timeout:25000});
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
  const reporting=process.env.REPORT_TEST_FIXTURE==='phase11-disposable' &&
    database==='labbuddy' && baseURL==='http://127.0.0.1:20561';
  const clinical=reporting || database==='phase10_final'&&baseURL==='http://127.0.0.1:19991' ||
    database==='phase10_v83_final'&&baseURL==='http://127.0.0.1:19997' ||
    database==='phase10_delivery'&&baseURL==='http://127.0.0.1:19998';
  if (clinical) test.setTimeout(480_000);
  const seededBarcode=process.env.PHASE9_TEST_BARCODE;
  const isolatedGateway=database==='phase9_synthetic_final' && baseURL==='http://127.0.0.1:19983' ||
    ['phase9_synthetic_v73','phase9_synthetic_v75','phase9_synthetic_v76'].includes(database??'') && baseURL==='http://127.0.0.1:19985' || clinical;
  const pgPort=reporting?'20558':clinical || database==='phase9_synthetic_v75' || database==='phase9_synthetic_v76'?'55493':'55489';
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
      if(process.env.PHASE10_FORMULA_CHECK==='true') {
        await review.getByText('Calculation evidence',{exact:true}).click();
        await expect(review.getByText('[VALUE] * 2',{exact:true})).toBeVisible();
        await expect(review.getByText(/Grammar draft-arithmetic-v1/)).toBeVisible();
      }
      return review;
    }
    async function decide(tab:Page,login:string,label:string) {
      const button=tab.getByRole('button',{name:label,exact:true});
      const click=async()=>{
        const response=tab.waitForResponse(entry=>new URL(entry.url()).pathname.endsWith('/clinical-decisions')
          &&entry.request().method()==='POST',{timeout:30_000});
        await button.click({timeout:15_000});
        return await response;
      };
      let result=await click();
      if(result.status()===403) {
        expect((await result.json()).code).toBe('FRESH_MFA_REQUIRED');
        await tab.getByLabel('Password',{exact:true}).fill(credential(login));
        await tab.getByLabel('Authenticator code').fill(await otp(login));
        await tab.getByRole('button',{name:'Verify MFA',exact:true}).click();
        await expect(tab.getByRole('button',{name:'Verify MFA',exact:true})).toHaveCount(0);
        result=await click();
      }
      expect(result.status()).toBe(200);
    }
    try {
      const reviewer=await extra.newPage();
      const review=await openReview(reviewer,reviewerLogin,'PENDING_VERIFICATION',3);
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
      await expect(form.getByRole('status').filter({hasText:'DRAFT revision 4'})).toBeVisible();
      page.once('dialog',dialog=>dialog.accept());
      await form.getByRole('button',{name:'Submit for verification'}).click();
      await expect(form.getByRole('status').filter({hasText:'SUBMITTED revision 5'})).toBeVisible();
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
        await expect(review.getByText('Synthetic report eligibility satisfied.')).toBeVisible();
        return;
      }
      await decide(reviewer,reviewerLogin,'Verify');
      await expect(review.getByRole('status')).toContainText('Verify recorded for revision 5');
      console.log('Reviewer verified the corrected revision');
      const signatory=await signatoryContext.newPage();
      const signing=await openReview(signatory,'d7-staff-a','PENDING_AUTHORIZATION',5);
      console.log('Independent signatory opened the verified revision');
      await decide(signatory,'d7-staff-a','Authorize');
      await expect(signing.getByText('Synthetic report eligibility satisfied.')).toBeVisible();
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
        await selection.check();
        await click('Preview report');
        await expect(page.getByRole('img',{name:/Unreleased preview page 1 /})).toBeVisible();
        page.once('dialog',dialog=>dialog.accept());
        await click('Release report');
        await expect(page.getByText('Report released.',{exact:true})).toBeVisible();
        const history=page.waitForResponse(r=>r.url().includes('/reports?')&&new URL(r.url()).searchParams.get('q')?.startsWith('SYN-')===true);
        await search.fill(barcode);
        expect(await (await history).json()).toHaveLength(1);
        await expect(page.getByRole('button',{name:'Download',exact:true})).toHaveCount(1);
        const [download]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/file?print=false')),click('Download')]);
        const [print]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/file?print=true')),click('Print')]);
        expect(download.status()).toBe(200);
        expect(print.status()).toBe(200);
        const pdf=await print.body();
        expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
        expect(pdf.equals(await download.body())).toBe(true);
        console.log('New registration through reviewed release and byte-identical print passed');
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
