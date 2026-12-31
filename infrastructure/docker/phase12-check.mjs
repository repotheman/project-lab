import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {sessionFor} from './phase11-fixture.mjs'

assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
const owner=await sessionFor('d7-owner')
const limited=await sessionFor('d7-limited')
const [day]=(await owner('dashboard')).branches
assert.match(day.branchId,/^[a-f0-9-]{36}$/)
assert.match(day.date,/^\d{4}-\d{2}-\d{2}$/)
assert.equal(day.zone,'UTC')
const branch=day.branchId
function sql(query){
  return execFileSync(process.env.PSQL_BIN||'psql',['-XAtq','-h','127.0.0.1','-p','20558','-U','postgres','-d','labbuddy','-c',query],
    {encoding:'utf8',windowsHide:true}).trim()
}
for(const date of [day.date,'2001-01-01',...sql("select distinct business_date from synthetic_financial_documents").split('\n').map(d=>d.trim())]){
  assert.match(date,/^\d{4}-\d{2}-\d{2}$/)
  const [d]=(await owner('dashboard?date='+date+'&branchIds='+branch)).branches
  const scope="branch_id='"+branch+"'"
  assert.equal(d.visits,Number(sql(`select count(*) from synthetic_booked_visits where ${scope} and (created_at at time zone 'UTC')::date='${date}'`)))
  assert.equal(d.releasedReports,Number(sql(`select count(*) from synthetic_reports where ${scope} and (released_at at time zone 'UTC')::date='${date}'`)))
  const money=sql(`with postings as (select currency,kind,business_date,amount from synthetic_financial_documents
    where ${scope} and kind<>'ESTIMATE' and business_date<='${date}')
    select currency,coalesce(sum(amount) filter(where kind in ('INVOICE','ADJUSTMENT','CANCELLATION') and business_date='${date}'),0),
      coalesce(sum(amount) filter(where kind='RECEIPT' and business_date='${date}'),0),
      coalesce(sum(amount) filter(where kind='REFUND' and business_date='${date}'),0),
      sum(amount)-2*coalesce(sum(amount) filter(where kind='RECEIPT'),0)
    from postings group by currency order by currency`)
  assert.equal(d.money.map(m=>[m.currency,m.billed,m.collected,m.refunded,m.outstanding].join('|')).join('\n'),money.replaceAll('\r',''))
}
const foreign=randomUUID()
await assert.rejects(owner('dashboard?branchIds='+foreign),{status:403})
await assert.rejects(owner('dashboard?branchIds='+branch+','+foreign),{status:403})
await assert.rejects(owner('admin/jobs?state=INVALID'),{status:400})
const [partial]=(await limited('dashboard')).branches
assert(!('pendingTests' in partial)&&!('visits' in partial))
assert(partial.money.length&&partial.money.every(m=>'billed' in m&&!('net' in m)&&!('outstanding' in m)&&!('collected' in m)))
const audit='audit-events?from='+day.date+'T00:00:00Z&to='+day.date+'T23:59:59Z'
for(const route of [audit,'admin/jobs','admin/backups'])await assert.rejects(limited(route),{status:403})
const entries=await owner(audit)
assert(entries.length>0&&entries.length<=25)
assert(entries.every(e=>e.branchId===branch&&!('changes' in e)))
const jobs=await owner('admin/jobs?state=FAILED')
assert(jobs.length&&jobs.every(j=>j.state==='FAILED'&&!('snapshot' in j)&&!('actor' in j)))
await assert.rejects(limited('admin/jobs/'+jobs[0].id+'/retry',{reason:'Denied'}),{status:403})
await assert.rejects(owner('admin/jobs/'+jobs[0].id+'/retry',{reason:' '}),{status:422})
assert(!JSON.stringify(await owner('admin/backups')).includes('path'))
console.log('Scoped daily ledger, releases, visits, redaction and independent authorization passed')
