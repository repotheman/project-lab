ALTER TABLE synthetic_result_revisions ADD COLUMN correction_decision_id uuid;
ALTER TABLE synthetic_result_revisions ADD CONSTRAINT synthetic_result_correction_link
    FOREIGN KEY (organization_id,branch_id,item_id,correction_decision_id)
    REFERENCES synthetic_clinical_decisions(organization_id,branch_id,item_id,id);

CREATE OR REPLACE FUNCTION verify_synthetic_result_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target_order uuid;
DECLARE previous public.synthetic_result_revisions%ROWTYPE;
DECLARE current_specimens jsonb;
BEGIN
    SELECT b.order_id INTO STRICT target_order FROM public.synthetic_booked_items b
    WHERE (b.organization_id,b.branch_id,b.id,b.test_revision)=
        (NEW.organization_id,NEW.branch_id,NEW.item_id,NEW.test_revision);
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id||'/'||NEW.branch_id||'/'||target_order,660));
    SELECT * INTO previous FROM public.synthetic_result_revisions r
    WHERE (r.organization_id,r.branch_id,r.item_id)=(NEW.organization_id,NEW.branch_id,NEW.item_id)
    ORDER BY revision DESC LIMIT 1;
    IF NEW.revision<>coalesce(previous.revision,0)+1 OR (NEW.state='SUBMITTED' AND previous.id IS NULL)
        THEN RAISE serialization_failure; END IF;
    IF previous.state='SUBMITTED' THEN
        IF NEW.state<>'DRAFT' OR NOT EXISTS (SELECT FROM public.synthetic_clinical_decisions d
            WHERE (d.organization_id,d.branch_id,d.item_id,d.result_id,d.id)=
                (NEW.organization_id,NEW.branch_id,NEW.item_id,previous.id,NEW.correction_decision_id)
            AND d.action IN ('RETURN','AMEND')) THEN RAISE serialization_failure; END IF;
    ELSIF NEW.correction_decision_id IS DISTINCT FROM previous.correction_decision_id THEN
        RAISE check_violation;
    END IF;
    SELECT jsonb_agg(jsonb_build_object('requirement',s.requirement,'specimen',s.specimen,'state',s.state,
        'sampleNumber',s.sample_number,'entryAllowed',s.entry_allowed,'submitAllowed',s.submit_allowed) ORDER BY s.requirement)
    INTO current_specimens
    FROM public.synthetic_result_specimens(target_order,NEW.item_id) s
    HAVING bool_and(s.entry_allowed AND (NEW.state<>'SUBMITTED' OR s.submit_allowed));
    IF current_specimens IS NULL OR current_specimens IS DISTINCT FROM NEW.evidence->'specimens' THEN
        RAISE check_violation;
    END IF;
    IF NEW.state='SUBMITTED' AND (
        (SELECT jsonb_agg(e->'specimen' ORDER BY e->>'requirement') FROM jsonb_array_elements(current_specimens) e)
        IS DISTINCT FROM
        (SELECT jsonb_agg(e->'specimen' ORDER BY e->>'requirement')
         FROM jsonb_array_elements(previous.evidence->'specimens') e)
        OR NEW.evidence->'manual' IS DISTINCT FROM previous.evidence->'manual'
        OR NEW.evidence->'observations' IS DISTINCT FROM previous.evidence->'observations'
    ) THEN RAISE check_violation; END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION synthetic_clinical_eligibility(target uuid, exact_result uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE workflow public.synthetic_clinical_workflows;
DECLARE result public.synthetic_result_revisions;
DECLARE signed public.synthetic_clinical_decisions;
DECLARE verified public.synthetic_clinical_decisions;
DECLARE actual_order uuid;
DECLARE blockers text[]:=ARRAY[]::text[];
BEGIN
    IF NOT coalesce(public.synthetic_clinical_can_read(org,site),false) THEN RETURN NULL; END IF;
    SELECT * INTO result FROM public.synthetic_result_revisions r
        WHERE (r.organization_id,r.branch_id,r.item_id,r.id)=(org,site,target,exact_result);
    IF result.id IS NULL THEN RETURN NULL; END IF;
    SELECT b.order_id INTO actual_order FROM public.synthetic_booked_items b
        WHERE (b.organization_id,b.branch_id,b.id)=(org,site,target);
    SELECT * INTO workflow FROM public.effective_synthetic_clinical_workflow(org,site);
    IF workflow.id IS NULL OR NOT workflow.synthetic_eligibility THEN blockers:=array_append(blockers,'CLINICAL_RELEASE_POLICY_REQUIRED'); END IF;
    SELECT * INTO signed FROM public.synthetic_clinical_decisions d
        WHERE (d.organization_id,d.branch_id,d.item_id,d.result_id)=(org,site,target,exact_result) AND d.action='AUTHORIZE';
    IF signed.id IS NULL THEN blockers:=array_append(blockers,'CLINICAL_AUTHORIZATION_REQUIRED');
    ELSE
        SELECT * INTO verified FROM public.synthetic_clinical_decisions d
            WHERE (d.organization_id,d.branch_id,d.item_id,d.result_id,d.id)=(org,site,target,exact_result,signed.verification_id)
                AND d.action='VERIFY';
        IF verified.id IS NULL THEN blockers:=array_append(blockers,'CLINICAL_VERIFICATION_REQUIRED'); END IF;
        IF workflow.id IS DISTINCT FROM signed.workflow_id OR signed.workflow_id IS DISTINCT FROM verified.workflow_id
            THEN blockers:=array_append(blockers,'CLINICAL_WORKFLOW_CHANGED'); END IF;
        IF (SELECT count(*) FROM public.synthetic_clinical_qualifications q
            JOIN public.memberships m ON (m.organization_id,m.id)=(q.organization_id,q.member_id)
            JOIN public.users u ON u.id=m.user_id
            WHERE (q.organization_id,q.branch_id)=(org,site) AND q.id IN (signed.qualification_id,verified.qualification_id)
                AND q.status='ACTIVE' AND m.active AND u.active AND statement_timestamp()>=q.effective_at
                AND statement_timestamp()<q.expires_at)<>2 THEN blockers:=array_append(blockers,'CLINICAL_QUALIFICATION_REQUIRED'); END IF;
    END IF;
    IF result.state<>'SUBMITTED' OR EXISTS (SELECT FROM public.synthetic_result_revisions r
        WHERE (r.organization_id,r.branch_id,r.item_id)=(org,site,target) AND r.revision>result.revision)
        THEN blockers:=array_append(blockers,'CLINICAL_RESULT_CHANGED'); END IF;
    IF EXISTS (SELECT FROM public.synthetic_clinical_decisions d
        WHERE (d.organization_id,d.branch_id,d.result_id)=(org,site,exact_result) AND d.action IN ('RETURN','AMEND'))
        THEN blockers:=array_append(blockers,'CLINICAL_CORRECTION_OPEN'); END IF;
    IF NOT public.synthetic_clinical_specimens_match(org,site,actual_order,target,result.evidence->'specimens')
        THEN blockers:=array_append(blockers,'CLINICAL_SPECIMEN_CHANGED'); END IF;
    IF workflow.require_acknowledgment AND NOT public.synthetic_clinical_critical_complete(org,site,exact_result,workflow.id,result.evidence->'values')
        THEN blockers:=array_append(blockers,'CLINICAL_CRITICAL_EVIDENCE_REQUIRED'); END IF;
    RETURN jsonb_build_object('synthetic',true,'eligible',cardinality(blockers)=0,'blockers',blockers,'result',exact_result);
END $$;

REVOKE ALL ON FUNCTION synthetic_clinical_eligibility(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_clinical_eligibility(uuid,uuid) TO lab_runtime;
