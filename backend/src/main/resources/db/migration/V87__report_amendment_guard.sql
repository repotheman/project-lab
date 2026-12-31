-- A corrected clinical revision cannot be issued as a new unrelated original.
CREATE FUNCTION synthetic_report_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE prior jsonb;
BEGIN
 IF NEW.previous IS NULL THEN
   IF EXISTS (
     SELECT FROM public.synthetic_reports r
     CROSS JOIN LATERAL jsonb_array_elements(r.snapshot->'lines') old_line
     CROSS JOIN LATERAL jsonb_array_elements(NEW.snapshot->'lines') new_line
     WHERE (r.organization_id,r.branch_id,r.order_id)=(NEW.organization_id,NEW.branch_id,NEW.order_id)
       AND r.state='RELEASED' AND old_line->>'item'=new_line->>'item'
       AND old_line->>'result' IS DISTINCT FROM new_line->>'result'
       AND NOT EXISTS(SELECT FROM public.synthetic_reports x
          WHERE (x.organization_id,x.branch_id,x.previous)=(r.organization_id,r.branch_id,r.id)
          AND x.state='RELEASED')
   ) THEN RAISE check_violation USING MESSAGE='REPORT_AMENDMENT_REQUIRED'; END IF;
 ELSE
   SELECT snapshot INTO prior FROM public.synthetic_reports
   WHERE (organization_id,branch_id,order_id,id)=(NEW.organization_id,NEW.branch_id,NEW.order_id,NEW.previous)
     AND state='RELEASED';
   IF prior IS NULL OR NOT EXISTS (SELECT FROM public.verify_fresh_totp_scope(
       nullif(current_setting('lab.ticket',true),'')::uuid,
       nullif(current_setting('lab.revision',true),'')::uuid,'report.amend',300,false))
   THEN RAISE insufficient_privilege; END IF;
   IF (SELECT array_agg(v->>'item' ORDER BY v->>'item') FROM jsonb_array_elements(prior->'lines') v)
      IS DISTINCT FROM
      (SELECT array_agg(v->>'item' ORDER BY v->>'item') FROM jsonb_array_elements(NEW.snapshot->'lines') v)
      OR NOT EXISTS(SELECT FROM jsonb_array_elements(prior->'lines') a,
         jsonb_array_elements(NEW.snapshot->'lines') b
         WHERE a->>'item'=b->>'item' AND a->>'result' IS DISTINCT FROM b->>'result')
   THEN RAISE check_violation USING MESSAGE='REPORT_NEW_AUTHORIZATION_REQUIRED'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synthetic_report_lineage() FROM PUBLIC;
CREATE TRIGGER synthetic_report_lineage BEFORE INSERT OR UPDATE OF state ON synthetic_reports
 FOR EACH ROW WHEN (NEW.state IN ('PENDING','RELEASED')) EXECUTE FUNCTION synthetic_report_lineage();
