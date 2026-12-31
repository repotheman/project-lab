import { createHash,createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect as playwrightExpect,test,type Page } from '@playwright/test';

const expect=playwrightExpect.configure({timeout:30000});
test.use({actionTimeout:30000});
const phase10Fixtures=['phase10_final','phase10_v83_final','phase10_delivery'];
const phase10Regression=phase10Fixtures.includes(process.env.BOOKING_TEST_DB??'');
const reviewGateways=['http://127.0.0.1:19951','http://127.0.0.1:19953','http://127.0.0.1:19977','http://127.0.0.1:19978',
  ...(phase10Regression?[process.env.BOOKING_TEST_DB==='phase10_delivery'?'http://127.0.0.1:19998':
    process.env.BOOKING_TEST_DB==='phase10_v83_final'?'http://127.0.0.1:19997':'http://127.0.0.1:19991']:[])];
const disposableGateways=['http://127.0.0.1:19943','http://127.0.0.1:19946',...reviewGateways];
const sprintDatabase=['phase8_sprint_verify','phase8_sprint_restored','phase8_sprint_profile','phase8_sr01_v70',...phase10Fixtures]
  .find(database=>database===process.env.BOOKING_TEST_DB);
const sprintFixture=sprintDatabase!==undefined;
const reviewDatabase=sprintDatabase??'phase8_final_review_v63';

function employeeOtp(password:string,step:number,seedSuffix=':d7owner') {
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const secret=createHash('sha256').update(password+seedSuffix).digest();
  const mac=createHmac('sha1',secret).update(counter).digest();
  return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}

