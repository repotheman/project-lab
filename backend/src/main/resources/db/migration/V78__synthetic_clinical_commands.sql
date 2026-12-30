CREATE FUNCTION synthetic_clinical_permission(command text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
    SELECT CASE command WHEN 'AUTHORIZE' THEN 'report.authorize' WHEN 'AMEND' THEN 'report.authorize'
        WHEN 'COMMUNICATE' THEN 'result.acknowledge' WHEN 'ACKNOWLEDGE' THEN 'result.acknowledge'
        WHEN 'VERIFY' THEN 'result.verify' WHEN 'RETURN' THEN 'result.verify' WHEN 'COMBINED' THEN 'result.verify' END;
$$;

CREATE FUNCTION synthetic_clinical_qualification(org uuid,site uuid,member uuid,workflow uuid,
    department uuid,definition uuid,command text) RETURNS public.synthetic_clinical_qualifications
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT q.* FROM public.synthetic_clinical_qualifications q
    JOIN public.memberships m ON (m.organization_id,m.id)=(q.organization_id,q.member_id)
    JOIN public.users u ON u.id=m.user_id
    WHERE (q.organization_id,q.branch_id,q.member_id,q.workflow_id,q.action)=(org,site,member,workflow,command)
        AND q.status='ACTIVE' AND m.active AND u.active
        AND statement_timestamp()>=q.effective_at AND statement_timestamp()<q.expires_at
        AND (q.department_id IS NULL OR q.department_id=department)
        AND (q.test_revision IS NULL OR q.test_revision=definition)
    ORDER BY q.effective_at DESC,q.id LIMIT 1 FOR SHARE OF q;
$$;

CREATE FUNCTION synthetic_clinical_specimens_match(org uuid,site uuid,target_order uuid,target_item uuid,recorded jsonb) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT coalesce(bool_and(s.submit_allowed) AND
        jsonb_agg(jsonb_build_array(s.requirement,s.specimen) ORDER BY s.requirement) IS NOT DISTINCT FROM
        (SELECT jsonb_agg(jsonb_build_array(p->'requirement',p->'specimen') ORDER BY p->>'requirement')
            FROM jsonb_array_elements(recorded) p),false)
    FROM public.synthetic_result_specimens(target_order,target_item) s
    WHERE public.synthetic_billing_scope(org,site);
$$;

CREATE FUNCTION synthetic_clinical_critical_complete(org uuid,site uuid,result uuid,workflow uuid,vals jsonb) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT NOT EXISTS (SELECT FROM jsonb_each(vals) v WHERE v.value->>'flag'='CRITICAL'
        AND NOT EXISTS (SELECT FROM public.synthetic_clinical_decisions d
            WHERE (d.organization_id,d.branch_id,d.result_id,d.workflow_id)=(org,site,result,workflow)
            AND d.parameter_code=v.key AND d.action='ACKNOWLEDGE'));
$$;

-- A single gate used by the command, replay authorization and the review workspace.
CREATE FUNCTION synthetic_clinical_preflight(target uuid, exact_result uuid, expected_workflow uuid,
    command text, code text, assurance boolean, check_transition boolean) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE actor uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
DECLARE ticket uuid:=nullif(current_setting('lab.ticket',true),'')::uuid;
DECLARE rev uuid:=nullif(current_setting('lab.revision',true),'')::uuid;
DECLARE worker uuid;
DECLARE person uuid;
DECLARE item record;
DECLARE result public.synthetic_result_revisions;
DECLARE workflow public.synthetic_clinical_workflows;
DECLARE evidence public.synthetic_clinical_qualifications;
DECLARE signer_evidence public.synthetic_clinical_qualifications;
DECLARE verification public.synthetic_clinical_decisions;
DECLARE permission text:=public.synthetic_clinical_permission(command);
BEGIN
    IF NOT coalesce(public.synthetic_clinical_can_read(org,site),false) OR permission IS NULL
        OR NOT coalesce(public.reception_permission(permission),false)
        OR (command='COMBINED' AND NOT coalesce(public.reception_permission('report.authorize'),false))
        THEN RETURN jsonb_build_object('blocked','CLINICAL_PERMISSION_REQUIRED'); END IF;
    IF assurance AND (NOT EXISTS (SELECT FROM public.verify_fresh_totp_scope(ticket,rev,permission,300,false))
        OR (command='COMBINED' AND NOT EXISTS (SELECT FROM public.verify_fresh_totp_scope(ticket,rev,'report.authorize',300,false))))
        THEN RETURN jsonb_build_object('blocked','FRESH_MFA_REQUIRED'); END IF;
    SELECT m.id,p.person_id INTO worker,person FROM public.memberships m
        JOIN public.access_people p ON (p.organization_id,p.membership_id)=(m.organization_id,m.id) AND p.verified
        WHERE (m.organization_id,m.user_id)=(org,actor) AND m.active;
    IF person IS NULL THEN RETURN jsonb_build_object('blocked','CLINICAL_VERIFIED_PERSON_REQUIRED'); END IF;
    SELECT b.order_id,b.test_revision,d.department_id INTO item
        FROM public.synthetic_booked_items b JOIN public.clinical_draft_revisions d
        ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
        WHERE (b.organization_id,b.branch_id,b.id)=(org,site,target);
    SELECT * INTO result FROM public.synthetic_result_revisions r
        WHERE (r.organization_id,r.branch_id,r.item_id,r.id)=(org,site,target,exact_result);
    IF item.order_id IS NULL OR result.id IS NULL THEN RETURN jsonb_build_object('blocked','CLINICAL_RESULT_NOT_FOUND'); END IF;
    IF assurance THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended(org::text,770)); END IF;
    SELECT * INTO workflow FROM public.effective_synthetic_clinical_workflow(org,site);
    IF workflow.id IS NULL THEN RETURN jsonb_build_object('blocked','CLINICAL_WORKFLOW_REQUIRED'); END IF;
    IF check_transition AND expected_workflow IS DISTINCT FROM workflow.id
        THEN RETURN jsonb_build_object('blocked','CLINICAL_WORKFLOW_CHANGED'); END IF;
    SELECT * INTO evidence FROM public.synthetic_clinical_qualification(org,site,worker,workflow.id,item.department_id,item.test_revision,
        CASE WHEN command IN ('AUTHORIZE','AMEND') THEN 'AUTHORIZE' WHEN command IN ('COMMUNICATE','ACKNOWLEDGE') THEN 'COMMUNICATE' ELSE 'VERIFY' END);
    IF command='COMBINED' THEN
        SELECT * INTO signer_evidence FROM public.synthetic_clinical_qualification(org,site,worker,workflow.id,
            item.department_id,item.test_revision,'AUTHORIZE');
    END IF;
    IF evidence.id IS NULL OR (command='COMBINED' AND signer_evidence.id IS NULL)
        THEN RETURN jsonb_build_object('blocked','CLINICAL_QUALIFICATION_REQUIRED'); END IF;
    IF NOT check_transition THEN RETURN '{}'::jsonb; END IF;
    IF result.state<>'SUBMITTED' OR EXISTS (SELECT FROM public.synthetic_result_revisions r
        WHERE (r.organization_id,r.branch_id,r.item_id)=(org,site,target) AND r.revision>result.revision)
        THEN RETURN jsonb_build_object('blocked','CLINICAL_RESULT_CHANGED'); END IF;
    IF EXISTS (SELECT FROM public.synthetic_clinical_decisions d WHERE (d.organization_id,d.branch_id,d.result_id)=(org,site,result.id)
        AND d.action IN ('RETURN','AMEND')) THEN RETURN jsonb_build_object('blocked','CLINICAL_CORRECTION_OPEN'); END IF;
    IF command IN ('VERIFY','AUTHORIZE','COMBINED','RETURN','AMEND') AND EXISTS (
        SELECT FROM public.synthetic_result_revisions r
        LEFT JOIN public.memberships m ON (m.organization_id,m.user_id)=(r.organization_id,r.actor)
        LEFT JOIN public.access_people p ON (p.organization_id,p.membership_id)=(m.organization_id,m.id) AND p.verified
        WHERE (r.organization_id,r.branch_id,r.item_id)=(org,site,target) AND r.revision<=result.revision
            AND (p.person_id IS NULL OR p.person_id=person))
        THEN RETURN jsonb_build_object('blocked','CLINICAL_INDEPENDENCE_REQUIRED'); END IF;
    IF command IN ('VERIFY','AUTHORIZE','COMBINED') AND NOT public.synthetic_clinical_specimens_match(org,site,
        item.order_id,target,result.evidence->'specimens') THEN RETURN jsonb_build_object('blocked','CLINICAL_SPECIMEN_CHANGED'); END IF;
    IF (command='COMBINED' AND workflow.model<>'COMBINED') OR (command IN ('VERIFY','AUTHORIZE') AND workflow.model='COMBINED')
        THEN RETURN jsonb_build_object('blocked','CLINICAL_ACTION_UNAVAILABLE'); END IF;
    IF EXISTS (SELECT FROM public.synthetic_clinical_decisions d WHERE (d.organization_id,d.branch_id,d.result_id)=(org,site,result.id)
        AND d.action='AUTHORIZE') THEN
        IF command NOT IN ('AMEND','COMMUNICATE','ACKNOWLEDGE') THEN RETURN jsonb_build_object('blocked','CLINICAL_ALREADY_AUTHORIZED'); END IF;
    ELSIF command='AMEND' THEN RETURN jsonb_build_object('blocked','CLINICAL_AUTHORIZATION_REQUIRED'); END IF;
    SELECT * INTO verification FROM public.synthetic_clinical_decisions d
        WHERE (d.organization_id,d.branch_id,d.result_id)=(org,site,exact_result) AND d.action='VERIFY';
    IF command IN ('VERIFY','COMBINED') AND verification.id IS NOT NULL
        THEN RETURN jsonb_build_object('blocked','CLINICAL_ALREADY_VERIFIED'); END IF;
    IF command='RETURN' AND verification.id IS NOT NULL AND NOT workflow.allow_verified_return
        THEN RETURN jsonb_build_object('blocked','CLINICAL_VERIFIED_RETURN_DISABLED'); END IF;
    IF command='AUTHORIZE' THEN
        IF verification.id IS NULL OR verification.workflow_id<>workflow.id
            THEN RETURN jsonb_build_object('blocked','CLINICAL_VERIFICATION_REQUIRED'); END IF;
        IF workflow.model='INDEPENDENT' AND verification.person_id=person
            THEN RETURN jsonb_build_object('blocked','CLINICAL_INDEPENDENT_SIGNER_REQUIRED'); END IF;
        IF NOT EXISTS (SELECT FROM public.synthetic_clinical_qualifications q
            JOIN public.memberships m ON (m.organization_id,m.id)=(q.organization_id,q.member_id)
            JOIN public.users u ON u.id=m.user_id
            WHERE (q.organization_id,q.branch_id,q.id)=(org,site,verification.qualification_id)
                AND q.status='ACTIVE' AND m.active AND u.active
                AND statement_timestamp()>=q.effective_at AND statement_timestamp()<q.expires_at FOR SHARE OF q)
            THEN RETURN jsonb_build_object('blocked','CLINICAL_VERIFIER_QUALIFICATION_EXPIRED'); END IF;
    END IF;
    IF command IN ('AUTHORIZE','COMBINED') AND workflow.require_acknowledgment
        AND NOT public.synthetic_clinical_critical_complete(org,site,result.id,workflow.id,result.evidence->'values')
        THEN RETURN jsonb_build_object('blocked','CLINICAL_CRITICAL_EVIDENCE_REQUIRED'); END IF;
    IF command IN ('COMMUNICATE','ACKNOWLEDGE') THEN
        IF workflow.critical_recipient IS NULL OR code IS NULL
            OR result.evidence->'values'->code->>'flag' IS DISTINCT FROM 'CRITICAL'
            THEN RETURN jsonb_build_object('blocked','CLINICAL_COMMUNICATION_UNAVAILABLE'); END IF;
        IF command='ACKNOWLEDGE' AND NOT EXISTS (SELECT FROM public.synthetic_clinical_decisions d
            WHERE (d.organization_id,d.branch_id,d.result_id,d.workflow_id)=(org,site,result.id,workflow.id)
            AND d.action='COMMUNICATE' AND d.parameter_code=code)
            THEN RETURN jsonb_build_object('blocked','CLINICAL_COMMUNICATION_REQUIRED'); END IF;
        IF EXISTS (SELECT FROM public.synthetic_clinical_decisions d
            WHERE (d.organization_id,d.branch_id,d.result_id)=(org,site,result.id)
            AND d.action=command AND d.parameter_code=code)
            THEN RETURN jsonb_build_object('blocked','CLINICAL_COMMUNICATION_ALREADY_RECORDED'); END IF;
    END IF;
    RETURN jsonb_build_object('person',person,'workflow',workflow.id,'qualification',evidence.id,
        'evidence',evidence.evidence_ref,'signerQualification',signer_evidence.id,'signerEvidence',signer_evidence.evidence_ref,
        'verification',verification.id,'recipient',workflow.critical_recipient);
