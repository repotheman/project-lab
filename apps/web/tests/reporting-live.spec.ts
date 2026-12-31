import { expect, test, type Page } from '@playwright/test';
import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';

async function openReports(page:Page,baseURL?:string) {
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  test.setTimeout(90000);
  const password = process.env.REPORT_TEST_PASSWORD;
  if (!password) throw Error('Provide the disposable fixture password');
  const otp = (step:number) => {
    const key=createHash('sha256').update(password+':d7owner').digest();
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac=createHmac('sha1',key).update(counter).digest();
    return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
  };
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  await page.goto('/login');
  await page.getByLabel('Username').fill('d7-owner');
  await page.getByLabel('Password',{exact:true}).fill(password);
  const step=Math.floor(Date.now()/30000);
  await page.getByLabel('Authenticator code').fill(otp(step));
  await click('Sign in');
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
  await click('Open workspace');
  await click('Reports');
  return {password,step,otp,click};
}

test('only resume a paused generation after fresh MFA',async({page,baseURL})=>{
  test.skip(process.env.REPORT_TEST_FIXTURE!=='phase11-paused');
  const {password,step,otp,click}=await openReports(page,baseURL);
  await click('Report history');
  const denied=page.waitForResponse(r=>r.url().endsWith('/generate'));
  await click('Verify MFA to resume');
  expect((await denied).status()).toBe(403);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(otp(Math.max(step+1,Math.floor(Date.now()/30000))));
  await click('Verify MFA');
  await expect(page.getByRole('button',{name:'Resume generation'})).toBeVisible({timeout:15000});
  const deniedUrl=(await denied).url();
  const resumed=page.waitForResponse(r=>r.url()===deniedUrl);
  await click('Resume generation');
  expect((await resumed).status()).toBe(200);
  await expect(page.getByText('Report released.',{exact:true})).toBeVisible();
});

// A fresh disposable fixture with one eligible result and a reviewed template.
test('release a reviewed report, reopen it and print the original bytes', async ({page,baseURL}) => {
  test.skip(process.env.REPORT_TEST_FIXTURE !== 'phase11-disposable');
  const {password,step,otp,click}=await openReports(page,baseURL);
  const release=async()=>{
    await page.locator('input[type=checkbox]:enabled').first().check();
    const preview=page.waitForResponse(r=>r.url().endsWith('/reports/preview')&&r.ok());
    await click('Preview report');
    const response=page.waitForResponse(r=>r.url().endsWith('/api/v1/reports')&&r.request().method()==='POST');
    await click('Release report');
    await page.getByRole('dialog').getByRole('button',{name:'Release report',exact:true}).click();
    return {status:(await response).status(),preview:await preview};
  };
  let result=await release();
  if(result.status===403){
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByLabel('Authenticator code').fill(otp(Math.max(step+1,Math.floor(Date.now()/30000))));
    await click('Verify MFA');
    await expect(page.getByLabel('Authenticator code')).toHaveCount(0);
    result=await release();
  }
  expect(result.status).toBe(202);
  await expect(page.getByText('Report released.',{exact:true})).toBeVisible({timeout:20000});
  const {preview}=result;
  const headers=await preview.request().allHeaders();
  const context={'X-Context-Revision':headers['x-context-revision']};
  const reports=preview.url().replace(/\/preview$/,'');
  const history=await page.request.get(reports,{headers:context});
  expect(history.status()).toBe(200);
  const [original]=await history.json();
  expect(original.state).toBe('RELEASED');
  const current=await page.request.get(reports+'/ready',{headers:context});
  expect(current.status()).toBe(200);
  const blocked=(await current.json()).find((row:{eligibility:{eligible:boolean}})=>!row.eligibility.eligible);
  const reject=async(path:string,data:unknown)=>{
    const response=await page.request.post(reports+path,{headers:{...context,
      'X-CSRF-TOKEN':headers['x-csrf-token'],'Idempotency-Key':crypto.randomUUID()},data});
    expect(response.status()).toBe(409);
  };
  const input=preview.request().postDataJSON();
  await reject('/preview',{...input,order:crypto.randomUUID()});
  await reject('/preview',{...input,previous:original.id,reason:'Unchanged revision'});
  await reject('',{...input,previewDigest:'0'.repeat(64)});
  await reject('',{...input,previewDigest:(await preview.json()).digest});
  if(blocked) await reject('/preview',{order:blocked.order,items:[{item:blocked.item,result:blocked.result}]});
  expect(await (await page.request.get(reports,{headers:context})).json()).toEqual([original]);
  await click('Authorized results');
  await click('Report history');
  const [download]=await Promise.all([page.waitForEvent('download'),click('Download')]);
  const bytes=await readFile(await download.path());
  expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
  const [print]=await Promise.all([page.waitForResponse(r=>r.url().includes('/file?print=true')),click('Print')]);
  expect(print.status()).toBe(200);
  expect((await print.body()).equals(bytes)).toBe(true);
  const anon=await fetch(print.url());
  expect(anon.status).toBe(401);
});