async function employeeStep(baseURL: string | undefined, login='d7-owner') {
  if (!reviewGateways.includes(baseURL ?? '')) return Math.floor(Date.now()/30000);
  const psql = process.env.BOOKING_TEST_PSQL;
  if (!psql) throw new Error('Specify the PostgreSQL client for the disposable review fixture');
  const last=Number(execFileSync(psql,['-X','-h','127.0.0.1','-p',phase10Regression?'55493':'55489','-U','postgres','-d',
    reviewDatabase,'-At','-c',
    login==='d7-owner'
      ? "SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-owner'"
      : "SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-limited'"],
  {encoding:'utf8'}).trim());
  while (last>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  return Math.max(last+1,Math.floor(Date.now()/30000));
}

test('one patient progresses from issued estimate through payment, replacement and specimen readiness',async({page,baseURL})=>{
  test.setTimeout(240_000);
  const password=process.env.LAB_TEST_PASSWORD;
  if (!password || !disposableGateways.includes(baseURL ?? ''))
    throw new Error('Use the disposable Phase 8 gateway');
  let step:number;
  const otp=(value:number)=>employeeOtp(password,value);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  function post(path:string) {
    return page.waitForResponse(response=>new URL(response.url()).pathname.endsWith(path)
      && response.request().method()==='POST');
  }
  const workspace=()=>button('Back to workspace').click();
  await page.goto('/login');
  await page.getByLabel('Username').fill('d7-owner');
  await page.getByLabel('Password',{exact:true}).fill(password);
  step=await employeeStep(baseURL);
  await page.getByLabel('Authenticator code').fill(otp(step));
  await button('Sign in').click();
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
  await button('Open workspace').click();

  await button('Patients').click();
  await button('Register patient').click();
  const name='Synthetic Phase Eight '+Date.now();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Birth date').fill('1990-01-20');
  const registration=post('/api/v1/patients');
  await button('Save patient').click();
  const registered=await registration;
  expect(registered.status()).toBe(201);
  const {id:patient,patientNo}=await registered.json();
  await page.getByRole('button',{name:'← Workspace'}).click();

  await button('Reception').click();
  await page.getByRole('button',{name:sprintFixture?/Add FIXTURE_PROFILE ·/:/Add FIXTURE_PACKAGE ·/}).click();
  await page.getByRole('button',{name:/Add FIXTURE_SECOND ·/}).click();
  await page.getByLabel('Estimate note').fill('Synthetic Phase 8 enquiry');
  await button('Save draft estimate').click();
  await expect(page.getByText('Saved draft revision 1.')).toBeVisible();
  const estimate=(await page.getByRole('heading',{name:/^Estimate [a-f0-9-]{36}$/}).innerText()).slice(9);
  await workspace();
  await button('Billing').click();
  await page.getByRole('combobox',{name:'Saved estimate',exact:true}).selectOption(estimate);
  if (sprintFixture) {
    const rejectedQuote=await page.evaluate(async id=>{
      const {contextRevision}=await (await fetch('/api/v1/me')).json();
      const {token}=await (await fetch('/api/v1/auth/csrf')).json();
      const response=await fetch('/api/v1/billing/synthetic/estimates/'+id+'/quote',{
        method:'POST',body:'{}',headers:{
          'Content-Type':'application/json','X-Context-Revision':contextRevision,'X-CSRF-TOKEN':token,
        },
      });
      return response.status;
    },estimate);
    expect(rejectedQuote).toBe(422);
    await expect(button('Confirm estimate issuance')).toHaveCount(0);
    await workspace();
    await button('Reception').click();
    await page.getByLabel('Find by draft identifier').fill(estimate);
    await button('Find estimate').click();
    await page.getByRole('region',{name:'Draft estimates list'})
      .getByRole('button',{name:new RegExp('^Open '+estimate+' · DRAFT')}).click();
    await button('Remove FIXTURE_PROFILE').click();
    await page.getByRole('button',{name:/Add FIXTURE_PACKAGE ·/}).click();
    await button('Save draft estimate').click();
    await expect(page.getByText('Saved draft revision 2.')).toBeVisible();
    const revisions=await page.evaluate(async id=>{
      const {contextRevision}=await (await fetch('/api/v1/me')).json();
      const response=await fetch('/api/v1/reception/estimates/'+id+'/revisions',{
        headers:{'X-Context-Revision':contextRevision},
      });
      return {status:response.status,history:await response.json() as {
        revision:number;items:{code:string;compositionCode:string|null}[];
      }[]};
    },estimate);
    expect(revisions.status).toBe(200);
    expect(revisions.history.find(entry=>entry.revision===1)?.items.map(line=>line.compositionCode??line.code))
      .toEqual(['FIXTURE_PROFILE','FIXTURE_SECOND']);
    expect(revisions.history.find(entry=>entry.revision===2)?.items.map(line=>line.compositionCode??line.code))
      .toEqual(['FIXTURE_SECOND','FIXTURE_PACKAGE']);
    await workspace();
    await button('Billing').click();
    await page.getByRole('combobox',{name:'Saved estimate',exact:true}).selectOption(estimate);
  }
  await button('Review estimate quote').click();
  await expect(page.getByRole('region',{name:'Quotation review'})).toContainText('Synthetic package');
  const issue=post('/'+estimate+'/issue');
  await button('Confirm estimate issuance').click();
  expect((await issue).status()).toBe(201);
  await expect(page.getByRole('status')).toContainText('Issued SYNFIN-ESTIMATE');
  await workspace();

  await button('Reception').click();
  await page.getByLabel('Find by draft identifier').fill(estimate);
  await button('Find estimate').click();
  await page.getByRole('region',{name:'Draft estimates list'})
    .getByRole('button',{name:new RegExp('^Open '+estimate+' · DRAFT')}).click();
  if (sprintFixture) {
    await button('Compare saved selections').click();
    const replacement=page.getByRole('region',{name:'Replacement estimate',exact:true});
    await expect(replacement).toContainText('FIXTURE_PACKAGE');
    await replacement.getByLabel('I reviewed the replacement selections').check();
    const linked=post('/'+estimate+'/successors');
    await button('Create linked replacement draft').click();
    const response=await linked;
    expect(response.status()).toBe(201);
    const successor=(await response.json()).estimateId;
    await workspace();
    await button('Billing').click();
    await page.getByRole('combobox',{name:'Saved estimate',exact:true}).selectOption(successor);
    await button('Review estimate quote').click();
    await expect(page.getByRole('region',{name:'Quotation review'})).toContainText('Synthetic package');
    const issued=post('/'+successor+'/issue');
    await button('Confirm estimate issuance').click();
    expect((await issued).status()).toBe(201);
    await workspace();
    await button('Reception').click();
    await page.getByLabel('Find by draft identifier').fill(successor);
    await button('Find estimate').click();
    await page.getByRole('region',{name:'Draft estimates list'})
      .getByRole('button',{name:new RegExp('^Open '+successor+' · DRAFT')}).click();
  }
  await button('Prepare estimate conversion').click();
  await button('Find or register a patient').click();
  await page.getByLabel('Find a patient').fill(name);
  await button('Search').click();
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await button('Confirm patient for booking').click();
  await page.getByLabel('Urgent',{exact:true}).check();
  const quoteResponse=post('/synthetic/bookings/quote');
  await button('Review booking quotation').click();
  expect((await quoteResponse).status()).toBe(200);
  const review=page.getByRole('region',{name:'Confirm synthetic booking'});
  await expect(review).toContainText('specimen requirements');
  await expect(review.getByRole('region',{name:/^Original issued estimate/})).toContainText('Synthetic package');
  if (sprintFixture) await expect(review.getByRole('region',{name:'Issued replacement estimate'})).toContainText('Synthetic package');
  await expect(review.getByRole('region',{name:'Proposed booking'})).toContainText('Synthetic package');
  await page.getByLabel('Record patient agreement').check();
  const changed=page.getByLabel('Accept changed terms');
  if (await changed.count()) await changed.check();
  const expired=page.getByLabel('Acknowledge estimate expiry');
  if (await expired.count()) await expired.check();
  const commit=post('/synthetic/bookings');
  await button('Confirm synthetic booking').click();
  const confirmed=await commit;
  expect(confirmed.status()).toBe(201);
  const booking=await confirmed.json();
  await expect(page.getByRole('heading',{name:'Synthetic booking confirmed'})).toBeVisible();
  await workspace();

  await button('Order history').click();
  await button('Open order '+booking.order).click();
  await expect(page.getByRole('region',{name:'Order details'})).toContainText(booking.invoice);
  await page.getByRole('button',{name:'Check specimen readiness'}).first().click();
  await expect(page.getByText('Synthetic specimen requirements pending')).toBeVisible();
  await workspace();

  await button('Billing').click();
  const list=await page.evaluate(async()=>{
    const session=await (await fetch('/api/v1/me')).json();
    return (await fetch('/api/v1/billing/synthetic/invoices',{
      headers:{'X-Context-Revision':session.contextRevision},
    })).json() as Promise<{id:string;number:string;businessDate:string;amount:string}[]>;
  });
  const invoice=list.find(value=>value.id===booking.invoice);
  expect(invoice).toBeDefined();
  await button('Open '+invoice!.number).click();
  await expect(page.getByRole('heading',{name:'Invoice '+invoice!.number})).toBeVisible();
  async function pay(method:string,amount:string) {
    await button('Add tender').click();
    await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption(method);
    await page.getByLabel('Amount 1',{exact:true}).fill(amount);
    const payment=post('/'+booking.invoice+'/payments');
    await button('Record payment').click();
    expect((await payment).status()).toBe(201);
  }
  await pay('CASH','1.00');
  const due=page.getByText(/PARTIALLY_PAID.*Outstanding SYN/);
  await expect(due).toBeVisible();
  await pay('UPI',(await due.innerText()).split(' ').at(-1)!);
  await expect(page.getByText('PAID. Outstanding SYN 0.00',{exact:true})).toBeVisible();
  await page.getByLabel('Business date from').fill(invoice!.businessDate);
  await page.getByLabel('Business date through').fill(invoice!.businessDate);
  await button('Run collections report').click();
  await expect(page.getByText(/Collected .*Refunded .*Net/)).toBeVisible();
  await workspace();

  const specimens=await page.evaluate(async order=>{
    const session=await (await fetch('/api/v1/me')).json();
    return (await fetch('/api/v1/reception/synthetic/specimens?order='+order,{
      headers:{'X-Context-Revision':session.contextRevision},
    })).json() as Promise<{id:string;sampleNumber:string}[]>;
  },booking.order);
  expect(specimens).toHaveLength(2);
  await button('Specimen tracking').click();
  const patientScope=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/v1/reception/synthetic/specimens'&&url.searchParams.get('patient')===patient;
  });
  await page.getByLabel('Find a patient',{exact:true}).fill(patientNo);
  await button(name+' · '+patientNo).click();
  expect((await patientScope).status()).toBe(200);
  const plannedDay=new Date().toISOString().slice(0,10);
  await page.getByText('Planning dates',{exact:true}).click();
  await page.getByLabel('Planned from (UTC)').fill(plannedDay);
  await page.getByLabel('Planned through (UTC)').fill(plannedDay);
  const filtered=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/v1/reception/synthetic/specimens'
      && url.searchParams.get('patient')===patient && url.searchParams.has('before');
  });
  await button('Filter specimens').click();
  expect((await filtered).status()).toBe(200);
  const openSpecimen=(number:string)=>page.getByRole('button',{name:'Open specimen '+number+' for '+name,exact:true});
  await expect(page.getByRole('button',{name:/^Open specimen SYN-/})).toHaveCount(2);
  await openSpecimen(specimens[0].sampleNumber).click();
  await page.getByText('Specimen labels',{exact:true}).click();
  const label=post('/'+specimens[0].id+'/label');
  await button('Download specimen label').click();
  const pdf=await label;
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0,5).toString()).toBe('%PDF-');
  await page.getByLabel('Specimen barcode').fill(specimens[0].id.replaceAll('-','').toUpperCase());
  await button('Find specimen').click();

  async function record(view:Page,sample:string,action:string,endpoint:string,explanation?:string) {
    const actions:Record<string,string>={COLLECTED:'Record collection',RECEIVED:'Record receipt',
      PROCESSING:'Start processing',PROCESSED:'Complete processing',REJECTED:'Reject specimen',recollect:'Plan replacement specimen'};
    const picker=view.getByRole('combobox',{name:'Specimen action',exact:true});
    if(await picker.isVisible())await picker.selectOption(action);
    await view.getByLabel('Confirm patient number').fill(patientNo);
    const sampleNumber=view.getByLabel('Confirm sample number');
    if(await sampleNumber.isVisible())await sampleNumber.fill(sample);
    if (explanation) await view.getByLabel('Reason or note').fill(explanation);
    if (action==='REJECTED') await view.getByRole('combobox',{name:'Rejection reason',exact:true}).selectOption('SYN_VERIFY');
    const response=post(endpoint);
    await button(actions[action]).click();
    if(action==='REJECTED'||action==='recollect')await view.getByRole('dialog').getByRole('button',{
      name:action==='REJECTED'?'Reject specimen':'Plan replacement specimen',exact:true,
    }).click();
    const result=await response;
    if (result.status()!==201) throw new Error(action+' returned '+result.status()+' '+await result.text().catch(()=>''));
    const states:Record<string,string>={recollect:'Pending collection',COLLECTED:'Collected',RECEIVED:'Received',
      REJECTED:'Rejected',PROCESSING:'Processing',PROCESSED:'Processed'};
    await expect(view.getByRole('region',{name:'Selected specimen'}).getByText(states[action],{exact:true}).first()).toBeVisible();
  }
  const sample=specimens[0];
  await record(page,sample.sampleNumber,'COLLECTED','/events/COLLECTED');
  await record(page,sample.sampleNumber,'RECEIVED','/events/RECEIVED');
  await button('Re-verify MFA').click();
  while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  step=Math.max(step+1,Math.floor(Date.now()/30000));
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(otp(step));
  const reauth=post('/auth/reauth');
  await button('Verify MFA').click();
  expect((await reauth).status()).toBe(200);
  await expect(button('Verify MFA')).toHaveCount(0);
  await record(page,sample.sampleNumber,'REJECTED','/events/REJECTED','Synthetic rejection');
  await record(page,sample.sampleNumber,'recollect','/recollect','Synthetic recollection');
  const selectedSpecimen=page.getByRole('region',{name:'Selected specimen'});
  const replacementNumber=await selectedSpecimen.getByLabel('Sample number',{exact:true}).innerText();
  expect(replacementNumber).not.toBe(sample.sampleNumber);
  await button('Open original specimen').click();
  await expect(selectedSpecimen.getByText(sample.sampleNumber,{exact:true})).toBeVisible();
  await button('Open replacement specimen').click();
  await expect(selectedSpecimen.getByText(replacementNumber,{exact:true})).toBeVisible();
  for (const state of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'])
    await record(page,replacementNumber,state,'/events/'+state);
  await openSpecimen(specimens[1].sampleNumber).click();
  for (const state of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'])
    await record(page,specimens[1].sampleNumber,state,'/events/'+state);
  await expect(page.getByRole('region',{name:'Selected specimen'})).toContainText('Processed');
  await workspace();
  await button('Order history').click();
  await page.getByLabel('Patient identifier').fill(patient);
  await button('Find patient visits').click();
  await button('Open order '+booking.order).click();
  const readiness=page.getByRole('button',{name:'Check specimen readiness'});
  await readiness.first().click();
  await expect(page.getByText('Synthetic specimen requirements met')).toBeVisible();
  await readiness.last().click();
  await expect(page.getByText('Synthetic specimen requirements met')).toBeVisible();
  await page.getByLabel('Cancellation scope').selectOption({label:'Entire order'});
  await expect(page.getByRole('region',{name:'Synthetic cancellation'}).getByRole('alert'))
    .toContainText('Specimen work has started');
  await expect(button('Record cancellation')).toHaveCount(0);

  if (reviewGateways.includes(baseURL ?? '')) {
    await workspace();
    await button('Reception').click();
    await button('New booking').click();
    await button('Find or register a patient').click();
    await page.getByLabel('Find a patient').fill(name);
    await button('Search').click();
    await page.getByRole('button',{name:new RegExp(name)}).click();
    await button('Confirm patient for booking').click();
    await page.getByRole('button',{name:/Add FIXTURE_SECOND ·/}).click();
    await button('Review booking quotation').click();
    const direct=post('/synthetic/bookings');
    await button('Confirm synthetic booking').click();
    expect((await direct).status()).toBe(201);
    const fresh=await (await direct).json() as {order:string;invoice:string};
    expect(fresh.invoice).toMatch(/^[0-9a-f-]{36}$/);

    await workspace();
    await button('Order history').click();
    await button('Open order '+fresh.order).click();
    await page.getByLabel('Cancellation scope').selectOption({label:'Entire order'});
    await expect(page.getByText(/Outstanding after correction .* 0(?:\.0+)?$/)).toBeVisible();
  }
});

