// Compare only aggregate counts and digests. Never print business rows or credential material.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase11-disposable')
function compare(db){
  const query=String.raw`
    BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    SET LOCAL TIME ZONE 'UTC';
    SELECT format('SELECT %L,count(*),encode(sha256(convert_to(coalesce(string_agg(h,'''' ORDER BY h),''''),''UTF8'')),''hex'')
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') h FROM public.%I t) sub',
      tablename,tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename
    \gexec
    COMMIT;
  `
  const raw=execFileSync(process.env.PSQL_BIN,['-XAtq','-h','127.0.0.1','-p','20558','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],
    {input:query,encoding:'utf8',windowsHide:true})
  return new Map(raw.trim().split(/\r?\n/).map(row=>{
    const [name,count,hash]=row.split('|')
    assert.match(hash,/^[a-f0-9]{64}$/)
    return [name,count+':'+hash]
  }))
}
const source=compare('labbuddy')
const restored=compare('p13restore')
assert(source.size>=100)
assert.equal(source.size,restored.size)
const mismatches=[...source.keys()].filter(name=>source.get(name)!==restored.get(name))
console.log('Tables checked',source.size,'differences',mismatches)
assert.equal(mismatches.length,0)
