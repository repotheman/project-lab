-- Scope configuration reads and require site-wide administration for organization defaults.
CREATE OR REPLACE FUNCTION synthetic_clinical_settings(can_edit boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
BEGIN
    IF NOT coalesce(public.synthetic_billing_scope(org,site),false) OR NOT EXISTS (
        SELECT FROM public.synthetic_booking_sites s WHERE (s.organization_id,s.branch_id)=(org,site)) THEN RETURN NULL; END IF;
    IF NOT can_edit AND NOT coalesce(public.synthetic_clinical_can_read(org,site),false) THEN RETURN NULL; END IF;
    IF can_edit AND NOT (public.reception_permission('organization.manage') OR public.reception_permission('branch.manage'))
        THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('effective',(SELECT to_jsonb(w) FROM public.effective_synthetic_clinical_workflow(org,site) w WHERE w.id IS NOT NULL),
        'history',CASE WHEN can_edit THEN coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.version DESC)
            FROM (SELECT * FROM public.synthetic_clinical_workflows
                WHERE organization_id=org AND (branch_id IS NULL OR branch_id=site)
                ORDER BY version DESC LIMIT 25) w),'[]'::jsonb) ELSE '[]'::jsonb END);
END $$;

CREATE OR REPLACE FUNCTION write_synthetic_clinical_workflow(organization_default boolean, expected bigint,
    selected_model text, verified_return boolean, report_eligibility boolean,
    recipient text, require_ack boolean, rationale text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE employee uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
DECLARE ticket uuid:=nullif(current_setting('lab.ticket',true),'')::uuid;
DECLARE context uuid:=nullif(current_setting('lab.revision',true),'')::uuid;
DECLARE target uuid:=CASE WHEN organization_default THEN NULL ELSE site END;
DECLARE saved uuid;
BEGIN
    IF public.synthetic_clinical_settings(true) IS NULL OR NOT EXISTS (
        SELECT FROM public.verify_fresh_totp_scope(ticket,context,
            CASE WHEN organization_default THEN 'organization.manage' ELSE 'branch.manage' END,300,false))
        THEN RAISE insufficient_privilege; END IF;
    IF organization_default THEN PERFORM public.require_admin('organization.manage',true); END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(org::text,770));
    IF expected<>coalesce((SELECT max(version) FROM public.synthetic_clinical_workflows
        WHERE organization_id=org AND branch_id IS NOT DISTINCT FROM target),0) THEN RETURN NULL; END IF;
    INSERT INTO public.synthetic_clinical_workflows(organization_id,branch_id,model,allow_verified_return,
        synthetic_eligibility,critical_recipient,require_acknowledgment,actor,reason)
    VALUES(org,target,selected_model,verified_return,report_eligibility,recipient,require_ack,employee,rationale)
    RETURNING id INTO saved;
    IF NOT organization_default AND selected_model<>'INHERIT'
        AND (public.effective_synthetic_clinical_workflow(org,site)).id IS DISTINCT FROM saved
        THEN RAISE check_violation USING MESSAGE='CLINICAL_WORKFLOW_WEAKENS_DEFAULT'; END IF;
    RETURN saved;
END $$;


CREATE OR REPLACE FUNCTION synthetic_clinical_specimens_match(org uuid,site uuid,target_order uuid,target_item uuid,recorded jsonb) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT coalesce(bool_and(s.submit_allowed) AND (
        jsonb_agg(jsonb_build_array(s.requirement,s.specimen) ORDER BY s.requirement) IS NOT DISTINCT FROM
        (SELECT jsonb_agg(jsonb_build_array(p->'requirement',p->'specimen') ORDER BY p->>'requirement')
            FROM jsonb_array_elements(recorded) p)),false)
    FROM public.synthetic_result_specimens(target_order,target_item) s
    WHERE public.synthetic_billing_scope(org,site);
$$;

CREATE OR REPLACE FUNCTION synthetic_clinical_can_read(org uuid,site uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT public.synthetic_billing_scope(org,site) AND public.bounded_assignment_active(org)
        AND public.reception_permission('result.read') AND public.reception_permission('patient.read')
        AND public.reception_permission('order.read') AND public.reception_permission('sample.read')
        AND EXISTS (SELECT FROM public.synthetic_booking_sites s WHERE (s.organization_id,s.branch_id)=(org,site));
$$;

CREATE FUNCTION audit_synthetic_clinical_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    INSERT INTO public.audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id)
    VALUES (NEW.organization_id,NEW.branch_id,NEW.actor,'SYNTHETIC_CLINICAL_'||NEW.action,
        'clinical_decision',NEW.id,NEW.correlation);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION audit_synthetic_clinical_decision() FROM PUBLIC;
CREATE TRIGGER audit_synthetic_clinical_decision AFTER INSERT ON synthetic_clinical_decisions
    FOR EACH ROW EXECUTE FUNCTION audit_synthetic_clinical_decision();

CREATE FUNCTION synthetic_clinical_departments() RETURNS TABLE(id uuid,name text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT d.id,d.name FROM public.departments d
    WHERE d.organization_id=nullif(current_setting('lab.org',true),'')::uuid
        AND public.synthetic_clinical_can_read(d.organization_id,nullif(current_setting('lab.branch',true),'')::uuid)
    ORDER BY d.name,d.id;
$$;
REVOKE ALL ON FUNCTION synthetic_clinical_departments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_clinical_departments() TO lab_runtime;


