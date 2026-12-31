// Offline only. Compare a fenced source with a separate restored database on the same isolated cluster.
// Use a private operator terminal and the PostgreSQL environment or a protected password file.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream,realpathSync} from 'node:fs'
import {join,relative,isAbsolute} from 'node:path'
import assert from 'node:assert/strict'

const [source,restored,files,org,completed,record]=process.argv.slice(2)
assert([source,restored].every(db=>/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(db))&&source!==restored)
assert(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(org))
assert(process.env.RECOVERY_FIXTURE==='isolated' && (!record||record==='--record'))
const instant=new Date(completed)
assert(Number.isFinite(+instant)&&instant<=new Date())
function sql(db,statement){
  return execFileSync(process.env.PSQL_BIN||'psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-d',db,'-c',statement],
    {windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:64*1024*1024}).trim()
}
const tables=['synthetic_booked_visits','synthetic_booked_orders','synthetic_booked_items','synthetic_specimen_events',
  'synthetic_result_revisions','synthetic_clinical_decisions','synthetic_reports','synthetic_report_retries',
  'synthetic_financial_documents','synthetic_invoice_events','synthetic_financial_counters','audit_events']
function manifest(db){
  const rows=sql(db,`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    SET LOCAL timezone='UTC';
    SELECT count(*) FROM public.organizations WHERE id='${org}';
    ${tables.map(t=>`SELECT count(*),encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex')
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h
        FROM public.${t} t WHERE organization_id='${org}') x;`).join('\n')}
    SELECT branch_id,id,sha256,bytes FROM public.synthetic_reports WHERE organization_id='${org}'
      AND state='RELEASED' ORDER BY branch_id,id; COMMIT;`).split(/\r?\n/)
  assert(rows.shift()==='1'&&rows.length>=tables.length)
  return rows
}
let outcome='FAILED'
try{
  const original=manifest(source),copy=manifest(restored)
  assert(original.length===copy.length&&original.every((row,i)=>row===copy[i]))
  const root=realpathSync(files)
  for(const row of copy.slice(tables.length)){
    const [branch,id,hash,length]=row.split('|')
    const path=realpathSync(join(root,org,branch,id+'.pdf'))
    const rel=relative(root,path)
    assert(!rel.startsWith('..')&&!isAbsolute(rel))
    const digest=createHash('sha256')
    let size=0
    for await(const chunk of createReadStream(path)){digest.update(chunk);size+=chunk.length}
    assert(size===Number(length)&&digest.digest('hex')===hash)
  }
  console.log('Matched tables',tables.length,'and released PDFs',copy.length-tables.length)
  outcome='SUCCESS'
}catch{
  console.error('Recovery check failed. Keep the restored site offline and inspect database and file integrity.')
  process.exitCode=1
}
if(record){
  try{
    sql(source,`INSERT INTO public.backup_status(organization_id,outcome,completed_at)
      VALUES('${org}','${outcome}',${outcome==='SUCCESS'?"'"+instant.toISOString()+"'":"NULL"})`)
  }catch{console.error('Unable to record recovery check.');process.exitCode=1}
}
