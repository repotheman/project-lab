import {sessionFor} from './phase11-fixture.mjs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const owner=await sessionFor('d7-owner',{quiet:true})
const site=(await owner('dashboard')).branches[0].branchId
const test=(await owner('reception/catalog')).find(row=>row.code==='P11_PAIR').configurationRevision
for(const id of [site,test])assert.match(id,/^[a-f0-9-]{36}$/)
const sql=statement=>execFileSync(process.env.PSQL_BIN,['-XAtq','-h','127.0.0.1','-p','20558','-U','postgres','-d','labbuddy','-v','ON_ERROR_STOP=1'],
  {input:statement,encoding:'utf8',windowsHide:true}).trim()
const period=minutes=>sql(`INSERT INTO synthetic_billing_policies(organization_id,branch_id,revision,currency,scale,rounding,
 tax_rate,tax_mode,estimate_validity_minutes,payment_methods,prefix,number_width,yearly_series,terms)
 SELECT organization_id,branch_id,revision+1,currency,scale,rounding,tax_rate,tax_mode,${minutes},
 payment_methods,prefix,number_width,yearly_series,terms FROM synthetic_billing_policies
 WHERE branch_id='${site}' ORDER BY revision DESC LIMIT 1`)
const original=Number(sql(`SELECT estimate_validity_minutes FROM synthetic_billing_policies WHERE branch_id='${site}' ORDER BY revision DESC LIMIT 1`))
assert(original>0)
const root='reception/synthetic/bookings'
const customer=(await owner('patients/search',{name:'Synthetic Pair',size:10})).items[0]
async function issue(){
 const draft=await owner('reception/estimates',{selections:[test],expectedRevision:0})
 const path='billing/synthetic/estimates/'+draft.estimateId
 const preview=await owner(path+'/quote',{})
 const issued=await owner(path+'/issue',{expectedRevision:draft.revision,digest:preview.digest})
 const booking={patient:customer.id,urgent:false,selection:{selections:[test]},estimate:{id:draft.estimateId,revision:draft.revision}}
 return {draft,issued,booking}
}
period(1)
try{
 const expired=await issue()
 const initial=await owner(root+'/quote',expired.booking)
 const cancel=await issue()
 await owner('reception/estimates/'+cancel.draft.estimateId+'/cancel',{expectedRevision:cancel.draft.revision,reason:'Synthetic enquiry withdrawn'})
 await assert.rejects(owner(root+'/quote',cancel.booking),{status:409})
 console.log('Cancelled enquiry denied')
 const expires=Date.parse(expired.issued.expiresAt)
 assert(Number.isFinite(expires)&&expires-Date.now()<65000)
 await new Promise(resolve=>setTimeout(resolve,Math.max(0,expires-Date.now()+150)))
 const input={booking:expired.booking,digest:initial.digest,agreement:true,acceptedExpiry:false,acceptedChangedTerms:false}
 await assert.rejects(owner(root,input),{status:409})
 const reviewed=await owner(root+'/quote',expired.booking)
 assert.equal(reviewed.estimate.state,'EXPIRED')
 await assert.rejects(owner(root,{...input,digest:reviewed.digest}),{status:409})
 const accepted={...input,digest:reviewed.digest,acceptedExpiry:true,acceptedChangedTerms:reviewed.estimate.changed}
 const race=await Promise.allSettled([owner(root,accepted),owner(root,accepted)])
 assert.deepEqual(race.map(r=>r.status==='fulfilled'?201:r.reason.status).sort(),[201,409])
 console.log('Expired estimate required confirmation, concurrent conversion produced one booking')
}finally{period(original)}
const repriced=await issue()
const quote=await owner(root+'/quote',repriced.booking)
sql(`DO $$ DECLARE f record; next_price uuid;
BEGIN
 SELECT p.*,g.generation INTO STRICT f FROM reception_fixture_prices g JOIN price_draft_revisions p ON p.id=g.price_revision
 WHERE g.branch_id='${site}' AND g.test_revision='${test}' ORDER BY g.generation DESC LIMIT 1;
 INSERT INTO price_draft_revisions(organization_id,list_id,revision,currency,effective_from,reason,created_by,category_kind,category_id)
 SELECT f.organization_id,f.list_id,max(p.revision)+1,f.currency,f.effective_from,'Phase 13 isolated repricing',
 f.created_by,f.category_kind,f.category_id FROM price_draft_revisions p WHERE p.list_id=f.list_id RETURNING id INTO next_price;
 INSERT INTO price_draft_eligible_branches VALUES(f.organization_id,next_price,'${site}');
 INSERT INTO price_draft_entries(organization_id,revision_id,definition_revision,amount)
 SELECT organization_id,next_price,definition_revision,amount+1 FROM price_draft_entries WHERE revision_id=f.id AND definition_revision='${test}';
 INSERT INTO reception_fixture_prices(organization_id,branch_id,test_revision,price_revision,generation)
 VALUES(f.organization_id,'${site}','${test}',next_price,f.generation+1);
END $$;`)
const changed=await owner(root+'/quote',repriced.booking)
assert(changed.estimate.changed&&changed.digest!==quote.digest)
const input={booking:repriced.booking,digest:changed.digest,agreement:true,acceptedExpiry:false,acceptedChangedTerms:false}
await assert.rejects(owner(root,input),{status:409})
assert((await owner(root,{...input,acceptedChangedTerms:true})).invoice)
console.log('Explicit confirmation required for repriced service')
