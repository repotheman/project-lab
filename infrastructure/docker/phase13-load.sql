-- Disposable local clone only. Keep customer and demo environments out of this drill.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'p13load' OR inet_server_port()<>20558 OR inet_server_addr()<>'127.0.0.1'::inet
 THEN RAISE EXCEPTION 'Requires the Phase 13 loopback clone'; END IF;
END $$;
CREATE TEMP TABLE load_scope ON COMMIT DROP AS
 SELECT m.organization_id,m.user_id,b.id branch_id FROM memberships m
 JOIN branches b USING(organization_id) WHERE m.login='d7-owner' AND b.name='Branch A';
INSERT INTO patients(id,organization_id,patient_no,full_name,birth_date,created_by)
 SELECT gen_random_uuid(),organization_id,'P13-'||n,'Synthetic Workload '||n,date '1990-01-01',user_id
 FROM load_scope CROSS JOIN generate_series(1,100000) n;
INSERT INTO roles(organization_id,name,created_by)
 SELECT organization_id,'Synthetic workload',user_id FROM load_scope;
INSERT INTO role_permissions(organization_id,role_id,permission_id)
 SELECT r.organization_id,r.id,p.id FROM roles r CROSS JOIN permissions p
 WHERE r.name='Synthetic workload' AND p.code IN ('workspace.read','patient.read','worklist.read','order.read',
 'sample.read','result.read','estimate.read','estimate.create','order.create','price.read','package.read',
 'catalog.read','invoice.read','invoice.create','discount.read');
COMMIT;
ANALYZE patients;
