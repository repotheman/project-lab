-- Isolated clinical review. No automatic grants, assignments or workflow defaults.
INSERT INTO permissions(code) VALUES ('result.acknowledge');
INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES ('result.acknowledge','laboratory','Record critical communication','Record isolated synthetic communication and acknowledgment.','PROTECTED','BRANCH',true,true);
UPDATE access_permission_catalog SET assignable=true, description=CASE code
    WHEN 'result.verify' THEN 'Verify or return an exact synthetic result revision.'
    ELSE 'Clinically authorize an exact synthetic result revision.' END
WHERE code IN ('result.verify','report.authorize');

CREATE TABLE synthetic_clinical_workflows (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    branch_id uuid,
    version bigint GENERATED ALWAYS AS IDENTITY,
    model text NOT NULL CHECK (model IN ('COMBINED','STANDARD','INDEPENDENT','INHERIT')),
    allow_verified_return boolean NOT NULL,
    synthetic_eligibility boolean NOT NULL,
    critical_recipient text CHECK (length(btrim(critical_recipient)) BETWEEN 1 AND 120),
    require_acknowledgment boolean NOT NULL CHECK (NOT require_acknowledgment OR critical_recipient IS NOT NULL),
    actor uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,actor) REFERENCES memberships(organization_id,user_id),
    CHECK (model<>'INHERIT' OR branch_id IS NOT NULL)
);
CREATE INDEX synthetic_workflow_latest ON synthetic_clinical_workflows(organization_id,branch_id,version DESC);

CREATE TABLE synthetic_clinical_qualifications (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    member_id uuid NOT NULL,
    workflow_id uuid NOT NULL,
    department_id uuid,
    test_revision uuid,
    action text NOT NULL CHECK (action IN ('VERIFY','AUTHORIZE','COMMUNICATE')),
    evidence_ref uuid NOT NULL,
    effective_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at>effective_at),
    status text NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED')),
    PRIMARY KEY (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY (organization_id,member_id) REFERENCES access_people(organization_id,membership_id),
    FOREIGN KEY (organization_id,workflow_id) REFERENCES synthetic_clinical_workflows(organization_id,id),
    FOREIGN KEY (organization_id,department_id) REFERENCES departments(organization_id,id),
    FOREIGN KEY (organization_id,test_revision) REFERENCES clinical_draft_revisions(organization_id,id)
);
CREATE INDEX synthetic_qualification_lookup ON synthetic_clinical_qualifications
    (organization_id,branch_id,member_id,workflow_id,action);

