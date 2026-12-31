import {sessionFor} from './phase11-fixture.mjs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const id=process.env.FAILED_REPORT_ID
assert.match(id,/^[a-f0-9-]{36}$/)
const owner=await sessionFor('d7-owner')
const path='admin/jobs/'+id+'/retry'
const reason='Disposable renderer recovered'
const key=randomUUID()
const [first,second]=await Promise.all([owner(path,{reason},key),owner(path,{reason},key)])
assert.equal(first.id,second.id)
await assert.rejects(owner(path,{reason:'Different retry'},key),{status:409})
const jobs=await owner('admin/jobs?state=FAILED')
assert.equal(jobs.find(j=>j.id===id)?.successor,first.id)
assert.equal((await owner('reports/'+first.id+'/generate',{})).state,'RELEASED')
assert.deepEqual(await owner('reports/'+first.id+'/file'),await owner('reports/'+first.id+'/file?print=true'))
assert.equal((await owner(path,{reason},key)).id,first.id)
console.log('Concurrent retry, changed replay denial, immutable linkage and exact release replay passed')
