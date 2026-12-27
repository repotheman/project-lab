import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const database=process.env.RECEPTION_TEST_DATABASE;
if (!/^phase6_final_v\d+$/.test(database ?? '')) throw Error('Use an isolated Phase 6 verification database');
const password=process.env.LAB_TEST_PASSWORD;
if (!password) throw Error('Supply the disposable fixture password');
const base=new URL(process.env.RECEPTION_TEST_API ?? 'http://127.0.0.1:19910/api/v1/');
if (base.hostname!=='127.0.0.1' || base.port==='19861') throw Error('Use the isolated loopback API');

function sql(statement) {
  const result=spawnSync(process.env.RECEPTION_TEST_PSQL ?? 'psql',[
    '-h','127.0.0.1','-p',process.env.RECEPTION_TEST_PGPORT ?? '55482','-U','postgres',
    '-d',database,'-At','-v','ON_ERROR_STOP=1','-c',statement,
  ],{encoding:'utf8'});
  if(result.status!==0) throw Error(result.stderr || 'Native PostgreSQL command failed');
  return result.stdout.trim();
}

async function session(login) {
  const jar=new Map();
  let context;
  let csrf;
  async function send(path,body,key=randomUUID(),revision=context,includeCsrf=true) {
    const headers=new Headers();
    if (revision) headers.set('X-Context-Revision',revision);
    headers.set('Cookie',[...jar].map(([name,value])=>name+'='+value).join('; '));
    if (body) {
      if (includeCsrf) headers.set('X-CSRF-TOKEN',csrf);
      headers.set('Content-Type','application/json');
      headers.set('Idempotency-Key',key);
    }
    const response=await fetch(new URL(path,base),{headers,method:body?'POST':'GET',
      body:body && JSON.stringify(body),signal:AbortSignal.timeout(30_000)});
    for(const cookie of response.headers.getSetCookie()){
      const split=cookie.indexOf('=');
      jar.set(cookie.slice(0,split),cookie.slice(split+1).split(';')[0]);
    }
    return {status:response.status,body:await response.json()};
  }
  csrf=(await send('auth/csrf')).body.token;
  const signedIn=await send('auth/login',{login,password});
  assert.equal(signedIn.status,200,JSON.stringify(signedIn.body));
  context=signedIn.body.contextRevision;
  csrf=(await send('auth/csrf')).body.token;
  if(!signedIn.body.branchId){
    const branch=signedIn.body.scopes.find(scope=>scope.branchName==='Branch A');
    const selected=await send('context',{membershipId:branch.membershipId,branchId:branch.branchId});
    assert.equal(selected.status,200);
    context=selected.body.contextRevision;
    csrf=(await send('auth/csrf')).body.token;
  }
  return send;
}

const snapshot=`SELECT jsonb_build_object(
    'visits',(SELECT count(*) FROM patient_visits),
    'orders',(SELECT count(*) FROM laboratory_orders),
    'items',(SELECT count(*) FROM laboratory_order_items),
    'states',(SELECT count(*) FROM laboratory_order_item_status),
    'patients',(SELECT count(*) FROM patients),
    'estimates',(SELECT count(*) FROM reception_estimates),
    'revisions',(SELECT count(*) FROM reception_estimate_revisions),
    'audit',(SELECT count(*) FROM audit_events),
    'counters',(SELECT jsonb_agg(to_jsonb(c) ORDER BY organization_id,period_key) FROM patient_counters c),
    'sequences',(SELECT jsonb_agg(to_jsonb(s) ORDER BY schemaname,sequencename) FROM pg_sequences s)
)`;

async function stagedRollback(send,selected,patientId) {
  const request={patientId,urgent:true,selections:selected};
  const before=sql(snapshot);
  const success=await send('reception/booking-preview',request);
  assert.equal(success.status,200,JSON.stringify(success.body));
  assert.equal(success.body.items.length,2);
  assert(!JSON.stringify(success.body).includes('amount'));
  assert.equal(sql(snapshot),before);
  const invalid=await send('reception/booking-preview',{...request,patientId:randomUUID()});
  assert.equal(invalid.status,404);
  for (const [table,timing,when] of [
    ['laboratory_orders','BEFORE','true'],
    ['laboratory_order_items','BEFORE','NEW.position=1'],
    ['laboratory_order_items','BEFORE','NEW.position=2'],
    ['laboratory_order_items','AFTER','NEW.position=2'],
    ['laboratory_order_item_status','BEFORE','NEW.revision=1'],
    ['audit_events','BEFORE',"NEW.action='ORDER_PREVIEW_VALIDATED'"],
    ['audit_events','AFTER',"NEW.action='ORDER_PREVIEW_VALIDATED'"],
  ]) {
    sql(`CREATE FUNCTION phase6_fail_stage() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Isolated staged failure'; END $$;
      CREATE TRIGGER phase6_fail_stage ${timing} INSERT ON ${table} FOR EACH ROW
      WHEN (${when}) EXECUTE FUNCTION phase6_fail_stage()`);
    try {
      assert.equal((await send('reception/booking-preview',request)).status,500,`${table} ${when}`);
      assert.equal(sql(snapshot),before,`${table} ${when}`);
    } finally {
      sql(`DROP TRIGGER phase6_fail_stage ON ${table}; DROP FUNCTION phase6_fail_stage()`);
    }
  }
  console.log('PASS staged visit/order/item/initial-status/audit rollback and normal preview, including patient and numbering state');
}

