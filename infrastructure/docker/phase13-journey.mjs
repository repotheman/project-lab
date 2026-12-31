// Isolated Phase 11 pair fixture only. Select a patient registered by the earlier pair run.
import {sessionFor} from './phase11-fixture.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const [owner,reviewer,signer]=await Promise.all(['d7-owner','d7-limited','d7-staff-a']
  .map(login=>sessionFor(login,{proxy:true,quiet:true})))
const search=()=>owner('patients/search',{name:'Synthetic Pair',page:0,size:15})
const catalog=()=>owner('reception/catalog')
const queues=[()=>owner('worklist'),()=>reviewer('reports'),()=>signer('patients/search',{name:'Synthetic Pair',page:0,size:15})]
const measures={}
async function measure(name,run){
  const start=performance.now()
  const result=await run()
  ;(measures[name]??=[]).push(Math.round(performance.now()-start))
  return result
}
for(let i=0;i<10;i++){
  await Promise.all([measure('search',search),measure('catalog',catalog),
    ...queues.map((q,j)=>measure(['worklist','history','signer search'][j],q))])
}
for(const [name,[first,...times]] of Object.entries(measures)){
  console.log(name,'first ms',first,'warm samples',times.length,'p95 ms',times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1])
}
const started=performance.now()
const patients=(await search()).items
assert(patients.length>=2)
const services=(await catalog()).filter(t=>['P11_PAIR','FIXTURE_RESULT'].includes(t.code))
assert.equal(services.length,2)
const root='reception/synthetic/'
async function book(patient){
  const booking={patient:patient.id,urgent:false,selection:{selections:services.map(t=>t.configurationRevision)}}
  const quote=await owner(root+'bookings/quote',booking)
  const input={booking,digest:quote.digest,agreement:false,acceptedExpiry:false,acceptedChangedTerms:false}
  const key=randomUUID()
  const [a,b]=await Promise.all([1,2].map(()=>measure('booking',()=>owner(root+'bookings',input,key))))
  assert.equal(a.invoice,b.invoice)
  assert.equal(a.order,b.order)
  return a
}
const orders=await Promise.all(patients.slice(0,2).map(book))
assert.equal(new Set(orders.map(o=>o.invoice)).size,2)
const invoices=await Promise.all(orders.map(async o=>{
  const path='billing/synthetic/invoices/'+o.invoice
  const invoice=await owner(path)
  const key=randomUUID()
  const payment={expectedVersion:invoice.version,tenders:[{tenderId:randomUUID(),method:'CASH',amount:invoice.balance.due}]}
  const [a,b]=await Promise.all([1,2].map(()=>owner(path+'/payments',payment,key)))
  assert.deepEqual(a,b)
  const paid=await owner(path)
  assert.match(String(paid.balance.due),/^0([.]0+)?$/)
  return paid
}))
assert(invoices[0].document.number&&invoices[0].document.number!==invoices[1].document.number)
console.log('Returning search through two paid bookings ms',Math.round(performance.now()-started),'booking responses ms',measures.booking)
const {order}=orders[0]
for(const specimen of await owner(root+'specimens?order='+order)){
  for(const [index,state] of ['COLLECTED','RECEIVED'].entries()){
    await owner(root+'specimens/'+specimen.id+'/events/'+state,{expectedVersion:specimen.version+index,
      patient:patients[0].id,order,sampleNumber:specimen.sampleNumber})
  }
}
const workflowId=(await owner('clinical-review/settings')).effective.id
const items=[]
const rows=await owner('worklist?q='+order)
assert.equal(rows.length,2)
for(const row of rows){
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
const input={order,items:items.slice(0,1)}
const preview=await owner('reports/preview',input)
const start=performance.now()
const {id}=await owner('reports',{...input,previewDigest:preview.digest})
if(process.argv.includes('--leave-pending')){
  console.log('Pending report committed for restart drill')
}else{
  assert.equal((await owner('reports/'+id+'/generate',{})).state,'RELEASED')
  console.log('Report request through release ms',Math.round(performance.now()-start))
  assert.deepEqual(await owner('reports/'+id+'/file'),await owner('reports/'+id+'/file?print=true'))
}