test('order history submits and reopens a coordinated cancellation',async({page,browser,baseURL})=>{
  test.skip(!reviewGateways.includes(baseURL ?? ''),'Requires a disposable review gateway and its evidence fixture');
  test.setTimeout(120000);
  const password=process.env.LAB_TEST_PASSWORD;
  const psql=process.env.BOOKING_TEST_PSQL;
  if (!password || !psql) throw new Error('Configure the disposable authentication and PostgreSQL fixture');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.goto('/login');
  await page.getByLabel('Username').fill('d7-owner');
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(employeeOtp(password,await employeeStep(baseURL)));
  await button('Sign in').click();
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
  await button('Open workspace').click();
  await expect(button('Order history')).toBeVisible();
  const booking=await page.evaluate(async()=>{
    const session=await (await fetch('/api/v1/me')).json();
    const csrf=await (await fetch('/api/v1/auth/csrf')).json();
    async function call(path:string,body?:object) {
      const response=await fetch('/api/v1/'+path,{method:body?'POST':'GET',
        headers:{'Content-Type':'application/json','X-CSRF-TOKEN':csrf.token,'X-Context-Revision':session.contextRevision,
          'Idempotency-Key':crypto.randomUUID()},body:body && JSON.stringify(body)});
      if (!response.ok) throw new Error(path+' returned '+response.status);
      return response.json();
    }
    const patient=await call('patients',{fullName:'Synthetic cancellation '+Date.now(),birthDate:'1990-01-20',contacts:[]});
    const catalog=await call('reception/catalog') as {kind:string;configurationRevision:string;code:string}[];
    const assay=catalog.find(item=>item.kind==='TEST' && item.code==='FIXTURE_SECOND');
    if (!assay) throw new Error('Second synthetic assay is unavailable');
    const input={patient:patient.id,urgent:false,selection:{selections:[assay.configurationRevision]}};
    const quote=await call('reception/synthetic/bookings/quote',input);
    return call('reception/synthetic/bookings',{booking:input,digest:quote.digest,agreement:false,
      acceptedExpiry:false,acceptedChangedTerms:false}) as Promise<{order:string;invoice:string}>;
  });
  await button('Order history').click();
  await button('Open order '+booking.order).click();
  await page.getByLabel('Cancellation scope').selectOption({label:'Entire order'});
  await expect(page.getByText(/Outstanding after correction .* 0(?:\.0+)?$/)).toBeVisible();
  const approvalSession=await browser.newContext({baseURL});
  try {
    const approver=await approvalSession.newPage();
    const approvalButton=(name:string)=>approver.getByRole('button',{name,exact:true});
    await approver.goto('/login');
    await approver.getByLabel('Username').fill('d7-limited');
    await approver.getByLabel('Password',{exact:true}).fill(password);
    await approver.getByLabel('Authenticator code').fill(
      employeeOtp(password,await employeeStep(baseURL,'d7-limited'),':d7limited'));
    await approvalButton('Sign in').click();
    await approvalButton('Order history').click();
    await approvalButton('Open order '+booking.order).click();
    await approver.getByLabel('Cancellation scope').selectOption({label:'Entire order'});
    await approvalButton('Verify MFA').click();
    await approver.getByLabel('Password',{exact:true}).fill(password);
    await approver.getByLabel('Authenticator code').fill(
      employeeOtp(password,await employeeStep(baseURL,'d7-limited'),':d7limited'));
    await approvalButton('Verify MFA').last().click();
    await expect(approver.getByLabel('Authenticator code')).toHaveCount(0);
    await approver.getByText('Issue approval for another employee',{exact:true}).click();
    const issueFor=async (login:string,status:number)=>{
      await approver.getByLabel('Submitting employee login').fill(login);
      approver.once('dialog',dialog=>dialog.accept());
      const issued=approver.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/cancel/approval'));
      await approvalButton('Issue cancellation approval').click();
      const response=await issued;
      expect(response.status()).toBe(status);
      return response;
    };
    await issueFor('d7-limited',403);
    const issued=await issueFor('d7-owner',201);
    const approval=(await issued.json()).approval;
    await expect(approver.getByRole('status').filter({hasText:'Approval reference'})).toContainText(approval);
    if (!sprintFixture) await page.getByLabel('Independent approval reference').fill(approval);
  } finally {
    await approvalSession.close();
  }
  await page.getByLabel('Cancellation reason').fill('Synthetic cancellation from order history');
  await button('Verify MFA').click();
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(employeeOtp(password,await employeeStep(baseURL)));
  const verified=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/auth/reauth'));
  await button('Verify MFA').last().click();
  expect((await verified).status()).toBe(200);
  await expect(page.getByLabel('Authenticator code')).toHaveCount(0);
  if (sprintFixture) {
    await button('Find my approval').click();
    await expect(page.getByLabel('Independent approval reference')).toHaveValue(/^[0-9a-f-]{36}$/);
  }
  page.once('dialog',dialog=>dialog.accept());
  const submitted=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/orders/'+booking.order+'/cancel')
    && response.request().method()==='POST');
  await button('Record cancellation').click();
  expect((await submitted).status()).toBe(200);
  const history=page.getByRole('region',{name:'Cancellation history'});
  await expect(history).toContainText('Synthetic cancellation from order history');
  await button('Back to workspace').click();
  await button('Order history').click();
  await button('Open order '+booking.order).click();
  await expect(history.getByText(/Outstanding balance .* 0(?:\.0+)?$/)).toBeVisible();
});