function appendGroup(kind,includeSecond) {
  const flag=includeSecond ? 'true' : 'false';
  sql(`DO $$
  DECLARE original composition_draft_revisions%ROWTYPE; group_revision uuid; fixture reception_fixture_tests%ROWTYPE;
  BEGIN
    SELECT * INTO STRICT fixture FROM reception_fixture_tests WHERE code='FIXTURE_ASSAY';
    SELECT r.* INTO STRICT original FROM composition_draft_revisions r
    WHERE r.organization_id=fixture.organization_id AND r.kind='${kind}'
    ORDER BY r.revision DESC LIMIT 1;
    INSERT INTO composition_draft_revisions(organization_id,group_id,revision,kind,name,reason,created_by)
    VALUES(original.organization_id,original.group_id,original.revision+1,original.kind,original.name,
        'Synthetic composition revision',original.created_by) RETURNING id INTO group_revision;
    INSERT INTO composition_draft_members(organization_id,group_revision,ordinal,definition_revision)
    SELECT f.organization_id,group_revision,CASE f.code WHEN 'FIXTURE_ASSAY' THEN 0 ELSE 1 END,f.configuration_revision
    FROM reception_fixture_tests f WHERE f.organization_id=original.organization_id AND f.branch_id=fixture.branch_id
    AND (f.code='FIXTURE_ASSAY' OR (${flag} AND f.code='FIXTURE_SECOND'));
    INSERT INTO reception_fixture_groups VALUES(original.organization_id,fixture.branch_id,group_revision);
  END $$`);
}

if (process.argv.includes('--permissions')) {
  sql(`DO $$
  DECLARE site branches%ROWTYPE; identity uuid; employee uuid; link uuid; fixture_role uuid;
      scenario text; codes text[];
  BEGIN
    SELECT * INTO STRICT site FROM branches WHERE code='BRA';
    FOREACH scenario IN ARRAY ARRAY['create-only','no-catalog','no-price'] LOOP
      codes:=CASE scenario WHEN 'create-only' THEN ARRAY['catalog.read','estimate.create']
        WHEN 'no-catalog' THEN ARRAY['estimate.read','estimate.create']
        ELSE ARRAY['catalog.read','estimate.read','estimate.create','order.create'] END;
      INSERT INTO users(password_hash)
      SELECT u.password_hash FROM users u JOIN memberships m ON m.user_id=u.id
      WHERE m.organization_id=site.organization_id AND m.login='d7-staff-b' RETURNING id INTO identity;
      INSERT INTO memberships(organization_id,user_id,login,display_name)
      VALUES(site.organization_id,identity,'reception-'||scenario,'Synthetic '||scenario) RETURNING id INTO employee;
      INSERT INTO access_people(organization_id,membership_id,person_id,evidence_ref)
      VALUES(site.organization_id,employee,gen_random_uuid(),gen_random_uuid());
      INSERT INTO branch_memberships(organization_id,branch_id,membership_id)
      VALUES(site.organization_id,site.id,employee) RETURNING id INTO link;
      INSERT INTO roles(organization_id,name) VALUES(site.organization_id,'Synthetic Reception '||scenario)
      RETURNING id INTO fixture_role;
      INSERT INTO role_permissions SELECT site.organization_id,fixture_role,id FROM permissions
      WHERE code='workspace.read' OR code=ANY(codes);
      INSERT INTO role_grants VALUES(site.organization_id,site.id,link,fixture_role);
    END LOOP;
  END $$`);
  const full=await session('d7-staff-b');
  const catalog=(await full('reception/catalog')).body;
  const test=catalog.find(option=>option.code==='FIXTURE_ASSAY').configurationRevision;
  const scope={expectedRevision:0,selections:[test]};
  const created=await full('reception/estimates',scope);
  assert.equal(created.status,201);
  assert(created.body.items[0].price);
  const path='reception/estimates/'+created.body.estimateId;
  const createOnly=await session('reception-create-only');
  assert.equal((await createOnly('reception/estimates',scope,randomUUID(),undefined,false)).status,403);
  assert.equal((await createOnly('reception/estimates',scope)).status,201);
  assert.equal((await createOnly(path+'/revisions')).status,403);
  assert.equal((await createOnly(path+'/revisions',{...scope,expectedRevision:1})).status,403);
  const noCatalog=await session('reception-no-catalog');
  assert.equal((await noCatalog('reception/catalog')).status,403);
  assert.equal((await noCatalog('reception/estimates',scope)).status,403);
  assert.equal((await noCatalog(path+'/changes?expectedRevision=1')).status,403);
  const noPrice=await session('reception-no-price');
  assert((await noPrice('reception/catalog')).body.every(option=>option.price==null && option.kind==='TEST'));
  assert.equal((await noPrice(path+'/revisions')).body[0].items[0].price,null);
  assert.equal((await noPrice(path+'/changes?expectedRevision=1')).body.selections[0].pricing,'RESTRICTED');
  const patient=await full('patients',{fullName:'Synthetic restricted patient '+Date.now(),birthDate:'1990-01-20',contacts:[]});
  assert.equal(patient.status,201);
  assert.equal((await noPrice('reception/booking-preview',{patientId:patient.body.id,selections:[test],urgent:false})).status,403);
  const unknownGroup=catalog.find(option=>option.kind==='PROFILE');
  assert(unknownGroup);
  assert.equal((await noPrice('reception/estimates',{...scope,selections:[unknownGroup.configurationRevision]})).status,422);
  console.log('PASS create without read, missing catalog, patient, package and price permissions, CSRF, and scoped projections');
  process.exit(0);
}

