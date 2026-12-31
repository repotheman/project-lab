import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {sessionFor} from './phase11-fixture.mjs'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const owner=await sessionFor('d7-owner')
const reviewer=await sessionFor('d7-limited')
const signer=await sessionFor('d7-staff-a')
const patient=await owner('patients',{fullName:'Synthetic Pair '+Date.now(),birthDate:'1990-01-01',contacts:[]})
const tests=(await owner('reception/catalog')).filter(t=>['FIXTURE_RESULT','P11_PAIR'].includes(t.code))
assert.equal(tests.length,2)
const root='reception/synthetic/'
const booking={patient:patient.id,urgent:false,selection:{selections:tests.map(t=>t.configurationRevision)}}
const quote=await owner(root+'bookings/quote',booking)
const order=await owner(root+'bookings',{booking,digest:quote.digest,agreement:false,acceptedExpiry:false,acceptedChangedTerms:false})
const invoicePath='billing/synthetic/invoices/'+order.invoice
const invoice=await owner(invoicePath)
await owner(invoicePath+'/payments',{expectedVersion:invoice.version,tenders:[{tenderId:randomUUID(),method:'CASH',amount:invoice.balance.due}]})
for(const specimen of await owner(root+'specimens?order='+order.order)){
 for(const [index,state] of ['COLLECTED','RECEIVED'].entries()){
 await owner(root+'specimens/'+specimen.id+'/events/'+state,{expectedVersion:specimen.version+index,patient:patient.id,order:order.order,sampleNumber:specimen.sampleNumber})
 }
}
const workflowId=(await owner('clinical-review/settings')).effective.id
const items=[]
for(const row of await owner('worklist?q='+order.order)){
 const path='order-items/'+row.item+'/'
 const view=await owner(path+'result-draft')
 const specimens=[...new Set(view.specimens.map(s=>s.specimen))]
 const draft=await owner(path+'result-draft',{expectedRevision:0,specimens,values:{VALUE:'25.00',CHOICE:'A',NOTE:'Synthetic note'}},randomUUID(),'PUT')
 const signed=await owner(path+'submit',{expectedRevision:draft.current.revision,specimens})
 const resultId=signed.current.id
 await reviewer(path+'clinical-decisions',{action:'VERIFY',workflowId,resultId})
 await signer(path+'clinical-decisions',{action:'AUTHORIZE',workflowId,resultId})
 items.push({item:row.item,result:resultId})
}
assert.equal(items.length,2)
const ids=[]
for(const selection of [items.slice(0,1),items]){
 const input={order:order.order,items:selection}
 const preview=await owner('reports/preview',input)
 assert(preview.pages.length&&!preview.pdf)
 const {id}=await owner('reports',{...input,previewDigest:preview.digest})
 ids.push(id)
}

// Do not call generate. Only the worker can advance these two intents in this test.
for (let attempt=0;attempt<60;attempt++){
  const history=await owner('reports?order='+order.order)
  assert.equal(history.length,2)
  assert(!history.some(r=>r.state==='FAILED'))
  if(history.every(r=>r.state==='RELEASED'))break
  await new Promise(resolve=>setTimeout(resolve,1000))
}
const history=await owner('reports?order='+order.order)
const files=[]
for(const [index,id] of ids.entries()){
  const row=history.find(entry=>entry.id===id)
  assert.equal(row.state,'RELEASED')
  assert.equal(row.items.length,index+1)
  const pdf=await owner('reports/'+id+'/file')
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
  assert.deepEqual(await owner('reports/'+id+'/file?print=true'),pdf)
  files.push(pdf)
}
assert.notDeepEqual(files[0],files[1])
console.log('Worker released both authorized selections and preserved private print bytes.')
