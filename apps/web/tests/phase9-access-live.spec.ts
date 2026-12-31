import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

test.use({actionTimeout:15000,navigationTimeout:20000});

test('revoked laboratory authority clears stale result data and restores only after a new grant',async({browser,baseURL})=>{
  test.setTimeout(300_000);
  const password=process.env.LAB_TEST_PASSWORD;
  const psql=process.env.BOOKING_TEST_PSQL;
  if(baseURL!=='http://127.0.0.1:19985' || process.env.BOOKING_TEST_DB!=='phase9_synthetic_v76' || !password || !psql)
    throw new Error('Use the isolated V76 workstation and authorization fixture');
  const output=execFileSync(process.execPath,['../../infrastructure/docker/phase8-booking-check.mjs',
    '--phase9-results','--phase9-browser-access-seed'],{encoding:'utf8',timeout:120_000});
  const fixture=JSON.parse(output.trim().split(/\r?\n/).at(-1)!) as
    {barcode:string;item:string;employee:string;branchId:string;specimen:string;saved:string};
  const key=createHash('sha256').update(password+':d7owner').digest();
  async function otp() {
    const previous=Number(execFileSync(psql!,['-XAt','-h','127.0.0.1','-p','55493','-U','postgres','-d',
      'phase9_synthetic_v76','-c',"SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-owner'"],
    {encoding:'utf8'}).trim());
    while(previous>=Math.floor(Date.now()/30_000)+1) await new Promise(resolve=>setTimeout(resolve,400));
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.max(previous+1,Math.floor(Date.now()/30_000))));
    const digest=createHmac('sha1',key).update(counter).digest();
    return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
  }
  async function login(page:Page,operator=false) {
    await page.context().clearCookies();
    await page.goto('/login');
    await page.getByLabel('Username').fill(operator?'d7-owner':'d7-staff-b');
    await page.getByLabel('Password',{exact:true}).fill(password!);
    if(operator) await page.getByLabel('Authenticator code').fill(await otp());
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    const picker=page.getByRole('combobox',{name:'Branch',exact:true});
    const heading=page.getByRole('heading',{name:'Branch A',exact:true});
    await expect(picker.or(heading)).toBeVisible();
    if(await picker.isVisible()) {
      await picker.selectOption({label:'Branch A'});
      await page.getByRole('button',{name:'Open workspace'}).click();
    }
    await expect(heading).toBeVisible();
  }
  const operator=await browser.newPage({baseURL});
  const staff=await browser.newPage({baseURL});
  const root=`/api/v1/order-items/${fixture.item}/`;
  const draft={expectedRevision:1,specimens:[fixture.specimen],values:{VALUE:'23.47'}};
  const submit={expectedRevision:1,specimens:[fixture.specimen]};
  const context=async(page:Page)=>String((await (await page.request.get('/api/v1/me')).json()).contextRevision);
  async function scoped(page:Page,path:string,method='GET',data?:object,revision?:string) {
    const headers:Record<string,string>={'X-Context-Revision':revision??await context(page)};
    if(data) {
      headers['X-CSRF-TOKEN']=(await (await page.request.get('/api/v1/auth/csrf')).json()).token;
      headers['Idempotency-Key']=randomUUID();
    }
    return page.request.fetch(path,{method,data,headers});
  }
  async function administer(path:string,body:object,expected:number) {
    let response=await scoped(operator,path,'POST',body);
    if(response.status()===403 && (await response.json()).code==='FRESH_MFA_REQUIRED') {
      const refreshed=await scoped(operator,'/api/v1/auth/reauth','POST',{password,otp:await otp()});
      expect(refreshed.status()).toBe(200);
      response=await scoped(operator,path,'POST',body);
    }
    expect(response.status(),await response.text()).toBe(expected);
  }
  try {
    await login(operator,true);
    for(const code of ['result.enter','result.read','worklist.read']) {
      console.log(`Verifying browser revocation of ${code}`);
      await login(staff);
      await staff.getByRole('button',{name:'Laboratory worklist'}).click();
      await staff.getByLabel('Patient, test, order or barcode').fill(fixture.barcode);
      await staff.getByRole('button',{name:'Find tests'}).click();
      await staff.getByRole('button',{name:'Open FIXTURE_RESULT'}).click();
      const editor=staff.getByRole('region',{name:'Result entry'});
      await expect(editor.getByLabel('Synthetic numeric value')).toHaveValue('0.00');
      await editor.getByLabel('Synthetic numeric value').fill('23.47');
      const stale=await context(staff);
      const inspected=await scoped(operator,`/api/v1/access/employees/${fixture.employee}/effective?branchId=${fixture.branchId}`);
      const grant=(await inspected.json()).individualGrants.find((g:{code:string;active:boolean;branchId:string})=>
        g.code===code&&g.active&&g.branchId===fixture.branchId);
      expect(grant).toBeDefined();
      await administer(`/api/v1/access/grants/${grant.id}/revoke`,{
        expectedVersion:grant.version,protectedMode:false,reason:'Synthetic stale laboratory editor verification',
      },200);
      for(const [path,method,body] of [['result-draft','PUT',draft],['result-preview','POST',draft],['submit','POST',submit]] as const) {
        const denied=await scoped(staff,root+path,method,body,stale);
        expect([401,403,409]).toContain(denied.status());
      }
      const save=editor.getByRole('button',{name:'Save draft'});
      if(await save.isVisible()) await save.click().catch(()=>undefined);
      await expect(editor).toHaveCount(0,{timeout:30000});
      await expect(staff.getByText(/Laboratory access changed|Access unavailable/).first()).toBeVisible();
      await expect(staff.getByLabel('Synthetic numeric value')).toHaveCount(0);
      const storage=await staff.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));
      expect(storage).not.toContain('23.47');
      expect(storage).not.toContain(fixture.item);
      await staff.reload();
      await expect(editor).toHaveCount(0);
      await login(staff);
      const read=await scoped(staff,root+'result-draft');
      const queue=await scoped(staff,'/api/v1/worklist');
      const preview=await scoped(staff,root+'result-preview','POST',draft);
      expect(read.status()).toBe(code==='result.read'?403:200);
      expect(queue.status()).toBe(code==='worklist.read'?403:200);
      expect(preview.status()).toBe(code==='worklist.read'?200:403);
      if(read.ok()) expect((await read.json()).current.id).toBe(fixture.saved);
      await administer(`/api/v1/access/employees/${fixture.employee}/grants`,{
        branchId:fixture.branchId,code,protectedMode:false,reason:'Restore isolated result editor access',
      },201);
      await login(staff);
      const restored=await scoped(staff,root+'result-draft');
      expect(restored.status()).toBe(200);
      expect((await restored.json()).current.id).toBe(fixture.saved);
      console.log(`Browser verified denial and recovery for ${code}`);
    }
    await staff.getByRole('button',{name:'Laboratory worklist'}).click();
    await staff.getByLabel('Patient, test, order or barcode').fill(fixture.barcode);
    await staff.getByRole('button',{name:'Find tests'}).click();
    await staff.getByRole('button',{name:'Open FIXTURE_RESULT'}).click();
    await staff.getByLabel('Synthetic numeric value').fill('25.00');
    await staff.getByRole('button',{name:'Save draft'}).click();
    await expect(staff.getByText('Draft revision 2',{exact:true})).toBeVisible();
    await staff.getByRole('button',{name:'Show revision history'}).click();
    await expect(staff.getByText('DRAFT revision 1',{exact:true})).toBeVisible();
  } finally {
    await operator.close();
    await staff.close();
  }
});