let send=await session('d7-staff-b');
const catalog=(await send('reception/catalog')).body;
const byCode=Object.fromEntries(catalog.map(option=>[option.code,option.configurationRevision]));
const patient=await send('patients',{fullName:'Synthetic V50 Rollback '+Date.now(),birthDate:'1990-01-20',contacts:[]});
assert.equal(patient.status,201,JSON.stringify(patient.body));
await stagedRollback(send,[byCode.FIXTURE_ASSAY,byCode.FIXTURE_SECOND],patient.body.id);

const created=await send('reception/estimates',{expectedRevision:0,selections:[byCode.FIXTURE_PACKAGE],note:'Original package'});
assert.equal(created.status,201,JSON.stringify(created.body));
assert.equal(created.body.items[0].price.amount,'20.2500');
const {estimateId,createdBy}=created.body;
const target='reception/estimates/'+estimateId;
assert.equal((await send('reception/estimates?id='+estimateId+'&mine=true')).body[0].createdBy,createdBy);
assert.equal((await send('reception/estimates?id='+estimateId+'&createdThrough=1900-01-01')).body.length,0);
assert.equal((await send('reception/estimates?createdFrom=2026-12-25&createdThrough=2026-12-24')).status,400);
assert.equal((await send('reception/estimates?employee='+randomUUID())).status,403);
assert.equal((await send('reception/estimates?page=10001')).status,400);
assert.equal((await send('reception/estimates',undefined,randomUUID(),randomUUID())).status,409);
sql(`UPDATE branches SET timezone='Asia/Kolkata' WHERE id=(SELECT branch_id FROM reception_estimates WHERE id='${estimateId}');
     UPDATE reception_estimates SET created_at='2026-12-25T20:30:00Z' WHERE id='${estimateId}'`);
