import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
assert.equal(process.env.REPORT_TEST_FIXTURE,'phase13-load')
const repo=readFileSync(new URL('../../backend/src/main/java/com/labbuddy/patient/repository/PatientRepository.java',import.meta.url),'utf8')
const match=repo.split('private static final String MATCH = """')[1].split('"""')[0]
const sql=`
BEGIN;
CREATE TEMP TABLE examples ON COMMIT DROP AS
 SELECT p.id,p.organization_id,p.patient_no FROM patients p WHERE patient_no IN ('P13-1','P13-2','P13-3','P13-4','P13-5','P13-6');
UPDATE patients SET full_name='Synthetic exact match' WHERE id IN (SELECT id FROM examples WHERE patient_no IN ('P13-1','P13-2','P13-3','P13-5','P13-6'));
UPDATE patients SET birth_date=NULL,age_value=7,age_unit='YEARS',observed_on=date '2026-01-01'
 WHERE id IN (SELECT id FROM examples WHERE patient_no IN ('P13-5','P13-6'));
INSERT INTO patient_contacts(id,organization_id,patient_id,kind,value,normalized)
 SELECT gen_random_uuid(),organization_id,id,'MOBILE','synthetic phone','synthetic phone' FROM examples
 WHERE patient_no IN ('P13-1','P13-2','P13-4');
SELECT p.patient_no,string_agg(e.patient_no,',' ORDER BY e.patient_no) FROM patients p
 JOIN examples x ON p.id=x.id CROSS JOIN LATERAL (${match}) m JOIN examples e ON e.id=m.id
 WHERE p.patient_no IN ('P13-1','P13-5') GROUP BY p.patient_no ORDER BY p.patient_no;
ROLLBACK;`
const out=execFileSync(process.env.PSQL_BIN,['-XAtq','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','20558','-U','postgres','-d','p13load'],
 {input:sql,encoding:'utf8',windowsHide:true})
assert.deepEqual(out.trim().split(/\r?\n/),['P13-1|P13-2,P13-3,P13-4','P13-5|P13-6'])
console.log('DOB-only, shared mobile, dual match, observed age and self-exclusion passed')

