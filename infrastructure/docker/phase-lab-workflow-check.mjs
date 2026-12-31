import assert from 'node:assert/strict'
import {createHash,createHmac,randomUUID} from 'node:crypto'
assert.equal(process.env.LAB_FIXTURE,'disposable-lab-workflow')
const reviewerPassword=process.env.SYNTHETIC_D7_LIMITED
assert(process.env.SYNTHETIC_D7_OWNER && reviewerPassword)

function expect([actual,result],status) {
  assert.equal(actual,status);
  return result;
}
function otp(password,step,suffix=':d7owner') {
  const secret=createHash('sha256').update(password+suffix).digest();
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest=createHmac('sha1',secret).update(counter).digest();
  return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
const cookies=new Map();
let revision;
let csrf;
async function request(path,body,key=randomUUID()) {
  const headers=new Headers();
  if (cookies.size) headers.set('Cookie',[...cookies.values()].join('; '));
  if (revision) headers.set('X-Context-Revision',revision);
  if (body) {
    headers.set('Content-Type','application/json');
    headers.set('Idempotency-Key',key);
    headers.set('X-CSRF-TOKEN',csrf);
  }
  const endpoint='http://127.0.0.1:22959/api/v1/'
  const response=await fetch(endpoint+path,{headers,method:body?'POST':'GET',
    body:body && JSON.stringify(body),signal:AbortSignal.timeout(45000)});
  for (const cookie of response.headers.getSetCookie()) cookies.set(cookie.split('=')[0],cookie.split(';')[0]);
  return [response.status,response.headers.get('content-type')?.includes('application/pdf')
    ? Buffer.from(await response.arrayBuffer()) : response.status===204?null:await response.json()];
}
async function resetCsrf() {
  csrf=expect(await request('auth/csrf'),200).token;
}
async function signIn(login,password){
cookies.clear()
revision=undefined
await resetCsrf(); const step=Math.floor(Date.now()/30000)
const session=expect(await request('auth/login',{login,password,otp:otp(password,step)}),200);
revision=session.contextRevision;
await resetCsrf();
const branch=session.scopes.find(scope=>scope.branchName==='Branch A');
revision=expect(await request('context',{membershipId:branch.membershipId,branchId:branch.branchId}),200).contextRevision;
await resetCsrf();
return session
}
const session=await signIn('d7-owner',process.env.SYNTHETIC_D7_OWNER)
const root='reception/synthetic/specimens/'
const get=async path=>expect(await request(root+path),200)
const groups=await get('bookings?state=PENDING_COLLECTION')
console.log('groups',groups.length)
const eligible=x=>x.specimens.filter(s=>s.state==='PENDING_COLLECTION'&&s.labelIssued===false)
let g=groups.find(x=>eligible(x).length>=2)
for(let page=1;!g && page<=10;page++){
 const next=await get('bookings?state=PENDING_COLLECTION&page='+page)
 if(!next.length)break
 g=next.find(x=>eligible(x).length>=2)
}
assert(g,'Seed a multi-specimen pending booking with two unissued labels')
assert(g.specimens.every(s=>'container' in s && 'collectedAt' in s))
assert.equal(g.total,g.specimens.length)
assert(g.specimens.every(s=>s.tests.length))
assert.deepEqual((await get('bookings?order='+g.order)).map(x=>x.order),[g.order])
const matches=await get('bookings?q='+encodeURIComponent(g.patientNumber))
assert(matches.length && matches.every(x=>x.patient===g.patient))
const ids=g.specimens.filter(s=>s.state==='PENDING_COLLECTION'&&!s.labelIssued).slice(0,2).map(s=>s.id)
const body={order:g.order,specimens:ids},key=randomUUID()
const post=(input,k)=>request(root+'labels',input,k)
expect(await post({...body,specimens:[ids[0],ids[0]]}),422)
expect(await post({...body,order:randomUUID()}),404)
expect(await post({...body,specimens:[ids[0],randomUUID()]}),404)
const both=await Promise.all([post(body,key),post(body,key)])
for(const r of both)assert.equal(expect(r,200).subarray(0,4).toString(),'%PDF')
expect(await post({...body,specimens:[...ids].reverse()},key),409)
expect(await post(body),409)
for(const id of ids){
 assert.equal((await get(id+'/label-history')).length,1)
 assert.equal((await get('scan?barcode='+id.replaceAll('-','').toUpperCase())).id,id)
}
const other=groups.find(x=>x.order!==g.order&&eligible(x).length)
const spare=eligible(other)[0].id
expect(await post({...body,specimens:[ids[0],spare]}),404)
assert.equal((await get(spare+'/label-history')).length,0)
const partial=groups.find(x=>x.order!==g.order && eligible(x).length>=2)
if(partial){
 const [first,last]=eligible(partial).map(s=>s.id)
 expect(await post({order:partial.order,specimens:[last]}),200)
 expect(await post({order:partial.order,specimens:[first,last]}),409)
 assert.equal((await get(first+'/label-history')).length,0)
 console.log('Late batch failure rolled back earlier issuance')
}else console.log('Skipped rollback probe. Seed another multi-specimen booking.')
console.log('PDF, retries, history, identity and mismatches passed')
const tasks=expect(await request('worklist'),200)
const view=expect(await request('order-items/'+tasks[0].item+'/result-draft'),200)
assert('entryBlocker' in view && 'submissionBlocker' in view)
assert(view.specimens.length && view.specimens.every(s=>'collectedAt' in s && 'receivedAt' in s && 'processedAt' in s))
for(const bucket of ['READY','DRAFTS','SUBMITTED','WAITING']){
 const started=Date.now()
 const rows=expect(await request('worklist?bucket='+bucket),200)
 console.log(bucket,rows.length,Date.now()-started,'ms')
 assert(rows.length)
 for(const row of rows)assert.equal(row.cancelled?'WAITING':row.state==='SUBMITTED'?'SUBMITTED':row.state==='DRAFT'?'DRAFTS':row.entryAllowed?'READY':'WAITING',bucket)
}
expect(await request('worklist?bucket=INVALID'),400)
const sibling=session.scopes.find(scope=>scope.branchName==='Branch B')
assert(sibling)
revision=expect(await request('context',{membershipId:sibling.membershipId,branchId:sibling.branchId}),200).contextRevision
await resetCsrf()
const [status,results]=await request(root+'bookings?order='+g.order)
assert(status===403 || (status===200 && results.length===0))
assert([403,404].includes((await post(body,key))[0]))
console.log('Sibling branch read and replay isolation passed')
await request('auth/logout',{})
await signIn('d7-limited',reviewerPassword)
const [review]=expect(await request('clinical-review/queue'),200)
const detail=expect(await request('order-items/'+review.item+'/clinical-review'),200)
assert.equal(detail.result.task.item,review.item)
assert('submissionBlocker' in detail.result && detail.result.specimens.some(s=>s.collectedAt && s.receivedAt))
console.log('Reviewer detail and specimen timeline passed')
await request('auth/logout',{})
