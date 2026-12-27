import { createHash, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test.use({actionTimeout:15000});

test('synthetic billing posts and reopens a receipt and enforces D-7 access changes',async({page,browser,baseURL})=>{
  test.setTimeout(240_000);
  const password=process.env.LAB_TEST_PASSWORD;
  if(!password || !['19923','19925','19927','19932','19933'].includes(new URL(baseURL ?? 'http://invalid').port)) {
    throw new Error('Use the isolated Phase 7 browser fixture');
  }
  const key=createHash('sha256').update(password+':d7owner').digest();
  const otp=(step:number)=>{
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac=createHmac('sha1',key).update(counter).digest();
    return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
  };
  await page.goto('/login');
  await page.getByLabel('Username').fill('d7-owner');
  await page.getByLabel('Password',{exact:true}).fill(password);
  let otpStep=Math.floor(Date.now()/30000);
  async function nextOtp() {
    while(otpStep>=Math.floor(Date.now()/30000)+1)
      await new Promise(resolve=>setTimeout(resolve,1000));
    otpStep=Math.max(otpStep+1,Math.floor(Date.now()/30000));
    return otp(otpStep);
  }
  await page.getByLabel('Authenticator code').fill(otp(otpStep));
  await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
  await page.getByRole('button',{name:'Open workspace'}).click();
  const database=process.env.FINANCE_TEST_DB;
  const psql=process.env.FINANCE_TEST_PSQL;
  const pdfClasspath=process.env.FINANCE_TEST_PDF_CLASSPATH;
  if(!database || !/^phase7_[a-z0-9_]+$/.test(database) || !psql || !pdfClasspath)
    throw new Error('Use the finance browser fixture with the PDFBox test classpath');
  function sql(query:string) {
    return execFileSync(psql!,['-X','-h','127.0.0.1','-p',process.env.FINANCE_TEST_PGPORT ?? '55482',
      '-U','postgres','-d',database!,'-At','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim();
  }
  const enquiryCounts=()=>sql(`SELECT (SELECT count(*) FROM patients),(SELECT count(*) FROM patient_visits),
    (SELECT count(*) FROM laboratory_orders),(SELECT count(*) FROM synthetic_invoices),
    (SELECT count(*) FROM synthetic_invoice_events)`);
  const beforeEnquiry=enquiryCounts();
  await page.getByRole('button',{name:'Reception',exact:true}).click();
  const enquiryNote='Synthetic package and test enquiry';
  await page.getByRole('button',{name:/Add FIXTURE_PACKAGE ·/}).click();
  await page.getByRole('button',{name:/Add FIXTURE_SECOND ·/}).click();
  await page.getByLabel('Estimate note').fill(enquiryNote);
  await page.getByRole('button',{name:'Save draft estimate'}).click();
  await expect(page.getByText('Saved draft revision 1.')).toBeVisible();
  const estimateId=(await page.getByRole('heading',{name:/^Estimate [a-f0-9-]{36}$/}).innerText()).slice(9);
  await page.getByRole('button',{name:'Back to workspace'}).click();
  await page.getByRole('button',{name:'Reception',exact:true}).click();
  await page.getByLabel('Find by draft identifier').fill(estimateId);
  await page.getByRole('button',{name:'Find estimate'}).click();
  await page.getByRole('button',{name:'Open '+estimateId+' · DRAFT',exact:true}).click();
  await expect(page.getByLabel('Estimate note')).toHaveValue(enquiryNote);
  await page.getByRole('button',{name:'Back to workspace'}).click();
  await page.getByRole('button',{name:'Billing',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Synthetic Billing'})).toBeVisible();
  await page.getByRole('combobox',{name:'Saved estimate',exact:true}).selectOption(estimateId);
  await page.getByRole('button',{name:'Review estimate quote'}).click();
  const quote=page.getByRole('region',{name:'Quotation review'});
  await expect(quote).toContainText('Synthetic package');
  await expect(quote).toContainText('Synthetic reception assay');
  const terms=await quote.getByText(/^Total SYN/).innerText();
  const issuance=page.waitForResponse(response=>response.url().endsWith('/'+estimateId+'/issue'));
  await page.getByRole('button',{name:'Confirm estimate issuance'}).click();
  const issued=await issuance;
  expect(issued.status()).toBe(201);
  const documentId=String((await issued.json()).document.id);
  expect(documentId).toMatch(/^[a-f0-9-]{36}$/);
  await expect(page.getByRole('status')).toContainText(/Issued SYNFIN-ESTIMATE-/);
  const estimateNumber=(await page.getByRole('status').innerText()).slice(7);
  async function estimatePdf() {
    const pdf=page.waitForResponse(response=>response.url().includes('/files/')&&response.url().endsWith('?estimate=true'));
    await page.getByRole('button',{name:'Download estimate PDF'}).click();
    const response=await pdf;
    expect(response.status()).toBe(200);
    return {bytes:await response.body(),path:new URL(response.url()).pathname+'?estimate=true'};
  }
  const revision=await page.evaluate(async()=>String((await (await fetch('/api/v1/me')).json()).contextRevision));
  const pdfPath='/api/v1/billing/synthetic/files/'+documentId+'?estimate=true';
  const firstDownloads=await Promise.all([0,1].map(()=>page.request.get(pdfPath,
    {headers:{'X-Context-Revision':revision}})));
  expect(firstDownloads.map(response=>response.status())).toEqual([200,200]);
  expect((await firstDownloads[0].body()).equals(await firstDownloads[1].body())).toBe(true);
  expect(sql(`SELECT count(*) FROM synthetic_financial_files WHERE document_id='${documentId}'`)).toBe('1');
  const originalEstimate=await estimatePdf();
  expect(originalEstimate.bytes.equals(await firstDownloads[0].body())).toBe(true);
  const text=execFileSync('java',['--class-path',pdfClasspath,'../../infrastructure/docker/FinancialPdfText.java'],
    {input:originalEstimate.bytes,encoding:'utf8'});
  expect(text).toContain(estimateNumber);
  expect(text).toContain(terms);
  expect(text).toContain('Synthetic package');
  sql(`INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,
    tax_rate,tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
    SELECT organization_id,branch_id,revision+1,currency,scale,rounding,tax_rate+1,tax_mode,
    estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,'Synthetic replacement terms'
    FROM synthetic_billing_policies WHERE branch_id=(SELECT id FROM branches WHERE name='Branch A')
    ORDER BY revision DESC LIMIT 1`);
  await page.getByRole('button',{name:'Back to workspace'}).click();
  await page.getByRole('button',{name:'Billing',exact:true}).click();
  await page.getByRole('combobox',{name:'Saved estimate',exact:true}).selectOption(estimateId);
  const reprint=await estimatePdf();
  expect(reprint.bytes.equals(originalEstimate.bytes)).toBe(true);
  expect(enquiryCounts()).toBe(beforeEnquiry);
  expect((await browser.newContext({baseURL}).then(async context=>{
    try { return (await context.request.get(originalEstimate.path)).status(); }
    finally { await context.close(); }
  }))).toBe(401);
  const order=page.getByRole('combobox',{name:'Synthetic order',exact:true});
  await expect(order.locator('option').nth(1)).toHaveText(/Synthetic order/,{timeout:15000});
  await order.selectOption({index:1});
  await page.getByRole('checkbox',{name:'Synthetic reception assay',exact:true}).first().check();
  await page.getByRole('button',{name:'Review invoice quote'}).click();
  await expect(page.getByRole('region',{name:'Quotation review'})).toContainText('Total SYN');
  const posting=page.waitForResponse(response=>response.url().endsWith('/synthetic/invoices')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Confirm invoice issuance'}).click();
  const issuedInvoice=await (await posting).json();
  const invoiceId=String(issuedInvoice.document.id);
  expect(invoiceId).toMatch(/^[a-f0-9-]{36}$/);
  function cents(amount:string) {
    expect(amount).toMatch(/^\d+\.\d{2}$/);
    return BigInt(amount.replace('.',''));
  }
  function decimal(amount:bigint) {
    return String(amount/100n)+'.'+String(amount%100n).padStart(2,'0');
  }
  const heading=page.getByRole('heading',{name:/^Invoice SYNFIN-INVOICE/});
  await expect(heading).toBeVisible();
  const invoiceLabel=(await heading.innerText()).slice('Invoice '.length);
  await page.getByRole('button',{name:'Add tender'}).click();
  await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption('CASH');
  await page.getByLabel('Amount 1',{exact:true}).fill('1.00');
  await page.getByRole('button',{name:'Record payment',exact:true}).click();
  await expect(page.getByText(/PARTIALLY_PAID.*Outstanding SYN/)).toBeVisible();
  await page.getByRole('button',{name:'Add tender'}).click();
  await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption('CARD');
  await page.getByLabel('Amount 1',{exact:true}).fill('1.50');
  await page.getByRole('button',{name:'Record payment',exact:true}).click();
  await expect(page.getByText('RECEIPT 1.50 CARD')).toBeVisible();
  const due=page.getByText(/PARTIALLY_PAID.*Outstanding SYN/);
  const amountDue=cents(String(issuedInvoice.balance.due))-250n;
  const originalDue='PARTIALLY_PAID. Outstanding SYN '+decimal(amountDue);
  await expect(due).toHaveText(originalDue);
  const invoiceEvents=()=>sql(`SELECT count(*) FROM synthetic_invoice_events WHERE invoice_id='${invoiceId}'`);
  const originalEvents=invoiceEvents();
  for(const [index,method,amount] of [[1,'CASH','0.25'],[2,'UPI','999999.00']] as const) {
    await page.getByRole('button',{name:'Add tender'}).click();
    await page.getByRole('combobox',{name:'Method '+index,exact:true}).selectOption(method);
    await page.getByLabel('Amount '+index,{exact:true}).fill(amount);
  }
  const invalid=page.waitForResponse(response=>response.url().endsWith('/payments')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Record payment',exact:true}).click();
  expect((await invalid).status()).toBe(422);
  await expect(due).toHaveText(originalDue);
  await expect(page.getByText('RECEIPT 0.25 CASH')).toHaveCount(0);
  expect(invoiceEvents()).toBe(originalEvents);
  await page.getByLabel('Amount 2',{exact:true}).fill(decimal(amountDue-25n));
  await page.getByRole('button',{name:'Record payment',exact:true}).click();
  await expect(page.getByText('PAID. Outstanding SYN 0.00',{exact:true})).toBeVisible();
  await expect(page.getByText('RECEIPT 0.25 CASH')).toBeVisible();
  await page.getByRole('button',{name:'Back to workspace'}).click();
  await page.getByRole('button',{name:'Billing',exact:true}).click();
  await page.getByRole('button',{name:'Open '+invoiceLabel,exact:true}).click();
  await expect(page.getByText('RECEIPT 1.00 CASH')).toBeVisible();
  const receipt=page.waitForResponse(response=>response.url().includes('/billing/synthetic/files/'));
  await page.getByText('RECEIPT 1.00 CASH').getByRole('button',{name:'Download receipt PDF'}).click();
  const response=await receipt;
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/pdf');
  expect((await response.body()).subarray(0,5).toString()).toBe('%PDF-');

  const originalInvoice=page.waitForResponse(candidate=>candidate.url().includes('/synthetic/files/'));
  await page.getByRole('button',{name:'Download invoice PDF',exact:true}).click();
  const originalInvoiceBytes=await (await originalInvoice).body();
  await page.getByRole('button',{name:'Re-verify MFA'}).click();
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(await nextOtp());
  await page.getByRole('button',{name:'Verify MFA',exact:true}).click();
  await expect(page.getByRole('button',{name:'Verify MFA',exact:true})).toHaveCount(0);
  const corrections=page.getByRole('combobox',{name:'Correction type',exact:true});
  const payments=page.getByRole('combobox',{name:'Original payment',exact:true});
  await payments.selectOption({label:'CASH 1.00'});
  const paymentId=await payments.inputValue();
  function approval(target:string,kind:string,amount:string,payment?:string,line?:number) {
    expect(target).toMatch(/^[a-f0-9-]{36}$/);
    if(payment) expect(payment).toMatch(/^[a-f0-9-]{36}$/);
    expect(amount).toMatch(/^-?\d+\.\d{2}$/);
    return sql(`INSERT INTO synthetic_financial_approvals(organization_id,branch_id,id,invoice_id,kind,invoice_version,
      amount,expires_at,payment_id,line_position) SELECT organization_id,branch_id,gen_random_uuid(),id,'${kind}',
      version,${amount},statement_timestamp()+interval '10 minutes',${payment?"'"+payment+"'":'NULL'},${line??'NULL'}
      FROM synthetic_invoices WHERE id='${target}' RETURNING id`).split(/\s/)[0];
  }
  async function correct(amount:string|undefined,evidence:string,status:number) {
    if(amount) await page.getByLabel('Correction amount').fill(amount);
    await page.getByLabel('Reason',{exact:true}).fill('Synthetic workstation verification');
    await page.getByLabel('Approval reference').fill(evidence);
    if(await payments.count()) {
      await payments.selectOption(paymentId);
      await expect(payments).toHaveValue(paymentId);
    }
    page.once('dialog',dialog=>dialog.accept());
    const reply=page.waitForResponse(candidate=>
      /\/(refunds|adjustments|cancel)$/.test(candidate.url())&&candidate.request().method()==='POST');
    await page.getByRole('button',{name:'Record correction',exact:true}).click();
    expect((await reply).status()).toBe(status);
    if(status===201) await expect(page.getByRole('status')).toContainText('Correction recorded');
    else await expect(page.getByRole('alert').filter({hasText:'The request failed'})).toContainText(String(status));
  }
  await correct('0.40',approval(invoiceId,'REFUND','0.40',paymentId),201);
  await expect(page.getByText('REFUND 0.40 CASH')).toBeVisible();
  await correct('0.61',approval(invoiceId,'REFUND','0.61',paymentId),422);
  await correct('0.60',approval(invoiceId,'REFUND','0.60',paymentId),201);
  await expect(page.getByText('REFUND 0.60 CASH')).toBeVisible();
  const refundPdf=page.waitForResponse(candidate=>candidate.url().includes('/synthetic/files/'));
  await page.getByText('REFUND 0.60 CASH').getByRole('button',{name:'Download refund PDF'}).click();
  expect((await refundPdf).status()).toBe(200);
  await corrections.selectOption('adjustments');
  await page.getByLabel('Invoice line').fill('1');
  await correct('-1.00',approval(invoiceId,'ADJUSTMENT','-1.00',undefined,1),201);
  const reprintInvoice=page.waitForResponse(candidate=>candidate.url().includes('/synthetic/files/'));
  await page.getByRole('button',{name:'Download invoice PDF',exact:true}).click();
  expect((await (await reprintInvoice).body()).equals(originalInvoiceBytes)).toBe(true);
  await corrections.selectOption('cancel');
  await correct(undefined,approval(invoiceId,'CANCELLATION','0.00'),422);
  await order.selectOption({index:1});
  await page.getByRole('checkbox',{name:'Synthetic reception assay',exact:true}).first().check();
  await page.getByRole('button',{name:'Review invoice quote'}).click();
  const unusedPosting=page.waitForResponse(candidate=>candidate.url().endsWith('/synthetic/invoices')&&candidate.request().method()==='POST');
  await page.getByRole('button',{name:'Confirm invoice issuance'}).click();
  const unused=await (await unusedPosting).json();
  await expect(page.getByRole('heading',{name:'Invoice '+String(unused.document.number)})).toBeVisible();
  await corrections.selectOption('cancel');
  await correct(undefined,approval(String(unused.document.id),'CANCELLATION','-'+String(unused.balance.billed)),201);
  await expect(page.getByText('Cancelled. Outstanding SYN 0.00',{exact:true})).toBeVisible();

  await order.selectOption({index:1});
  await page.getByRole('checkbox',{name:'Synthetic reception assay',exact:true}).first().check();
  await page.getByRole('button',{name:'Review invoice quote'}).click();
  const fullPosting=page.waitForResponse(candidate=>candidate.url().endsWith('/synthetic/invoices')&&candidate.request().method()==='POST');
  await page.getByRole('button',{name:'Confirm invoice issuance'}).click();
  const full=await (await fullPosting).json();
  await expect(page.getByRole('heading',{name:'Invoice '+String(full.document.number)})).toBeVisible();
  await page.getByRole('button',{name:'Add tender'}).click();
  await page.getByRole('combobox',{name:'Method 1',exact:true}).selectOption('CASH');
  await page.getByLabel('Amount 1',{exact:true}).fill(String(full.balance.due));
  await page.getByRole('button',{name:'Record payment',exact:true}).click();
  await expect(page.getByText('PAID. Outstanding SYN 0.00',{exact:true})).toBeVisible();

  await page.getByRole('button',{name:'Back to workspace'}).click();
  await page.getByRole('button',{name:'Administration',exact:true}).click();
  await page.getByRole('button',{name:'Employees',exact:true}).click();
  await page.getByRole('row').filter({hasText:'D7 Staff NoMFA'}).getByRole('button',{name:'Manage Access'}).click();
  await page.getByRole('button',{name:'Re-verify MFA'}).click();
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByLabel('Authenticator code').fill(await nextOtp());
  await page.getByRole('button',{name:'Verify MFA',exact:true}).click();
  await expect(page.getByText(/Authenticator verified for 5 minutes/i)).toBeVisible();
  await page.getByRole('button',{name:'Additional permissions',exact:true}).click();
  await page.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
  await page.getByRole('combobox',{name:/^Permission \(/}).selectOption('invoice.read');
  await page.getByLabel('Reason',{exact:true}).fill('Synthetic invoice visibility');
  await page.getByRole('button',{name:'Add individual grant'}).click();
  await expect(page.getByText('Granted invoice.read to D7 Staff NoMFA.')).toBeVisible();

  const employee=await browser.newContext({baseURL});
  try {
    const staff=await employee.newPage();
    await staff.goto('/login');
    await staff.getByLabel('Username').fill('d7-staff-nomfa');
    await staff.getByLabel('Password',{exact:true}).fill(password);
    await staff.getByRole('button',{name:'Sign in'}).click();
    await staff.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Branch A'});
    await staff.getByRole('button',{name:'Open workspace'}).click();
    await staff.getByRole('button',{name:'Billing',exact:true}).click();
    await staff.getByRole('button',{name:'Open '+invoiceLabel,exact:true}).click();
    await expect(staff.getByRole('heading',{name:'Invoice '+invoiceLabel})).toBeVisible();
    const liveRevision=await staff.evaluate(async()=>String((await (await fetch('/api/v1/me')).json()).contextRevision));
    await page.getByRole('button',{name:'Permission restrictions',exact:true}).click();
    await page.getByRole('combobox',{name:'Scope',exact:true}).selectOption('BRANCH');
    await page.getByRole('combobox',{name:'Permission to DENY'}).selectOption('invoice.read');
    await page.getByLabel('Reason',{exact:true}).fill('Synthetic invoice access restriction');
    await page.getByRole('button',{name:'Add DENY restriction'}).click();
    await expect(page.getByText(/Added explicit DENY on invoice\.read/i)).toBeVisible();
    expect((await employee.request.get('/api/v1/billing/synthetic/invoices',
      {headers:{'X-Context-Revision':liveRevision}})).status()).toBe(401);
    await page.getByRole('button',{name:'Additional permissions',exact:true}).click();
    await page.getByRole('row').filter({hasText:'invoice.read'}).getByRole('button',{name:'Revoke',exact:true}).click();
    await page.getByLabel('Revocation reason').fill('Synthetic invoice visibility revoked');
    await page.getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(page.getByText(/Revoked individual grant invoice\.read/i)).toBeVisible();
  } finally {
    await employee.close();
  }
});
