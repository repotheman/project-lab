import assert from 'node:assert/strict'
import {sessionFor} from './phase11-fixture.mjs'
import {createServer,request} from 'node:http'

assert.equal(process.env.REPORT_TEST_FIXTURE,'phase13-load')
const server=createServer((req,res)=>{
  const upstream=request({hostname:'127.0.0.1',port:20562,path:req.url,headers:req.headers,method:req.method},
    r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)})
  upstream.on('error',()=>{res.writeHead(502);res.end()})
  req.pipe(upstream)
})
await new Promise(resolve=>server.listen(20563,'127.0.0.1',resolve))
const times=new Map()
async function measure(name,fn){
  const start=performance.now()
  const value=await fn()
  if(!times.has(name))times.set(name,[])
  times.get(name).push(Math.round(performance.now()-start))
  return value
}
const invoices=new Set()
const clients=[]
try{
  for(let i=0;i<10;i++)clients.push(await sessionFor('load-'+i,{loadFixture:true,quiet:true}))
  const root='reception/synthetic/'
  const run=async(client,n)=>{
    const search=await measure('patient',()=>client('patients/search',{patientNo:'P13-'+n,page:0,size:15}))
    assert.equal(search.items.length,1)
    const catalog=await measure('catalog',()=>client('reception/catalog'))
    const test=catalog.find(t=>t.code==='FIXTURE_RESULT')
    const booking={patient:search.items[0].id,urgent:false,selection:{selections:[test.configurationRevision]}}
    const quote=await measure('quote',()=>client(root+'bookings/quote',booking))
    const order=await measure('booking',()=>client(root+'bookings',{booking,digest:quote.digest,
      agreement:false,acceptedExpiry:false,acceptedChangedTerms:false}))
    assert(!invoices.has(order.invoice))
    invoices.add(order.invoice)
    await measure('worklist',()=>client('worklist?q='+order.order))
  }
  for(let round=0;round<20;round++){
    const responses=await Promise.allSettled(clients.map((client,i)=>run(client,round*10+i+1)))
    const errors=responses.filter(x=>x.status==='rejected')
    if(errors.length)throw new Error('Round '+round+' failed requests '+errors.length+' first '+errors[0].reason.message)
    console.log('Completed bookings',invoices.size)
  }
  assert.equal(invoices.size,200)
}finally{
  for(const [name,values] of times){
    const warm=values.slice(10).sort((a,b)=>a-b)
    console.log(name,'first ten ms',values.slice(0,10).join(','),'warm count',warm.length,
      'p95 ms',warm[Math.ceil(warm.length*.95)-1])
  }
  server.close()
}