END $$;

CREATE FUNCTION record_synthetic_clinical_decision(target uuid, exact_result uuid, expected_workflow uuid,
    command text, reason text, code text, correlation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
DECLARE actor uuid:=nullif(current_setting('lab.actor',true),'')::uuid;
DECLARE target_order uuid;
DECLARE verdict jsonb;
DECLARE decision uuid;
DECLARE verified uuid;
BEGIN
    IF NOT coalesce(public.synthetic_clinical_can_read(org,site),false)
        THEN RETURN jsonb_build_object('blocked','CLINICAL_PERMISSION_REQUIRED'); END IF;
    SELECT b.order_id INTO target_order FROM public.synthetic_booked_items b
        WHERE (b.organization_id,b.branch_id,b.id)=(org,site,target);
    IF target_order IS NULL THEN RETURN jsonb_build_object('blocked','CLINICAL_RESULT_NOT_FOUND'); END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(org||'/'||site||'/'||target_order,660));
    verdict:=public.synthetic_clinical_preflight(target,exact_result,expected_workflow,command,code,true,true);
    IF verdict ? 'blocked' THEN RETURN verdict; END IF;
    IF command IN ('RETURN','AMEND','COMMUNICATE') AND coalesce(length(btrim(reason)),0) NOT BETWEEN 1 AND 500
        THEN RETURN jsonb_build_object('blocked','CLINICAL_REASON_REQUIRED'); END IF;
    IF command='COMBINED' THEN
        INSERT INTO public.synthetic_clinical_decisions(organization_id,branch_id,item_id,result_id,action,actor,person_id,
            workflow_id,qualification_id,qualification_evidence,correlation)
        VALUES(org,site,target,exact_result,'VERIFY',actor,(verdict->>'person')::uuid,(verdict->>'workflow')::uuid,
            (verdict->>'qualification')::uuid,(verdict->>'evidence')::uuid,correlation) RETURNING id INTO verified;
    ELSIF command='AUTHORIZE' THEN verified:=(verdict->>'verification')::uuid; END IF;
    INSERT INTO public.synthetic_clinical_decisions(organization_id,branch_id,item_id,result_id,action,actor,person_id,
        workflow_id,qualification_id,qualification_evidence,verification_id,reason,parameter_code,recipient,correlation)
    VALUES(org,site,target,exact_result,CASE WHEN command='COMBINED' THEN 'AUTHORIZE' ELSE command END,
        actor,(verdict->>'person')::uuid,(verdict->>'workflow')::uuid,
        (verdict->>(CASE WHEN command='COMBINED' THEN 'signerQualification' ELSE 'qualification' END))::uuid,
        (verdict->>(CASE WHEN command='COMBINED' THEN 'signerEvidence' ELSE 'evidence' END))::uuid,
        verified,nullif(btrim(reason),''),CASE WHEN command IN ('COMMUNICATE','ACKNOWLEDGE') THEN code END,
        CASE WHEN command IN ('COMMUNICATE','ACKNOWLEDGE') THEN verdict->>'recipient' END,correlation)
    RETURNING id INTO decision;
    RETURN jsonb_build_object('id',decision,'verification',verified);
END $$;

REVOKE ALL ON FUNCTION synthetic_clinical_permission(text),synthetic_clinical_qualification(uuid,uuid,uuid,uuid,uuid,uuid,text),
    synthetic_clinical_specimens_match(uuid,uuid,uuid,uuid,jsonb),synthetic_clinical_critical_complete(uuid,uuid,uuid,uuid,jsonb),
    synthetic_clinical_preflight(uuid,uuid,uuid,text,text,boolean,boolean),
    record_synthetic_clinical_decision(uuid,uuid,uuid,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_clinical_preflight(uuid,uuid,uuid,text,text,boolean,boolean),
    record_synthetic_clinical_decision(uuid,uuid,uuid,text,text,text,uuid) TO lab_runtime;