ALTER TABLE synthetic_result_revisions ADD UNIQUE (organization_id,branch_id,item_id,id);
CREATE TABLE synthetic_clinical_decisions (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    item_id uuid NOT NULL,
    result_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    action text NOT NULL CHECK (action IN ('VERIFY','AUTHORIZE','RETURN','AMEND','COMMUNICATE','ACKNOWLEDGE')),
    actor uuid NOT NULL,
    person_id uuid NOT NULL,
    workflow_id uuid NOT NULL,
    qualification_id uuid NOT NULL,
    qualification_evidence uuid NOT NULL,
    verification_id uuid,
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    parameter_code text,
    recipient text,
    correlation uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,item_id,id),
    UNIQUE (organization_id,branch_id,item_id,result_id,id),
    UNIQUE NULLS NOT DISTINCT (organization_id,branch_id,result_id,action,parameter_code),
    FOREIGN KEY (organization_id,branch_id,item_id,result_id) REFERENCES synthetic_result_revisions(organization_id,branch_id,item_id,id),
    FOREIGN KEY (organization_id,actor) REFERENCES memberships(organization_id,user_id),
    FOREIGN KEY (organization_id,workflow_id) REFERENCES synthetic_clinical_workflows(organization_id,id),
    FOREIGN KEY (organization_id,branch_id,qualification_id) REFERENCES synthetic_clinical_qualifications(organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,item_id,result_id,verification_id)
        REFERENCES synthetic_clinical_decisions(organization_id,branch_id,item_id,result_id,id),
    CHECK ((action='AUTHORIZE')=(verification_id IS NOT NULL)),
    CHECK (action NOT IN ('RETURN','AMEND') OR reason IS NOT NULL),
    CHECK ((action IN ('COMMUNICATE','ACKNOWLEDGE'))=(parameter_code IS NOT NULL AND recipient IS NOT NULL))
);
CREATE INDEX synthetic_clinical_history ON synthetic_clinical_decisions(organization_id,branch_id,item_id,recorded_at,id);

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['synthetic_clinical_workflows','synthetic_clinical_qualifications','synthetic_clinical_decisions'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
        EXECUTE format('CREATE POLICY clinical_owner ON public.%I TO lab_migrator USING (true) WITH CHECK (true)',t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,lab_runtime,lab_resolver,lab_identity',t);
    END LOOP;
END $$;
CREATE POLICY clinical_read ON synthetic_clinical_decisions FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('result.read')
    AND reception_permission('patient.read') AND reception_permission('order.read') AND reception_permission('sample.read'));
GRANT SELECT ON synthetic_clinical_decisions TO lab_runtime;

CREATE FUNCTION synthetic_clinical_can_read(org uuid,site uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
    SELECT public.synthetic_billing_scope(org,site) AND public.reception_permission('result.read')
        AND public.reception_permission('patient.read') AND public.reception_permission('order.read')
        AND public.reception_permission('sample.read')
        AND EXISTS (SELECT FROM public.synthetic_booking_sites s WHERE (s.organization_id,s.branch_id)=(org,site));
$$;

CREATE FUNCTION effective_synthetic_clinical_workflow(org uuid,site uuid) RETURNS public.synthetic_clinical_workflows
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE default_policy public.synthetic_clinical_workflows;
DECLARE override_policy public.synthetic_clinical_workflows;
BEGIN
    SELECT * INTO default_policy FROM public.synthetic_clinical_workflows
        WHERE organization_id=org AND branch_id IS NULL ORDER BY version DESC LIMIT 1;
    SELECT * INTO override_policy FROM public.synthetic_clinical_workflows
        WHERE organization_id=org AND branch_id=site ORDER BY version DESC LIMIT 1;
    IF override_policy.id IS NULL OR override_policy.model='INHERIT' THEN RETURN default_policy; END IF;
    IF (default_policy.model='INDEPENDENT' AND override_policy.model<>'INDEPENDENT')
        OR (default_policy.model='STANDARD' AND override_policy.model='COMBINED')
        OR (default_policy.id IS NOT NULL AND NOT default_policy.allow_verified_return AND override_policy.allow_verified_return)
        OR (default_policy.require_acknowledgment AND NOT override_policy.require_acknowledgment)
        OR (default_policy.id IS NOT NULL AND NOT default_policy.synthetic_eligibility AND override_policy.synthetic_eligibility)
    THEN RETURN NULL; END IF;
    RETURN override_policy;
END $$;

CREATE FUNCTION synthetic_clinical_settings(can_edit boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=nullif(current_setting('lab.org',true),'')::uuid;
DECLARE site uuid:=nullif(current_setting('lab.branch',true),'')::uuid;
BEGIN
    IF NOT coalesce(public.synthetic_billing_scope(org,site),false) OR NOT EXISTS (
        SELECT FROM public.synthetic_booking_sites s WHERE (s.organization_id,s.branch_id)=(org,site)) THEN RETURN NULL; END IF;
    IF can_edit AND NOT (public.reception_permission('organization.manage') OR public.reception_permission('branch.manage'))
        THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('effective',(SELECT to_jsonb(w) FROM public.effective_synthetic_clinical_workflow(org,site) w WHERE w.id IS NOT NULL),
        'history',coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.version DESC)
            FROM (SELECT * FROM public.synthetic_clinical_workflows
                WHERE organization_id=org AND (branch_id IS NULL OR branch_id=site)
                ORDER BY version DESC LIMIT 25) w),'[]'::jsonb));
END $$;

CREATE FUNCTION write_synthetic_clinical_workflow(organization_default boolean, expected bigint,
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
            CASE WHEN organization_default THEN 'organization.manage' ELSE 'branch.manage' END,300,organization_default))
        THEN RAISE insufficient_privilege; END IF;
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

REVOKE ALL ON FUNCTION synthetic_clinical_can_read(uuid,uuid),effective_synthetic_clinical_workflow(uuid,uuid),
    synthetic_clinical_settings(boolean),write_synthetic_clinical_workflow(boolean,bigint,text,boolean,boolean,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_clinical_settings(boolean),
    write_synthetic_clinical_workflow(boolean,bigint,text,boolean,boolean,text,boolean,text) TO lab_runtime;
