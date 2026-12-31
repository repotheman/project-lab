-- Optional DBA bootstrap on an isolated synthetic database, after V88.
-- Run once per database. Supply the separate worker password via the environment.
\set ON_ERROR_STOP on
\getenv worker_password REPORT_WORKER_PASSWORD
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='lab_render_claim') THEN
   CREATE ROLE lab_render_claim NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
 END IF;
END $$;
SELECT 'CREATE ROLE lab_render_worker LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '
 ||quote_literal(:'worker_password') WHERE NOT EXISTS(SELECT FROM pg_roles WHERE rolname='lab_render_worker') \gexec
GRANT USAGE ON SCHEMA public TO lab_render_worker,lab_render_claim;
GRANT CONNECT ON DATABASE :"DBNAME" TO lab_render_worker;
GRANT SELECT(organization_id,branch_id,report_id,token,next_run),UPDATE(token,next_run)
 ON synthetic_render_schedule TO lab_render_claim;
CREATE POLICY render_lease_owner ON synthetic_render_schedule TO lab_render_claim USING(true);
ALTER FUNCTION claim_synthetic_render() OWNER TO lab_render_claim;
GRANT EXECUTE ON FUNCTION claim_synthetic_render(),
 synthetic_render_step(uuid,uuid,uuid,uuid,text,integer,integer,text,integer),
 synthetic_render_disposition(uuid,uuid,uuid) TO lab_render_worker;
COMMIT;
