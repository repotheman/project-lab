-- Evaluate clinical prerequisites without exposing the underlying clinical tables.
CREATE FUNCTION synthetic_report_write_scope(org uuid, site uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.reception_permission('report.read') AND public.reception_permission('report.release')
   AND public.synthetic_clinical_can_read(org,site)
$$;
REVOKE ALL ON FUNCTION synthetic_report_write_scope(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_report_write_scope(uuid,uuid) TO lab_runtime;
ALTER POLICY report_insert ON synthetic_reports WITH CHECK (
 synthetic_report_write_scope(organization_id,branch_id)
 AND (previous IS NULL OR reception_permission('report.amend')) AND state='PENDING' AND attempts=0);
ALTER POLICY report_update ON synthetic_reports USING (
 state='PENDING' AND synthetic_report_write_scope(organization_id,branch_id)
 AND (previous IS NULL OR reception_permission('report.amend')));
