import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Called only by the disposable V76 runner. Invalid pinned records model legacy
// damage that the approved Masters write path would reject.
export async function verifyMalformedResults({sql,request,expect,bookAndPay,booking,source,patient,root}) {
  const original=JSON.parse(sql(`SELECT definition FROM clinical_draft_revisions WHERE id='${source}'`));
  const emptyReference=randomUUID();
  const referenceRevision=randomUUID();
  sql(`INSERT INTO reference_range_drafts(organization_id,id,code)
    SELECT organization_id,'${emptyReference}','MAL_${emptyReference.slice(0,8).toUpperCase()}'
    FROM clinical_draft_revisions WHERE id='${source}';
    INSERT INTO reference_range_draft_revisions(organization_id,id,reference_id,revision,definition,reason,created_by)
    SELECT organization_id,'${referenceRevision}','${emptyReference}',1,
      '{"parameterKind":"NUMERIC","unit":{"code":"1"},"ranges":[]}',
      'Synthetic pinned reference without required intervals',created_by
    FROM clinical_draft_revisions WHERE id='${source}'`);
  const cases=[
    ['missing reference intervals',p=>{p[0].referenceSourceRevision=referenceRevision;},'VALUE','RESULT_REFERENCE_UNRESOLVED',true],
    ['overlapping applicable references',p=>p[0].ranges.push({...p[0].ranges[0],display:'Second synthetic band'}),'VALUE','RESULT_REFERENCE_UNRESOLVED',true],
    ['invalid bounds',p=>{p[0].ranges[0].lower=11;},'VALUE','RESULT_REFERENCE_UNRESOLVED',true],
    ['invalid inclusion',p=>{p[0].ranges[0].includeLower='true';},'VALUE','RESULT_REFERENCE_UNRESOLVED',true],
    ['invalid applicability',p=>{p[0].ranges[0].applicability={ageUnit:'YEARS',minAge:'invalid'};},'VALUE','RESULT_REFERENCE_UNRESOLVED',true],
    ['incompatible units',p=>{p[3].unit={code:'SYN',label:'Synthetic alternative unit'};},'_calculation','RESULT_CALCULATION_UNIT_MISMATCH',false],
    ['invalid options',p=>{p[1].options=['A','A'];},'CHOICE','RESULT_PARAMETER_CONFIGURATION_INVALID',false],
    ['unknown dependency',p=>{p[3].formula='[MISSING] * 2';},'_calculation','RESULT_CALCULATION_UNKNOWN_PARAMETER',false],
    ['circular dependency',p=>{p[3].formula='[DOUBLE] * 2';},'_calculation','RESULT_CALCULATION_CYCLE',false],
    ['invalid formula',p=>{p[3].formula='[VALUE] + )';},'_calculation','RESULT_CALCULATION_SYNTAX',false],
    ['division by zero',p=>{p[3].formula='[VALUE] / 0';},'_calculation','RESULT_CALCULATION_ZERO_DIVISOR',false],
    ['invalid precision',p=>{p[0].decimalPlaces=25;},'VALUE','RESULT_PARAMETER_CONFIGURATION_INVALID',false],
    ['unsupported type',p=>{p[2].kind='UNSUPPORTED';},'NOTE','RESULT_PARAMETER_CONFIGURATION_INVALID',false],
  ];

  function publish(id,code) {
    sql(`DO $$ DECLARE f record; new_price uuid; BEGIN
      SELECT d.organization_id, ft.branch_id, r.list_id, r.created_by, r.currency,
        r.effective_from,r.category_kind,r.category_id INTO STRICT f
      FROM reception_fixture_tests ft JOIN clinical_draft_revisions d ON d.id=ft.configuration_revision
      JOIN reception_fixture_prices fp ON (fp.organization_id,fp.branch_id,fp.test_revision)=(d.organization_id,ft.branch_id,d.id)
      JOIN price_draft_revisions r ON (r.organization_id,r.id)=(d.organization_id,fp.price_revision)
      WHERE d.id='${source}' ORDER BY fp.generation DESC LIMIT 1;
      INSERT INTO reception_fixture_tests(organization_id,branch_id,configuration_revision,code,name)
      VALUES(f.organization_id,f.branch_id,'${id}','${code}','Synthetic malformed result test');
      INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,
          created_by,category_kind,category_id)
      SELECT f.organization_id,f.list_id,max(p.revision)+1,f.currency,f.effective_from,
        'Synthetic malformed fixture pricing',f.created_by,f.category_kind,f.category_id
      FROM price_draft_revisions p WHERE (p.organization_id,p.list_id)=(f.organization_id,f.list_id)
      RETURNING id INTO new_price;
      INSERT INTO price_draft_eligible_branches VALUES(f.organization_id,new_price,f.branch_id);
      INSERT INTO price_draft_entries VALUES(f.organization_id,new_price,'${id}',11.25);
      INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
      VALUES(f.organization_id,f.branch_id,'${id}',new_price,1);
      INSERT INTO test_draft_specimen_pins
      SELECT organization_id,'${id}',specimen_revision FROM test_draft_specimen_pins WHERE test_revision='${source}'
      ON CONFLICT DO NOTHING;
      INSERT INTO synthetic_booking_requirements(organization_id,branch_id,test_revision,specimen_revision,
          container_revision,quantity,unit,result_processing_required)
      SELECT organization_id,branch_id,'${id}',specimen_revision,container_revision,quantity,unit,false
      FROM synthetic_booking_requirements WHERE test_revision='${source}';
    END $$`);
  }

  function malformedDefinition(transform) {
    const testId=randomUUID();
    const revision=randomUUID();
    const code='MAL_'+testId.slice(0,8).toUpperCase();
    const definition=structuredClone(original);
    transform(definition.parameters);
    const json=JSON.stringify(definition);
    assert(!json.includes('$fixture$'));
    sql(`INSERT INTO tests(id,organization_id,department_id,code,name,created_by)
      SELECT '${testId}', organization_id, department_id, '${code}', 'Synthetic malformed result test', created_by
      FROM clinical_draft_revisions WHERE id='${source}';
      INSERT INTO clinical_draft_revisions(id,organization_id,test_id,revision,department_id,definition,reason,created_by)
      SELECT '${revision}',organization_id,'${testId}',1,department_id,$fixture$${json}$fixture$::jsonb,
        'Isolated invalid configuration fixture',created_by FROM clinical_draft_revisions WHERE id='${source}'`);
    publish(revision,code);
    return {testId,revision};
  }

  async function receive(revision) {
    const order=await bookAndPay({...booking,selection:{selections:[revision]}});
    const [specimen]=expect(await request(root+'specimens?order='+order.order),200);
    for(const [index,state] of ['COLLECTED','RECEIVED'].entries())
      expect(await request(root+'specimens/'+specimen.id+'/events/'+state,{
        expectedVersion:specimen.version+index,patient:patient.id,order:order.order,sampleNumber:specimen.sampleNumber,
      }),201);
    const [row]=expect(await request('worklist?q='+order.order),200);
    assert.equal(row.testRevision,revision);
    expect(await request(`order-items/${row.item}/result-draft`),200);
    return {path:`order-items/${row.item}/`,item:row.item,specimens:[specimen.id]};
  }

  const values={VALUE:'25.00',CHOICE:'A',NOTE:'Synthetic note'};
  let malformed;
  let originalItem;
  for(const [name,transform,field,code,allowsDraft] of cases) {
    malformed=malformedDefinition(transform);
    const item=await receive(malformed.revision);
    originalItem=item;
    const draft={expectedRevision:0,specimens:item.specimens,values};
    const preview=expect(await request(item.path+'result-preview?submission=true',draft),200);
    assert.equal(preview.errors[field],code,name);
    if(allowsDraft) {
      assert.notEqual(preview.values.VALUE.flag,'WITHIN',name);
      if(name!=='missing reference intervals') assert.equal(preview.values.VALUE.flag,'CRITICAL',name);
      expect(await request(item.path+'result-draft',draft,randomUUID(),'PUT'),200);
      expect(await request(item.path+'submit',{expectedRevision:1,specimens:item.specimens}),422);
    } else {
      expect(await request(item.path+'result-draft',draft,randomUUID(),'PUT'),422);
    }
    assert.deepEqual(expect(await request(item.path+'results'),200).map(r=>r.state),allowsDraft?['DRAFT']:[],name);
    console.log(`${name}: ${code}, ${allowsDraft?'draft retained and submission denied':'invalid draft denied without a revision'}`);
  }

  const corrected=expect(await request(`catalog/tests/${malformed.testId}/drafts`,{
    expectedRevision:1,reason:'Correct synthetic parameter type through approved Masters revision',definition:original,
  }),201);
  assert.equal(corrected.revision,2);
  publish(corrected.id,'MAL_'+malformed.testId.slice(0,8).toUpperCase());
  const item=await receive(corrected.id);
  const partial={expectedRevision:0,specimens:item.specimens,values:{}};
  expect(await request(item.path+'result-draft',partial,randomUUID(),'PUT'),200);
  const incomplete=expect(await request(item.path+'result-preview?submission=true',{...partial,expectedRevision:1}),200);
  assert.equal(incomplete.errors.VALUE,'RESULT_VALUE_REQUIRED');
  assert.equal(incomplete.errors._calculation,'RESULT_CALCULATION_MISSING_INPUT');
  const invalid=expect(await request(item.path+'result-preview',{...partial,expectedRevision:1,values:{CHOICE:'invalid'}}),200);
  assert.equal(invalid.errors.CHOICE,'RESULT_INVALID_VALUE');
  expect(await request(item.path+'result-draft',{...partial,expectedRevision:1,values},randomUUID(),'PUT'),200);
  expect(await request(item.path+'submit',{expectedRevision:2,specimens:item.specimens}),200);
  const originalPreview=expect(await request(originalItem.path+'result-preview?submission=true',{
    expectedRevision:0,specimens:originalItem.specimens,values,
  }),200);
  assert.equal(originalPreview.errors.NOTE,'RESULT_PARAMETER_CONFIGURATION_INVALID');
  assert.deepEqual(expect(await request(originalItem.path+'results'),200),[]);
  console.log('Corrected Masters revision booked and submitted after preserving an incomplete draft.');
}
