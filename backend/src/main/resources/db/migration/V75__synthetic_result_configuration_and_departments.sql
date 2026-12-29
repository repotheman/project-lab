CREATE FUNCTION synthetic_worklist_departments() RETURNS TABLE(id uuid,name text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    WITH scope AS MATERIALIZED (
        SELECT active.org,active.branch
        FROM (SELECT nullif(current_setting('lab.org',true),'')::uuid org,
                     nullif(current_setting('lab.branch',true),'')::uuid branch) active
        WHERE public.synthetic_billing_scope(active.org,active.branch)
          AND public.reception_permission('worklist.read') AND public.reception_permission('order.read')
          AND public.reception_permission('sample.read') AND public.reception_permission('patient.read')
          AND EXISTS (SELECT FROM public.synthetic_booking_sites site
                      WHERE (site.organization_id,site.branch_id)=(active.org,active.branch))
    )
    SELECT DISTINCT d.id,d.name
    FROM scope s JOIN public.synthetic_booked_items b ON (b.organization_id,b.branch_id)=(s.org,s.branch)
    JOIN public.clinical_draft_revisions t ON (t.organization_id,t.id)=(s.org,b.test_revision)
    JOIN public.departments d ON (d.organization_id,d.id)=(s.org,t.department_id)
    ORDER BY d.name,d.id
$$;
REVOKE ALL ON FUNCTION synthetic_worklist_departments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_worklist_departments() TO lab_runtime;

-- A revision must contain the actual configuration resolved for its booked item.
CREATE FUNCTION verify_synthetic_result_configuration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE configured jsonb;
BEGIN
    configured:=public.synthetic_result_configuration(NEW.item_id);
    IF configured IS NULL OR NEW.evidence->'configuration' IS DISTINCT FROM configured THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_result_configuration() FROM PUBLIC;
CREATE TRIGGER verify_synthetic_result_configuration BEFORE INSERT ON synthetic_result_revisions
FOR EACH ROW EXECUTE FUNCTION verify_synthetic_result_configuration();