test('D-7 grants, restricts and revokes specimen read scope',async({page,browser,baseURL})=>{
  test.setTimeout(120_000);
  const password=process.env.LAB_TEST_PASSWORD;
  if (!password || !disposableGateways.includes(baseURL ?? ''))
    throw new Error('Use the disposable Phase 8 gateway');
  const staffLogin=sprintFixture?'d7-specimen-staff':'d7-staff-nomfa';
  const staffName=sprintFixture?'D7 Specimen Staff':'D7 Staff NoMFA';
  const secret=createHash('sha256').update(password+':d7owner').digest();
  function otp(step:number) {
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac=createHmac('sha1',secret).update(counter).digest();
    return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
  }
  async function signIn(view:Page,login:string,code?:string) {
    await view.goto('/login');
    await view.getByLabel('Username').fill(login);
    await view.getByLabel('Password',{exact:true}).fill(password!);
    if (code) await view.getByLabel('Authenticator code').fill(code);
    await view.getByRole('button',{name:'Sign in',exact:true}).click();
    await view.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
    await view.getByRole('button',{name:'Open workspace'}).click();
  }
  const step=await employeeStep(baseURL);
  await signIn(page,'d7-owner',otp(step));
  await page.getByRole('button',{name:'Administration',exact:true}).click();
  await page.getByRole('button',{name:'Employees',exact:true}).click();
  await page.getByRole('row').filter({hasText:staffName}).getByRole('button',{name:'Manage Access'}).click();
  await page.getByRole('button',{name:'Re-verify MFA'}).click();
  await page.getByLabel('Password',{exact:true}).fill(password);
  while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  await page.getByLabel('Authenticator code').fill(otp(Math.max(step+1,Math.floor(Date.now()/30000))));
  await page.getByRole('button',{name:'Verify MFA',exact:true}).click();
  await expect(page.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();
  await page.getByRole('button',{name:'Additional permissions',exact:true}).click();
  await page.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
  await page.getByRole('combobox',{name:/^Permission \(/}).selectOption('sample.read');
  await page.getByLabel('Reason',{exact:true}).fill('Synthetic specimen queue access');
  await page.getByRole('button',{name:'Add individual grant'}).click();
  await expect(page.getByText('Granted sample.read to '+staffName+'.')).toBeVisible();

  const employee=await browser.newContext({baseURL});
  try {
    const staff=await employee.newPage();
    await signIn(staff,staffLogin);
    await staff.getByRole('button',{name:'Specimen tracking',exact:true}).click();
    await expect(staff.getByRole('heading',{name:'Specimen tracking',exact:true})).toBeVisible();
    await expect(staff.getByRole('button',{name:/^SYN-[A-F\d-]+$/}).first()).toBeVisible();
    const revision=await staff.evaluate(async()=>String((await (await fetch('/api/v1/me')).json()).contextRevision));
    await page.getByRole('button',{name:'Permission restrictions',exact:true}).click();
    await page.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
    await page.getByRole('combobox',{name:'Permission to DENY'}).selectOption('sample.read');
    await page.getByLabel('Reason',{exact:true}).fill('Synthetic specimen read restriction');
    await page.getByRole('button',{name:'Add DENY restriction'}).click();
    await expect(page.getByText(/Added explicit DENY on sample\.read/i)).toBeVisible();
    const denied=await employee.request.get('/api/v1/reception/synthetic/specimens',{
      headers:{'X-Context-Revision':revision},
    });
    expect(denied.status()).toBe(401);
    await page.getByRole('button',{name:'Additional permissions',exact:true}).click();
    await page.getByRole('row').filter({hasText:'sample.read'}).getByRole('button',{name:'Revoke',exact:true}).click();
    await page.getByLabel('Revocation reason').fill('Synthetic specimen read grant revoked');
    await page.getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(page.getByText(/Revoked individual grant sample\.read/i)).toBeVisible();
  } finally {
    await employee.close();
  }
});
