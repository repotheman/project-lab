-- Only the original scoped reader sees the recovery reason. Never expose lease tokens or proof.
CREATE FUNCTION synthetic_render_status(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT q.diagnostic FROM public.synthetic_render_schedule q
 JOIN public.synthetic_reports r ON (r.organization_id,r.branch_id,r.id)=(q.organization_id,q.branch_id,q.report_id)
 WHERE r.id=target AND r.actor=nullif(current_setting('lab.actor',true),'')::uuid
   AND r.state<>'RELEASED' AND public.synthetic_billing_scope(r.organization_id,r.branch_id)
   AND public.reception_permission('report.read')
$$;
REVOKE ALL ON FUNCTION synthetic_render_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_render_status(uuid) TO lab_runtime;

-- A paused row is never picked up by the worker until its requester explicitly resumes.
CREATE FUNCTION synthetic_render_diagnostic() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.diagnostic IS DISTINCT FROM OLD.diagnostic AND NEW.diagnostic IN ('ACCESS_REQUIRED','REAUTH_REQUIRED') THEN
   INSERT INTO public.audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id)
   SELECT organization_id,branch_id,actor,'SYNTHETIC_REPORT_WORKER_PAUSE','report',id,gen_random_uuid()
   FROM public.synthetic_reports WHERE (organization_id,branch_id,id)=(NEW.organization_id,NEW.branch_id,NEW.report_id);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synthetic_render_diagnostic() FROM PUBLIC;
CREATE TRIGGER synthetic_render_diagnostic AFTER UPDATE OF diagnostic ON synthetic_render_schedule
 FOR EACH ROW EXECUTE FUNCTION synthetic_render_diagnostic();
