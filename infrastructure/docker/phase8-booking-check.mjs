import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';

const database=process.env.BOOKING_TEST_DB;
const password=process.env.LAB_TEST_PASSWORD;
const psql=process.env.BOOKING_TEST_PSQL;
const pgport=process.env.BOOKING_TEST_PGPORT;
const disabled=process.argv.includes('--disabled');
const foreign=process.argv.includes('--foreign-scope');
const seniorReview=database==='phase8_sr01_v70';
const closure=database==='phase9_synthetic_v76';
const phase9Modern=closure || database==='phase9_synthetic_v75';
const phase9=(['phase9_synthetic_verify','phase9_synthetic_final','phase9_synthetic_v73'].includes(database)
    && pgport==='55489' || phase9Modern && pgport==='55493')
  && process.argv.includes('--phase9-results');
const finalReview=['phase8_final_review_v63','phase8_final_review_backup67','phase8_sprint_verify',
  'phase8_sprint_restored','phase8_sr01_v70'].includes(database);
const historicalReview=['phase8_final_review_v63','phase8_sprint_verify'].includes(database);
const disposable=(database==='phase8_booking_verify' && pgport==='55487')
  || ((finalReview || ['phase8_booking_restored_v62','phase8_booking_restored_labels'].includes(database))
    && pgport==='55489') || phase9;
if (!disposable || !password || !psql)
  throw new Error('Use the disposable Phase 8 fixture');
