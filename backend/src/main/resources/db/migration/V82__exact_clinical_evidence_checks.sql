CREATE FUNCTION verify_synthetic_clinical_result_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE pinned jsonb;
BEGIN
    IF NEW.action NOT IN ('VERIFY','AUTHORIZE') THEN RETURN NEW; END IF;
    PERFORM FROM public.synthetic_booked_items i
    JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(i.organization_id,i.branch_id,i.order_id)
    JOIN public.patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
    WHERE (i.organization_id,i.branch_id,i.id)=(NEW.organization_id,NEW.branch_id,NEW.item_id)
    FOR SHARE OF p;
    SELECT r.evidence->'configuration' INTO pinned FROM public.synthetic_result_revisions r
    WHERE (r.organization_id,r.branch_id,r.item_id,r.id)=(NEW.organization_id,NEW.branch_id,NEW.item_id,NEW.result_id);
    IF pinned IS NULL OR pinned IS DISTINCT FROM public.synthetic_result_configuration(NEW.item_id) THEN
        RAISE check_violation USING MESSAGE='CLINICAL_RESULT_CONFIGURATION_CHANGED';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_clinical_result_evidence() FROM PUBLIC;
CREATE TRIGGER verify_synthetic_clinical_result_evidence BEFORE INSERT ON synthetic_clinical_decisions
    FOR EACH ROW EXECUTE FUNCTION verify_synthetic_clinical_result_evidence();

CREATE FUNCTION synthetic_clinical_replay_allowed(decision uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE employee uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
DECLARE saved public.synthetic_clinical_decisions;
DECLARE qualification_count integer;
BEGIN
    IF NOT coalesce(public.synthetic_clinical_can_read(org,site),false) THEN RETURN false; END IF;
    SELECT * INTO saved FROM public.synthetic_clinical_decisions d
    WHERE (d.organization_id,d.branch_id,d.id,d.actor)=(org,site,decision,employee);
    IF saved.id IS NULL OR saved.workflow_id IS DISTINCT FROM (public.effective_synthetic_clinical_workflow(org,site)).id
        THEN RETURN false; END IF;
    SELECT count(*) INTO qualification_count FROM (
        SELECT q.id FROM public.synthetic_clinical_decisions d
        JOIN public.synthetic_clinical_qualifications q
          ON (q.organization_id,q.branch_id,q.id)=(d.organization_id,d.branch_id,d.qualification_id)
        JOIN public.memberships m ON (m.organization_id,m.id,m.user_id)=(q.organization_id,q.member_id,d.actor)
        JOIN public.users u ON u.id=m.user_id
        JOIN public.access_people p ON (p.organization_id,p.membership_id,p.person_id)=(q.organization_id,q.member_id,d.person_id)
        WHERE (d.organization_id,d.branch_id)=(org,site) AND d.id IN (saved.id,saved.verification_id)
          AND q.status='ACTIVE' AND m.active AND u.active AND p.verified
          AND statement_timestamp()>=q.effective_at AND statement_timestamp()<q.expires_at
        FOR SHARE OF q
    ) current_evidence;
    RETURN qualification_count=CASE WHEN saved.verification_id IS NULL THEN 1 ELSE 2 END;
END $$;
REVOKE ALL ON FUNCTION synthetic_clinical_replay_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_clinical_replay_allowed(uuid) TO lab_runtime;
