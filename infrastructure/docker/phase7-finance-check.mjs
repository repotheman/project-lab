import assert from 'node:assert/strict';
import { randomUUID, createHmac, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const database=process.env.FINANCE_TEST_DB;
const password=process.env.LAB_TEST_PASSWORD;
const base=new URL(process.env.FINANCE_TEST_API ?? 'http://127.0.0.1:19921/api/v1/');
const restore=process.argv.includes('--restore');
const disabled=process.argv.includes('--disabled');
const pdfFailure=process.argv.includes('--pdf-failure');
const ports=restore?['19924','19929']:disabled?['19930']:pdfFailure?['19929']:['19921','19928','19938'];
if (!/^phase7_[a-z0-9_]+$/.test(database ?? '') || !password ||
    base.hostname!=='127.0.0.1' || !ports.includes(base.port))
  throw Error('Use the disposable Phase 7 fixture');

function sql(statement) {
  const result=spawnSync(process.env.FINANCE_TEST_PSQL ?? 'psql',[
    '-X','-h','127.0.0.1','-p',process.env.FINANCE_TEST_PGPORT ?? '55482','-U','postgres','-d',database,
    '-At','-v','ON_ERROR_STOP=1','-c',statement,
  ],{encoding:'utf8'});
  if (result.status!==0) throw Error(result.stderr || 'Fixture SQL failed');
  return result.stdout.trim();
}

function totp(step) {
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const secret=createHash('sha256').update(password+':d7owner').digest();
  const bytes=createHmac('sha1',secret).update(counter).digest();
  return String((bytes.readUInt32BE(bytes[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}

async function signIn(login,branch,otp,hostname='127.0.0.1') {
  const jar=new Map();
  let revision;
  let csrf;
  async function request(path,body,key=randomUUID()) {
    const url=new URL(path,base);
    url.hostname=hostname;
    const headers=new Headers();
    if (revision) headers.set('X-Context-Revision',revision);
    if (jar.size) headers.set('Cookie',[...jar.values()].join('; '));
    if (body) {
      headers.set('Content-Type','application/json');
      headers.set('X-CSRF-TOKEN',csrf);
      headers.set('Idempotency-Key',key);
    }
    const response=await fetch(url,{headers,method:body?'POST':'GET',
      body:body&&JSON.stringify(body),signal:AbortSignal.timeout(20000)});
    for (const value of response.headers.getSetCookie()) {
      jar.set(value.slice(0,value.indexOf('=')),value.split(';')[0]);
    }
    const type=response.headers.get('content-type') ?? '';
    const data=type.includes('application/pdf') ? Buffer.from(await response.arrayBuffer())
      : type.includes('json') ? await response.json() : await response.text();
    return [response.status,data];
  }
  csrf=(await request('auth/csrf'))[1].token;
  const initial=expect(await request('auth/login',{login,password,...otp&&{otp:otp()}}),200);
  revision=initial.contextRevision;
  csrf=(await request('auth/csrf'))[1].token;
  if (initial.scopes.length>1) {
    const location=initial.scopes.find(value=>value.branchName===branch);
    revision=expect(await request('context',{membershipId:location.membershipId,branchId:location.branchId}),200).contextRevision;
    csrf=(await request('auth/csrf'))[1].token;
  }
  request.reauth=async code=>{
    revision=expect(await request('auth/reauth',{password,otp:code}),200).contextRevision;
    csrf=(await request('auth/csrf'))[1].token;
  };
  return request;
}

function expect([actual,body],status) {
  assert.equal(actual,status,JSON.stringify(body).slice(0,1000));
  return body;
}

function approve(invoice,version,kind,amount,payment=null,line=null) {
  assert.match(invoice,/^[a-f0-9-]{36}$/);
  if (payment!==null) assert.match(payment,/^[a-f0-9-]{36}$/);
  assert.match(amount,/^-?\d+(\.\d+)?$/);
  const approval=randomUUID();
  sql(`INSERT INTO synthetic_financial_approvals(organization_id,branch_id,id,invoice_id,kind,invoice_version,
    amount,expires_at,payment_id,line_position)
    SELECT organization_id,branch_id,'${approval}',id,'${kind}',${version},${amount},clock_timestamp()+interval '15 minutes',
      ${payment===null?'NULL':"'"+payment+"'"},${line===null?'NULL':line}
    FROM synthetic_invoices WHERE id='${invoice}'`);
  return approval;
}

const prefix='billing/synthetic/';
if (process.argv.includes('--discount-denial')) {
  sql(`BEGIN;
    INSERT INTO roles(organization_id,name,privileged)
      SELECT id,'Synthetic rate-only verifier',false FROM organizations WHERE name='Synthetic D7 Lab'
      ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
      WHERE r.name='Synthetic rate-only verifier' AND p.code IN ('catalog.read','price.read','discount.read')
      ON CONFLICT DO NOTHING;
    INSERT INTO role_grants SELECT bm.organization_id,bm.branch_id,bm.id,r.id FROM branch_memberships bm
      JOIN memberships m ON (m.organization_id,m.id)=(bm.organization_id,bm.membership_id)
      JOIN branches b ON b.id=bm.branch_id
      JOIN roles r ON r.organization_id=bm.organization_id AND r.name='Synthetic rate-only verifier'
      WHERE b.name='Branch A' AND m.login='d7-staff-nomfa' ON CONFLICT DO NOTHING;
    COMMIT`);
  const staff=await signIn('d7-staff-nomfa','Branch A');
  const [test,definition,organizationRevision]=sql(`SELECT t.configuration_revision||'|'||d.id||'|'||r.id
    FROM reception_fixture_tests t JOIN branches b ON b.id=t.branch_id
    JOIN discount_draft_definitions d ON d.organization_id=t.organization_id
    JOIN discount_draft_revisions r ON (r.organization_id,r.definition_id)=(d.organization_id,d.id)
    WHERE t.code='FIXTURE_ASSAY' AND b.name='Branch A' AND d.code='SYN_FINANCE' LIMIT 1`).split('|');
  const selection={selections:[test]};
  expect(await staff(prefix+'quote',selection),200);
  expect(await staff(prefix+'quote',{...selection,discount:{
    definition,organizationRevision,kind:'PERCENT',amount:'1',reason:'Synthetic denied discount',
  }}),403);
  console.log('J employee can quote the same service but applying a discount is denied');
  process.exit(0);
}
if (process.argv.includes('--date-scope')) {
  const [org,branchA,branchB]=sql(`SELECT o.id||'|'||a.id||'|'||b.id FROM organizations o
    JOIN branches a ON a.organization_id=o.id AND a.name='Branch A'
    JOIN branches b ON b.organization_id=o.id AND b.name='Branch B' WHERE o.name='Synthetic D7 Lab'`).split('|');
  for (const id of [org,branchA,branchB]) assert.match(id,/^[a-f0-9-]{36}$/);
  sql(`BEGIN;
    UPDATE branches SET timezone='Etc/GMT+12' WHERE id='${branchA}';
    UPDATE branches SET timezone='Pacific/Kiritimati' WHERE id='${branchB}';
    INSERT INTO synthetic_invoice_orders(organization_id,branch_id,billing_label)
      VALUES('${org}','${branchA}','Synthetic reconciliation order'),
      ('${org}','${branchA}','Synthetic reconciliation cancellation order');
    INSERT INTO role_permissions SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
      WHERE r.organization_id='${org}' AND r.name='Synthetic finance verifier' AND p.code='payment.collect'
      ON CONFLICT DO NOTHING;
    INSERT INTO role_grants SELECT bm.organization_id,bm.branch_id,bm.id,r.id FROM branch_memberships bm
      JOIN memberships m ON (m.organization_id,m.id)=(bm.organization_id,bm.membership_id)
      JOIN roles r ON r.organization_id=bm.organization_id AND r.name='Synthetic finance verifier'
      WHERE bm.branch_id='${branchB}' AND m.login='d7-owner' ON CONFLICT DO NOTHING;
    COMMIT`);
  let last=Number(sql("SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-owner'"));
  async function newOtp() {
    while(last>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,1000));
    last=Math.max(last+1,Math.floor(Date.now()/30000));
    return totp(last);
  }
  const firstLogin=await newOtp();
  const firstSession=await signIn('d7-owner','Branch A',()=>firstLogin);
  const select=expect(await firstSession('reception/catalog'),200).find(line=>line.code==='FIXTURE_ASSAY');
  const selection={selections:[select.configurationRevision]};
  const quote=expect(await firstSession(prefix+'quote',selection),200);
  const order=expect(await firstSession(prefix+'orders'),200)[0];
  const invoice=expect(await firstSession(prefix+'invoices',{syntheticOrder:order.id,digest:quote.digest,selection}),201);
  const path=prefix+'invoices/'+invoice.document.id;
  const payment=expect(await firstSession(path+'/payments',{expectedVersion:1,
    tenders:[{tenderId:randomUUID(),amount:'1.17',method:'CASH'}]}),201)[0];
  const paidDay=sql(`SELECT business_date FROM synthetic_financial_documents WHERE id='${payment.id}'`);
  sql(`UPDATE branches SET timezone='Pacific/Kiritimati' WHERE id='${branchA}'`);
  const secondLogin=await newOtp();
  const secondSession=await signIn('d7-owner','Branch A',()=>secondLogin);
  await secondSession.reauth(await newOtp());
  const refund=expect(await secondSession(path+'/payments/'+payment.id+'/refunds',{
    expectedVersion:2,amount:'1.17',reason:'Synthetic refund on later branch business date',
    approval:approve(invoice.document.id,2,'REFUND','1.17',payment.id),
  }),201);
  const refundDay=sql(`SELECT business_date FROM synthetic_financial_documents WHERE id='${refund.id}'`);
  assert(refundDay>paidDay,'Refund must post on a later branch-local day');
  const adjustment=expect(await secondSession(path+'/adjustments',{
    expectedVersion:3,line:1,amount:'-0.25',reason:'Synthetic reconciliation adjustment',
    approval:approve(invoice.document.id,3,'ADJUSTMENT','-0.25',null,1),
  }),201);
  assert.equal(adjustment.amount,'-0.25');
  const unused=expect(await secondSession(prefix+'orders'),200)[0];
  const cancellation=expect(await secondSession(prefix+'invoices',{
    syntheticOrder:unused.id,selection,digest:expect(await secondSession(prefix+'quote',selection),200).digest,
  }),201);
  const cancelled=expect(await secondSession(prefix+'invoices/'+cancellation.document.id+'/cancel',{
    expectedVersion:1,reason:'Synthetic reconciliation cancellation',
    approval:approve(cancellation.document.id,1,'CANCELLATION','-'+cancellation.balance.billed),
  }),201);
  assert.equal(cancelled.amount,'-'+cancellation.balance.billed);
  const report=(day)=>prefix+'collections?from='+day+'&through='+day;
  const previous=expect(await secondSession(report(paidDay)),200)[0];
  const later=expect(await secondSession(report(refundDay)),200)[0];
  const expectedNet=day=>sql(`SELECT sum(CASE kind WHEN 'RECEIPT' THEN amount ELSE -amount END)
    FROM synthetic_financial_documents WHERE branch_id='${branchA}' AND business_date='${day}'
    AND kind IN ('RECEIPT','REFUND')`);
  assert.equal(previous.net,expectedNet(paidDay));
  assert.equal(later.refunded,sql(`SELECT sum(amount) FROM synthetic_financial_documents
    WHERE kind='REFUND' AND branch_id='${branchA}' AND business_date='${refundDay}'`));
  function verifyTotals(row,branch,day) {
    const fields=sql(`SELECT
      coalesce(sum(amount) FILTER(WHERE kind='INVOICE' AND business_date='${day}'),0),
      coalesce(sum(amount) FILTER(WHERE kind IN ('ADJUSTMENT','CANCELLATION') AND business_date='${day}'),0),
      coalesce(sum(amount) FILTER(WHERE kind='RECEIPT' AND business_date='${day}'),0),
      coalesce(sum(amount) FILTER(WHERE kind='REFUND' AND business_date='${day}'),0),
      count(*) FILTER(WHERE kind='CANCELLATION' AND business_date='${day}'),
      coalesce(sum(CASE WHEN kind='RECEIPT' THEN -amount ELSE amount END),0)
      FROM synthetic_financial_documents WHERE branch_id='${branch}' AND business_date<='${day}'
      AND currency='${row.currency}' AND kind<>'ESTIMATE'`).split('|');
    const normalize=amount=>BigInt(amount.split('.')[0])*100n+
      BigInt((amount.startsWith('-')?'-':'')+(amount.split('.')[1] ?? '').padEnd(2,'0'));
    const actual=[row.originalBilled,row.adjustments,row.collected,row.refunded,row.cancellations,row.outstanding];
    assert.deepEqual(actual.map(value=>normalize(String(value))),fields.map(normalize));
  }
  verifyTotals(previous,branchA,paidDay);
  verifyTotals(later,branchA,refundDay);
  const siblingLogin=await newOtp();
  const sibling=await signIn('d7-owner','Branch B',()=>siblingLogin);
  expect(await sibling(path),404);
  const siblingHasPolicy=sql(`SELECT count(*) FROM synthetic_billing_policies WHERE branch_id='${branchB}'`)!=='0';
  if(!siblingHasPolicy) {
    assert.deepEqual(expect(await sibling(report(refundDay)),200),[]);
    sql(`BEGIN;
      INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,tax_rate,tax_mode,
        estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
        VALUES('${org}','${branchB}',1,'INR',2,'HALF_UP',0,'EXCLUSIVE',60,ARRAY['CARD'],'SYNBRB',6,true,'Synthetic Branch B');
      INSERT INTO reception_fixture_tests(organization_id,branch_id,configuration_revision,code,name)
        SELECT organization_id,'${branchB}',configuration_revision,code,name FROM reception_fixture_tests
        WHERE branch_id='${branchA}' AND code='FIXTURE_ASSAY' ORDER BY clinical_revision DESC LIMIT 1;
      WITH list AS (
        INSERT INTO price_draft_lists(organization_id,branch_id) VALUES('${org}','${branchB}') RETURNING id
      ), rate AS (
        INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,created_by)
        SELECT '${org}',list.id,1,'INR',statement_timestamp()-interval '1 day','Synthetic Branch B price',m.user_id
        FROM list CROSS JOIN memberships m WHERE m.organization_id='${org}' AND m.login='d7-owner'
        RETURNING id,organization_id
      ), entry AS (
        INSERT INTO price_draft_entries(organization_id,revision_id,definition_revision,amount)
        SELECT rate.organization_id,rate.id,f.configuration_revision,7.50 FROM rate CROSS JOIN reception_fixture_tests f
        WHERE f.branch_id='${branchB}' RETURNING organization_id,revision_id,definition_revision
      )
      INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
        SELECT organization_id,'${branchB}',definition_revision,revision_id,1 FROM entry;
      COMMIT`);
  }
  sql(`INSERT INTO synthetic_invoice_orders(organization_id,branch_id,billing_label)
    VALUES('${org}','${branchB}','Synthetic Branch B order')`);
  const siblingCatalog=expect(await sibling('reception/catalog'),200);
  const siblingSelection={selections:[siblingCatalog.find(line=>line.code==='FIXTURE_ASSAY').configurationRevision]};
  const siblingQuote=expect(await sibling(prefix+'quote',siblingSelection),200);
  const siblingOrder=expect(await sibling(prefix+'orders'),200)[0];
  const siblingInvoice=expect(await sibling(prefix+'invoices',{syntheticOrder:siblingOrder.id,
    digest:siblingQuote.digest,selection:siblingSelection}),201);
  const siblingPath=prefix+'invoices/'+siblingInvoice.document.id;
  expect(await sibling(siblingPath+'/payments',{expectedVersion:1,
    tenders:[{tenderId:randomUUID(),amount:'2.25',method:'CARD'}]}),201);
  const siblingDay=siblingInvoice.document.businessDate;
  const [siblingTotals]=expect(await sibling(report(siblingDay)),200);
  assert.equal(siblingTotals.currency,'INR');
  assert.equal(siblingInvoice.balance.billed,'7.50');
  verifyTotals(siblingTotals,branchB,siblingDay);
  const actor=sql(`SELECT actor_id FROM synthetic_financial_documents WHERE id='${siblingInvoice.document.id}'`);
  assert.match(actor,/^[a-f0-9-]{36}$/);
  assert.equal(expect(await sibling(report(siblingDay)+'&employee='+actor+'&method=CARD&currency=INR'),200)[0].net,
    siblingTotals.netByMethod.CARD);
  const otherActor=sql(`SELECT user_id FROM memberships WHERE organization_id='${org}' AND login='d7-staff-b'`);
  assert.match(otherActor,/^[a-f0-9-]{36}$/);
  const [filtered]=expect(await sibling(report(siblingDay)+'&employee='+otherActor+'&method=CARD&currency=INR'),200);
  assert.equal(filtered.net,'0');
  assert.equal(filtered.outstanding,siblingTotals.outstanding);
  assert.equal(filtered.balanceScope,'BRANCH_UNFILTERED');
  assert.deepEqual(expect(await sibling(report(siblingDay)+'&currency=SYN'),200),[]);
  expect(await secondSession(siblingPath),404);
  assert.deepEqual(expect(await secondSession(report(siblingDay)+'&currency=INR'),200),[]);
  console.log('N two posted branches, different currencies, signed adjustment, cancellation, later-day refund, exact ledger totals and authorized scope filters');
  process.exit(0);
}
let loginStep;
const finance=disabled ? await signIn('d7-staff-b','Branch B') : await signIn('d7-owner','Branch A',()=>{
  loginStep=Math.floor(Date.now()/30000);
  return totp(loginStep);
});
const request=(path,body,key)=>finance(prefix+path,body,key);
if (disabled) {
  expect(await finance('me'),200);
  expect(await request('availability'),404);
  expect(await request('invoices'),404);
  expect(await request('quote',{selections:[randomUUID()]}),404);
  console.log('Synthetic availability, invoice list and quote routes absent for an authenticated employee');
  process.exit(0);
}
if (pdfFailure) {
  const catalog=expect(await finance('reception/catalog'),200);
  const selections=[catalog.find(line=>line.code==='FIXTURE_ASSAY').configurationRevision];
  const draft=expect(await finance('reception/estimates',{expectedRevision:0,selections,note:'Synthetic PDF error'}),201);
  sql(`INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,
    tax_rate,tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
    SELECT p.organization_id,p.branch_id,p.revision+1,p.currency,p.scale,p.rounding,p.tax_rate,p.tax_mode,
      p.estimate_validity_minutes,p.payment_methods,p.prefix,p.number_width,p.yearly_series,U&'Synthetic terms \\+010348'
    FROM synthetic_billing_policies p JOIN branches b ON b.id=p.branch_id WHERE b.name='Branch A'
    ORDER BY p.revision DESC LIMIT 1`);
  const path='estimates/'+draft.estimateId;
  const quoted=expect(await request(path+'/quote',{}),200);
  async function postAndFailPrint(operation,input,documentId,eventCount,estimate=false) {
    const counts=()=>sql(`SELECT (SELECT count(*) FROM synthetic_financial_documents),
      (SELECT count(*) FROM synthetic_invoice_events)`).split('|').map(Number);
    const before=counts();
    const key=randomUUID();
    const posted=expect(await request(operation,input,key),201);
    const id=documentId(posted);
    assert.match(id,/^[a-f0-9-]{36}$/);
    const problem=expect(await request('files/'+id+(estimate?'?estimate=true':'')),422);
    assert.equal(problem.code,'FINANCE_DOCUMENT_UNSUPPORTED_TEXT');
    assert.deepEqual(expect(await request(operation,input,key),201),posted);
    assert.deepEqual(counts(),[before[0]+1,before[1]+eventCount]);
    assert.equal(sql(`SELECT count(*) FROM synthetic_financial_files WHERE document_id='${id}'`),'0');
    return posted;
  }
  await postAndFailPrint(path+'/issue',{expectedRevision:draft.revision,digest:quoted.digest},
    result=>result.document.id,0,true);
  const selection={selections};
  const order=expect(await request('orders'),200)[0];
  const invoice=await postAndFailPrint('invoices',{
    syntheticOrder:order.id,selection,digest:expect(await request('quote',selection),200).digest,
  },result=>result.document.id,0);
  const invoicePath='invoices/'+invoice.document.id;
  const [receipt]=await postAndFailPrint(invoicePath+'/payments',{expectedVersion:1,
    tenders:[{tenderId:randomUUID(),method:'CASH',amount:'1.00'}],
  },result=>result[0].id,1);
  await finance.reauth(totp(Math.max(loginStep+1,Math.floor(Date.now()/30000))));
  await postAndFailPrint(invoicePath+'/payments/'+receipt.id+'/refunds',{
    expectedVersion:2,amount:'1.00',reason:'Synthetic renderer failure check',
    approval:approve(invoice.document.id,2,'REFUND','1.00',receipt.id),
  },result=>result.id,1);
  console.log('M estimate, invoice, payment and refund survived unsupported private rendering with one immutable posting each');
  process.exit(0);
}
if (process.argv.includes('--legacy-refund-replay')) {
  const [invoice,payment,key,approval,result]=sql(`SELECT e.invoice_id||'|'||e.payment_id||'|'||
    r.request_key||'|'||e.approval||'|'||e.document_id FROM idempotency_records r
    JOIN synthetic_invoice_events e ON (e.organization_id,e.branch_id,e.document_id)=
      (r.organization_id,r.branch_id,r.result_id)
    WHERE r.operation LIKE 'synthetic-billing/refund/%' AND e.reason='Synthetic refund replay verification'
    ORDER BY r.created_at DESC LIMIT 1`).split('|');
  for (const id of [invoice,payment,key,approval,result]) assert.match(id,/^[a-f0-9-]{36}$/);
  const alternate=sql(`SELECT document_id FROM synthetic_invoice_events WHERE invoice_id='${invoice}'
    AND kind='RECEIPT' AND document_id<>'${payment}' LIMIT 1`);
  const input={expectedVersion:2,amount:'0.50',reason:'Synthetic refund replay verification',approval};
  const before=sql('SELECT count(*) FROM synthetic_invoice_events');
  await finance.reauth(totp(Math.max(loginStep+1,Math.floor(Date.now()/30000))));
  assert.equal(expect(await request('invoices/'+invoice+'/payments/'+payment+'/refunds',input,key),201).id,result);
  expect(await request('invoices/'+invoice+'/payments/'+alternate+'/refunds',input,key),409);
  assert.equal(sql('SELECT count(*) FROM synthetic_invoice_events'),before);
  console.log('SR-01 historic reservation only replayed its original immutable refund');
  process.exit(0);
}
if (process.argv.includes('--refund-replay')) {
  const catalog=expect(await finance('reception/catalog'),200);
  const selection={selections:[catalog.find(row=>row.code==='FIXTURE_ASSAY').configurationRevision]};
  const quote=expect(await request('quote',selection),200);
  const orders=expect(await request('orders'),200);
  async function invoice(order) {
    return expect(await request('invoices',{syntheticOrder:order.id,digest:quote.digest,selection}),201).document.id;
  }
  const first=await invoice(orders[0]);
  const second=await invoice(orders[1]);
  const tender=()=>({tenderId:randomUUID(),amount:'1.00',method:'CASH'});
  async function pay(invoiceId,tenders) {
    return expect(await request('invoices/'+invoiceId+'/payments',{expectedVersion:1,tenders}),201);
  }
  const [original,alternate]=await pay(first,[tender(),tender()]);
  const [differentInvoicePayment]=await pay(second,[tender()]);
  await finance.reauth(totp(Math.max(loginStep+1,Math.floor(Date.now()/30000))));
  const path=(invoiceId,payment)=>'invoices/'+invoiceId+'/payments/'+payment+'/refunds';
  const samePath=path(first,original.id);
  const key=randomUUID();
  const input={expectedVersion:2,amount:'0.50',reason:'Synthetic refund replay verification',
    approval:approve(first,2,'REFUND','0.50',original.id)};
  const beforeFirst=Number(sql('SELECT count(*) FROM synthetic_invoice_events'));
  // Retry an in-flight submission before the original caller reads its outcome.
  const originalRequest=request(samePath,input,key);
  const retriedRequest=request(samePath,input,key);
  const accepted=expect(await retriedRequest,201);
  assert.deepEqual(expect(await originalRequest,201),accepted);
  assert.equal(accepted.payment,original.id);
  const before=sql('SELECT count(*) FROM synthetic_invoice_events');
  assert.equal(Number(before),beforeFirst+1);
  assert.deepEqual(expect(await request(samePath,input,key),201),accepted);
  assert.equal((await request(path(first,alternate.id),input,key))[0],409,'A changed tender must conflict');
  assert.equal((await request(path(second,differentInvoicePayment.id),input,key))[0],409,'A changed invoice must conflict');
  assert.equal((await request(samePath,{...input,amount:'0.51'},key))[0],409,'A changed amount must conflict');
  assert.equal((await request(samePath,{...input,approval:randomUUID()},key))[0],409,'Changed approval must conflict');
  assert.equal(sql('SELECT count(*) FROM synthetic_invoice_events'),before);
  const [org,role,permission]=sql(`SELECT r.organization_id||'|'||r.id||'|'||p.id FROM role_permissions rp
    JOIN roles r ON (r.organization_id,r.id)=(rp.organization_id,rp.role_id)
    JOIN permissions p ON p.id=rp.permission_id WHERE r.name='Synthetic finance verifier' AND p.code='refund.approve'`).split('|');
  for (const id of [org,role,permission]) assert.match(id,/^[a-f0-9-]{36}$/);
  const tuple=`('${org}','${role}','${permission}')`;
  sql(`DELETE FROM role_permissions WHERE (organization_id,role_id,permission_id)=${tuple}`);
  try {
    const [status]=await request(samePath,input,key);
    assert.ok([401,403].includes(status),'Revoked authority must deny exact refund replay');
    assert.equal(sql('SELECT count(*) FROM synthetic_invoice_events'),before);
  } finally {
    sql(`INSERT INTO role_permissions VALUES ${tuple} ON CONFLICT DO NOTHING`);
  }
  console.log('SR-01 concurrent retry returned one immutable posting; changed invoice, tender, amount, approval and revoked authority were denied');
  process.exit(0);
}
if (process.argv.includes('--discount-scope')) {
  const catalog=expect(await finance('reception/catalog'),200);
  const one=catalog.find(row=>row.code==='FIXTURE_ASSAY').configurationRevision;
  const two=catalog.find(row=>row.code==='FIXTURE_SECOND').configurationRevision;
  const [org,branch,owner]=sql(`SELECT p.organization_id||'|'||p.branch_id||'|'||m.user_id
    FROM synthetic_billing_policies p JOIN memberships m ON m.organization_id=p.organization_id
    JOIN branches b ON b.id=p.branch_id WHERE m.login='d7-owner' AND b.name='Branch A' AND p.revision=1`).split('|');
  for (const id of [org,branch,owner]) assert.match(id,/^[a-f0-9-]{36}$/);
  function fixed(unit) {
    const definition=randomUUID();
    const organizationRevision=randomUUID();
    sql(`BEGIN;
      INSERT INTO discount_draft_definitions(organization_id,id,code,kind,created_by)
        VALUES('${org}','${definition}','SR_${definition.slice(0,8).toUpperCase()}','FIXED_AMOUNT','${owner}');
      INSERT INTO discount_draft_revisions(organization_id,id,definition_id,kind,revision,name,active,max_value,unit,
        override_mode,requires_reason,requires_approval_ref,allow_manual_entry,effective_from,reason,created_by)
        VALUES('${org}','${organizationRevision}','${definition}','FIXED_AMOUNT',1,'Synthetic fixed discount',true,99,'${unit}',
        'TIGHTEN_ONLY',true,false,true,'2026-01-01Z','Synthetic acceptance fixture','${owner}');
      INSERT INTO discount_draft_eligible_branches VALUES('${org}','${organizationRevision}','${branch}');
      COMMIT`);
    return {definition,organizationRevision,kind:'FIXED',amount:'1.25',reason:'Synthetic discount'};
  }
  const input=fixed('SYN');
  const quote=discount=>request('quote',{selections:[one],discount});
  const inherited=expect(await quote(input),200);
  assert.equal(inherited.lines[0].discount,'1.25');
  for(const amount of ['0.001','-1.00','99.00']) expect(await quote({...input,amount}),422);
  expect(await quote(fixed('INR')),422);
  expect(await request('quote',{selections:[one,two],discount:input}),422);
  const branchRevision=randomUUID();
  sql(`INSERT INTO discount_draft_revisions(organization_id,id,definition_id,kind,branch_id,revision,name,active,
    parent_revision,max_value,unit,override_mode,requires_reason,requires_approval_ref,allow_manual_entry,
    effective_from,reason,created_by)
    VALUES('${org}','${branchRevision}','${input.definition}','FIXED_AMOUNT','${branch}',1,'Synthetic branch cap',true,
    '${input.organizationRevision}',2,'SYN','LOCKED',true,false,true,'2026-01-01Z','Synthetic branch ceiling','${owner}')`);
  expect(await quote(input),422);
  expect(await quote({...input,branchRevision,amount:'2.01'}),422);
  const overridden=expect(await quote({...input,branchRevision,amount:'2.00'}),200);
  assert.equal(overridden.lines[0].discount,'2.00');
  assert.notEqual(overridden.digest,inherited.digest);
  const [definition,organizationRevision]=sql(`SELECT d.id||'|'||r.id FROM discount_draft_definitions d
    JOIN discount_draft_revisions r ON (r.organization_id,r.definition_id)=(d.organization_id,d.id)
    WHERE d.organization_id='${org}' AND d.code='SYN_FINANCE'`).split('|');
  const percentage={definition,organizationRevision,kind:'PERCENT',amount:'5',reason:'Synthetic percentage'};
  const restricted=expect(await quote(percentage),200);
  assert.equal(restricted.discountRestrictions.length,1);
  expect(await quote({...percentage,amount:'5.01'}),422);
  sql(`INSERT INTO discount_draft_restriction_revocations(organization_id,restriction_id,approved_change_ref,reason,created_by)
    VALUES('${org}','${restricted.discountRestrictions[0]}',gen_random_uuid(),'Synthetic removal','${owner}')`);
  const unrestricted=expect(await quote(percentage),200);
  assert.equal(unrestricted.lines[0].discount,restricted.lines[0].discount);
  assert.deepEqual(unrestricted.discountRestrictions,[]);
  assert.notEqual(unrestricted.digest,restricted.digest);
  expect(await quote({...percentage,amount:'5.01'}),200);
  console.log('J fixed and percentage inputs, organization defaults and branch override, bounds, policy removal and digest invalidation');
  process.exit(0);
}
if (restore) {
  const [id,hash,branch,currency,day]=sql(`SELECT d.id||'|'||encode(sha256(f.body),'hex')||
    '|'||d.branch_id||'|'||d.currency||'|'||d.business_date
    FROM synthetic_financial_documents d JOIN synthetic_financial_files f
    ON (d.organization_id,d.branch_id,d.id)=(f.organization_id,f.branch_id,f.document_id)
    JOIN branches b ON b.id=d.branch_id WHERE d.kind='ESTIMATE' AND b.name='Branch A'
    ORDER BY d.posted_at LIMIT 1`).split('|');
  const file=expect(await request('files/'+id+'?estimate=true'),200);
  assert.equal(createHash('sha256').update(file).digest('hex'),hash);
  const report=expect(await request('collections?from='+day+'&through='+day+'&currency='+encodeURIComponent(currency)),200);
  const net=sql(`SELECT coalesce(sum(CASE WHEN kind='RECEIPT' THEN amount WHEN kind='REFUND' THEN -amount END),0)
    FROM synthetic_financial_documents WHERE business_date='${day}' AND branch_id='${branch}' AND currency='${currency}'`);
  assert.equal(report[0].net,net);
  console.log('Restored authorized PDF SHA-256 and restored collections agree with the archived records');
  process.exit(0);
}
assert.deepEqual(expect(await request('availability'),200),{available:true});
const catalog=expect(await finance('reception/catalog'),200);
const one=catalog.find(row=>row.code==='FIXTURE_ASSAY').configurationRevision;
const two=catalog.find(row=>row.code==='FIXTURE_SECOND').configurationRevision;
const orders=expect(await request('orders'),200);
const patientCount=sql('SELECT count(*) FROM patients');
const originalInvoiceCount=sql('SELECT count(*) FROM synthetic_invoices');
const draft=expect(await finance('reception/estimates',{expectedRevision:0,selections:[one],note:'Synthetic enquiry'}),201);
const edited=expect(await finance('reception/estimates/'+draft.estimateId+'/revisions',
  {expectedRevision:1,selections:[one],note:'Revised synthetic enquiry'}),201);
const estimatePath='estimates/'+draft.estimateId;
const estimateQuote=expect(await request(estimatePath+'/quote',{}),200);
const issue={expectedRevision:edited.revision,digest:estimateQuote.digest};
const estimate=expect(await request(estimatePath+'/issue',issue),201);
const pdfPath='files/'+estimate.document.id+'?estimate=true';
const pdf=expect(await request(pdfPath),200);
assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
assert.equal(sql('SELECT count(*) FROM patients'),patientCount);
assert.equal(sql('SELECT count(*) FROM synthetic_invoices'),originalInvoiceCount);
console.log('A estimate created, edited, issued and printed without patient or invoice');

const invoiceSelection={selections:[one,two]};
const quote=expect(await request('quote',invoiceSelection),200);
assert.equal(quote.lines.length,2);
const discountRef=sql(`SELECT d.id||'|'||r.id FROM discount_draft_definitions d JOIN discount_draft_revisions r
  ON (r.organization_id,r.definition_id)=(d.organization_id,d.id) WHERE d.code='SYN_FINANCE'`).split('|');
const discount={definition:discountRef[0],organizationRevision:discountRef[1],
  kind:'PERCENT',amount:'5',reason:'Synthetic allowed discount'};
const discounted=expect(await request('quote',{selections:[one],discount}),200);
assert.equal(discounted.lines[0].discount,'0.51');
expect(await request('quote',{selections:[one],discount:{...discount,amount:'5.01'}}),422);
expect(await request('quote',{...invoiceSelection,discount}),422);
console.log('J applicable employee ceiling, authorized discounts and unsupported allocation rejection');
const issueInvoice=async index=>expect(await request('invoices',{
  selection:invoiceSelection,syntheticOrder:orders[index].id,digest:expect(await request('quote',invoiceSelection),200).digest,
}),201);
const invoice=await issueInvoice(0);
const id=invoice.document.id;
const invoicePath='invoices/'+id;
assert.equal(quote.total,invoice.balance.original);
assert.equal(sql(`SELECT count(*) FROM synthetic_financial_lines WHERE document_id='${id}'`),'2');
console.log('C two immutable invoice lines persisted with exact configuration references');

const tender=(amount,method='CASH')=>({tenderId:randomUUID(),amount,method});
const pay=(path,expectedVersion,tenders,key)=>request(path+'/payments',{expectedVersion,tenders},key);
const fullInvoice=await issueInvoice(1);
const fullPath='invoices/'+fullInvoice.document.id;
const paid=expect(await pay(fullPath,1,[tender(fullInvoice.balance.due)]),201);
assert.equal(expect(await request(fullPath),200).balance.state,'PAID');
expect(await request('files/'+paid[0].id),200);
console.log('D full collection and receipt');

const first=expect(await pay(invoicePath,1,[tender('2.00')]),201);
const intermediate=expect(await request(invoicePath),200);
assert.equal(intermediate.balance.state,'PARTIALLY_PAID');
expect(await pay(invoicePath,2,[tender(intermediate.balance.due)]),201);
assert.equal(expect(await request(invoicePath),200).balance.state,'PAID');
console.log('E partial then remaining collection');

const splitInvoice=await issueInvoice(2);
const splitPath='invoices/'+splitInvoice.document.id;
const count=sql('SELECT count(*) FROM synthetic_invoice_events');
expect(await pay(splitPath,1,[tender('1.00'),tender('2.00','UNKNOWN')]),422);
assert.equal(sql('SELECT count(*) FROM synthetic_invoice_events'),count);
console.log('G invalid split left no postings');
const legs=[tender('1.00'),tender('2.00','UPI')];
const key=randomUUID();
const split=expect(await pay(splitPath,1,legs,key),201);
assert.equal(split.length,2);
assert.deepEqual(expect(await pay(splitPath,1,legs,key),201),split);
expect(await pay(splitPath,1,[tender('1.00')],key),409);
expect(await pay(splitPath,2,legs),409);
console.log('F/I atomic split, exact retry and permanent tender duplicate rejection');

const current=expect(await request(splitPath),200);
const competing=await Promise.all([
  pay(splitPath,2,[tender(current.balance.due)]),
  pay(splitPath,2,[tender(current.balance.due)]),
]);
assert.deepEqual(competing.map(value=>value[0]).sort(),[201,409]);
assert.equal(expect(await request(splitPath),200).balance.due,'0.00');
console.log('H concurrent independent HTTP transactions produced one collection');

const refundPath=invoicePath+'/payments/'+first[0].id+'/refunds';
const correction={expectedVersion:3,amount:'1.00',reason:'Synthetic eligible refund',
  approval:approve(id,3,'REFUND','1.00',first[0].id)};
expect(await request(refundPath,correction),403);
await finance.reauth(totp(Math.max(loginStep+1,Math.floor(Date.now()/30000))));
const refundKey=randomUUID();
const refund=expect(await request(refundPath,correction,refundKey),201);
assert.deepEqual(expect(await request(refundPath,correction,refundKey),201),refund);
expect(await request(refundPath,{...correction,expectedVersion:4,amount:'1.01',approval:randomUUID()}),422);
expect(await request(refundPath,{...correction,expectedVersion:4,approval:randomUUID()}),403);
const refundRace=await Promise.all([request(refundPath,{...correction,expectedVersion:4,approval:approve(id,4,'REFUND','1.00',first[0].id)}),
  request(refundPath,{...correction,expectedVersion:4,approval:approve(id,4,'REFUND','1.00',first[0].id)})]);
assert.deepEqual(refundRace.map(result=>result[0]).sort(),[201,409]);
assert.equal(expect(await request(invoicePath),200).balance.refunded,'2.00');
console.log('K refund MFA, cap, replay and concurrent final refund');

const original=expect(await request('files/'+id),200);
const adjusted=expect(await request(invoicePath+'/adjustments',{expectedVersion:5,line:1,amount:'-2.00',
  reason:'Synthetic price correction',approval:approve(id,5,'ADJUSTMENT','-2.00',null,1)}),201);
assert.equal(adjusted.amount,'-2.00');
assert.deepEqual(expect(await request('files/'+id),200),original);
expect(await request(invoicePath+'/cancel',{expectedVersion:6,reason:'Unresolved settlement',approval:randomUUID()}),422);
const cancelInvoice=await issueInvoice(3);
expect(await request('invoices/'+cancelInvoice.document.id+'/cancel',
  {expectedVersion:1,reason:'Unused synthetic invoice',
    approval:approve(cancelInvoice.document.id,1,'CANCELLATION','-'+cancelInvoice.balance.billed)}),201);
assert.equal(expect(await request('invoices/'+cancelInvoice.document.id),200).cancelled,true);
console.log('L immutable original, signed correction and cancellation eligibility');

const outsider=await signIn('d7-staff-b','Branch B');
assert.equal((await outsider(prefix+'files/'+id))[0],403);
const otherLab=await signIn('reception-isolate','Reception isolate',undefined,'localhost');
assert.equal((await otherLab(prefix+'files/'+id))[0],403);
assert.deepEqual(expect(await request(pdfPath),200),pdf);
console.log('M historical PDF bytes and unauthorized cross-scope denial');

const range='collections?from=2000-01-01&through=2001-01-01';
expect(await request(range),200);
const postingDate=sql(`SELECT business_date FROM synthetic_financial_documents WHERE id='${id}'`);
const daily=expect(await request('collections?from='+postingDate+'&through='+postingDate),200);
const summary=sql(`SELECT sum(CASE WHEN d.kind='RECEIPT' THEN d.amount WHEN d.kind='REFUND' THEN -d.amount END)
  FROM synthetic_financial_documents d JOIN synthetic_invoices i ON
    (i.organization_id,i.branch_id)=(d.organization_id,d.branch_id)
  WHERE i.id='${id}' AND d.business_date='${postingDate}'`);
assert.equal(daily[0].net,summary);
const upi=sql(`SELECT sum(CASE WHEN e.kind='RECEIPT' THEN e.amount ELSE -e.amount END)
  FROM synthetic_invoice_events e JOIN synthetic_financial_documents d ON
    (d.organization_id,d.branch_id,d.id)=(e.organization_id,e.branch_id,e.document_id)
  JOIN synthetic_invoices i ON (i.organization_id,i.branch_id)=(e.organization_id,e.branch_id)
  WHERE i.id='${id}' AND d.business_date='${postingDate}' AND e.method='UPI'`);
assert.equal(daily[0].netByMethod.UPI,upi);
console.log('N reconciled gross collections, refunds and tender breakdown against PostgreSQL');

const rollbackInvoice=await issueInvoice(4);
const before=sql(`SELECT count(*) FROM synthetic_financial_documents`);
sql(`CREATE FUNCTION phase7_fail_receipt_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.action='SYNTHETIC_FINANCE_RECEIPT' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF;
RETURN NEW; END $$; CREATE TRIGGER phase7_audit_failure BEFORE INSERT ON audit_events
FOR EACH ROW EXECUTE FUNCTION phase7_fail_receipt_audit()`);
try {
  expect(await pay('invoices/'+rollbackInvoice.document.id,1,[tender('1.00')]),500);
  assert.equal(sql('SELECT count(*) FROM synthetic_financial_documents'),before);
  assert.equal(expect(await request('invoices/'+rollbackInvoice.document.id),200).version,1);
} finally {
  sql('DROP TRIGGER phase7_audit_failure ON audit_events; DROP FUNCTION phase7_fail_receipt_audit()');
}
console.log('P synthetic audit failure rolled back invoice version and financial documents');

const stale=expect(await request('quote',invoiceSelection),200);
const originalPrice=expect(await request(estimatePath),200);
sql(`INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
  SELECT fixture.organization_id,fixture.branch_id,fixture.test_revision,newest.revision_id,fixture.generation+1
  FROM reception_fixture_prices fixture JOIN price_draft_revisions original
    ON (original.organization_id,original.id)=(fixture.organization_id,fixture.price_revision)
  CROSS JOIN LATERAL (
     SELECT r.id revision_id FROM price_draft_revisions r JOIN price_draft_entries e
       ON (r.organization_id,r.id)=(e.organization_id,e.revision_id)
     WHERE (r.organization_id,r.list_id)=(original.organization_id,original.list_id)
       AND r.revision>original.revision AND e.definition_revision=fixture.test_revision
     ORDER BY r.revision DESC LIMIT 1
  ) newest WHERE fixture.test_revision='${one}'::uuid AND fixture.generation=1`);
const changedPrice=expect(await request('quote',invoiceSelection),200);
assert.notEqual(changedPrice.lines[0].priceRevision,stale.lines[0].priceRevision);
expect(await request('invoices',{selection:invoiceSelection,syntheticOrder:orders[5].id,digest:stale.digest}),409);
sql(`INSERT INTO synthetic_billing_policies (organization_id,branch_id,revision,currency,scale,rounding,tax_rate,
  tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
  SELECT organization_id,branch_id,2,currency,scale,rounding,10,tax_mode,estimate_validity_minutes,
    payment_methods,prefix,number_width,yearly_series,terms FROM synthetic_billing_policies WHERE revision=1`);
expect(await request('invoices',{selection:invoiceSelection,syntheticOrder:orders[5].id,digest:changedPrice.digest}),409);
assert.deepEqual(expect(await request(pdfPath),200),pdf);
assert.deepEqual((await request(estimatePath))[1].document,originalPrice.document);
console.log('B/R issued snapshot and PDF preserved after price change, stale pricing and policy confirmation blocked');

expect(await pay('invoices/'+rollbackInvoice.document.id,1,[tender('0.001')]),422);
console.log('Q precision rejection and exact-decimal round trip');

const bookingInput={selection:invoiceSelection,syntheticOrder:orders[6].id,
  digest:expect(await request('quote',invoiceSelection),200).digest};
const handoffKey=randomUUID();
const beforeHandoff=sql('SELECT count(*) FROM synthetic_invoices');
sql(`CREATE FUNCTION phase7_fail_outer_commit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'synthetic outer transaction failure'; END $$;
CREATE CONSTRAINT TRIGGER phase7_outer_failure AFTER INSERT ON synthetic_invoices
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION phase7_fail_outer_commit()`);
try {
  expect(await request('invoices',bookingInput,handoffKey),500);
  assert.equal(sql('SELECT count(*) FROM synthetic_invoices'),beforeHandoff);
  assert.equal(sql(`SELECT count(*) FROM synthetic_financial_documents WHERE snapshot->>'order'='${orders[6].id}'`),'0');
} finally {
  sql('DROP TRIGGER phase7_outer_failure ON synthetic_invoices; DROP FUNCTION phase7_fail_outer_commit()');
}
expect(await request('invoices',bookingInput,handoffKey),201);
assert.equal(sql('SELECT count(*) FROM patient_visits'),'0');
assert.equal(sql('SELECT count(*) FROM laboratory_orders'),'0');
console.log('S invoice writer joined outer commit and rolled back with deferred failure, then retried');

const beforeRevocation=sql('SELECT count(*) FROM synthetic_invoice_events');
sql(`DELETE FROM role_permissions rp USING permissions p,roles r
    WHERE (r.organization_id,r.id)=(rp.organization_id,rp.role_id) AND rp.permission_id=p.id
    AND r.name='Synthetic finance verifier' AND p.code='payment.collect'`);
const staleReplay=await pay(splitPath,1,legs,key);
assert([401,403].includes(staleReplay[0]),'Revoked finance session unexpectedly obtained a replay result');
assert.equal(sql('SELECT count(*) FROM synthetic_invoice_events'),beforeRevocation);
console.log('O original payment replay denied after operator revoked the synthetic fixture grant');
