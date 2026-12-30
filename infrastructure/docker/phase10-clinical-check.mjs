import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { argon2Sync, createCipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

const { BOOKING_TEST_DB:database, BOOKING_TEST_PSQL:psql, BOOKING_TEST_PGPORT:port, LAB_TEST_PASSWORD:password }=process.env;
if (!['phase10_v79','phase10_final','phase10_v83_final','phase10_delivery'].includes(database)||port!=='55493'||!psql||!password)
  throw Error('Use the disposable Phase 10 fixture');
const apiPort=database==='phase10_v83_final'?19996:19990;
const base=`http://127.0.0.1:${apiPort}/api/v1/`;
function sql(statement) {
  return execFileSync(psql,['-XqAt','-h','127.0.0.1','-p',port,'-U','postgres','-d',database,
    '-v','ON_ERROR_STOP=1','-c',statement],{encoding:'utf8'}).trim();
}
const roles={
  'd7-limited':['result.verify','result.acknowledge'],
  'd7-staff-a':['report.authorize'],
  'd7-staff-b':['result.verify','report.authorize','result.acknowledge'],
  'clinical-alt-owner':['result.verify','report.authorize'],
  'clinical-alt-reviewer':['report.authorize'],
};
const reviewers=Object.keys(roles);
const all=['d7-owner',...reviewers,'d7-staff-nomfa','reception-isolate'];
function seed() {
  const salt=randomBytes(16);
  const hashBytes=argon2Sync('argon2id',{message:password,nonce:salt,memory:19456,passes:2,parallelism:1,tagLength:32});
  const encode=value=>value.toString('base64').replace(/=+$/,'');
  const hash='$argon2id$v=19$m=19456,t=2,p=1$'+encode(salt)+'$'+encode(hashBytes);
  assert.match(process.env.AUTH_KEY??'',/^[a-fA-F0-9]{64}$/);
  for(const [login,source] of [['clinical-alt-owner','d7-owner'],['clinical-alt-reviewer','d7-limited']]) {
    sql(`WITH original AS (
            SELECT m.organization_id,p.person_id FROM memberships m JOIN access_people p ON p.membership_id=m.id
            WHERE m.login='${source}' AND p.verified
         ), account AS (
            INSERT INTO users(password_hash) SELECT '${hash}' FROM original
            WHERE NOT EXISTS (SELECT FROM memberships WHERE login='${login}') RETURNING id
         ), member AS (
            INSERT INTO memberships(organization_id,user_id,login,display_name)
            SELECT original.organization_id,account.id,'${login}','Synthetic alternate account' FROM original,account
            RETURNING organization_id,id
         )
         INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref,verified)
         SELECT member.organization_id,member.id,original.person_id,gen_random_uuid(),true
         FROM member JOIN original USING(organization_id);`);
  }
  for(const login of all) {
    const user=sql(`SELECT user_id FROM memberships WHERE login='${login}'`);
    assert.match(user,/^[a-f0-9-]{36}$/);
    let mfa='NULL';
    if (login==='d7-owner'||reviewers.includes(login)) {
      const iv=randomBytes(12);
      const cipher=createCipheriv('aes-256-gcm',Buffer.from(process.env.AUTH_KEY,'hex'),iv);
      cipher.setAAD(Buffer.from(user));
      const sealed=Buffer.concat([iv,cipher.update(secret(login)),cipher.final(),cipher.getAuthTag()]).toString('hex');
      mfa=`decode('${sealed}','hex')`;
    }
    sql(`UPDATE users SET password_hash='${hash}',mfa_secret=${mfa},last_step=-1 WHERE id='${user}'`);
  }
  for(const [login,codes] of Object.entries(roles)) {
    sql(`INSERT INTO roles(organization_id,name) SELECT organization_id,'Phase 10 ${login}' FROM memberships
            WHERE login='${login}' ON CONFLICT DO NOTHING;
         INSERT INTO role_permissions SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
            WHERE r.name='Phase 10 ${login}' AND p.code IN ('workspace.read','patient.read','order.read','sample.read','result.read',
            ${codes.map(code=>"'"+code+"'").join(',')}) ON CONFLICT DO NOTHING;
         INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
            SELECT m.organization_id,b.id,m.id FROM memberships m JOIN branches b USING (organization_id)
            WHERE m.login='${login}' AND b.name='Branch A' ON CONFLICT DO NOTHING;
         INSERT INTO role_grants SELECT bm.organization_id,bm.branch_id,bm.id,r.id FROM branch_memberships bm
            JOIN memberships m ON m.id=bm.membership_id JOIN branches b ON b.id=bm.branch_id
            JOIN roles r ON r.organization_id=bm.organization_id AND r.name='Phase 10 ${login}'
            WHERE m.login='${login}' AND b.name='Branch A' ON CONFLICT DO NOTHING;`);
  }
}

function secret(login) {
  return createHash('sha256').update(password+':'+login.replace('-','')).digest();
}
async function otp(login) {
  const last=Number(sql(`SELECT u.last_step FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.login='${login}'`));
  while(last>=Math.floor(Date.now()/30_000)+1) await new Promise(resolve=>setTimeout(resolve,400));
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.max(last+1,Math.floor(Date.now()/30_000))));
  const hash=createHmac('sha1',secret(login)).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
}
function expect([status,body],wanted,code) {
  assert.equal(status,wanted,JSON.stringify(body).slice(0,900));
  if(code) assert.equal(body.code,code);
  return body;
}
async function session(login,branchName='Branch A',endpoint=base) {
  let csrf,revision;
  const cookies=new Map();
  async function request(path,body,method=body?'POST':'GET',key=randomUUID()) {
    const started=performance.now();
    const headers={};
    if(cookies.size) headers.Cookie=[...cookies.values()].join('; ');
    if(revision) headers['X-Context-Revision']=revision;
    if(body) Object.assign(headers,{'Content-Type':'application/json','X-CSRF-TOKEN':csrf,'Idempotency-Key':key});
    const response=await fetch(endpoint+path,{headers,method,body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    for(const cookie of response.headers.getSetCookie()) cookies.set(cookie.split('=')[0],cookie.split(';')[0]);
    return [response.status,await response.json(),Math.round(performance.now()-started)];
  }
  const reset=async()=>{csrf=expect(await request('auth/csrf'),200).token;};
  await reset();
  const needsMfa=login==='d7-owner'||reviewers.includes(login);
  const initial=expect(await request('auth/login',{login,password,...(needsMfa?{otp:await otp(login)}:{})}),200);
  revision=initial.contextRevision;
  await reset();
  const branch=initial.scopes.find(scope=>scope.branchName===branchName);
  assert(branch,'Expected accessible test branch '+branchName);
  revision=expect(await request('context',{membershipId:branch.membershipId,branchId:branch.branchId}),200).contextRevision;
  await reset();
  return {request,branch,reauth:async()=>{
    revision=expect(await request('auth/reauth',{password,otp:await otp(login)}),200).contextRevision;
    await reset();
  }};
}
function qualify(branch,workflow,login,action,status='ACTIVE',expired=false) {
  sql(`INSERT INTO synthetic_clinical_qualifications(organization_id,branch_id,member_id,workflow_id,action,
      evidence_ref,effective_at,expires_at,status)
    SELECT organization_id,'${branch}',id,'${workflow}','${action}',gen_random_uuid(),
      now()-interval '2 days',${expired?"now()-interval '1 day'":"now()+interval '30 days'"},'${status}'
    FROM memberships WHERE login='${login}'`);
}

if(process.argv.includes('--seed')) seed();
if(process.argv.includes('--seed-only')) process.exit(0);
if(process.argv.includes('--access-regression')) {
  sql(`INSERT INTO access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,
        operator_ref,evidence_ref,reason)
      SELECT m.organization_id,gen_random_uuid(),m.id,b.id,'result.verify',action,true,gen_random_uuid(),gen_random_uuid(),
        'Disposable clinical restriction acceptance'
      FROM memberships m JOIN branches b USING(organization_id)
      CROSS JOIN (VALUES ('RESTRICT'),('RELAX'),('GRANT')) authority(action)
      WHERE m.login='d7-owner' AND b.name='Branch A';`);
  const operator=await session('d7-owner');
  await operator.reauth();
  const staff=await session('d7-limited');
  const queue=expect(await staff.request('clinical-review/queue?stage=PENDING_VERIFICATION'),200);
  assert(queue.length>0,'Expected a remaining pending synthetic case');
  const record=queue[0];
  const root='order-items/'+record.item+'/';
  const before=expect(await staff.request(root+'clinical-review'),200);
  const employee=staff.branch.membershipId;
  const decision={action:'VERIFY',resultId:record.result,workflowId:before.workflow.id};
  sql(`UPDATE auth_tickets SET totp_verified_at=now()-interval '10 minutes'
    WHERE membership_id='${employee}' AND totp_verified_at IS NOT NULL`);
  expect(await staff.request(root+'clinical-decisions',decision),403,'FRESH_MFA_REQUIRED');
  await staff.reauth();
  const restriction=expect(await operator.request('access/employees/'+employee+'/restrictions',{
    branchId:staff.branch.branchId,code:'result.verify',protectedMode:true,reason:'Synthetic clinical restriction',
  }),201);
  try {
    assert([401,403,409].includes((await staff.request(root+'clinical-decisions',decision))[0]));
    const restricted=await session('d7-limited');
    expect(await restricted.request(root+'clinical-decisions',decision),403);
    assert.equal(expect(await restricted.request(root+'clinical-review'),200).actions.VERIFY,'CLINICAL_PERMISSION_REQUIRED');
  } finally {
    const recovery=await session('d7-owner');
    await recovery.reauth();
    const affected=expect(await recovery.request('access/employees/'+employee+'/effective?branchId='+staff.branch.branchId),200);
    const active=affected.restrictions.find(value=>value.id===restriction.id);
    assert(active);
    expect(await recovery.request('access/restrictions/'+restriction.id+'/remove',{
      expectedVersion:active.version,protectedMode:true,reason:'Restore synthetic clinical restriction',
    }),200);
  }
  const restored=await session('d7-limited');
  assert(restored.branch.permissions.includes('result.verify'));
  console.log('D-7 protected clinical restriction rejected stale and fresh commands and restored only through authorized removal');
  process.exit(0);
}
const owner=await session('d7-owner');
const branch=owner.branch.branchId;
await owner.reauth();
if(process.argv.includes('--restore-browser-restriction')) {
  const pending=sql(`SELECT json_build_object('id',id,'version',version) FROM employee_permission_restrictions
    WHERE code='result.verify' AND reason='Synthetic browser restriction' AND active AND branch_id='${branch}'
    ORDER BY version DESC LIMIT 1`);
  if(pending) {
    const restriction=JSON.parse(pending);
    expect(await owner.request('access/restrictions/'+restriction.id+'/remove',{
      expectedVersion:restriction.version,protectedMode:true,reason:'Restore disposable browser restriction',
    }),200);
    console.log('Restored the disposable browser restriction through D-7');
  }
  process.exit(0);
}
const selectPolicy=async(model,requireAcknowledgment=false)=>{
  const old=expect(await owner.request('clinical-review/settings'),200);
  const version=old.history.find(workflow=>workflow.branch_id===null)?.version??0;
  return expect(await owner.request('clinical-review/settings',{
    organizationDefault:true,expectedVersion:version,model,allowVerifiedReturn:true,syntheticEligibility:true,
    criticalRecipient:'Synthetic recipient Alpha',requireAcknowledgment,reason:'Disposable Phase 10 acceptance',
  },'PUT'),200).effective.id;
};
if(process.argv.includes('--browser-fixtures')) {
  const combined=process.argv.includes('--combined');
  const workflow=await selectPolicy(combined?'COMBINED':'INDEPENDENT');
  qualify(branch,workflow,combined?'d7-staff-b':'d7-limited','VERIFY');
  qualify(branch,workflow,combined?'d7-staff-b':'d7-staff-a','AUTHORIZE');
  console.log((combined?'Combined':'Independent')+' Phase 10 browser workflow configured');
  process.exit(0);
}
if(process.argv.includes('--immutable-regression')) {
  const item=sql(`SELECT d.item_id FROM synthetic_clinical_decisions d WHERE d.action='AUTHORIZE'
    AND NOT EXISTS (SELECT FROM synthetic_clinical_decisions a WHERE a.result_id=d.result_id AND a.action='AMEND')
    ORDER BY d.recorded_at DESC LIMIT 1`);
  assert.match(item,/^[a-f0-9-]{36}$/);
  const path='order-items/'+item+'/result-draft';
  const snapshot=expect(await owner.request(path),200);
  assert.equal(snapshot.task.clinicalState,'AUTHORIZED');
  expect(await owner.request(path,{
    expectedRevision:snapshot.current.revision,values:snapshot.current.evidence.manual,
    observations:'Attempt to overwrite a signed synthetic result',
    specimens:[...new Set(snapshot.specimens.map(value=>value.specimen))],
  },'PUT'),409,'RESULT_REVISION_CHANGED');
  assert.equal(expect(await owner.request(path),200).current.id,snapshot.current.id);
  console.log('Signed revision remained immutable when a technician attempted to save over it.');
  process.exit(0);
}
if(process.argv.includes('--amendment-regression')) {
  const item=sql(`SELECT d.item_id FROM synthetic_clinical_decisions d JOIN synthetic_result_revisions r
    ON (r.organization_id,r.branch_id,r.item_id,r.id)=(d.organization_id,d.branch_id,d.item_id,d.result_id)
    WHERE d.action='AMEND' AND NOT EXISTS (SELECT FROM synthetic_result_revisions successor
      WHERE (successor.organization_id,successor.branch_id,successor.item_id)=(r.organization_id,r.branch_id,r.item_id)
        AND successor.revision>r.revision)
    ORDER BY d.recorded_at DESC LIMIT 1`);
  assert.match(item,/^[a-f0-9-]{36}$/);
  const root='order-items/'+item+'/';
  const initial=expect(await owner.request(root+'result-draft'),200);
  const history=expect(await owner.request(root+'clinical-decisions'),200);
  assert.equal(initial.correction.action,'AMEND');
  const workflow=expect(await owner.request('clinical-review/settings'),200).effective;
  assert.equal(workflow.model,'COMBINED');
  const specimens=[...new Set(initial.specimens.map(value=>value.specimen))];
  const draft=expect(await owner.request(root+'result-draft',{
    expectedRevision:initial.current.revision,values:initial.current.evidence.manual,
    observations:'Synthetic corrective revision after authorization',specimens,
  },'PUT'),200);
  const submission=expect(await owner.request(root+'submit',{expectedRevision:draft.current.revision,specimens}),200);
  const reviewer=await session('d7-staff-b');
  await reviewer.reauth();
  const eligible=result=>reviewer.request(root+'synthetic-report-eligibility?resultId='+result);
  assert.equal(expect(await eligible(submission.current.id),200).eligible,false);
  expect(await reviewer.request(root+'clinical-decisions',{
    action:'COMBINED',resultId:submission.current.id,workflowId:workflow.id,
  }),200);
  assert.equal(expect(await eligible(submission.current.id),200).eligible,true);
  assert(expect(await eligible(initial.current.id),200).blockers.includes('CLINICAL_CORRECTION_OPEN'));
  const decisions=expect(await reviewer.request(root+'clinical-decisions'),200);
  assert.deepEqual(decisions.filter(entry=>history.some(old=>old.id===entry.id)),history);
  console.log('Amendment created a separately authorized exact revision and preserved the original decisions');
  process.exit(0);
}
if(process.argv.includes('--safety-regression')) {
  const workflow=expect(await owner.request('clinical-review/settings'),200).effective;
  assert.equal(workflow.model,'COMBINED');
  const employee='d7-staff-b';
  const reviewer=await session(employee);
  await reviewer.reauth();
  const candidates=expect(await reviewer.request('clinical-review/queue?stage=PENDING_VERIFICATION'),200);
  let custodyCase;
  let qualificationCase;
  for(const row of candidates) {
    const view=expect(await reviewer.request('order-items/'+row.item+'/clinical-review'),200);
    if(view.actions.COMBINED!==null) continue;
    const received=view.result.specimens.find(specimen=>specimen.state==='RECEIVED'&&specimen.submitAllowed);
    if(!custodyCase&&received) custodyCase={row,specimen:received.specimen};
    else if(!qualificationCase) qualificationCase=row;
    if(custodyCase&&qualificationCase) break;
  }
  assert(custodyCase&&qualificationCase,'Expected eligible custody and qualification concurrency fixtures');
  const reviewPath=row=>'order-items/'+row.item+'/';
  const command=row=>reviewer.request(reviewPath(row)+'clinical-decisions',{
    action:'COMBINED',resultId:row.result,workflowId:workflow.id,
  });
  const specimenPath='reception/synthetic/specimens/'+custodyCase.specimen;
  const specimen=expect(await owner.request(specimenPath),200);
  const [rejected,outcome]=await Promise.all([
    owner.request(specimenPath+'/events/REJECTED',{patient:specimen.patient,order:specimen.order,
      expectedVersion:specimen.version,sampleNumber:specimen.sampleNumber,rejectionCode:'SYN_VERIFY',
      reason:'Synthetic custody changed during review'}),
    command(custodyCase.row),
  ]);
  expect(rejected,201);
  if(outcome[0]!==200) expect(outcome,409,'CLINICAL_SPECIMEN_CHANGED');
  const custodyEligibility=expect(await reviewer.request(reviewPath(custodyCase.row)+
    'synthetic-report-eligibility?resultId='+custodyCase.row.result),200);
  assert.equal(custodyEligibility.eligible,false);
  assert(custodyEligibility.blockers.includes('CLINICAL_SPECIMEN_CHANGED'));

  const name='phase10-qualification-'+randomUUID();
  const lock=spawn(psql,['-XqAt','-h','127.0.0.1','-p',port,'-U','postgres','-d',database,
    '-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:name},stdio:['pipe','pipe','inherit']});
  const exited=once(lock,'exit');
  try {
    lock.stdin.write(`BEGIN;
      UPDATE synthetic_clinical_qualifications SET status='REVOKED' WHERE workflow_id='${workflow.id}'
        AND action='AUTHORIZE' AND member_id=(SELECT id FROM memberships WHERE login='${employee}');
      SELECT 'locked';\n`);
    const [signal]=await once(lock.stdout,'data',{signal:AbortSignal.timeout(10000)});
    assert.equal(String(signal).trim(),'locked');
    const attempts=Promise.allSettled([command(qualificationCase)]);
    let blocked=false;
    for(let i=0;i<50&&!blocked;i++) {
      blocked=sql(`SELECT EXISTS(SELECT FROM pg_stat_activity a,pg_stat_activity fixture
        WHERE fixture.application_name='${name}' AND fixture.pid=ANY(pg_blocking_pids(a.pid)))`)==='t';
      if(!blocked) await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert(blocked,'Expected authorization to wait for the qualification update');
    lock.stdin.end('COMMIT;\n');
    assert.equal((await exited)[0],0);
    const [result]=await attempts;
    assert.equal(result.status,'fulfilled');
    expect(result.value,403,'CLINICAL_QUALIFICATION_REQUIRED');
    assert.deepEqual(expect(await reviewer.request(reviewPath(qualificationCase)+'clinical-decisions'),200),[]);
  } finally {
    if(!lock.stdin.destroyed&&!lock.stdin.writableEnded) lock.stdin.end('ROLLBACK;\n');
  }
  qualify(branch,workflow.id,employee,'AUTHORIZE');
  console.log('Specimen change blocked eligibility and a concurrent qualification revocation blocked both combined decisions');
  process.exit(0);
}
const policy=await selectPolicy('STANDARD',true);
for(const [login,action] of [['d7-limited','VERIFY'],['d7-limited','COMMUNICATE'],['d7-staff-a','AUTHORIZE']])
  qualify(branch,policy,login,action);
const reviewer=await session('d7-limited');
const signer=await session('d7-staff-a');
const combined=await session('d7-staff-b');
await reviewer.reauth();await signer.reauth();await combined.reauth();
const queue=await reviewer.request('clinical-review/queue?stage=PENDING_VERIFICATION');
const pending=expect(queue,200);
console.log(`Clinical queue ${queue[2]} ms`);
const samples=pending.filter(row=>row.testCode==='FIXTURE_RESULT'&&row.critical&&row.samples.length);
const usable=[];
for(const row of samples) {
  const opening=await reviewer.request('order-items/'+row.item+'/clinical-review');
  const details=expect(opening,200);
  if(details.actions.VERIFY===null) usable.push(row);
}
assert(usable.length>=2,'Expected submitted synthetic results with eligible specimens');
const [target,correction]=usable;
const path='order-items/'+target.item+'/';
const lookup=await reviewer.request('clinical-review/queue?q='+target.samples[0]);
assert(expect(lookup,200).some(row=>row.item===target.item));
console.log(`Barcode lookup ${lookup[2]} ms`);
const opening=await reviewer.request(path+'clinical-review');
assert.equal(expect(opening,200).result.current.id,target.result);
console.log(`Open exact result ${opening[2]} ms`);
const act=(client,row,action,additional={},key)=>client.request('order-items/'+row.item+'/clinical-decisions',
  {action,resultId:row.result,workflowId:policy,...additional},'POST',key);
expect(await act(signer,target,'VERIFY'),403);
expect(await act(combined,target,'AUTHORIZE'),403,'CLINICAL_QUALIFICATION_REQUIRED');
expect(await act(reviewer,target,'ACKNOWLEDGE',{parameterCode:'VALUE'}),409,'CLINICAL_COMMUNICATION_REQUIRED');
expect(await act(reviewer,target,'COMMUNICATE',{parameterCode:'VALUE',reason:'Synthetic contact attempt'}),200);
expect(await act(reviewer,target,'ACKNOWLEDGE',{parameterCode:'VALUE'}),200);
const key=randomUUID();
const verification=await Promise.all([act(reviewer,target,'VERIFY',{},key),act(reviewer,target,'VERIFY',{},key)]);
assert.equal(expect(verification[0],200).decisionId,expect(verification[1],200).decisionId);
expect(await act(reviewer,target,'VERIFY'),409,'CLINICAL_ALREADY_VERIFIED');
console.log(`Verification ${verification[0][2]} ms with idempotent concurrent request`);
const authorization=await Promise.all([act(signer,target,'AUTHORIZE'),act(signer,target,'AUTHORIZE')]);
assert.deepEqual(authorization.map(entry=>entry[0]).sort(),[200,409]);
console.log(`Authorization ${authorization.find(entry=>entry[0]===200)[2]} ms`);
const eligibility=expect(await signer.request(path+'synthetic-report-eligibility?resultId='+target.result),200);
assert.equal(eligibility.eligible,true,JSON.stringify(eligibility));
expect(await act(reviewer,correction,'RETURN'),422,'CLINICAL_REASON_REQUIRED');
expect(await act(reviewer,correction,'RETURN',{reason:'Synthetic correction required'}),200);
expect(await act(reviewer,correction,'VERIFY'),409,'CLINICAL_CORRECTION_OPEN');
const correctPath='order-items/'+correction.item+'/';
const draft=expect(await owner.request(correctPath+'result-draft'),200);
assert.equal(draft.correction.reason,'Synthetic correction required');
const draftInput={
  expectedRevision:draft.current.revision,values:draft.current.evidence.manual,observations:'Synthetic correction',
  specimens:[...new Set(draft.specimens.map(s=>s.specimen))],
};
const correctionRace=await Promise.all([
  owner.request(correctPath+'result-draft',draftInput,'PUT'),
  owner.request(correctPath+'result-draft',{...draftInput,observations:'Competing synthetic correction'},'PUT'),
]);
assert.deepEqual(correctionRace.map(entry=>entry[0]).sort(),[200,409]);
const newDraft=expect(correctionRace.find(entry=>entry[0]===200),200);
const corrected=expect(await owner.request(correctPath+'submit',{
  expectedRevision:newDraft.current.revision,specimens:[...new Set(draft.specimens.map(s=>s.specimen))],
}),200);
assert.notEqual(corrected.current.id,draft.current.id);
expect(await act(reviewer,correction,'VERIFY'),409,'CLINICAL_RESULT_CHANGED');
expect(await act(reviewer,{...correction,result:corrected.current.id},'VERIFY'),200);
expect(await act(signer,target,'AMEND',{reason:'Synthetic amendment requested'}),200);
assert.equal(expect(await signer.request(path+'synthetic-report-eligibility?resultId='+target.result),200).eligible,false);
assert.deepEqual(expect(await signer.request(path+'clinical-decisions'),200).map(row=>row.action).sort(),
  ['ACKNOWLEDGE','AMEND','AUTHORIZE','COMMUNICATE','VERIFY']);
const history=await signer.request(path+'clinical-decisions');
console.log(`Clinical history ${history[2]} ms`);
const combinedPolicy=await selectPolicy('COMBINED');
qualify(branch,combinedPolicy,'d7-staff-b','VERIFY');
qualify(branch,combinedPolicy,'d7-staff-b','AUTHORIZE');
const combinedRow=usable[2];
assert(combinedRow,'Expected a third submitted result for combined review');
expect(await act(combined,combinedRow,'COMBINED',{workflowId:combinedPolicy}),200);
assert.equal(expect(await combined.request('order-items/'+combinedRow.item+'/clinical-decisions'),200).length,2);

const independentPolicy=await selectPolicy('INDEPENDENT');
const beforeOverride=expect(await owner.request('clinical-review/settings'),200);
const branchVersion=beforeOverride.history.find(workflow=>workflow.branch_id===branch)?.version??0;
const override={organizationDefault:false,expectedVersion:branchVersion,allowVerifiedReturn:true,
  syntheticEligibility:true,criticalRecipient:'Synthetic recipient Alpha',requireAcknowledgment:false,reason:'Scope acceptance'};
expect(await owner.request('clinical-review/settings',{...override,model:'COMBINED'},'PUT'),422);
assert.equal(expect(await owner.request('clinical-review/settings',{...override,model:'INHERIT'},'PUT'),200).effective.id,
  independentPolicy);
qualify(branch,independentPolicy,'d7-limited','VERIFY');
qualify(branch,independentPolicy,'d7-staff-a','AUTHORIZE');
qualify(branch,independentPolicy,'clinical-alt-owner','VERIFY');
qualify(branch,independentPolicy,'clinical-alt-reviewer','AUTHORIZE');
qualify(branch,independentPolicy,'d7-staff-b','VERIFY','ACTIVE',true);
const independent=usable[3];
assert(independent,'Expected a fourth submitted result for independent review');
sql(`INSERT INTO synthetic_clinical_qualifications(organization_id,branch_id,member_id,workflow_id,action,
       test_revision,evidence_ref,effective_at,expires_at,status)
     SELECT m.organization_id,'${branch}',m.id,'${independentPolicy}','VERIFY',scope.id,gen_random_uuid(),
       now()-interval '1 day',now()+interval '30 days','ACTIVE'
     FROM memberships m
     CROSS JOIN LATERAL (SELECT id FROM clinical_draft_revisions d WHERE d.organization_id=m.organization_id
        AND d.id<>(SELECT test_revision FROM synthetic_booked_items WHERE id='${independent.item}') LIMIT 1) scope
     WHERE m.login='d7-staff-b'`);
const alternateOwner=await session('clinical-alt-owner');
await alternateOwner.reauth();
expect(await act(alternateOwner,independent,'VERIFY',{workflowId:independentPolicy}),403,'CLINICAL_INDEPENDENCE_REQUIRED');
expect(await act(combined,independent,'VERIFY',{workflowId:independentPolicy}),403,'CLINICAL_QUALIFICATION_REQUIRED');
const independentKey=randomUUID();
expect(await act(reviewer,independent,'VERIFY',{workflowId:policy}),409,'CLINICAL_WORKFLOW_CHANGED');
expect(await act(reviewer,independent,'VERIFY',{workflowId:independentPolicy},independentKey),200);
const alternateReviewer=await session('clinical-alt-reviewer');
await alternateReviewer.reauth();
expect(await act(alternateReviewer,independent,'AUTHORIZE',{workflowId:independentPolicy}),403,'CLINICAL_INDEPENDENT_SIGNER_REQUIRED');
expect(await act(reviewer,independent,'AUTHORIZE',{workflowId:independentPolicy}),403);
sql(`UPDATE synthetic_clinical_qualifications SET status='REVOKED' WHERE workflow_id='${independentPolicy}'
     AND action='VERIFY' AND member_id=(SELECT id FROM memberships WHERE login='d7-limited')`);
qualify(branch,independentPolicy,'d7-limited','VERIFY');
expect(await act(reviewer,independent,'VERIFY',{workflowId:independentPolicy},independentKey),403,'CLINICAL_QUALIFICATION_REQUIRED');
expect(await act(signer,independent,'AUTHORIZE',{workflowId:independentPolicy}),403,'CLINICAL_VERIFIER_QUALIFICATION_EXPIRED');
const auditRow=usable[4];
assert(auditRow,'Expected fifth result for audit rollback');
const auditKey=randomUUID();
const auditPath='order-items/'+auditRow.item+'/clinical-decisions';
try {
  sql(`CREATE FUNCTION phase10_fixture_abort_audit() RETURNS trigger LANGUAGE plpgsql AS $guard$
        BEGIN
          IF NEW.action='SYNTHETIC_CLINICAL_VERIFY' THEN RAISE EXCEPTION 'isolated audit failure'; END IF;
          RETURN NEW;
        END
      $guard$;
      CREATE TRIGGER phase10_fixture_abort_audit BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION phase10_fixture_abort_audit();`);
  expect(await act(reviewer,auditRow,'VERIFY',{workflowId:independentPolicy},auditKey),500);
  assert.deepEqual(expect(await reviewer.request(auditPath),200),[]);
} finally {
  sql('DROP TRIGGER IF EXISTS phase10_fixture_abort_audit ON audit_events; DROP FUNCTION IF EXISTS phase10_fixture_abort_audit();');
}
expect(await act(reviewer,auditRow,'VERIFY',{workflowId:independentPolicy},auditKey),200);
expect(await act(signer,auditRow,'AUTHORIZE',{workflowId:independentPolicy}),200);
let competing;
const historical=new Set(sql(`SELECT r.id FROM synthetic_result_revisions r WHERE r.state='SUBMITTED'
  AND EXISTS (SELECT FROM jsonb_each(r.evidence->'values') value WHERE NOT value.value?'referenceUnresolved')`).split(/\r?\n/));
const candidates=usable.slice(5).filter(row=>historical.has(row.result));
assert(candidates.length>0,'Expected a preserved pre-V75 submission without the redundant flag');
for(const row of candidates) {
  const attempt=await act(reviewer,row,'VERIFY',{workflowId:independentPolicy});
  if(attempt[0]===409&&attempt[1].code==='CLINICAL_RESULT_EVIDENCE_INVALID') {
    console.log('Historical synthetic result with inconsistent value evidence failed closed');
    continue;
  }
  expect(attempt,200);
  competing=row;
  break;
}
assert(competing,'Expected another valid result for competing review commands');
console.log('Verified a preserved pre-V75 submission without changing its evidence');
const reviewRace=await Promise.all([
  act(reviewer,competing,'RETURN',{workflowId:independentPolicy,reason:'Synthetic competing return'}),
  act(signer,competing,'AUTHORIZE',{workflowId:independentPolicy}),
]);
assert.deepEqual(reviewRace.map(entry=>entry[0]).sort(),[200,409]);
const sibling=await session('d7-owner','Branch B');
assert([403,404].includes((await sibling.request(path+'clinical-review'))[0]));
const outsider=await session('reception-isolate','Reception isolate',`http://localhost:${apiPort}/api/v1/`);
assert([403,404].includes((await outsider.request(path+'clinical-review'))[0]));
const settingRows=sql(`SELECT count(*) FROM synthetic_clinical_decisions d JOIN audit_events a
  ON (a.organization_id,a.branch_id,a.entity_id,a.correlation_id)=(d.organization_id,d.branch_id,d.id,d.correlation)`);
assert.equal(Number(settingRows),Number(sql('SELECT count(*) FROM synthetic_clinical_decisions')));
console.log('Clinical review API, immutable evidence, correction, amendment, critical acknowledgment and concurrent decisions passed');
