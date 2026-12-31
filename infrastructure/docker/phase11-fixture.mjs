import assert from 'node:assert/strict'
import {createHash,createHmac,randomUUID} from 'node:crypto'
export async function sessionFor(login,{proxy=false,quiet=false,loadFixture=false}={}){
  const password=process.env['SYNTHETIC_'+login.replaceAll('-','_').toUpperCase()]
  assert(password,'Missing disposable employee password')
  function expect([actual,result],status) {
    assert.equal(actual,status,result.code);
    return result;
  }
  function otp(step,suffix=':d7owner') {
    const secret=createHash('sha256').update(password+suffix).digest();
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest=createHmac('sha1',secret).update(counter).digest();
    return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
  }
  const cookies=new Map();
  let revision;
  let csrf;
  async function request(path,body,key=randomUUID(),method='POST') {
    const headers=new Headers();
    if (cookies.size) headers.set('Cookie',[...cookies.values()].join('; '));
    if (revision) headers.set('X-Context-Revision',revision);
    if (body) {
      headers.set('Content-Type','application/json');
      headers.set('Idempotency-Key',key);
      headers.set('X-CSRF-TOKEN',csrf);
    }
    const endpoint=loadFixture?'http://127.0.0.1:20563/api/v1/':
      proxy?'http://127.0.0.1:20561/api/v1/':'http://127.0.0.1:20559/api/v1/'
    const response=await fetch(endpoint+path,{headers,redirect:'error',method:body?method:'GET',
      body:body && JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    for (const cookie of response.headers.getSetCookie()) cookies.set(cookie.split('=')[0],cookie.split(';')[0]);
    return [response.status,response.headers.get('content-type')?.includes('application/pdf')
      ? Buffer.from(await response.arrayBuffer()) : await response.json()];
  }
  async function resetCsrf() {
    csrf=expect(await request('auth/csrf'),200).token;
  }
  await resetCsrf(); const step=Math.floor(Date.now()/30000)
  const session=expect(await request('auth/login',{login,password,otp:otp(step)}),200);
  revision=session.contextRevision;
  await resetCsrf();
  const branch=session.scopes.find(scope=>scope.branchName==='Branch A');
  revision=expect(await request('context',{membershipId:branch.membershipId,branchId:branch.branchId}),200).contextRevision;
  await resetCsrf();
  revision=expect(await request('auth/reauth',{password,otp:otp(step+1)}),200).contextRevision
  await resetCsrf()
  return async(...args)=>{
    const [rc,body]=await request(...args)
    if(!quiet) console.log(login,args[0].split('?')[0].split('/').at(-1),args[1]?.action||'',rc,body?.code||'')
    if(rc>=400)throw Object.assign(Error(body.code),{status:rc})
    return body
  }
}
