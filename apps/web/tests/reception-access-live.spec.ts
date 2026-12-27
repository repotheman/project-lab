import { createHash, createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

function code(password:string, step:number) {
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const secret=createHash('sha256').update(password+':d7owner').digest();
  const response=createHmac('sha1',secret).update(counter).digest();
  return String((response.readUInt32BE(response[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}

async function signIn(page:Page, login:string, password:string, branch:string, step?:number) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(login);
  await page.getByLabel('Password',{exact:true}).fill(password);
  if (step!==undefined) await page.getByLabel('Authenticator code').fill(code(password,step));
  const loginReply=page.waitForResponse(response=>response.request().method()==='POST' &&
    response.url().endsWith('/api/v1/auth/login'));
  await page.getByRole('button',{name:'Sign in'}).click();
  expect((await loginReply).status()).toBe(200);
  const picker=page.getByRole('combobox',{name:'Branch',exact:true});
  const workspace=page.getByRole('heading',{name:branch,exact:true});
  await expect(async()=>{
    await expect(picker.or(workspace)).toBeVisible({timeout:2500});
    if (await picker.isVisible()) {
      await picker.selectOption({label:branch},{timeout:2500});
      await page.getByRole('button',{name:'Open workspace'}).click({timeout:2500});
    }
    await expect(workspace).toBeVisible({timeout:2500});
  }).toPass({timeout:15000});
}

test('Reception grants, branch isolation, restriction and revocation use the D-7 workstation',async({browser,baseURL})=>{
  test.setTimeout(120_000);
  const password=process.env.LAB_TEST_PASSWORD;
  if (!password || !baseURL) throw new Error('Use the isolated Reception access fixture.');
  const administrator=await browser.newContext({baseURL});
  const staff=await browser.newContext({baseURL});
  const restricted=await browser.newContext({baseURL});
  const fresh=await browser.newContext({baseURL});
  const registrar=await browser.newContext({baseURL});
  const secondaryURL=new URL(baseURL);
  secondaryURL.hostname='localhost';
  const secondary=await browser.newContext({baseURL:secondaryURL.href});
  try {
    const owner=await administrator.newPage();
    const employee=await staff.newPage();
    const step=Math.floor(Date.now()/30000)-1;
    await signIn(owner,'d7-owner',password,'Branch A',step);
    await owner.getByRole('button',{name:'Administration',exact:true}).click();
    await owner.getByRole('button',{name:'Employees',exact:true}).click();
    await owner.getByRole('row').filter({hasText:'D7 Staff NoMFA'}).getByRole('button',{name:'Manage Access'}).click();
    await owner.getByRole('button',{name:'Re-verify MFA'}).click();
    await owner.getByLabel('Password',{exact:true}).fill(password);
    await owner.getByLabel('Authenticator code').fill(code(password,Math.max(step+1,Math.floor(Date.now()/30000)-1)));
    await owner.getByRole('button',{name:'Verify MFA',exact:true}).click();
    await expect(owner.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();
    await owner.getByRole('button',{name:'Additional permissions',exact:true}).click();
    await owner.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
    await owner.getByRole('combobox',{name:/^Permission \(/}).selectOption('estimate.create');
    await owner.getByLabel('Reason',{exact:true}).fill('Synthetic Reception grant');
    await owner.getByRole('button',{name:'Add individual grant'}).click();
    await expect(owner.getByText('Granted estimate.create to D7 Staff NoMFA.')).toBeVisible();

    await signIn(employee,'d7-staff-nomfa',password,'Branch A');
    await employee.getByRole('button',{name:'Reception',exact:true}).click();
    const fixtures=await employee.evaluate(async()=>{
      const session=await (await fetch('/api/v1/me')).json();
      const catalog=await (await fetch('/api/v1/reception/catalog',{headers:{'X-Context-Revision':session.contextRevision}})).json();
      return catalog[0].configurationRevision as string;
    });
    await employee.getByRole('button',{name:/Add FIXTURE_ASSAY/}).click();
    await employee.getByRole('button',{name:'Save draft estimate'}).click();
    await expect(employee.getByText('Saved draft revision 1.')).toBeVisible();
    const estimate=(await employee.getByRole('heading',{name:/^Estimate [0-9a-f-]{36}$/}).innerText()).slice(9);

    expect((await staff.request.get('/api/v1/me')).status()).toBe(200);
    await owner.getByRole('button',{name:'Permission restrictions',exact:true}).click();
    await owner.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
    await owner.getByRole('combobox',{name:'Permission to DENY'}).selectOption('estimate.create');
    await owner.getByLabel('Reason',{exact:true}).fill('Synthetic Reception restriction');
    await owner.getByRole('button',{name:'Add DENY restriction'}).click();
    await expect(owner.getByText(/Added explicit DENY on estimate\.create/i)).toBeVisible();
    expect((await staff.request.get('/api/v1/me')).status()).toBe(401);

    const restrictedTab=await restricted.newPage();
    await signIn(restrictedTab,'d7-staff-nomfa',password,'Branch A');
    const denied=await restrictedTab.evaluate(async configurationRevision=>{
      const session=await (await fetch('/api/v1/me')).json();
      const csrf=await (await fetch('/api/v1/auth/csrf')).json();
      return (await fetch('/api/v1/reception/estimates',{method:'POST',headers:{
        'X-Context-Revision':session.contextRevision,'X-CSRF-TOKEN':csrf.token,
        'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID(),
      },body:JSON.stringify({expectedRevision:0,selections:[configurationRevision]})})).status;
    },fixtures);
    expect(denied).toBe(403);
    const staleContext=await restrictedTab.evaluate(async()=>{
      const session=await (await fetch('/api/v1/me')).json();
      const csrf=await (await fetch('/api/v1/auth/csrf')).json();
      return {revision:session.contextRevision,csrf:csrf.token};
    });

    await owner.getByRole('button',{name:'Additional permissions',exact:true}).click();
    await owner.getByRole('row').filter({hasText:'estimate.create'}).getByRole('button',{name:'Revoke',exact:true}).click();
    await owner.getByLabel('Revocation reason').fill('Synthetic Reception grant revoked');
    await owner.getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(owner.getByText(/Revoked individual grant estimate\.create/i)).toBeVisible();
    expect((await restricted.request.get('/api/v1/me')).status()).toBe(401);
    const revokedWrite=await restrictedTab.evaluate(async({revision,csrf,selection})=>(await fetch('/api/v1/reception/estimates',{
      method:'POST',headers:{'X-Context-Revision':revision,'X-CSRF-TOKEN':csrf,
        'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({expectedRevision:0,selections:[selection]}),
    })).status,{...staleContext,selection:fixtures});
    expect([401,403]).toContain(revokedWrite);
    const sibling=await fresh.newPage();
    await signIn(sibling,'d7-staff-nomfa',password,'Branch A');
    await sibling.getByRole('button',{name:'Reception',exact:true}).click();
    await sibling.getByRole('button',{name:'Open '+estimate+' · DRAFT'}).click();
    await sibling.getByRole('button',{name:'Back to workspace'}).click();
    await sibling.getByRole('button',{name:'Change location'}).click();
    await sibling.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch B'});
    await sibling.getByText('Open workspace').click();
    await sibling.getByRole('button',{name:'Reception',exact:true}).click();
    await expect(sibling.getByRole('heading',{name:'Estimate '+estimate})).toHaveCount(0);
    const cross=await sibling.evaluate(async id=>{
      const session=await (await fetch('/api/v1/me')).json();
      const res=await fetch('/api/v1/reception/estimates/'+id+'/revisions',{
        headers:{'X-Context-Revision':session.contextRevision},
      });
      return {status:res.status,body:await res.json()};
    },estimate);
    expect(cross).toEqual({status:200,body:[]});

    const registration=await registrar.newPage();
    await signIn(registration,'d7-staff-b',password,'Branch A');
    await registration.getByRole('button',{name:'Patients',exact:true}).click();
    await registration.getByRole('button',{name:'Register patient'}).click();
    await registration.getByLabel('Full name').fill('Synthetic Reception isolation patient '+Date.now());
    await registration.getByLabel('Birth date').fill('1990-01-20');
    const created=registration.waitForResponse(response=>response.request().method()==='POST' &&
      new URL(response.url()).pathname==='/api/v1/patients');
    await registration.getByRole('button',{name:'Save patient'}).click();
    const saved=await created;
    expect(saved.status()).toBe(201);
    const patientId=(await saved.json()).id as string;

    const other=await secondary.newPage();
    await signIn(other,'reception-isolate',password,'Reception isolate');
    const deniedAcrossLabs=await other.evaluate(async({id,configurationRevision,patientId})=>{
      const session=await (await fetch('/api/v1/me')).json();
      const context={'X-Context-Revision':session.contextRevision};
      const res=await fetch('/api/v1/reception/estimates/'+id+'/revisions',{headers:context});
      const csrf=await (await fetch('/api/v1/auth/csrf')).json();
      const mutation=await fetch('/api/v1/reception/estimates',{method:'POST',headers:{
        ...context,'X-CSRF-TOKEN':csrf.token,'Idempotency-Key':crypto.randomUUID(),'Content-Type':'application/json',
      },body:JSON.stringify({expectedRevision:0,selections:[configurationRevision]})});
      const preview=await fetch('/api/v1/reception/booking-preview',{method:'POST',headers:{
        ...context,'X-CSRF-TOKEN':csrf.token,'Content-Type':'application/json',
      },body:JSON.stringify({patientId,selections:[configurationRevision],urgent:false})});
      return {status:res.status,body:await res.json(),mutation:mutation.status,preview:preview.status};
    },{id:estimate,configurationRevision:fixtures,patientId});
    expect(deniedAcrossLabs).toEqual({status:200,body:[],mutation:422,preview:404});
  } finally {
    await Promise.all([administrator.close(),staff.close(),restricted.close(),fresh.close(),secondary.close(),registrar.close()]);
  }
});