send=await session('d7-staff-b');
const localDay=await send('reception/estimates?id='+estimateId+'&createdFrom=2026-12-26&createdThrough=2026-12-26');
assert.equal(localDay.status,200,JSON.stringify(localDay.body));
assert.equal(localDay.body.length,1);
assert.equal((await send('reception/estimates?id='+estimateId+'&createdFrom=2026-12-25&createdThrough=2026-12-25')).body.length,0);
const profile=await send('reception/estimates',{expectedRevision:0,selections:[byCode.FIXTURE_PROFILE]});
assert.equal(profile.status,201,JSON.stringify(profile.body));
appendGroup('PACKAGE',true);
appendGroup('PROFILE',true);
const comparison=await send(target+'/changes?expectedRevision=1');
assert.equal(comparison.status,200,JSON.stringify(comparison.body));
const change=comparison.body.selections[0];
assert.equal(change.configuration,'CHANGED');
assert.deepEqual(change.components.map(x=>[x.code,x.change]),[['FIXTURE_SECOND','ADDED']]);
assert.equal(change.originalPrice.amount,'20.2500');
const profileChange=(await send('reception/estimates/'+profile.body.estimateId+'/changes?expectedRevision=1')).body.selections[0];
assert.equal(profileChange.configuration,'CHANGED');
assert.equal(profileChange.components[0].change,'ADDED');
const decision={expectedRevision:1,originalSelection:change.original,currentSelection:change.current.configurationRevision,
  proposedPriceRevision:null};
assert.equal((await send(target+'/adopt',{...decision,proposedPriceRevision:randomUUID()})).status,409);
const key=randomUUID();
const adopted=await send(target+'/adopt',decision,key);
assert.equal(adopted.status,201,JSON.stringify(adopted.body));
assert.equal(adopted.body.items.length,2);
assert.equal((await send(target+'/adopt',decision,key)).body.id,adopted.body.id);
assert.equal((await send(target+'/adopt',decision)).status,409);
appendGroup('PACKAGE',false);
const shrunk=(await send(target+'/changes?expectedRevision=2')).body.selections[0];
assert.equal(shrunk.configuration,'CHANGED');
assert.deepEqual(shrunk.components.map(x=>[x.code,x.change]),[['FIXTURE_SECOND','REMOVED']]);
const history=(await send(target+'/revisions')).body;
assert.equal(history[1].items[0].compositionRevision,byCode.FIXTURE_PACKAGE);
assert.equal(history[1].items[0].price.amount,'20.2500');
const reader=await session('d7-staff-nomfa');
const restricted=await reader(target+'/revisions');
assert.equal(restricted.status,200);
assert.equal(restricted.body[1].items[0].price,null);
assert.equal(restricted.body[1].employee,null);
assert.equal((await reader('reception/estimates',{expectedRevision:0,selections:[byCode.FIXTURE_ASSAY]})).status,403);
assert.equal((await reader(target+'/cancel',{expectedRevision:2,reason:'Unauthorized'})).status,403);
assert.equal((await reader(target+'/changes?expectedRevision=2')).body.selections[0].pricing,'RESTRICTED');
const priceDraft=await send('reception/estimates',{expectedRevision:0,selections:[byCode.FIXTURE_ASSAY]});
assert.equal(priceDraft.status,201);
sql(`INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
     SELECT f.organization_id,f.branch_id,f.test_revision,newer.id,2 FROM reception_fixture_prices f
     JOIN price_draft_revisions original ON (original.organization_id,original.id)=(f.organization_id,f.price_revision)
     JOIN price_draft_revisions newer ON (newer.organization_id,newer.list_id)=(original.organization_id,original.list_id)
     WHERE f.test_revision IS NOT NULL AND f.generation=1 AND newer.revision=2`);
const pricePath='reception/estimates/'+priceDraft.body.estimateId;
const priceChange=(await send(pricePath+'/changes?expectedRevision=1')).body.selections[0];
assert.equal(priceChange.configuration,'UNCHANGED');
assert.equal(priceChange.pricing,'CHANGED');
assert.equal(priceChange.originalPrice.amount,'10.2500');
assert.equal(priceChange.current.price.amount,'12.5000');
const priced=await send(pricePath+'/adopt',{expectedRevision:1,originalSelection:priceChange.original,
  currentSelection:priceChange.current.configurationRevision,proposedPriceRevision:priceChange.current.price.revision});
assert.equal(priced.status,201,JSON.stringify(priced.body));
assert.equal(priced.body.items[0].price.amount,'12.5000');
assert.equal((await send(pricePath+'/revisions')).body[1].items[0].price.amount,'10.2500');
sql(`INSERT INTO reception_fixture_withdrawals(organization_id,branch_id,group_revision)
     SELECT organization_id,branch_id,configuration_revision FROM reception_fixture_groups
     WHERE configuration_revision='${shrunk.current.configurationRevision}'::uuid`);
assert.equal((await send(target+'/changes?expectedRevision=2')).body.selections[0].configuration,'UNAVAILABLE');
assert.equal((await send(target+'/revisions')).body[1].items[0].price.amount,'20.2500');
console.log('PASS history filters, stale scope, growth/shrink comparison, profile comparison, exact pins, withdrawal, adoption/replay and denied read/write projections');
