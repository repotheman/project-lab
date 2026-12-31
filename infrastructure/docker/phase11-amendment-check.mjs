import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {sessionFor} from './phase11-fixture.mjs'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const owner=await sessionFor('d7-owner')
const reviewer=await sessionFor('d7-limited')
const signer=await sessionFor('d7-staff-a')
const old=(await owner('reports')).find(e=>!e.superseded&&e.state==='RELEASED')
assert.equal(old.id,process.env.REPORT_TEST_ORIGINAL)
const orderHistory=async()=>{
  const rows=[]
  for(let page=0;;page++){
    const batch=await owner('reports?order='+old.order+'&page='+page)
    rows.push(...batch)
    if(batch.length<25)return rows
  }
}
const before=await orderHistory()
assert.equal(old.items.length,1)
const original=await owner('reports/'+old.id+'/file')
const item=old.items[0].item
const root='order-items/'+item+'/'
const policy=(await owner('clinical-review/settings')).effective
assert.equal(policy.model,'INDEPENDENT')
const workflowId=policy.id
const act=(who,action,resultId,extra={})=>who(root+'clinical-decisions',{action,resultId,workflowId,...extra})
let view=await owner(root+'result-draft')

if(view.task.clinicalState==='AUTHORIZED'&&view.current.id===old.items[0].result){
  await act(signer,'AMEND',view.current.id,{reason:'Synthetic corrected observation'})
  view=await owner(root+'result-draft')
}
const specimens=[...new Set(view.specimens.map(v=>v.specimen))]
if(view.current.id===old.items[0].result){
  view=await owner(root+'result-draft',{expectedRevision:view.current.revision,values:view.current.evidence.manual,observations:'Corrected synthetic observation',specimens},randomUUID(),'PUT')
  view=await owner(root+'submit',{expectedRevision:view.current.revision,specimens})
}
const result=view.current.id
const actions=(await reviewer(root+'clinical-decisions')).filter(d=>d.resultId===result).map(d=>d.action)

if(!actions.includes('VERIFY'))await act(reviewer,'VERIFY',result)
if(!actions.includes('AUTHORIZE'))await act(signer,'AUTHORIZE',result)
const input={order:old.order,items:[{item,result}],previous:old.id,reason:'Synthetic amended observations'}
await assert.rejects(owner('reports/preview',{items:input.items,order:input.order}),/REPORT_AMENDMENT_REQUIRED/)
const preview=await owner('reports/preview',input)
assert(!preview.pdf&&preview.pages.length&&preview.pages.every(page=>page.startsWith('iVBOR')))
const key=randomUUID()
const [a,b]=await Promise.all([1,2].map(()=>owner('reports',{...input,previewDigest:preview.digest},key)))
assert.equal(a.id,b.id)
assert.equal((await owner('reports/'+a.id+'/generate',{})).state,'RELEASED')
assert.deepEqual(await owner('reports/'+old.id+'/file'),original)
assert.notDeepEqual(await owner('reports/'+a.id+'/file'),original)
const history=await orderHistory()
assert.equal(history.length,before.length+1)
assert.equal(history.filter(r=>r.previous===old.id&&r.id===a.id).length,1)
assert(history.some(r=>r.id===old.id&&r.superseded))
console.log('Concurrent amendment retries produced one successor. Historical bytes identical.')