function sql(statement) {
  return execFileSync(psql,['-X','-h','127.0.0.1','-p',pgport,'-U','postgres','-d',database,
    '-At','-v','ON_ERROR_STOP=1','-c',statement],{encoding:'utf8'}).trim();
}
function fixtureSqlSession() {
  const name='phase8-sprint-'+randomUUID();
  const child=spawn(psql,['-Xq','-h','127.0.0.1','-p',pgport,'-U','postgres','-d',database,
    '-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:name},stdio:['pipe','ignore','inherit']});
  const done=new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',resolve);
  });
  return {child,done,pidSql:`(SELECT pid FROM pg_stat_activity WHERE application_name='${name}')`};
}
async function untilFixtureSql(statement) {
  const deadline=Date.now()+10000;
  while (Date.now()<deadline) {
    if (sql(statement)==='t') return;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw Error('Expected PostgreSQL fixture lock was never observed');
}
function expect([actual,result],status) {
  assert.equal(actual,status,JSON.stringify(result).slice(0,1800));
  return result;
}
function otp(step,suffix=':d7owner') {
  const secret=createHash('sha256').update(password+suffix).digest();
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest=createHmac('sha1',secret).update(counter).digest();
  return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
const cookies=new Map();
let revision;
let csrf;
async function request(path,body,key=randomUUID(),method=body?'POST':'GET') {
  const headers=new Headers();
  if (cookies.size) headers.set('Cookie',[...cookies.values()].join('; '));
  if (revision) headers.set('X-Context-Revision',revision);
  if (body) {
    headers.set('Content-Type','application/json');
    headers.set('Idempotency-Key',key);
    headers.set('X-CSRF-TOKEN',csrf);
  }
  const endpoint=phase9?`http://${foreign?'localhost':'127.0.0.1'}:${(phase9Modern || database==='phase9_synthetic_v73')?19984:19981}/api/v1/`:finalReview
    ? `http://${foreign?'localhost':'127.0.0.1'}:${database==='phase8_final_review_backup67'?19959:
      database==='phase8_sprint_restored'?19965:seniorReview?19979:19949}/api/v1/` :
    disabled?'http://127.0.0.1:19944/api/v1/':
    foreign?'http://localhost:19940/api/v1/':'http://127.0.0.1:19940/api/v1/';
  const response=await fetch(endpoint+path,{headers,method,
    body:body && JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  for (const cookie of response.headers.getSetCookie()) cookies.set(cookie.split('=')[0],cookie.split(';')[0]);
  return [response.status,response.headers.get('content-type')?.includes('application/pdf')
    ? Buffer.from(await response.arrayBuffer()) : await response.json()];
}
async function resetCsrf() {
  csrf=expect(await request('auth/csrf'),200).token;
}
if (disabled) {
  await resetCsrf();
  const session=expect(await request('auth/login',{login:'d7-staff-b',password}),200);
  revision=session.contextRevision;
  expect(await request('me'),200);
  expect(await request('reception/synthetic/bookings/availability'),404);
  expect(await request('reception/synthetic/specimens'),404);
  console.log('Authenticated staff received 404 for booking and specimen routes with the booking property disabled');
  process.exit(0);
}
if (foreign) {
  await resetCsrf();
  const session=expect(await request('auth/login',{login:'reception-isolate',password}),200);
  revision=session.contextRevision;
  if (phase9) {
    await resetCsrf();
    const scope=session.scopes[0];
    assert(scope,'Foreign fixture must have an active branch');
    revision=expect(await request('context',{membershipId:scope.membershipId,branchId:scope.branchId}),200).contextRevision;
    await resetCsrf();
    expect(await request('me'),200);
    const item=sql("SELECT item_id FROM synthetic_result_revisions WHERE state='SUBMITTED' ORDER BY recorded_at DESC LIMIT 1");
    assert.match(item,/^[a-f0-9-]{36}$/);
    for(const suffix of ['result-draft','results'])
      assert([403,404].includes((await request('order-items/'+item+'/'+suffix))[0]));
    assert([403,404].includes((await request('order-items/'+item+'/result-draft',{
      expectedRevision:0,values:{},specimens:[],
    },randomUUID(),'PUT'))[0]));
    console.log('Authenticated foreign organization could not open, read or modify another organization’s result.');
    process.exit(0);
  }
  await resetCsrf();
  const [order,sample,patient,test,estimate,invoice]=sql(`
    SELECT o.id||'|'||s.id||'|'||o.patient_id||'|'||b.test_revision||'|'||c.estimate_id||'|'||i.id
    FROM synthetic_booking_conversions c JOIN synthetic_booked_orders o ON
      (o.organization_id,o.branch_id,o.id)=(c.organization_id,c.branch_id,c.order_id)
    JOIN synthetic_booked_items b ON (b.organization_id,b.branch_id,b.order_id)=(o.organization_id,o.branch_id,o.id)
    JOIN synthetic_booked_specimens s ON (s.organization_id,s.branch_id,s.order_id)=(o.organization_id,o.branch_id,o.id)
    JOIN synthetic_invoices i ON (i.organization_id,i.branch_id,i.order_id)=(o.organization_id,o.branch_id,o.id)
    ORDER BY o.created_at DESC LIMIT 1`).split('|');
  for (const id of [order,sample,patient,test,estimate,invoice]) assert.match(id,/^[0-9a-f-]{36}$/);
  const root='reception/synthetic/';
  for (const path of [root+'orders/'+order,root+'specimens/'+sample,root+'patients/'+patient+'/visits',
    'billing/synthetic/invoices/'+invoice]) expect(await request(path),403);
  expect(await request(root+'specimens/scan?barcode='+sample.replaceAll('-','').toUpperCase()),403);
  expect(await request(root+'specimens/'+sample+'/label',{}),403);
  expect(await request(root+'bookings/quote',{patient,urgent:false,selection:{selections:[test]},
    estimate:{id:estimate,revision:1}}),404);
  console.log('An authenticated foreign organization could not inspect order, patient history, specimen, label, invoice or conversion');
  process.exit(0);
}
const browserAccess=phase9 && closure && process.argv.includes('--phase9-browser-access-seed');
const malformed=phase9 && closure && process.argv.includes('--phase9-malformed');
const phase9Access=phase9 && phase9Modern && (browserAccess || process.argv.includes('--phase9-access'));
const demographicHistory=phase9 && phase9Modern && process.argv.includes('--phase9-demographic-history');
if(demographicHistory) {
  sql(`INSERT INTO role_permissions
    SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
    WHERE r.name='Synthetic finance verifier' AND p.code='patient.update' ON CONFLICT DO NOTHING`);
}
if(malformed) {
  sql(`INSERT INTO roles(organization_id,name)
    SELECT organization_id,'Phase 9 synthetic configuration verifier' FROM memberships WHERE login='d7-owner'
    ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
    WHERE r.name='Phase 9 synthetic configuration verifier' AND p.code IN ('catalog.read','catalog.manage')
    ON CONFLICT DO NOTHING;
    INSERT INTO organization_role_grants(organization_id,membership_id,role_id)
    SELECT m.organization_id,m.id,r.id FROM memberships m JOIN roles r ON r.organization_id=m.organization_id
    WHERE m.login='d7-owner' AND r.name='Phase 9 synthetic configuration verifier' ON CONFLICT DO NOTHING`);
}
if (phase9Access) {
  sql(`INSERT INTO access_assignment_scopes
    (organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
    SELECT m.organization_id,gen_random_uuid(),m.id,b.id,authority.code,authority.action,true,
      gen_random_uuid(),gen_random_uuid(),'Isolated Phase 9 D-7 acceptance fixture'
    FROM memberships m JOIN branches b ON b.organization_id=m.organization_id
    CROSS JOIN (VALUES ('worklist.read','GRANT'),('worklist.read','REVOKE'),('result.read','GRANT'),
      ('result.read','REVOKE'),('patient.read','GRANT'),
      ('order.read','GRANT'),('sample.read','GRANT'),('result.enter','GRANT'),
      ('result.enter','REVOKE'),('result.enter','RESTRICT'),('result.enter','RELAX')) authority(code,action)
    WHERE m.login='d7-owner' AND b.name='Branch A'`);
}
await resetCsrf();
let step=Math.floor(Date.now()/30000);
const last=Number(sql("SELECT coalesce(u.last_step,-1) FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='d7-owner'"));
while (last>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
step=Math.max(last+1,Math.floor(Date.now()/30000));
const session=expect(await request('auth/login',{login:'d7-owner',password,otp:otp(step)}),200);
revision=session.contextRevision;
await resetCsrf();
const branch=session.scopes.find(scope=>scope.branchName==='Branch A');
revision=expect(await request('context',{membershipId:branch.membershipId,branchId:branch.branchId}),200).contextRevision;
await resetCsrf();
const root='reception/synthetic/';
if (phase9) {
  const timings={};
  const timed=async (label, operation)=>{
    const started=performance.now();
    const result=await operation();
    timings[label]=Math.round(performance.now()-started);
    return result;
  };
  const queue=expect(await timed('firstPageMs',()=>request('worklist')),200);
  assert(queue.length<=25);
  assert.deepEqual(expect(await request('worklist'),200).map(item=>item.item),queue.map(item=>item.item));
  const label='Synthetic Phase 9 '+randomUUID();
  const patient=expect(await request('patients',{fullName:label,birthDate:'1990-01-01',contacts:[]}),201);
  const catalog=expect(await request('reception/catalog'),200);
  const test=catalog.find(entry=>entry.code==='FIXTURE_RESULT');
  assert(test,'Phase 9 synthetic catalog fixture is required');
  const booking={patient:patient.id,urgent:true,selection:{selections:[test.configurationRevision]}};
  async function bookAndPay(input) {
    const quote=expect(await request(root+'bookings/quote',input),200);
    const committed=expect(await request(root+'bookings',{booking:input,digest:quote.digest,agreement:false,
      acceptedExpiry:false,acceptedChangedTerms:false}),201);
    const invoicePath='billing/synthetic/invoices/'+committed.invoice;
    const invoice=expect(await request(invoicePath),200);
    expect(await request(invoicePath+'/payments',{expectedVersion:invoice.version,
      tenders:[{tenderId:randomUUID(),method:'CASH',amount:invoice.balance.due}]}),201);
    return committed;
  }
  if(malformed) {
    const {verifyMalformedResults}=await import('./phase9-malformed-check.mjs');
    await verifyMalformedResults({sql,request,expect,bookAndPay,booking,source:test.configurationRevision,patient,root});
    process.exit(0);
  }
  const committed=await bookAndPay(booking);
  const [specimen]=expect(await request(root+'specimens?order='+committed.order),200);
  const [row]=expect(await timed('patientLookupMs',()=>request('worklist?'+new URLSearchParams({q:label,urgent:'true'}))),200);
  const queued=async order=>expect(await request('worklist?q='+order),200);
  assert.equal(row.patient,patient.id);
  assert.equal(row.order,committed.order);
  assert.equal(row.testRevision,test.configurationRevision);
  if(closure) assert.equal(row.requirements[0].state,'PENDING_COLLECTION');
  if (phase9Modern || process.argv.includes('--verify-worklist-departments'))
    assert(expect(await request('worklist/departments'),200).some(department=>department.id===row.department));
  const barcode=specimen.id.replaceAll('-','');
  assert(expect(await timed('barcodeLookupMs',()=>request('worklist?q='+barcode)),200).some(item=>item.item===row.item));
  const bookedDate=row.bookedAt.substring(0,10);
  const filters=new URLSearchParams({q:patient.patientNo,urgent:'true',from:bookedDate,through:bookedDate});
  if(row.department) filters.set('departmentId',row.department);
  assert(expect(await request('worklist?'+filters),200).some(item=>item.item===row.item));
  if ((phase9Modern || database==='phase9_synthetic_v73'))
    assert.equal(Date.parse(row.dueAt)-Date.parse(row.bookedAt),3600000);
  const base='order-items/'+row.item+'/';
  const draft={expectedRevision:0,specimens:[specimen.id],values:{VALUE:'0.00'}};
  expect(await request(base+'result-draft',draft,randomUUID(),'PUT'),409);
  for (const [index,state] of ['COLLECTED','RECEIVED'].entries()) {
    expect(await request(root+'specimens/'+specimen.id+'/events/'+state,{
      expectedVersion:specimen.version+index,patient:patient.id,order:committed.order,sampleNumber:specimen.sampleNumber,
    }),201);
    if(closure) assert.equal((await queued(committed.order))[0].requirements[0].state,state);
  }
  const opened=expect(await timed('openResultMs',()=>request(base+'result-draft')),200);
  assert(opened.task.entryAllowed && opened.task.submitAllowed);
  if (process.argv.includes('--phase9-workstation-seed')) {
    console.log(JSON.stringify({barcode,order:committed.order,sample:specimen.sampleNumber}));
    process.exit(0);
  }
  if (phase9Access) {
    const staffName='d7-staff-b';
    const employee=sql("SELECT id FROM memberships WHERE login='d7-staff-b'");
    assert.match(employee,/^[a-f0-9-]{36}$/);
    const snapshot=()=>({cookies:[...cookies],revision,csrf});
    function use(client) {
      cookies.clear();
      for (const [name,value] of client.cookies) cookies.set(name,value);
      ({revision,csrf}=client);
    }
    let owner=snapshot();
    async function administer(path,input,status) {
      use(owner);
      revision=expect(await request('me'),200).contextRevision;
      await resetCsrf();
      const body={...input,reason:'Synthetic result access acceptance'};
      let response=await request('access/'+path,body);
      if(response[0]===403 && response[1].code==='FRESH_MFA_REQUIRED') {
        while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
        step=Math.max(step+1,Math.floor(Date.now()/30000));
        revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
        await resetCsrf();
        response=await request('access/'+path,body);
      }
      const result=expect(response,status);
      owner=snapshot();
      return result;
    }
    async function effective() {
      use(owner);
      revision=expect(await request('me'),200).contextRevision;
      const detail=expect(await request('access/employees/'+employee+'/effective?branchId='+branch.branchId),200);
      owner=snapshot();
      return detail;
    }
    async function staff() {
      use({cookies:[]});
      await resetCsrf();
      const employeeSession=expect(await request('auth/login',{login:staffName,password}),200);
      revision=employeeSession.contextRevision;
      await resetCsrf();
      const employeeBranch=employeeSession.scopes.find(scope=>scope.branchId===branch.branchId);
      revision=expect(await request('context',{membershipId:employeeBranch.membershipId,branchId:employeeBranch.branchId}),200).contextRevision;
      await resetCsrf();
      return snapshot();
    }
    const grantPath='employees/'+employee+'/grants';
    for (const code of ['worklist.read','result.read','patient.read','order.read','sample.read']) {
      if (!(await effective()).individualGrants.some(grant=>grant.active&&grant.code===code&&grant.branchId===branch.branchId))
        await administer(grantPath,{branchId:branch.branchId,code,protectedMode:false},201);
    }
    if(browserAccess) {
      const enter=(await effective()).individualGrants.some(grant=>grant.active&&grant.code==='result.enter'&&grant.branchId===branch.branchId);
      if(!enter) await administer(grantPath,{branchId:branch.branchId,code:'result.enter',protectedMode:false},201);
      use(owner);
      revision=expect(await request('me'),200).contextRevision;
      await resetCsrf();
      const saved=expect(await request(base+'result-draft',draft,randomUUID(),'PUT'),200);
      console.log(JSON.stringify({barcode,item:row.item,employee,branchId:branch.branchId,
        specimen:specimen.id,saved:saved.current.id}));
      process.exit(0);
    }
    await staff();
    expect(await request(base+'result-draft'),200);
    expect(await request(base+'result-draft',draft,randomUUID(),'PUT'),403);
    const scope={branchId:branch.branchId,code:'result.enter',protectedMode:false};
    const grant=await administer(grantPath,scope,201);
    const editing=await staff();
    expect(await request(base+'result-draft',draft,randomUUID(),'PUT'),200);
    const restriction=await administer('employees/'+employee+'/restrictions',scope,201);
    use(editing);
    const change={...draft,expectedRevision:1};
    assert([401,403,409].includes((await request(base+'result-draft',change,randomUUID(),'PUT'))[0]));
    await staff();
    expect(await request(base+'result-draft'),200);
    expect(await request(base+'result-draft',change,randomUUID(),'PUT'),403);
    const restrictionVersion=(await effective()).restrictions.find(item=>item.id===restriction.id).version;
    await administer('restrictions/'+restriction.id+'/remove',{expectedVersion:restrictionVersion,protectedMode:false},200);
    const restored=await staff();
    expect(await request(base+'result-draft',change,randomUUID(),'PUT'),200);
    const grantVersion=(await effective()).individualGrants.find(item=>item.id===grant.id).version;
    await administer('grants/'+grant.id+'/revoke',{expectedVersion:grantVersion,protectedMode:false},200);
    use(restored);
    assert([401,403,409].includes((await request(base+'result-draft',{...draft,expectedRevision:2},randomUUID(),'PUT'))[0]));
    await staff();
    expect(await request(base+'result-draft'),200);
    expect(await request(base+'result-draft',{...draft,expectedRevision:2},randomUUID(),'PUT'),403);
    console.log('D-7 preserved separate result read access and rejected writes after restriction and revocation, including stale editing contexts.');
    process.exit(0);
  }
  if (demographicHistory) {
    const updated=expect(await request('patients/'+patient.id,{fullName:label,birthDate:'1991-01-01',contacts:[],
      expectedVersion:patient.version},randomUUID(),'PATCH'),200);
    assert.equal(updated.birthDate,'1991-01-01');
  }
  const revisionKey=randomUUID();
  if (phase9Modern && process.argv.includes('--phase9-audit-rollback')) {
    assert.match(row.item,/^[a-f0-9-]{36}$/);
    sql(`CREATE FUNCTION phase9_fixture_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action='SYNTHETIC_RESULT_SAVED' AND EXISTS (
          SELECT FROM synthetic_result_revisions WHERE id=NEW.entity_id AND item_id='${row.item}') THEN
            RAISE EXCEPTION 'Synthetic audit write failure';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER phase9_fixture_fail_audit BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION phase9_fixture_fail_audit()`);
    try {
      expect(await request(base+'result-draft',draft,revisionKey,'PUT'),500);
      assert.equal(sql(`SELECT count(*) FROM synthetic_result_revisions WHERE item_id='${row.item}'`),'0');
      assert.equal(sql(`SELECT count(*) FROM idempotency_records WHERE request_key='${revisionKey}'`),'0');
    } finally {
      sql('DROP TRIGGER phase9_fixture_fail_audit ON audit_events; DROP FUNCTION phase9_fixture_fail_audit()');
    }
    console.log('An injected audit write failure rolled back the result and replay reservation.');
  }
  const initial=expect(await timed('saveDraftMs',()=>request(base+'result-draft',draft,revisionKey,'PUT')),200);
  if(closure) assert.equal((await queued(committed.order))[0].state,'DRAFT');
  if (demographicHistory) {
    assert.equal(initial.current.evidence.configuration.birthDate,'1990-01-01');
    console.log('The result retained booking-time demographics after a real patient correction.');
  }
  assert.equal(initial.current.evidence.values.VALUE.value,'0.00');
  assert.equal(initial.current.evidence.values.VALUE.flag,'BELOW');
  assert.equal(initial.current.evidence.values.DOUBLE.value,'0.00');
  assert.equal(expect(await request(base+'result-draft'),200).current.id,initial.current.id);
  expect(await request(base+'submit',{expectedRevision:1,specimens:[specimen.id]}),422);
  expect(await request(base+'result-draft',{...draft,expectedRevision:1,values:{VALUE:'1.001'}},randomUUID(),'PUT'),422);
  const edited={...draft,expectedRevision:1,observations:'Synthetic first line\nSynthetic second line',
    values:{VALUE:'25.00',CHOICE:'A',NOTE:'Synthetic text'}};
  const raceKeys=[randomUUID(),randomUUID()];
  const race=await Promise.all([request(base+'result-draft',edited,raceKeys[0],'PUT'),
    request(base+'result-draft',{...edited,values:{...edited.values,CHOICE:'B'}},raceKeys[1],'PUT')]);
  assert.deepEqual(race.map(([status])=>status).sort(),[200,409]);
  assert.equal(sql(`SELECT count(*) FROM idempotency_records
    WHERE operation='synthetic-result/save/${row.item}' AND request_key IN ('${raceKeys[0]}','${raceKeys[1]}')`),'1');
  const submission={expectedRevision:2,specimens:[specimen.id]};
  const submitKey=randomUUID();
  const submitted=expect(await timed('submitResultMs',()=>request(base+'submit',submission,submitKey)),200);
  assert.equal(submitted.current.state,'SUBMITTED');
  if(closure) assert.equal((await queued(committed.order))[0].state,'SUBMITTED');
  assert.equal(submitted.current.evidence.values.VALUE.flag,'CRITICAL');
  assert.equal(submitted.current.evidence.values.DOUBLE.value,'50.00');
  assert.equal(submitted.current.evidence.observations,edited.observations);
  assert.equal(expect(await request(base+'submit',submission,submitKey),200).current.id,submitted.current.id);
  expect(await request(base+'result-draft',{...edited,expectedRevision:3},randomUUID(),'PUT'),409);
  const history=expect(await request(base+'results'),200);
  assert.deepEqual(history.map(entry=>entry.revision),[3,2,1]);
  assert.equal(history[2].id,initial.current.id);
  const recollection=await bookAndPay(booking);
  const replacementItem=expect(await request('worklist?q='+recollection.order),200)
    .find(item=>item.order===recollection.order);
  const replacementResult='order-items/'+replacementItem.item+'/';
  const [original]=expect(await request(root+'specimens?order='+recollection.order),200);
  const samplePath=root+'specimens/'+original.id;
  const identity={patient:patient.id,order:recollection.order,sampleNumber:original.sampleNumber};
  for (const [index,state] of ['COLLECTED','RECEIVED'].entries())
    expect(await request(samplePath+'/events/'+state,{...identity,expectedVersion:original.version+index}),201);
  const firstDraft={...edited,expectedRevision:0,specimens:[original.id]};
  const firstSaved=expect(await request(replacementResult+'result-draft',firstDraft,randomUUID(),'PUT'),200);
  while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  step=Math.max(step+1,Math.floor(Date.now()/30000));
  revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
  await resetCsrf();
  const rejectionReason=expect(await request(root+'specimens/rejection-reasons'),200)[0];
  const rejected=expect(await request(samplePath+'/events/REJECTED',{
    ...identity,expectedVersion:original.version+2,rejectionCode:rejectionReason.code,reason:'Synthetic result evidence rejection',
  }),201);
  if(closure) assert.equal((await queued(recollection.order))[0].requirements[0].state,'REJECTED');
  expect(await request(replacementResult+'submit',{expectedRevision:1,specimens:[original.id]}),409);
  const replacement=expect(await request(samplePath+'/recollect',{
    ...identity,expectedVersion:rejected.version,reason:'Synthetic result evidence replacement',
  }),201);
  assert.equal(replacement.replaces,original.id);
  if(closure) assert.equal((await queued(recollection.order))[0].requirements[0].state,'REPLACEMENT_PENDING');
  expect(await request(replacementResult+'submit',{expectedRevision:1,specimens:[replacement.id]}),409);
  const newIdentity={...identity,sampleNumber:replacement.sampleNumber};
  const newSample=root+'specimens/'+replacement.id;
  for (const [index,state] of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'].entries()) {
    expect(await request(newSample+'/events/'+state,{...newIdentity,expectedVersion:replacement.version+index}),201);
    if(state==='PROCESSING')
      expect(await request(replacementResult+'submit',{expectedRevision:1,specimens:[replacement.id]}),409);
    if(closure) assert.equal((await queued(recollection.order))[0].requirements[0].state,state);
  }
  expect(await request(replacementResult+'submit',{expectedRevision:1,specimens:[replacement.id]}),409);
  expect(await request(replacementResult+'result-draft',{...firstDraft,expectedRevision:1},randomUUID(),'PUT'),409);
  expect(await request(replacementResult+'result-draft',{
    ...firstDraft,expectedRevision:1,specimens:[replacement.id],
  },randomUUID(),'PUT'),200);
  expect(await request(replacementResult+'submit',{expectedRevision:2,specimens:[replacement.id]}),200);
  const recollectionHistory=expect(await request(replacementResult+'results'),200);
  assert.equal(recollectionHistory[2].id,firstSaved.current.id);
  assert.equal(recollectionHistory[2].evidence.specimens[0].specimen,original.id);
  console.log('Rejected, pending replacement and processing evidence blocked submission. Reviewed processed replacement preserved the original draft.');

  const groupedTests=['FIXTURE_ASSAY','FIXTURE_SECOND'].map(code=>catalog.find(entry=>entry.code===code).configurationRevision);
  const grouped=await bookAndPay({...booking,selection:{selections:groupedTests}});
  const groupedItems=expect(await request('worklist?q='+grouped.order),200);
  assert.equal(groupedItems.length,2);
  const groupedResults=await Promise.all(groupedItems.map(item=>request('order-items/'+item.item+'/result-draft')
    .then(response=>expect(response,200))));
  assert.deepEqual(groupedResults.map(result=>result.specimens.length).sort(),[1,2]);
  const single=groupedResults.find(result=>result.specimens.length===1);
  const multiple=groupedResults.find(result=>result.specimens.length===2);
  const shared=single.specimens[0].specimen;
  assert(multiple.specimens.some(evidence=>evidence.specimen===shared));
  const candidates=expect(await request('worklist?q='+shared.replaceAll('-','')),200);
  assert.deepEqual(candidates.map(item=>item.item).sort(),groupedItems.map(item=>item.item).sort());
  const groups=expect(await request(root+'specimens?order='+grouped.order),200);
  for (const sample of [...groups.filter(group=>group.id===shared),...groups.filter(group=>group.id!==shared)]) {
    for (const [index,state] of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'].entries())
      expect(await request(root+'specimens/'+sample.id+'/events/'+state,{
        expectedVersion:sample.version+index,patient:patient.id,order:grouped.order,sampleNumber:sample.sampleNumber,
      }),201);
    if(sample.id===shared) {
      assert(expect(await request('order-items/'+single.task.item+'/result-draft'),200).task.submitAllowed);
      assert(!expect(await request('order-items/'+multiple.task.item+'/result-draft'),200).task.entryAllowed);
      if(closure) {
        const outstanding=(await queued(grouped.order)).find(item=>item.item===multiple.task.item).requirements;
        assert.deepEqual(outstanding.map(detail=>detail.state).sort(),['PENDING_COLLECTION','PROCESSED']);
        assert(outstanding.every(detail=>detail.material && detail.sampleNumber));
        assert.equal(outstanding.filter(detail=>!detail.submitAllowed).length,1);
      }
    }
  }
  assert(expect(await request('order-items/'+multiple.task.item+'/result-draft'),200).task.submitAllowed);
  console.log('One shared barcode returned both items. The item with an additional requirement stayed blocked until its second specimen was processed.');
  if(phase9Modern) {
    const cancelledItem=sql(`SELECT b.id FROM synthetic_booking_cancellations c JOIN synthetic_booked_items b
      ON (b.organization_id,b.branch_id,b.order_id)=(c.organization_id,c.branch_id,c.order_id)
      WHERE c.branch_id='${branch.branchId}' AND (c.item_id IS NULL OR c.item_id=b.id) LIMIT 1`);
    assert.match(cancelledItem,/^[a-f0-9-]{36}$/);
    const cancelledPath='order-items/'+cancelledItem+'/result-draft';
    const cancelled=expect(await request(cancelledPath),200);
    assert(cancelled.task.cancelled && !cancelled.task.entryAllowed);
    expect(await request(cancelledPath,{expectedRevision:0,specimens:[],values:{}},randomUUID(),'PUT'),409);
    console.log('A cancelled order item remained visible for context and denied result entry.');
  }
  const sibling=session.scopes.find(scope=>scope.branchName==='Branch B');
  const previousContext=revision;
  revision=expect(await request('context',{membershipId:sibling.membershipId,branchId:sibling.branchId}),200).contextRevision;
  await resetCsrf();
  assert([403,404].includes((await request(base+'result-draft'))[0]));
  revision=previousContext;
  assert([401,403,409].includes((await request(base+'result-draft'))[0]));
  console.log('Phase 9 live HTTP verified patient and barcode lookup, receipt gating, drafts, values, flags, exact calculation, concurrent edit, submission, history and sibling denial.');
  console.log(JSON.stringify(timings));
  process.exit(0);
}
if (process.argv.includes('--historical-cancellation-replay')) {
  assert(seniorReview,'Use the populated V70 senior review fixture');
  const [previous]=JSON.parse(sql(`
    SELECT json_agg(history) FROM (
      SELECT c.order_id AS "order",c.item_id AS item,c.approval,c.reason,a.invoice_version AS "expectedInvoiceVersion",
        r.request_key AS key,r.created_at AS "replayRecordedAt" FROM synthetic_booking_cancellations c
      JOIN synthetic_financial_approvals a ON (a.organization_id,a.branch_id,a.id)=(c.organization_id,c.branch_id,c.approval)
      JOIN idempotency_records r ON (r.organization_id,r.branch_id,r.actor_id,r.result_id)=
        (c.organization_id,c.branch_id,c.actor_id,c.order_id)
      WHERE a.booking_order IS NULL AND r.operation='synthetic-booking/cancel/'||c.order_id
        AND c.actor_id=(SELECT user_id FROM memberships WHERE login='d7-owner')
      ORDER BY c.created_at LIMIT 1
    ) history`));
  const current=Math.max(step+1,Math.floor(Date.now()/30000));
  while (current>Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  revision=expect(await request('auth/reauth',{password,otp:otp(current)}),200).contextRevision;
  await resetCsrf();
  const {order,key,replayRecordedAt,...body}=previous;
  const postings=()=>sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${body.approval}'`);
  const before=postings();
  assert.equal(before,'1');
  const path=root+'orders/'+order+'/cancel';
  const historical=expect(await request(root+'orders/'+order),200).order;
  // The archived V69 fixture is older than the existing 24-hour replay window.
  // Use its exact persisted key and digest with an in-window fixture timestamp.
  const replayRow=`WHERE operation='synthetic-booking/cancel/${order}' AND request_key='${key}'`;
  sql(`UPDATE idempotency_records SET created_at=clock_timestamp() ${replayRow}`);
  try {
    assert.deepEqual(expect(await request(path,body,key),200),historical);
    expect(await request(path,body),409);
    assert.equal(postings(),before);
  } finally {
    sql(`UPDATE idempotency_records SET created_at='${replayRecordedAt}'::timestamptz ${replayRow}`);
  }
  console.log('A completed V69 cancellation with legacy evidence replayed under current MFA. A new key created no posting.');
  process.exit(0);
}

let reviewer;
async function issueAsReviewer(path, item, reviewed) {
  const executor={cookies:new Map(cookies),revision,csrf};
  cookies.clear();
  try {
    if (reviewer) {
      for (const [name,value] of reviewer.cookies) cookies.set(name,value);
      ({revision,csrf}=reviewer);
    } else {
      revision=undefined;
      await resetCsrf();
      const previous=Number(sql(`SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id
        WHERE m.login='d7-limited'`));
      while (previous>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
      const loginStep=Math.max(previous+1,Math.floor(Date.now()/30000));
      const employee=expect(await request('auth/login',{login:'d7-limited',password,
        otp:otp(loginStep,':d7limited')}),200);
      revision=employee.contextRevision;
      await resetCsrf();
      const scope=employee.scopes.find(option=>option.branchName==='Branch A');
      revision=expect(await request('context',{membershipId:scope.membershipId,branchId:scope.branchId}),200).contextRevision;
      await resetCsrf();
      while (loginStep>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
      revision=expect(await request('auth/reauth',{password,
        otp:otp(Math.max(loginStep+1,Math.floor(Date.now()/30000)),':d7limited')}),200).contextRevision;
      await resetCsrf();
    }
    const issued=expect(await request(path+'/approval',{item,expectedInvoiceVersion:reviewed.version,
      reviewedAmount:reviewed.amount,submitterLogin:'d7-owner'}),201);
    reviewer={cookies:new Map(cookies),revision,csrf};
    return issued.approval;
  } finally {
    cookies.clear();
    for (const [name,value] of executor.cookies) cookies.set(name,value);
    ({revision,csrf}=executor);
  }
}
if (process.argv.includes('--historical-requirements')) {
  const candidates=sql(`SELECT b.order_id||'|'||b.id FROM synthetic_booked_items b
    JOIN synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
    ORDER BY o.created_at DESC LIMIT 40`).split(/\r?\n/);
  let path;
  let prior;
  for (const candidate of candidates) {
    const [order,item]=candidate.split('|');
    path=root+'orders/'+order+'/items/'+item+'/readiness';
    prior=expect(await request(path),200);
    if (prior.ready) break;
  }
  assert.equal(prior?.ready,true,'Expected an already processed booking in the disposable fixture');
  const fixture=sql(`INSERT INTO synthetic_booking_requirements
    (organization_id,branch_id,test_revision,specimen_revision,container_revision,quantity,unit)
    SELECT organization_id,branch_id,test_revision,specimen_revision,container_revision,quantity,unit
    FROM synthetic_booking_requirements WHERE id='${prior.specimens[0].requirement}' RETURNING id`).split(/\s/)[0];
  assert.match(fixture,/^[0-9a-f-]{36}$/);
  try {
    assert.deepEqual(expect(await request(path),200),prior);
  } finally {
    sql(`DELETE FROM synthetic_booking_requirements WHERE id='${fixture}'`);
  }
  console.log('Adding a future specimen requirement left the committed item and its readiness evidence unchanged');
  process.exit(0);
}
if (process.argv.includes('--historical-material')) {
  assert(historicalReview,'Use the populated disposable review clone');
  const ids=sql(`
    SELECT s.id||'|'||s.order_id||'|'||b.id||'|'||b.invoice_id
    FROM synthetic_booked_specimens s JOIN synthetic_booked_specimen_links l
      ON (l.organization_id,l.branch_id,l.order_id,l.specimen_id)=(s.organization_id,s.branch_id,s.order_id,s.id)
    JOIN synthetic_booked_items b ON (b.organization_id,b.branch_id,b.order_id,b.test_revision)=
      (l.organization_id,l.branch_id,l.order_id,l.test_revision)
    ORDER BY s.created_at LIMIT 1`).split('|');
  for (const id of ids) assert.match(id,/^[0-9a-f-]{36}$/);
  const [sample,order,item,invoice]=ids;
  const paths=[root+'specimens/'+sample,root+'orders/'+order,root+'orders/'+order+'/items/'+item+'/readiness',
    'billing/synthetic/invoices/'+invoice];
  const snapshots=[];
  for (const path of paths) snapshots.push(expect(await request(path),200));
  const persisted=()=>sql(`
    SELECT count(*)||'|'||md5(string_agg(to_jsonb(r)::text,',' ORDER BY r.id))
    FROM synthetic_booked_specimen_links l JOIN synthetic_booking_requirements r
      ON (r.organization_id,r.branch_id,r.id)=(l.organization_id,l.branch_id,l.requirement_id)
    WHERE l.order_id='${order}'`);
  const originalRequirements=persisted();
  const [container,specimen]=sql(`
    WITH source AS (
      SELECT c.organization_id,c.container_id,d.specimen_id,c.definition AS container_definition,
        d.definition AS specimen_definition,c.created_by
      FROM synthetic_booked_specimens s JOIN container_draft_revisions c
        ON (c.organization_id,c.id)=(s.organization_id,s.container_revision)
      JOIN specimen_draft_revisions d ON (d.organization_id,d.id)=(s.organization_id,s.specimen_revision)
      WHERE s.id='${sample}'
    ), revised_container AS (
      INSERT INTO container_draft_revisions (organization_id,container_id,revision,definition,reason,created_by)
      SELECT x.organization_id,x.container_id,
        (SELECT max(c.revision)+1 FROM container_draft_revisions c
         WHERE (c.organization_id,c.container_id)=(x.organization_id,x.container_id)),
        x.container_definition||'{"name":"Synthetic successor container"}',
        'Synthetic historical verification',x.created_by
      FROM source x RETURNING organization_id,id
    ), revised_specimen AS (
      INSERT INTO specimen_draft_revisions (organization_id,specimen_id,revision,definition,reason,created_by)
      SELECT x.organization_id,x.specimen_id,
        (SELECT max(d.revision)+1 FROM specimen_draft_revisions d
         WHERE (d.organization_id,d.specimen_id)=(x.organization_id,x.specimen_id)),
        x.specimen_definition||jsonb_build_object('containerSourceRevision',c.id,
          'material','Synthetic successor material','handling','Synthetic successor handling'),
        'Synthetic historical verification',x.created_by
      FROM source x JOIN revised_container c USING (organization_id) RETURNING organization_id,id
    )
    SELECT c.id||'|'||s.id FROM revised_specimen s JOIN revised_container c USING (organization_id)`).split('|');
  assert.match(container,/^[0-9a-f-]{36}$/);
  assert.match(specimen,/^[0-9a-f-]{36}$/);
  for (const [index,path] of paths.entries()) assert.deepEqual(expect(await request(path),200),snapshots[index]);
  assert.equal(persisted(),originalRequirements);
  console.log('Appended specimen, handling and container draft revisions left committed material, requirements, order, invoice and readiness unchanged');
  process.exit(0);
}
if (process.argv.includes('--historical-label')) {
  const [specimen,organization,branch,checksum]=sql(`
    SELECT l.specimen_id||'|'||l.organization_id||'|'||l.branch_id||'|'||encode(sha256(l.body),'hex')
    FROM synthetic_specimen_labels l JOIN synthetic_booked_specimens s
      ON (s.organization_id,s.branch_id,s.id)=(l.organization_id,l.branch_id,l.specimen_id)
    WHERE NOT EXISTS (SELECT FROM synthetic_booking_cancellations c WHERE c.order_id=s.order_id)
      AND NOT EXISTS (SELECT FROM synthetic_booked_specimens replacement WHERE replacement.replaces_id=s.id)
    LIMIT 1`).split('|');
  for (const id of [specimen,organization,branch]) assert.match(id,/^[0-9a-f-]{36}$/);
  assert.match(checksum,/^[a-f0-9]{64}$/);
  const template=sql(`INSERT INTO synthetic_specimen_label_templates
    (organization_id,branch_id,revision,width_points,height_points,brand)
    SELECT organization_id,branch_id,max(revision)+1,315,90,'SYNTHETIC FUTURE LABEL'
    FROM synthetic_specimen_label_templates
    WHERE organization_id='${organization}' AND branch_id='${branch}'
    GROUP BY organization_id,branch_id RETURNING revision`).split(/\s/)[0];
  assert.match(template,/^[1-9]\d*$/);
  try {
    let current=step;
    while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
    current=Math.max(step+1,Math.floor(Date.now()/30000));
    revision=expect(await request('auth/reauth',{password,otp:otp(current)}),200).contextRevision;
    await resetCsrf();
    const reprint=expect(await request(root+'specimens/'+specimen+'/label',{reason:'Synthetic template revision check'}),200);
    assert.equal(createHash('sha256').update(reprint).digest('hex'),checksum);
  } finally {
    sql(`DELETE FROM synthetic_specimen_label_templates WHERE
      organization_id='${organization}' AND branch_id='${branch}' AND revision=${template}`);
  }
  console.log('Authorized reprint returned unchanged archived PDF and barcode bytes after appending a newer label template');
  process.exit(0);
}
if (process.argv.includes('--scope')) {
  const [order,sample]=sql(`SELECT o.id||'|'||s.id FROM synthetic_booked_orders o
    JOIN synthetic_booked_specimens s ON (s.organization_id,s.branch_id,s.order_id)=(o.organization_id,o.branch_id,o.id)
    ORDER BY o.created_at DESC LIMIT 1`).split('|');
  expect(await request(root+'orders/'+order),200);
  expect(await request(root+'specimens/'+sample),200);
  const previous=revision;
  const sibling=session.scopes.find(scope=>scope.branchName==='Branch B');
  const context=expect(await request('context',{membershipId:sibling.membershipId,branchId:sibling.branchId}),200);
  revision=context.contextRevision;
  await resetCsrf();
  expect(await request(root+'orders/'+order),403);
  expect(await request(root+'specimens/'+sample),403);
  expect(await request(root+'specimens/scan?barcode='+sample.replaceAll('-','').toUpperCase()),403);
  expect(await request(root+'specimens/'+sample+'/label',{}),403);
  revision=previous;
  expect(await request(root+'specimens/'+sample),409);
  console.log('Sibling branch order, specimen and label access denied; previous context revision rejected');
  process.exit(0);
}
if (process.argv.includes('--restore')) {
  const [id,hash]=sql(`SELECT l.specimen_id||'|'||encode(sha256(l.body),'hex')
    FROM synthetic_specimen_labels l JOIN synthetic_booked_specimens s ON
      (s.organization_id,s.branch_id,s.id)=(l.organization_id,l.branch_id,l.specimen_id)
    WHERE NOT EXISTS (SELECT FROM synthetic_specimen_events e
      WHERE (e.organization_id,e.branch_id,e.specimen_id)=(l.organization_id,l.branch_id,l.specimen_id)
      AND e.state='REJECTED') ORDER BY s.created_at DESC LIMIT 1`).split('|');
  assert.match(id,/^[0-9a-f-]{36}$/);
  while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  step=Math.max(step+1,Math.floor(Date.now()/30000));
  revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
  await resetCsrf();
  const bytes=expect(await request(root+'specimens/'+id+'/label',{reason:'Synthetic restored label verification'}),200);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
  console.log('Authorized private reprint from restored label archive matched the stored SHA-256');
  process.exit(0);
}
const patientRequest={fullName:'Synthetic Booking '+randomUUID(),birthDate:'1990-01-01',contacts:[]};
const created=expect(await request('patients',patientRequest),201);
const patient=created.id ?? created.patient?.id;
assert.match(patient,/^[a-f0-9-]{36}$/);
const catalog=expect(await request('reception/catalog'),200);
const selected=['FIXTURE_ASSAY','FIXTURE_SECOND'].map(code=>catalog.find(item=>item.code===code).configurationRevision);
const booking={patient,urgent:true,selection:{selections:selected}};
if (process.argv.includes('--historical-catalog')) {
  assert.equal(database,'phase8_sprint_verify','Use the synthetic master revision fixture');
  const testRevision=selected[0];
  const parameter=randomUUID();
  const reference=randomUUID();
  const parameterRevision=randomUUID();
  const referenceRevision=randomUUID();
  sql(`
    BEGIN;
    INSERT INTO parameter_drafts(organization_id,id,code)
      SELECT organization_id,'${parameter}','P'||upper(left('${parameter}',8)) FROM clinical_draft_revisions WHERE id='${testRevision}';
    INSERT INTO reference_range_drafts(organization_id,id,code)
      SELECT organization_id,'${reference}','R'||upper(left('${reference}',8)) FROM clinical_draft_revisions WHERE id='${testRevision}';
    INSERT INTO parameter_draft_revisions(organization_id,id,parameter_id,revision,definition,reason,created_by)
      SELECT organization_id,'${parameterRevision}','${parameter}',1,'{"unit":"SYN-UNIT-A"}','Synthetic snapshot',created_by
      FROM clinical_draft_revisions WHERE id='${testRevision}';
    INSERT INTO reference_range_draft_revisions(organization_id,id,reference_id,revision,definition,reason,created_by)
      SELECT organization_id,'${referenceRevision}','${reference}',1,'{"note":"Synthetic applicability A"}','Synthetic snapshot',created_by
      FROM clinical_draft_revisions WHERE id='${testRevision}';
    INSERT INTO test_draft_parameter_pins SELECT organization_id,id,'${parameterRevision}'
      FROM clinical_draft_revisions WHERE id='${testRevision}';
    INSERT INTO test_draft_reference_pins SELECT organization_id,id,'${referenceRevision}'
      FROM clinical_draft_revisions WHERE id='${testRevision}';
    COMMIT;
  `);
  const input={...booking,selection:{selections:[testRevision]}};
  const currentQuote=expect(await request(root+'bookings/quote',input),200);
  const committed=expect(await request(root+'bookings',{booking:input,digest:currentQuote.digest,agreement:false,
    acceptedExpiry:false,acceptedChangedTerms:false}),201);
  const orderPath=root+'orders/'+committed.order;
  const order=expect(await request(orderPath),200);
  const readinessPath=orderPath+'/items/'+order.items[0].id+'/readiness';
  const readiness=expect(await request(readinessPath),200);
  assert(readiness.parameterRevisions.includes(parameterRevision));
  assert(readiness.referenceRevisions.includes(referenceRevision));
  const invoicePath='billing/synthetic/invoices/'+committed.invoice;
  const invoice=expect(await request(invoicePath),200);
  const newTest=randomUUID();
  const newParameter=randomUUID();
  const newReference=randomUUID();
  sql(`
    BEGIN;
    INSERT INTO parameter_draft_revisions(organization_id,id,parameter_id,revision,definition,reason,created_by)
      SELECT organization_id,'${newParameter}',parameter_id,2,'{"unit":"SYN-UNIT-B"}','Synthetic unit change',created_by
      FROM parameter_draft_revisions WHERE id='${parameterRevision}';
    INSERT INTO reference_range_draft_revisions(organization_id,id,reference_id,revision,definition,reason,created_by)
      SELECT organization_id,'${newReference}',reference_id,2,'{"note":"Synthetic applicability B"}','Synthetic reference change',created_by
      FROM reference_range_draft_revisions WHERE id='${referenceRevision}';
    INSERT INTO clinical_draft_revisions(organization_id,id,test_id,revision,department_id,definition,reason,created_by)
      SELECT d.organization_id,'${newTest}',d.test_id,(SELECT max(revision)+1 FROM clinical_draft_revisions
        WHERE (organization_id,test_id)=(d.organization_id,d.test_id)),d.department_id,
        d.definition||'{"name":"Synthetic historical successor","turnaround":{"minutes":37}}',
        'Synthetic test and turnaround metadata change',d.created_by
      FROM clinical_draft_revisions d WHERE d.id='${testRevision}';
    INSERT INTO test_draft_parameter_pins SELECT organization_id,id,'${newParameter}'
      FROM clinical_draft_revisions WHERE id='${newTest}';
    INSERT INTO test_draft_reference_pins SELECT organization_id,id,'${newReference}'
      FROM clinical_draft_revisions WHERE id='${newTest}';
    COMMIT;
  `);
  assert.deepEqual(expect(await request(orderPath),200),order);
  assert.deepEqual(expect(await request(readinessPath),200),readiness);
  assert.deepEqual(expect(await request(invoicePath),200),invoice);
  console.log('A new test draft and newer unit, reference and turnaround metadata left the original order, invoice and nonempty readiness pins intact');
  process.exit(0);
}
if (process.argv.includes('--historical-commercial')) {
  assert(['phase8_sprint_verify','phase8_sprint_restored'].includes(database),'Use the synthetic commercial revision fixture');
  const group=catalog.find(option=>option.code==='FIXTURE_PACKAGE').configurationRevision;
  const profile=catalog.find(option=>option.code==='FIXTURE_PROFILE').configurationRevision;
  const [definition,organizationRevision]=sql(`
    SELECT d.id||'|'||r.id FROM discount_draft_definitions d JOIN discount_draft_revisions r
      ON (r.organization_id,r.definition_id)=(d.organization_id,d.id)
    WHERE d.code='SYN_FINANCE' AND r.branch_id IS NULL ORDER BY r.revision DESC LIMIT 1`).split('|');
  const inputs=[
    {...booking,selection:{selections:[group]}},
    {...booking,selection:{selections:[selected[0]],
      discount:{definition,organizationRevision,kind:'PERCENT',amount:'1',reason:'Synthetic historical discount'}}},
  ];
  const recorded=[];
  for (const input of inputs) {
    const quote=expect(await request(root+'bookings/quote',input),200);
    const receipt=expect(await request(root+'bookings',{booking:input,digest:quote.digest,agreement:false,
      acceptedExpiry:false,acceptedChangedTerms:false}),201);
    const paths=[root+'orders/'+receipt.order,'billing/synthetic/invoices/'+receipt.invoice];
    const views=[];
    for (const path of paths) views.push(expect(await request(path),200));
    recorded.push({paths,views});
  }
  const profileDraft=expect(await request('reception/estimates',{expectedRevision:0,selections:[profile]}),201);
  expect(await request('billing/synthetic/estimates/'+profileDraft.estimateId+'/quote',{}),422);
  const profileHistory='reception/estimates/'+profileDraft.estimateId+'/revisions';
  const savedProfile=expect(await request(profileHistory),200);
  const revisedGroups=sql(`
    WITH next AS (
      INSERT INTO composition_draft_revisions(organization_id,group_id,revision,kind,name,reason,created_by)
      SELECT r.organization_id,r.group_id,(SELECT max(revision)+1 FROM composition_draft_revisions
        WHERE (organization_id,group_id)=(r.organization_id,r.group_id)),r.kind,r.name,
        'Synthetic membership change',r.created_by FROM composition_draft_revisions r WHERE r.id IN ('${group}','${profile}')
      RETURNING organization_id,id,kind
    ), members AS (
      INSERT INTO composition_draft_members(organization_id,group_revision,ordinal,definition_revision)
      SELECT organization_id,id,0,'${selected[1]}' FROM next RETURNING group_revision
    ), eligible AS (
      INSERT INTO reception_fixture_groups(organization_id,branch_id,configuration_revision)
      SELECT n.organization_id,'${branch.branchId}',n.id FROM next n JOIN members m ON m.group_revision=n.id
      RETURNING configuration_revision
    )
    SELECT n.kind FROM next n JOIN eligible e ON e.configuration_revision=n.id ORDER BY n.kind`).split(/\r?\n/);
  assert.deepEqual(revisedGroups,['PACKAGE','PROFILE']);
  const currentCatalog=expect(await request('reception/catalog'),200);
  assert.notEqual(currentCatalog.find(option=>option.code==='FIXTURE_PACKAGE').configurationRevision,group);
  assert.notEqual(currentCatalog.find(option=>option.code==='FIXTURE_PROFILE').configurationRevision,profile);
  sql(`
    WITH revised AS (
      INSERT INTO discount_draft_revisions(organization_id,definition_id,kind,revision,name,active,max_value,unit,override_mode,
        requires_reason,requires_approval_ref,allow_manual_entry,effective_from,reason,created_by)
      SELECT organization_id,definition_id,kind,revision+1,name,false,0,unit,override_mode,
        requires_reason,requires_approval_ref,allow_manual_entry,clock_timestamp(),'Synthetic discount withdrawn',created_by
      FROM discount_draft_revisions WHERE id='${organizationRevision}' RETURNING organization_id,id
    )
    INSERT INTO discount_draft_eligible_branches
    SELECT next.organization_id,next.id,prior.branch_id FROM revised next
    JOIN discount_draft_eligible_branches prior ON (prior.organization_id,prior.revision_id)=(next.organization_id,'${organizationRevision}');
    INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
    SELECT f.organization_id,f.branch_id,f.test_revision,r.id,f.generation+1
    FROM reception_fixture_prices f JOIN price_draft_revisions original
      ON (original.organization_id,original.id)=(f.organization_id,f.price_revision)
    JOIN price_draft_revisions r ON (r.organization_id,r.list_id,r.revision)=(original.organization_id,original.list_id,original.revision+1)
    JOIN price_draft_entries e ON (e.organization_id,e.revision_id,e.definition_revision)=(r.organization_id,r.id,f.test_revision)
    WHERE f.test_revision='${selected[0]}' AND f.generation=1;
  `);
  assert.equal(sql(`SELECT max(generation) FROM reception_fixture_prices WHERE test_revision='${selected[0]}'`),'2');
  for (const {paths,views} of recorded)
    for (const [index,path] of paths.entries()) assert.deepEqual(expect(await request(path),200),views[index]);
  assert.deepEqual(expect(await request(profileHistory),200),savedProfile);
  console.log('Later package and profile drafts, price and discount revisions preserved committed orders, invoice snapshots and saved profile selections');
  process.exit(0);
}
if (process.argv.includes('--estimate-edges')) {
  const site=sql("SELECT organization_id||'|'||branch_id FROM synthetic_booking_sites LIMIT 1").split('|');
  const [org,branch]=site;
  for (const id of site) assert.match(id,/^[0-9a-f-]{36}$/);
  sql(`INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,
     tax_rate,tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
    SELECT organization_id,branch_id,revision+1,currency,scale,rounding,tax_rate,tax_mode,1,
     payment_methods,prefix,number_width,yearly_series,terms FROM synthetic_billing_policies
    WHERE organization_id='${org}' AND branch_id='${branch}' ORDER BY revision DESC LIMIT 1`);
  const draft=expect(await request('reception/estimates',{selections:selected,expectedRevision:0}),201);
  const path='billing/synthetic/estimates/'+draft.estimateId;
  const reviewed=expect(await request(path+'/quote',{}),200);
  const issued=expect(await request(path+'/issue',{expectedRevision:draft.revision,digest:reviewed.digest}),201);
  const estimateBooking={...booking,estimate:{id:draft.estimateId,revision:draft.revision}};
  const old=expect(await request(root+'bookings/quote',estimateBooking),200);
  assert.equal(old.estimate.state,'ISSUED');
  sql(`INSERT INTO reception_fixture_withdrawals(organization_id,branch_id,test_revision)
    VALUES('${org}','${branch}','${selected[0]}')`);
  try {
    expect(await request(root+'bookings/quote',estimateBooking),422);
  } finally {
    sql(`DELETE FROM reception_fixture_withdrawals WHERE organization_id='${org}' AND branch_id='${branch}'
      AND test_revision='${selected[0]}'`);
  }
  const expires=Date.parse(issued.expiresAt);
  assert(Number.isFinite(expires));
  while (Date.now()<expires+50) await new Promise(resolve=>setTimeout(resolve,500));
  const confirmation={booking:estimateBooking,digest:old.digest,agreement:true,acceptedExpiry:false,
    acceptedChangedTerms:old.estimate.changed};
  expect(await request(root+'bookings',confirmation),409);
  const current=expect(await request(root+'bookings/quote',estimateBooking),200);
  assert.equal(current.estimate.state,'EXPIRED');
  expect(await request(root+'bookings',{...confirmation,digest:current.digest}),409);
  expect(await request(root+'bookings',{...confirmation,digest:current.digest,acceptedExpiry:true,
    acceptedChangedTerms:current.estimate.changed}),201);
  console.log('A withdrawn selection was denied. An expired estimate required review of expiry and explicit acknowledgement');
  process.exit(0);
}
const quote=expect(await request(root+'bookings/quote',booking),200);
assert.equal(quote.requirements.length,3);
const confirmation={booking,digest:quote.digest,agreement:false,acceptedExpiry:false,acceptedChangedTerms:false};
async function measureReviewRead(name,path,validate) {
  if (!process.argv.includes('--measure-review-reads')) return;
  const durations=[];
  for (let index=0; index<12; index++) {
    const started=performance.now();
    const value=expect(await request(path),200);
    durations.push(performance.now()-started);
    validate(value);
  }
  durations.sort((a,b)=>a-b);
  console.log(JSON.stringify({name,count:durations.length,
    medianMs:Math.round((durations[5]+durations[6])/2),maxMs:Math.round(durations.at(-1))}));
}
if (process.argv.includes('--successor')) {
  async function issue(draft) {
    const path='billing/synthetic/estimates/'+draft.estimateId;
    const terms=expect(await request(path+'/quote',{}),200);
    return expect(await request(path+'/issue',{expectedRevision:draft.revision,digest:terms.digest}),201);
  }
  const measureExpiry=process.argv.includes('--successor-expiry');
  const appendValidity=minutes=>sql(`
    INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,tax_rate,
      tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
    SELECT organization_id,branch_id,revision+1,currency,scale,rounding,tax_rate,tax_mode,${minutes},
      payment_methods,prefix,number_width,yearly_series,terms FROM synthetic_billing_policies
    WHERE branch_id='${branch.branchId}' ORDER BY revision DESC LIMIT 1`);
  const originalValidity=measureExpiry ? sql(`SELECT estimate_validity_minutes FROM synthetic_billing_policies
    WHERE branch_id='${branch.branchId}' ORDER BY revision DESC LIMIT 1`) : null;
  if (measureExpiry) appendValidity(1);
  const source=expect(await request('reception/estimates',{expectedRevision:0,selections:[selected[0]]}),201);
  const original=await issue(source);
  if (measureExpiry) {
    assert.match(originalValidity,/^[1-9]\d*$/);
    appendValidity(Math.max(5,Number(originalValidity)));
  }
  const originalFile='billing/synthetic/files/'+original.document.id+'?estimate=true';
  const originalPdf=expect(await request(originalFile),200);
  assert.equal(originalPdf.subarray(0,5).toString(),'%PDF-');
  const replacementPath=root+'estimates/'+source.estimateId+'/successors';
  const input={expectedRevision:source.revision,selections:[selected[1]]};
  const key=randomUUID();
  const first=expect(await request(replacementPath,input,key),201);
  assert.equal(expect(await request(replacementPath,input,key),201).estimateId,first.estimateId);
  const second=expect(await request(replacementPath,input),201);
  await issue(first);
  await issue(second);
  await measureReviewRead('Issued successor lookup','billing/synthetic/estimates/'+first.estimateId,
    value=>assert.equal(value.state,'ISSUED'));
  if (measureExpiry) {
    const expires=Date.parse(original.expiresAt);
    assert(Number.isFinite(expires));
    while (Date.now()<expires+50) await new Promise(resolve=>setTimeout(resolve,500));
  }
  async function review(estimate,selection) {
    const requestBody={...booking,selection:{selections:[selection]},
      estimate:{id:estimate.estimateId,revision:estimate.revision}};
    const quote=expect(await request(root+'bookings/quote',requestBody),200);
    return {booking:requestBody,digest:quote.digest,acceptedChangedTerms:quote.estimate.changed,
      acceptedExpiry:quote.estimate.state==='EXPIRED',agreement:true};
  }
  const reviewed=await Promise.all([review(source,selected[0]),review(first,selected[1]),review(second,selected[1])]);
  assert.equal(reviewed[1].acceptedChangedTerms,true);
  expect(await request(root+'bookings',{...reviewed[1],acceptedChangedTerms:false}),409);
  if (measureExpiry) {
    assert.equal(reviewed[1].acceptedExpiry,true);
    expect(await request(root+'bookings',{...reviewed[1],acceptedExpiry:false}),409);
    assert.equal(expect(await request('billing/synthetic/estimates/'+first.estimateId),200).state,'ISSUED');
    console.log('An unexpired successor required separate expiry acknowledgement for its expired original');
  }
  const outcomes=await Promise.all(reviewed.map(body=>request(root+'bookings',body)));
  assert.deepEqual(outcomes.map(([status])=>status).sort(),[201,409,409]);
  assert.equal(expect(await request(root+'patients/'+patient+'/visits'),200).length,1);
  const historical=expect(await request('billing/synthetic/estimates/'+source.estimateId),200);
  assert.deepEqual(historical.document.snapshot,original.document.snapshot);
  assert.deepEqual(expect(await request(originalFile),200),originalPdf);
  assert.equal(historical.state,'CONVERTED');
  console.log('Original and two issued replacements raced. One visit and conversion committed, with the original snapshot intact.');
  process.exit(0);
}
if (process.argv.includes('--approval') || process.argv.includes('--approval-item')) {
  assert(finalReview,'Use the disposable review clone with two verified employees');
  const receipt=expect(await request(root+'bookings',confirmation),201);
  const path=root+'orders/'+receipt.order+'/cancel';
  const item=process.argv.includes('--approval-item')
    ? expect(await request(root+'orders/'+receipt.order),200).items.find(row=>row.configuration===selected[1]).id
    : null;
  const reviewed=expect(await request(item ? path+'?item='+item : path),200);
  const ownerCookies=new Map(cookies);
  const ownerRevision=revision;

  cookies.clear();
  revision=undefined;
  await resetCsrf();
  const previous=Number(sql(`SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id
    WHERE m.login='d7-limited'`));
  while (previous>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  let approverStep=Math.max(previous+1,Math.floor(Date.now()/30000));
  const approver=expect(await request('auth/login',{login:'d7-limited',password,otp:otp(approverStep,':d7limited')}),200);
  revision=approver.contextRevision;
  await resetCsrf();
  const selectedBranch=approver.scopes.find(scope=>scope.branchName==='Branch A');
  revision=expect(await request('context',{membershipId:selectedBranch.membershipId,branchId:selectedBranch.branchId}),200).contextRevision;
  await resetCsrf();
  const terms={item,expectedInvoiceVersion:reviewed.version,reviewedAmount:reviewed.amount,submitterLogin:'d7-owner'};
  expect(await request(path+'/approval',terms),403);
  while (approverStep>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  approverStep=Math.max(approverStep+1,Math.floor(Date.now()/30000));
  revision=expect(await request('auth/reauth',{password,otp:otp(approverStep,':d7limited')}),200).contextRevision;
  await resetCsrf();
  expect(await request(path+'/approval',{...terms,submitterLogin:'d7-limited'}),403);
  expect(await request(path+'/approval',{...terms,reviewedAmount:'-1.00'}),409);
  const issueKey=randomUUID();
  const evidence=expect(await request(path+'/approval',terms,issueKey),201);
  assert.deepEqual(expect(await request(path+'/approval',terms,issueKey),201),evidence);
  const wrongExecutor=seniorReview
    ? expect(await request(path+'/approval',{...terms,submitterLogin:'d7-staff-b'}),201)
    : null;
  const expired=expect(await request(path+'/approval',terms),201);
  assert.match(expired.approval,/^[0-9a-f-]{36}$/);
  sql(`UPDATE synthetic_financial_approvals SET expires_at=clock_timestamp()-interval '1 second'
    WHERE id='${expired.approval}'`);
  const cancel={item,expectedInvoiceVersion:reviewed.version,approval:evidence.approval,
    reason:'Synthetic independent approval'};
  expect(await request(path,cancel),403);
  assert.equal(expect(await request(root+'orders/'+receipt.order),200).order.cancelled,false);
  const revokeIssuer=process.argv.includes('--approval-revoked');
  const revokeExecutor=process.argv.includes('--approval-executor-revoked');
  const raceRevocation=process.argv.includes('--approval-revocation-race');
  if (revokeIssuer || revokeExecutor || raceRevocation) {
    assert(seniorReview || ['phase8_sprint_verify','phase8_sprint_restored'].includes(database));
    const role=revokeIssuer ? 'Synthetic booking cancellation reviewer' : 'Synthetic finance verifier';
    const permission=revokeIssuer ? 'invoice.cancel.approve' : item ? 'invoice.correct' : 'invoice.cancel';
    const assignment=sql(`
      SELECT r.organization_id||'|'||r.id||'|'||p.id FROM roles r
      JOIN role_permissions rp ON (rp.organization_id,rp.role_id)=(r.organization_id,r.id)
      JOIN permissions p ON p.id=rp.permission_id
      WHERE r.name='${role}' AND p.code='${permission}'`).split('|');
    assert.equal(assignment.length,3);
    for (const id of assignment) assert.match(id,/^[0-9a-f-]{36}$/);
    const binding="('"+assignment.join("','")+"')";
    const remove=`DELETE FROM role_permissions WHERE (organization_id,role_id,permission_id)=${binding}`;
    if (raceRevocation) {
      cookies.clear();
      for (const [name,value] of ownerCookies) cookies.set(name,value);
      revision=ownerRevision;
      await resetCsrf();
      while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
      step=Math.max(step+1,Math.floor(Date.now()/30000));
      revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
      await resetCsrf();
      const holder=fixtureSqlSession();
      let revokeSession;
      let cancellation;
      try {
        const lock=`${assignment[0]}/${branch.branchId}/${receipt.order}`;
        holder.child.stdin.write(`BEGIN; SELECT pg_advisory_xact_lock(hashtextextended('${lock}',660));\n`);
        await untilFixtureSql(`SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND granted AND pid=${holder.pidSql})`);
        cancellation=request(path,cancel);
        await untilFixtureSql(`SELECT EXISTS(SELECT FROM pg_stat_activity a WHERE ${holder.pidSql}=ANY(pg_blocking_pids(a.pid)))`);
        revokeSession=fixtureSqlSession();
        revokeSession.child.stdin.end(`SET statement_timeout='15s'; ${remove};\n`);
        await untilFixtureSql(`SELECT coalesce(cardinality(pg_blocking_pids(${revokeSession.pidSql})),0)>0`);
        holder.child.stdin.end('COMMIT;\n');
        expect(await cancellation,200);
        assert.equal(await revokeSession.done,0);
        assert([401,403].includes((await request(path,cancel))[0]));
        assert.equal(sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${evidence.approval}'`),'1');
      } finally {
        if (!holder.child.stdin.writableEnded) holder.child.stdin.end('ROLLBACK;\n');
        try {
          await Promise.allSettled([holder.done,revokeSession?.done,cancellation]);
        } finally {
          sql(`INSERT INTO role_permissions VALUES ${binding} ON CONFLICT DO NOTHING`);
        }
      }
      console.log('Executor revocation waited for the already authorized cancellation, then rejected the stale session. One posting committed.');
      process.exit(0);
    }
    try {
      sql(remove);
      cookies.clear();
      for (const [name,value] of ownerCookies) cookies.set(name,value);
      revision=ownerRevision;
      await resetCsrf();
      assert([401,403].includes((await request(path,cancel))[0]));
      cookies.clear();
      revision=undefined;
      await resetCsrf();
      while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
      step=Math.max(step+1,Math.floor(Date.now()/30000));
      const renewed=expect(await request('auth/login',{login:'d7-owner',password,otp:otp(step)}),200);
      revision=renewed.contextRevision;
      await resetCsrf();
      revision=expect(await request('context',{membershipId:branch.membershipId,branchId:branch.branchId}),200).contextRevision;
      await resetCsrf();
      while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
      step=Math.max(step+1,Math.floor(Date.now()/30000));
      revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
      await resetCsrf();
      expect(await request(path,cancel),403);
      assert.equal(expect(await request(root+'orders/'+receipt.order),200).order.cancelled,false);
      assert.equal(sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${evidence.approval}'`),'0');
    } finally {
      sql(`INSERT INTO role_permissions VALUES ${binding}`);
    }
    console.log(`Revoking the ${revokeIssuer?'issuer':'executor'} grant rejected unconsumed approval and produced no financial posting.`);
    process.exit(0);
  }

  cookies.clear();
  for (const [name,value] of ownerCookies) cookies.set(name,value);
  revision=ownerRevision;
  await resetCsrf();
  while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
  step=Math.max(step+1,Math.floor(Date.now()/30000));
  revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
  await resetCsrf();
  if (wrongExecutor) {
    assert.equal(expect(await request(path,{...cancel,approval:wrongExecutor.approval}),403).code,
      'BOOKING_APPROVAL_WRONG_SUBMITTER');
    assert.equal(sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${wrongExecutor.approval}'`),'0');
  }
  if (seniorReview || ['phase8_sprint_verify','phase8_sprint_restored'].includes(database)) {
    const lookupPath=path+'/approval'+(item?'?item='+item:'');
    const lookup=expect(await request(lookupPath),200);
    assert.deepEqual(lookup,evidence);
    await measureReviewRead('Pending cancellation approval lookup',lookupPath,value=>assert.deepEqual(value,evidence));
    expect(await request(path+'/approval',terms),403);
  }
  assert.equal(expect(await request(path,{...cancel,approval:expired.approval}),403).code,'FINANCE_APPROVAL_REQUIRED');
  const cancelKeys=[randomUUID(),randomUUID()];
  const contenders=await Promise.all(cancelKeys.map(key=>request(path,cancel,key)));
  assert.deepEqual(contenders.map(([status])=>status).sort(),[200,409]);
  const accepted=contenders.findIndex(([status])=>status===200);
  const posted=expect(contenders[accepted],200);
  assert.equal(posted.cancelled,item===null);
  assert.equal(posted.cancelledItem,item);
  assert.deepEqual(expect(await request(path,cancel,cancelKeys[accepted]),200),posted);
  assert.equal(sql(`SELECT count(*) FROM audit_events WHERE action='SYNTHETIC_BOOKING_CANCELLATION_APPROVED'
    AND entity_id='${receipt.order}'`),wrongExecutor?'3':'2');
  assert.equal(sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${evidence.approval}'`),'1');
  console.log('Independent MFA approval denied self, stale session, wrong reviewed amount, wrong submitter and expired evidence. Correct issuance and cancellation replayed once.');
  process.exit(0);
}
if (process.argv.includes('--historical-group')) {
  assert(historicalReview,'Use the disposable review clone');
  const prior=expect(await request(root+'bookings',confirmation),201);
  const path=root+'specimens?order=';
  const specimens=expect(await request(path+prior.order),200);
  assert.equal(specimens.length,2);
  const retained=quote.requirements[0].id;
  const added=sql(`
    INSERT INTO synthetic_booking_requirements
      (organization_id,branch_id,test_revision,specimen_revision,container_revision,grouping_ref,quantity,unit)
    SELECT organization_id,branch_id,test_revision,specimen_revision,container_revision,gen_random_uuid(),quantity,unit
    FROM synthetic_booking_requirements WHERE id='${retained}' RETURNING id`).split(/\s/)[0];
  assert.match(added,/^[0-9a-f-]{36}$/);
  assert.equal(expect(await request(root+'bookings',confirmation),409).code,'BOOKING_QUOTE_CHANGED');
  const reviewed=expect(await request(root+'bookings/quote',booking),200);
  assert.equal(reviewed.requirements.length,quote.requirements.length+1);
  assert(reviewed.requirements.some(requirement=>requirement.id===added));
  const successor=expect(await request(root+'bookings',{...confirmation,digest:reviewed.digest}),201);
  assert.equal(expect(await request(path+successor.order),200).length,3);
  assert.deepEqual(expect(await request(path+prior.order),200),specimens);
  assert.equal(sql(`SELECT count(*) FROM synthetic_booked_specimen_links WHERE order_id='${prior.order}'`),'3');
  assert.equal(sql(`SELECT count(*) FROM synthetic_booked_specimen_links WHERE order_id='${successor.order}'`),'4');
  console.log('A new eligible specimen group invalidated an in-flight quotation and appeared only on the newly reviewed booking');
  process.exit(0);
}
if (process.argv.includes('--retry-race')) {
  const key=randomUUID();
  const replayed=await Promise.all(Array.from({length:4},()=>request(root+'bookings',confirmation,key)));
  const receipt=expect(replayed[0],201);
  for (const result of replayed) assert.deepEqual(expect(result,201),receipt);

  const alternative={...booking,urgent:!booking.urgent};
  const revised=expect(await request(root+'bookings/quote',alternative),200);
  const collision=randomUUID();
  const different=await Promise.all([request(root+'bookings',confirmation,collision),
    request(root+'bookings',{...confirmation,booking:alternative,digest:revised.digest},collision)]);
  assert.deepEqual(different.map(([status])=>status).sort(),[201,409]);
  assert.equal(expect(await request(root+'patients/'+patient+'/visits'),200).length,2);
  console.log('Four simultaneous identical requests returned one booking. Conflicting valid payloads under one key committed once.');
  process.exit(0);
}
if (process.argv.includes('--load-concurrent') || process.argv.includes('--load-reads')) {
  const failuresByOperation=[];
  const report=async (name,count,workers,action)=>{
    let next=0;
    const timings=[];
    const failures=[];
    const started=performance.now();
    await Promise.all(Array.from({length:workers},async()=>{
      while (next<count) {
        const index=next++;
        const before=performance.now();
        try {
          await action(index);
          timings.push(performance.now()-before);
        } catch (failure) {
          failures.push(String(failure));
        }
      }
    }));
    timings.sort((a,b)=>a-b);
    const percentile=p=>Math.round(timings[Math.ceil(timings.length*p)-1]);
    console.log(JSON.stringify({name,count,workers,failed:failures.length,
      successfulPerSecond:+(1000*timings.length/(performance.now()-started)).toFixed(2),
      medianMs:percentile(0.50),p95Ms:percentile(0.95)}));
    if (failures.length) failuresByOperation.push({name,failures});
  };
  const receipts=[];
  let loadPatient=patient;
  let start=new Date().toISOString();
  if (process.argv.includes('--load-reads')) {
    const rows=sql(`WITH fixture AS (
      SELECT patient_id FROM synthetic_booked_orders GROUP BY patient_id HAVING count(*)>=100
      ORDER BY count(*) DESC LIMIT 1
    )
    SELECT o.id||'|'||i.id||'|'||o.patient_id||'|'||o.created_at FROM synthetic_booked_orders o
    JOIN fixture ON fixture.patient_id=o.patient_id JOIN synthetic_invoices i ON
      (i.organization_id,i.branch_id,i.order_id)=(o.organization_id,o.branch_id,o.id)
    ORDER BY o.created_at LIMIT 120`).split(/\r?\n/);
    assert.equal(rows.length,120);
    for (const row of rows) {
      const [order,invoice,existingPatient,created]=row.split('|');
      receipts.push({order,invoice});
      loadPatient=existingPatient;
      start=new Date(Math.min(Date.parse(start),Date.parse(created))).toISOString();
    }
  } else {
    await report('Create booking, serial',20,1,async()=>{
      receipts.push(expect(await request(root+'bookings',confirmation),201));
    });
    await report('Create booking, concurrent',100,6,async()=>{
      receipts.push(expect(await request(root+'bookings',confirmation),201));
    });
    for (const field of ['visit','order','invoice']) assert.equal(new Set(receipts.map(row=>row[field])).size,120);
  }
  const specimens=expect(await request(root+'specimens?order='+receipts[0].order),200);
  const barcode=specimens[0].id.replaceAll('-','').toUpperCase();
  await report('Read order details',60,6,async index=>{
    const receipt=receipts[index];
    assert.equal(expect(await request(root+'orders/'+receipt.order),200).invoice,receipt.invoice);
  });
  await report('Date and status filtered specimen queue (25 per page)',48,6,async index=>{
    const query=new URLSearchParams({page:String(index%8),state:'PENDING_COLLECTION',from:start});
    assert.equal(expect(await request(root+'specimens?'+query),200).length,25);
  });
  await report('Patient visit history',36,6,async index=>{
    assert.equal(expect(await request(root+'patients/'+loadPatient+'/visits?page='+index%4),200).length,25);
  });
  await report('Barcode lookup',36,6,async()=>{
    assert.equal(expect(await request(root+'specimens/scan?barcode='+barcode),200).id,specimens[0].id);
  });
  console.log('Dataset counts (orders | specimens | invoices)',sql(`SELECT
    (SELECT count(*) FROM synthetic_booked_orders)||'|'||
    (SELECT count(*) FROM synthetic_booked_specimens)||'|'||(SELECT count(*) FROM synthetic_invoices)`));
  assert.deepEqual(failuresByOperation,[]);
  process.exit(0);
}
if (process.argv.includes('--load')) {
  const start=performance.now();
  let specimen;
  for (let index=0;index<50;index++) {
    const receipt=expect(await request(root+'bookings',confirmation),201);
    specimen=expect(await request(root+'specimens?order='+receipt.order),200)[0];
  }
  const posted=performance.now();
  for (let index=0;index<4;index++) {
    assert.equal(expect(await request(root+'specimens?state=PENDING_COLLECTION&page='+index),200).length,25);
  }
  const queued=performance.now();
  const lookup=await request(root+'specimens/scan?barcode='+specimen.id.replaceAll('-','').toUpperCase());
  assert.equal(expect(lookup,200).id,specimen.id);
  console.log('50 committed two-test bookings with plans and scoped reads',Math.round(posted-start),'ms');
  console.log('Four 25-row queue pages',Math.round(queued-posted),'ms');
  console.log('Exact barcode lookup',Math.round(performance.now()-queued),'ms');
  process.exit(0);
}
const key=randomUUID();
const first=expect(await request(root+'bookings',confirmation,key),201);
assert.deepEqual(expect(await request(root+'bookings',confirmation,key),201),first);
expect(await request(root+'bookings',{...confirmation,booking:{...booking,urgent:false}},key),409);
const returning=expect(await request(root+'bookings',confirmation),201);
assert.notEqual(returning.visit,first.visit);
assert.notEqual(returning.invoice,first.invoice);
const plan=expect(await request(root+'specimens?order='+first.order),200);
assert.equal(plan.length,2);
const dates=new URLSearchParams({
  order:first.order,from:new Date(Date.now()-30000).toISOString(),before:new Date(Date.now()+30000).toISOString(),
});
if (process.argv.includes('--date-filter')) {
  assert.equal(expect(await request(root+'specimens?'+dates),200).length,2);
  dates.set('from','2000-01-01T00:00:00Z');
  dates.set('before','2000-01-02T00:00:00Z');
  assert.deepEqual(expect(await request(root+'specimens?'+dates),200),[]);
  dates.set('before','1999-01-01T00:00:00Z');
  expect(await request(root+'specimens?'+dates),400);
  console.log('Scoped planning dates included the current specimens, excluded historical dates and rejected a reversed range');
}
if (process.argv.includes('--archive-active')) {
  const pdf=expect(await request(root+'specimens/'+plan[0].id+'/label',{}),200);
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  console.log('Archived active synthetic specimen label',plan[0].id,createHash('sha256').update(pdf).digest('hex'));
  process.exit(0);
}
assert(plan.every(sample=>sample.state==='PENDING_COLLECTION' && sample.patient===patient && sample.urgent));
assert.equal(sql(`SELECT count(*) FROM synthetic_booked_specimen_links WHERE order_id='${first.order}'`),'3');
assert.equal(sql(`SELECT count(*) FROM synthetic_invoices WHERE order_id='${first.order}'`),'1');
assert.equal(expect(await request(root+'patients/'+patient+'/visits'),200).length,2);
const orderDetail=expect(await request(root+'orders/'+first.order),200);
assert.equal(orderDetail.items.length,2);
assert.equal(orderDetail.invoice,first.invoice);
console.log('Direct and returning booking committed exact invoice coverage and explicit shared/separate specimen plans');

const sample=plan[0];
const samplePath=root+'specimens/'+sample.id;
const firstLabel=expect(await request(samplePath+'/label',{}),200);
assert.equal(firstLabel.subarray(0,5).toString(),'%PDF-');
const barcode=sample.id.replaceAll('-','').toUpperCase();
const pdfClasspath=process.env.BOOKING_TEST_PDF_CLASSPATH;
if (pdfClasspath) {
  const decoded=execFileSync('java',['--class-path',pdfClasspath,'infrastructure/docker/SpecimenLabelBarcode.java'],
    {input:firstLabel,encoding:'utf8'});
  assert.equal(decoded,barcode);
}
assert.equal(expect(await request(root+'specimens/scan?barcode='+barcode),200).id,sample.id);
expect(await request(root+'specimens/scan?barcode=invalid'),400);
expect(await request(samplePath+'/label',{reason:'Synthetic reprint verification'}),403);
const scan={patient,order:first.order,sampleNumber:sample.sampleNumber,expectedVersion:1};
expect(await request(samplePath+'/events/RECEIVED',scan),422);
expect(await request(samplePath+'/events/COLLECTED',{...scan,patient:randomUUID()}),422);
const collectionRace=await Promise.all([request(samplePath+'/events/COLLECTED',scan),
  request(samplePath+'/events/COLLECTED',scan)]);
assert.deepEqual(collectionRace.map(([status])=>status).sort(),[201,409]);
const collected=collectionRace.find(([status])=>status===201)[1];
assert.equal(collected.version,2);
expect(await request(samplePath+'/events/COLLECTED',scan),409);
const receipts=await Promise.all(Array.from({length:2},()=>
  request(samplePath+'/events/RECEIVED',{...scan,expectedVersion:2})));
assert.deepEqual(receipts.map(([status])=>status).sort(),[201,409]);
const received=receipts.find(([status])=>status===201)[1];
assert.equal(received.version,3);
expect(await request(samplePath+'/events/PROCESSING',{...scan,expectedVersion:3}),403);
expect(await request(samplePath+'/events/REJECTED',{
  ...scan,expectedVersion:3,reason:'Synthetic stale MFA check',rejectionCode:'SYN_VERIFY',
}),403);
assert.deepEqual(expect(await request(samplePath+'/events'),200).map(event=>event.state),
  ['RECEIVED','COLLECTED','PENDING_COLLECTION']);
console.log('Specimen scan checked patient and state, and recorded immutable collection and receipt');

while (step>=Math.floor(Date.now()/30000)+1) await new Promise(resolve=>setTimeout(resolve,500));
step=Math.max(step+1,Math.floor(Date.now()/30000));
revision=expect(await request('auth/reauth',{password,otp:otp(step)}),200).contextRevision;
await resetCsrf();
assert.deepEqual(expect(await request(samplePath+'/label',{reason:'Synthetic reprint verification'}),200),firstLabel);
assert.deepEqual(expect(await request(samplePath+'/label-history'),200).map(entry=>entry.kind),['REPRINTED','ISSUED']);
const reason=expect(await request(root+'specimens/rejection-reasons'),200)[0];
if (finalReview) {
  const bookingWithRace=expect(await request(root+'bookings',confirmation),201);
  const candidate=expect(await request(root+'specimens?order='+bookingWithRace.order),200)[0];
  const racePath=root+'specimens/'+candidate.id;
  const identity={patient,order:bookingWithRace.order,sampleNumber:candidate.sampleNumber};
  expect(await request(racePath+'/events/COLLECTED',{...identity,expectedVersion:1}),201);
  expect(await request(racePath+'/events/RECEIVED',{...identity,expectedVersion:2}),201);
  const outcomes=await Promise.all([
    request(racePath+'/events/REJECTED',{...identity,expectedVersion:3,rejectionCode:reason.code,
      reason:'Synthetic processing competition'}),
    request(racePath+'/events/PROCESSING',{...identity,expectedVersion:3}),
  ]);
  assert.deepEqual(outcomes.map(([status])=>status).sort(),[201,409]);
  const history=expect(await request(racePath+'/events'),200);
  assert.deepEqual(history.map(event=>event.state),[
    outcomes[0][0]===201?'REJECTED':'PROCESSING','RECEIVED','COLLECTED','PENDING_COLLECTION',
  ]);
  console.log('Concurrent receipt and competing rejection versus processing each recorded a single transition');
}
const rejected=expect(await request(samplePath+'/events/REJECTED',{
  ...scan,expectedVersion:3,reason:'Synthetic rejected tube',rejectionCode:reason.code,
}),201);
expect(await request(root+'specimens/scan?barcode='+barcode),409);
const replacementRequest={...scan,expectedVersion:rejected.version,reason:'Synthetic replacement'};
const replacementKey=randomUUID();
const replacements=await Promise.all([request(samplePath+'/recollect',replacementRequest,replacementKey),
  request(samplePath+'/recollect',replacementRequest)]);
const replacement=expect(replacements[0][0]===201?replacements[0]:replacements[1],201);
assert.deepEqual(replacements.map(result=>result[0]).sort(),[201,409]);
assert.equal(replacement.replaces,sample.id);
assert.notEqual(replacement.sampleNumber,sample.sampleNumber);
assert.equal(expect(await request(samplePath),200).replacement,replacement.id);
const replacementPath=root+'specimens/'+replacement.id;
const rescan={...scan,sampleNumber:replacement.sampleNumber};
for (const [index,next] of ['COLLECTED','RECEIVED'].entries())
  expect(await request(replacementPath+'/events/'+next,{...rescan,expectedVersion:index+1}),201);
const processingRace=await Promise.all([request(replacementPath+'/events/PROCESSING',{...rescan,expectedVersion:3}),
  request(replacementPath+'/events/PROCESSING',{...rescan,expectedVersion:3})]);
assert.deepEqual(processingRace.map(([status])=>status).sort(),[201,409]);
expect(await request(replacementPath+'/events/PROCESSED',{...rescan,expectedVersion:4}),201);
const untouched=plan[1];
for (const [index,next] of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'].entries())
  expect(await request(root+'specimens/'+untouched.id+'/events/'+next,
    {...scan,sampleNumber:untouched.sampleNumber,expectedVersion:index+1}),201);
for (const item of orderDetail.items)
  assert.equal(expect(await request(root+'orders/'+first.order+'/items/'+item.id+'/readiness'),200).ready,true);
console.log('Private label, reprint, rejection, replacement race, processing and active specimen readiness passed');

const draft=expect(await request('reception/estimates',{selections:selected,expectedRevision:0}),201);
const path='billing/synthetic/estimates/'+draft.estimateId;
const estimateBooking={...booking,estimate:{id:draft.estimateId,revision:draft.revision}};
expect(await request(root+'bookings/quote',estimateBooking),404);
const draftQuote=expect(await request(path+'/quote',{}),200);
expect(await request(path+'/issue',{expectedRevision:draft.revision,digest:draftQuote.digest}),201);
const reviewed=expect(await request(root+'bookings/quote',estimateBooking),200);
const conversion={booking:estimateBooking,digest:reviewed.digest,agreement:true,
  acceptedExpiry:reviewed.estimate.state==='EXPIRED',acceptedChangedTerms:reviewed.estimate.changed};
expect(await request(root+'bookings',{...conversion,agreement:false}),409);
const attempts=await Promise.all([request(root+'bookings',conversion),request(root+'bookings',conversion)]);
assert.deepEqual(attempts.map(result=>result[0]).sort(),[201,409]);
assert.equal(expect(await request(path),200).state,'CONVERTED');
expect(await request(root+'bookings/quote',estimateBooking),409);
console.log('Concurrent estimate conversion committed once and preserved the original issued estimate');

const withdrawnDraft=expect(await request('reception/estimates',{selections:selected,expectedRevision:0}),201);
const withdrawnPath='billing/synthetic/estimates/'+withdrawnDraft.estimateId;
const withdrawnQuote=expect(await request(withdrawnPath+'/quote',{}),200);
expect(await request(withdrawnPath+'/issue',{expectedRevision:withdrawnDraft.revision,digest:withdrawnQuote.digest}),201);
expect(await request('reception/estimates/'+withdrawnDraft.estimateId+'/cancel',{
  expectedRevision:withdrawnDraft.revision,reason:'Synthetic estimate no longer requested',
}),200);
expect(await request(root+'bookings/quote',{...booking,estimate:{id:withdrawnDraft.estimateId,
  revision:withdrawnDraft.revision}}),409);
console.log('Draft, cancelled, converted and unagreed estimates did not create bookings');

const returningInvoice=expect(await request('billing/synthetic/invoices/'+returning.invoice),200);
const cancellationPath=root+'orders/'+returning.order+'/cancel';
const fullReview=expect(await request(cancellationPath),200);
const fullApproval=await issueAsReviewer(cancellationPath,null,fullReview);
const fullCancellation={expectedInvoiceVersion:1,approval:fullApproval,reason:'Synthetic cancellation',item:null};
assert.equal(fullReview.version,returningInvoice.version);
assert.equal(fullReview.amount,'-'+returningInvoice.balance.billed);
assert.match(fullReview.outstandingAfter,/^0(?:\.0+)?$/);
assert.equal(expect(await request(root+'orders/'+first.order+'/cancel'),422).code,'BOOKING_SPECIMEN_DEPENDENCIES');
assert.equal(expect(await request(cancellationPath,{...fullCancellation,approval:randomUUID()}),403).code,
  'FINANCE_APPROVAL_REQUIRED');
if (seniorReview) {
  const legacy=randomUUID();
  sql(`INSERT INTO synthetic_financial_approvals(organization_id,branch_id,id,invoice_id,kind,invoice_version,amount,expires_at)
    SELECT organization_id,branch_id,'${legacy}',id,'CANCELLATION',version,${fullReview.amount},clock_timestamp()+interval '5 minutes'
    FROM synthetic_invoices WHERE id='${returning.invoice}'`);
  assert.equal(expect(await request(cancellationPath,{...fullCancellation,approval:legacy}),403).code,
    'FINANCE_APPROVAL_REQUIRED');
  sql(`DO $$
    BEGIN
      INSERT INTO synthetic_booking_cancellations(organization_id,branch_id,order_id,approval,reason,actor_id)
      SELECT organization_id,branch_id,id,'${legacy}','Synthetic database denial probe',created_by
      FROM synthetic_booked_orders WHERE id='${returning.order}';
      RAISE EXCEPTION 'Unbound evidence was accepted';
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM<>'FINANCE_APPROVAL_REQUIRED' THEN RAISE; END IF;
    END $$`);
  assert.equal(sql(`SELECT count(*) FROM synthetic_invoice_events WHERE approval='${legacy}'`),'0');
  console.log('Unbound legacy evidence was rejected by both the API and the PostgreSQL insertion guard');
}
assert.equal(expect(await request(root+'orders/'+returning.order),200).order.cancelled,false);
expect(await request('billing/synthetic/invoices/'+returning.invoice+'/cancel',{
  expectedVersion:1,approval:fullApproval,reason:'Synthetic uncoordinated cancellation',
}),409);
const cancellationKeys=[randomUUID(),randomUUID()];
const cancellationRace=await Promise.all(cancellationKeys.map(key=>request(cancellationPath,fullCancellation,key)));
assert.deepEqual(cancellationRace.map(([status])=>status).sort(),[200,409]);
const winner=cancellationRace.findIndex(([status])=>status===200);
const cancelled=expect(cancellationRace[winner],200);
assert.deepEqual(expect(await request(cancellationPath,fullCancellation,cancellationKeys[winner]),200),cancelled);
assert.equal(cancelled.cancelled,true);
assert.equal(expect(await request('billing/synthetic/invoices/'+returning.invoice),200).cancelled,true);
assert.equal(expect(await request(cancellationPath),409).code,'BOOKING_CANCELLATION_ALREADY_RECORDED');
expect(await request(root+'orders/'+first.order+'/cancel',fullCancellation),422);

const partial=expect(await request(root+'bookings',confirmation),201);
const partialOrder=expect(await request(root+'orders/'+partial.order),200);
const partialInvoice=expect(await request('billing/synthetic/invoices/'+partial.invoice),200);
const lineIndex=partialInvoice.document.snapshot.quote.lines.findIndex(line=>line.configuration===selected[1]);
const item=partialOrder.items.find(line=>line.configuration===selected[1]).id;
const partialReview=expect(await request(root+'orders/'+partial.order+'/cancel?item='+item),200);
assert.equal(partialReview.line,lineIndex+1);
assert.equal(partialReview.amount,'-'+partialInvoice.document.snapshot.quote.lines[lineIndex].total);
const partialApproval=await issueAsReviewer(root+'orders/'+partial.order+'/cancel',item,partialReview);
if (seniorReview) {
  const otherItem=partialOrder.items.find(line=>line.id!==item).id;
  const path=root+'orders/'+partial.order+'/cancel';
  for (const approval of [
    {item,approval:fullApproval},
    {item:otherItem,approval:partialApproval},
  ]) assert.equal(expect(await request(path,{...approval,expectedInvoiceVersion:1,
    reason:'Synthetic approval target mismatch'}),403).code,'FINANCE_APPROVAL_REQUIRED');
}
const cancelledItem=expect(await request(root+'orders/'+partial.order+'/cancel',{
  item,approval:partialApproval,reason:'Synthetic standalone item cancellation',expectedInvoiceVersion:1,
}),200);
assert.equal(cancelledItem.cancelledItem,item);
const remainingSpecimens=expect(await request(root+'specimens?order='+partial.order),200);
assert.equal(remainingSpecimens.filter(entry=>entry.cancelled).length,1);
console.log('Uncoordinated finance cancellation denied, concurrent full cancellation posted once, and partial cancellation preserved shared work');

if (finalReview) {
  const racing=expect(await request(root+'bookings',confirmation),201);
  const path=root+'orders/'+racing.order+'/cancel';
  const invoicePath='billing/synthetic/invoices/'+racing.invoice;
  const reviewed=expect(await request(path),200);
  const evidence=await issueAsReviewer(path,null,reviewed);
  const cash=expect(await request('billing/synthetic/methods'),200)[0];
  const [cancelled,paid]=await Promise.all([request(path,{
    expectedInvoiceVersion:reviewed.version,approval:evidence,reason:'Synthetic payment race',
  }),request(invoicePath+'/payments',{
    expectedVersion:reviewed.version,tenders:[{tenderId:randomUUID(),method:cash,amount:reviewed.amount.slice(1)}],
  })]);
  assert(cancelled[0]===200 && paid[0]===409 || cancelled[0]===409 && paid[0]===201);
  const posted=expect(await request(invoicePath),200);
  assert.equal(posted.cancelled,cancelled[0]===200);
  assert.equal(expect(await request(root+'orders/'+racing.order),200).order.cancelled,posted.cancelled);
  assert.match(posted.balance.due,/^0(?:\.0+)?$/);

  const next=expect(await request(root+'bookings',confirmation),201);
  const pending=expect(await request(root+'specimens?order='+next.order),200)[0];
  const cancellation=root+'orders/'+next.order+'/cancel';
  const approved=expect(await request(cancellation),200);
  const reference=await issueAsReviewer(cancellation,null,approved);
  const [withdrawn,processed]=await Promise.all([request(cancellation,{
    expectedInvoiceVersion:approved.version,approval:reference,reason:'Synthetic collection race',
  }),request(root+'specimens/'+pending.id+'/events/COLLECTED',{
    expectedVersion:pending.version,patient,order:next.order,sampleNumber:pending.sampleNumber,
  })]);
  assert(withdrawn[0]===200 && processed[0]===409 || withdrawn[0]===422 && processed[0]===201);
  const specimen=expect(await request(root+'specimens/'+pending.id),200);
  assert.equal(specimen.cancelled,withdrawn[0]===200);
  assert.equal(specimen.state==='COLLECTED',processed[0]===201);
  console.log('Cancellation races with payment and collection produced one winning operation with consistent balances and specimen state');
}

const totals=()=>sql(`SELECT (SELECT count(*) FROM synthetic_booked_visits),(SELECT count(*) FROM synthetic_booked_orders),
  (SELECT count(*) FROM synthetic_booked_items),(SELECT count(*) FROM synthetic_invoices),
  (SELECT count(*) FROM synthetic_booked_specimens),(SELECT count(*) FROM synthetic_specimen_events),
  (SELECT count(*) FROM idempotency_records)`);
const before=totals();
sql(`CREATE FUNCTION phase8_test_abort_booking() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'Synthetic booking failure at %',TG_TABLE_NAME; END $$;
  CREATE FUNCTION phase8_test_abort_audit() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN IF NEW.action='SYNTHETIC_BOOKING_CONFIRMED' THEN RAISE EXCEPTION 'Synthetic audit failure'; END IF; RETURN NEW; END $$`);
try {
  const stages=[
    ['synthetic_booked_visits','BEFORE INSERT'],
    ['synthetic_booked_orders','BEFORE INSERT'],
    ['synthetic_financial_lines','BEFORE INSERT'],
    ['synthetic_booked_items','BEFORE INSERT'],
    ['synthetic_booked_specimens','BEFORE INSERT'],
    ['synthetic_specimen_events','BEFORE INSERT'],
    ['audit_events','BEFORE INSERT'],
    ['idempotency_records','BEFORE UPDATE'],
    ['synthetic_booked_orders','AFTER INSERT DEFERRABLE'],
  ];
  for (const [table,timing] of stages) {
    const deferred=timing.includes('DEFERRABLE');
    const operation=deferred ? 'AFTER INSERT ON '+table+' DEFERRABLE INITIALLY DEFERRED' : timing+' ON '+table;
    const handler=table==='audit_events' ? 'phase8_test_abort_audit' : 'phase8_test_abort_booking';
    sql(`CREATE ${deferred?'CONSTRAINT ':''}TRIGGER phase8_test_abort ${operation}
      FOR EACH ROW EXECUTE FUNCTION ${handler}()`);
    try {
      expect(await request(root+'bookings',confirmation),500);
      assert.equal(totals(),before,'Rollback differs at '+table+' '+timing);
    } finally {
      sql(`DROP TRIGGER phase8_test_abort ON ${table}`);
    }
  }
} finally {
  sql('DROP FUNCTION phase8_test_abort_audit(); DROP FUNCTION phase8_test_abort_booking()');
}
console.log('Nine stage failures, including audit, replay sealing and deferred commit, rolled back all booking data');

sql(`INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,
    tax_rate,tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
  SELECT p.organization_id,p.branch_id,p.revision+1,p.currency,p.scale,p.rounding,p.tax_rate+0.1,p.tax_mode,
     p.estimate_validity_minutes,p.payment_methods,p.prefix,p.number_width,p.yearly_series,p.terms
  FROM synthetic_billing_policies p JOIN branches b ON b.id=p.branch_id WHERE b.name='Branch A'
  ORDER BY p.revision DESC LIMIT 1`);
const stale=expect(await request(root+'bookings',confirmation),409);
assert.equal(stale.code,'BOOKING_QUOTE_CHANGED');
const fresh=expect(await request(root+'bookings/quote',booking),200);
assert.notEqual(fresh.digest,confirmation.digest);
expect(await request(root+'bookings',{...confirmation,digest:fresh.digest}),201);
const originalInvoice=expect(await request('billing/synthetic/invoices/'+first.invoice),200);
assert.equal(originalInvoice.balance.original,quote.financial.total);
console.log('A changed price policy rejected the stale confirmation and required a fresh explicit quote');

const permission=sql(`SELECT r.organization_id||'|'||r.id||'|'||p.id FROM role_permissions rp
  JOIN roles r ON (r.organization_id,r.id)=(rp.organization_id,rp.role_id)
  JOIN permissions p ON p.id=rp.permission_id
  WHERE r.name='Synthetic finance verifier' AND p.code='invoice.create'`).split('|');
for (const id of permission) assert.match(id,/^[0-9a-f-]{36}$/);
const grant="('"+permission.join("','")+"')";
const beforeDenied=totals();
sql(`DELETE FROM role_permissions WHERE (organization_id,role_id,permission_id)=${grant}`);
try {
  assert([401,403].includes((await request(root+'bookings',confirmation,key))[0]));
  assert.equal(totals(),beforeDenied);
} finally {
  sql(`INSERT INTO role_permissions VALUES ${grant} ON CONFLICT DO NOTHING`);
}
console.log('Revoked invoice authority denied exact booking replay without a financial or specimen posting');
