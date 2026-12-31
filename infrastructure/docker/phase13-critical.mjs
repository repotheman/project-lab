import {sessionFor} from './phase11-fixture.mjs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const reviewer=await sessionFor('d7-limited',{quiet:true})
const queue=await reviewer('clinical-review/queue?stage=PENDING_VERIFICATION')
let row
for(const candidate of queue.filter(r=>r.testCode==='FIXTURE_RESULT'&&r.critical&&r.samples.length)){
  if((await reviewer('order-items/'+candidate.item+'/clinical-review')).actions.VERIFY===null){
    row=candidate
    break
  }
}
assert(row,'Expected pending synthetic critical result')
const owner=await sessionFor('d7-owner',{quiet:true})
const signer=await sessionFor('d7-staff-a',{quiet:true})
const {effective}=await owner('clinical-review/settings')
const site=(await owner('dashboard')).branches[0].branchId
for(const id of [site,effective.id])assert.match(id,/^[a-f0-9-]{36}$/)
// Follow the Phase 10 synthetic qualification fixture on the disposable database only.
const sql=`INSERT INTO synthetic_clinical_qualifications(organization_id,branch_id,member_id,workflow_id,action,evidence_ref,effective_at,expires_at,status)
 SELECT organization_id,'${site}',id,'${effective.id}','COMMUNICATE',gen_random_uuid(),now()-interval '1 minute',now()+interval '20 minutes','ACTIVE'
 FROM memberships WHERE login='d7-limited' AND NOT EXISTS(SELECT FROM synthetic_clinical_qualifications
 WHERE branch_id='${site}' AND workflow_id='${effective.id}' AND action='COMMUNICATE' AND member_id=memberships.id
 AND status='ACTIVE' AND expires_at>now())`
execFileSync(process.env.PSQL_BIN,['-XAtq','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','20558','-U','postgres','-d','labbuddy'],
 {input:sql,windowsHide:true})
const act=(client,action,extra={})=>client('order-items/'+row.item+'/clinical-decisions',
 {action,resultId:row.result,workflowId:effective.id,...extra})
await assert.rejects(act(reviewer,'ACKNOWLEDGE',{parameterCode:'VALUE'}),/CLINICAL_COMMUNICATION_REQUIRED/)
await act(reviewer,'COMMUNICATE',{parameterCode:'VALUE',reason:'Synthetic communication evidence'})
await act(reviewer,'ACKNOWLEDGE',{parameterCode:'VALUE'})
await act(reviewer,'VERIFY')
await act(signer,'AUTHORIZE')
console.log('Critical communication before acknowledgment and independent authorization passed')
