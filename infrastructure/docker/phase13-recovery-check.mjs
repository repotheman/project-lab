import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {sessionFor} from './phase11-fixture.mjs'

assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const owner=await sessionFor('d7-owner',{proxy:true,quiet:true})
const patient=await owner('patients',{fullName:"Synthetic O'Neil "+Date.now(),birthDate:'1990-01-01',contacts:[]})
const found=await owner('patients/search',{name:patient.fullName,page:0,size:15})
assert(found.items.some(row=>row.id===patient.id))
const root='reception/synthetic/'
const service=(await owner('reception/catalog')).find(t=>t.code==='FIXTURE_RESULT')
const booking={patient:patient.id,urgent:false,selection:{selections:[service.configurationRevision]}}
const quote=await owner(root+'bookings/quote',booking)
const order=await owner(root+'bookings',{booking,digest:quote.digest,agreement:false,acceptedExpiry:false,acceptedChangedTerms:false})
const invoice='billing/synthetic/invoices/'+order.invoice
const pay=(expectedVersion,amount)=>owner(invoice+'/payments',{expectedVersion,tenders:[{tenderId:randomUUID(),method:'CASH',amount}]})
const [first]=await pay(1,'2.00')
const partial=await owner(invoice)
assert.equal(partial.balance.state,'PARTIALLY_PAID')
await pay(partial.version,partial.balance.due)
const paid=await owner(invoice)
assert.equal(paid.balance.state,'PAID')
console.log('Literal surname lookup and partial settlement passed')
const [original]=await owner(root+'specimens?order='+order.order)
const path=root+'specimens/'+original.id
const identity={patient:patient.id,order:order.order,sampleNumber:original.sampleNumber}
for(const [n,event] of ['COLLECTED','RECEIVED'].entries()){
  await owner(path+'/events/'+event,{...identity,expectedVersion:original.version+n})
}
const [reason]=await owner(root+'specimens/rejection-reasons')
const rejected=await owner(path+'/events/REJECTED',{...identity,expectedVersion:original.version+2,
  rejectionCode:reason.code,reason:'Synthetic rejected specimen'})
const recollect=()=>owner(path+'/recollect',{...identity,expectedVersion:rejected.version,reason:'Synthetic replacement'})
const race=await Promise.allSettled([recollect(),recollect()])
assert.deepEqual(race.map(r=>r.status==='fulfilled'?201:r.reason.status).sort(),[201,409])
const replacement=race.find(r=>r.status==='fulfilled').value
assert.equal(replacement.replaces,original.id)
assert.notEqual(replacement.sampleNumber,original.sampleNumber)
for(const [n,event] of ['COLLECTED','RECEIVED','PROCESSING','PROCESSED'].entries()){
  await owner(root+'specimens/'+replacement.id+'/events/'+event,
    {...identity,sampleNumber:replacement.sampleNumber,expectedVersion:replacement.version+n})
}
console.log('Rejection, concurrent recollection and processing passed')
// Same disposable evidence fixture as Phase 7. No operational approval is issued by this test.
for(const id of [order.invoice,first.id])assert.match(id,/^[a-f0-9-]{36}$/)
assert.equal(paid.version,3)
const approval=randomUUID()
const sql=`INSERT INTO synthetic_financial_approvals(organization_id,branch_id,id,invoice_id,kind,invoice_version,
 amount,expires_at,payment_id) SELECT organization_id,branch_id,'${approval}',id,'REFUND',3,1.00,
 clock_timestamp()+interval '15 minutes','${first.id}' FROM synthetic_invoices WHERE id='${order.invoice}'`
execFileSync(process.env.PSQL_BIN,['-X','-h','127.0.0.1','-p','20558','-U','postgres','-d','labbuddy','-v','ON_ERROR_STOP=1','-c',sql],{windowsHide:true})
const key=randomUUID()
const refund=()=>owner(invoice+'/payments/'+first.id+'/refunds',
  {expectedVersion:3,amount:'1.00',reason:'Synthetic eligible refund',approval},key)
const [a,b]=await Promise.all([refund(),refund()])
assert.deepEqual(a,b)
assert.equal((await owner(invoice)).balance.refunded,'1.00')
console.log('Concurrent refund posted once')

