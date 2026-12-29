INSERT INTO permissions(code) VALUES ('worklist.read'), ('result.read');
INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES ('worklist.read','laboratory','Read laboratory worklist','View the scoped synthetic laboratory queue.','ORDINARY','BRANCH',true,false),
       ('result.read','laboratory','Read results','Read scoped synthetic manual results and history.','ORDINARY','BRANCH',true,false);
UPDATE access_permission_catalog SET description='Save and submit scoped synthetic manual result drafts.',
    classification='ORDINARY', assignable=true
WHERE code='result.enter';

ALTER TABLE synthetic_booking_requirements ADD COLUMN result_processing_required boolean NOT NULL DEFAULT true;

CREATE TABLE synthetic_result_revisions (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    item_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    state text NOT NULL CHECK (state IN ('DRAFT','SUBMITTED')),
    source text NOT NULL DEFAULT 'MANUAL' CHECK (source='MANUAL'),
    test_revision uuid NOT NULL,
    actor uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object'),
    PRIMARY KEY (organization_id,branch_id,item_id,revision),
    UNIQUE (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,item_id) REFERENCES synthetic_booked_items(organization_id,branch_id,id),
    FOREIGN KEY (organization_id,test_revision) REFERENCES clinical_draft_revisions(organization_id,id),
    FOREIGN KEY (organization_id,actor) REFERENCES memberships(organization_id,user_id)
);
ALTER TABLE synthetic_result_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_result_revisions FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON synthetic_result_revisions TO lab_runtime;
CREATE POLICY inspect ON synthetic_result_revisions FOR SELECT TO lab_migrator USING (true);
CREATE POLICY read_result ON synthetic_result_revisions FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('result.read')
    AND reception_permission('order.read') AND reception_permission('sample.read') AND reception_permission('patient.read'));
CREATE POLICY append_result ON synthetic_result_revisions FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('result.enter')
    AND reception_permission('result.read') AND reception_permission('order.read')
    AND reception_permission('sample.read') AND reception_permission('patient.read')
    AND actor=nullif(current_setting('lab.actor',true),'')::uuid);

-- Read only the exact clinical definition selected by a visible booked item.
CREATE FUNCTION synthetic_result_configuration(target uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT jsonb_build_object('definition',d.definition,'sex',p.sex,'birthDate',p.birth_date,
        'bookedAt',o.created_at,'references',coalesce((
            SELECT jsonb_object_agg(r.id::text,r.definition)
            FROM public.test_draft_reference_pins pin JOIN public.reference_range_draft_revisions r
              ON (r.organization_id,r.id)=(pin.organization_id,pin.reference_revision)
            WHERE (pin.organization_id,pin.test_revision)=(b.organization_id,b.test_revision)
        ),'{}'::jsonb))
    FROM public.synthetic_booked_items b
    JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
    JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
    JOIN public.patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
    WHERE b.id=target AND public.synthetic_billing_scope(b.organization_id,b.branch_id)
      AND public.reception_permission('result.read') AND public.reception_permission('order.read')
      AND public.reception_permission('sample.read') AND public.reception_permission('patient.read')
$$;
REVOKE ALL ON FUNCTION synthetic_result_configuration(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_result_configuration(uuid) TO lab_runtime;

CREATE FUNCTION synthetic_result_specimens(target_order uuid,target_item uuid)
RETURNS TABLE(requirement uuid,specimen uuid,state text,sample_number text,entry_allowed boolean,submit_allowed boolean)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT evidence.requirement,evidence.specimen,evidence.state,s.sample_number,
        eligible.ok,
        eligible.ok AND (evidence.state='PROCESSED' OR
            (evidence.state='RECEIVED' AND NOT r.result_processing_required))
    FROM public.synthetic_order_item_readiness(target_order,target_item) evidence
    LEFT JOIN public.synthetic_booked_specimens s ON (s.order_id,s.id)=(target_order,evidence.specimen)
        AND public.synthetic_billing_scope(s.organization_id,s.branch_id)
    LEFT JOIN public.synthetic_booking_requirements r
        ON (r.organization_id,r.branch_id,r.id)=(s.organization_id,s.branch_id,evidence.requirement)
    CROSS JOIN LATERAL (SELECT coalesce(evidence.state IN ('RECEIVED','PROCESSING','PROCESSED')
        AND (s.specimen_revision,s.container_revision)=(r.specimen_revision,r.container_revision)
        AND s.grouping_ref IS NOT DISTINCT FROM r.grouping_ref
        AND NOT EXISTS (SELECT FROM public.synthetic_booked_specimens child
            WHERE (child.organization_id,child.branch_id,child.order_id,child.replaces_id)=
                (s.organization_id,s.branch_id,s.order_id,s.id))
        AND NOT EXISTS (SELECT FROM public.synthetic_booking_cancellations c
            WHERE (c.organization_id,c.branch_id,c.order_id)=(s.organization_id,s.branch_id,s.order_id)
              AND (c.item_id IS NULL OR c.item_id=target_item)),false) AS ok) eligible
    WHERE public.reception_permission('result.read') OR public.reception_permission('worklist.read')
$$;
REVOKE ALL ON FUNCTION synthetic_result_specimens(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_result_specimens(uuid,uuid) TO lab_runtime;

CREATE FUNCTION verify_synthetic_result_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    target_order uuid;
    previous public.synthetic_result_revisions%ROWTYPE;
BEGIN
    SELECT b.order_id INTO STRICT target_order FROM public.synthetic_booked_items b
    WHERE (b.organization_id,b.branch_id,b.id,b.test_revision)=
        (NEW.organization_id,NEW.branch_id,NEW.item_id,NEW.test_revision);
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id||'/'||NEW.branch_id||'/'||target_order,660));
    SELECT * INTO previous FROM public.synthetic_result_revisions r
    WHERE (r.organization_id,r.branch_id,r.item_id)=(NEW.organization_id,NEW.branch_id,NEW.item_id)
    ORDER BY revision DESC LIMIT 1;
    IF NEW.revision<>coalesce(previous.revision,0)+1 OR previous.state='SUBMITTED'
        OR (NEW.state='SUBMITTED' AND previous.id IS NULL) THEN
        RAISE serialization_failure;
    END IF;
    IF NOT EXISTS (SELECT FROM public.synthetic_result_specimens(target_order,NEW.item_id))
        OR EXISTS (SELECT FROM public.synthetic_result_specimens(target_order,NEW.item_id) s
            WHERE NOT s.entry_allowed OR (NEW.state='SUBMITTED' AND NOT s.submit_allowed)) THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_result_revision() FROM PUBLIC;
CREATE TRIGGER verify_synthetic_result_revision BEFORE INSERT ON synthetic_result_revisions
FOR EACH ROW EXECUTE FUNCTION verify_synthetic_result_revision();

CREATE FUNCTION synthetic_laboratory_worklist(target uuid, search text, department uuid, since date,
    through date, priority boolean, start_at integer)
RETURNS TABLE(item_id uuid,order_id uuid,patient_id uuid,patient_no text,patient_name text,
    test_revision uuid,test_code text,test_name text,department_id uuid,department_name text,
    urgent boolean,booked_at timestamptz,result_state text,samples text[],entry_allowed boolean,
    submit_allowed boolean,cancelled boolean)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    WITH pending AS MATERIALIZED (
        SELECT b.id,b.order_id,o.patient_id,p.patient_no,p.full_name,b.test_revision,t.code,b.service_name,
            d.department_id,dp.name,o.urgent,o.created_at
        FROM public.synthetic_booked_items b
        JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
        JOIN public.patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
        JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
        JOIN public.tests t ON (t.organization_id,t.id)=(d.organization_id,d.test_id)
        JOIN public.departments dp ON (dp.organization_id,dp.id)=(d.organization_id,d.department_id)
        WHERE public.synthetic_billing_scope(b.organization_id,b.branch_id)
          AND EXISTS (SELECT FROM public.synthetic_booking_sites site
              WHERE (site.organization_id,site.branch_id)=(b.organization_id,b.branch_id))
          AND public.reception_permission('patient.read') AND public.reception_permission('order.read')
          AND public.reception_permission('sample.read')
          AND (public.reception_permission('worklist.read') OR
              (target IS NOT NULL AND public.reception_permission('result.read')))
          AND (target IS NULL OR b.id=target)
          AND (department IS NULL OR d.department_id=department)
          AND (priority IS NULL OR o.urgent=priority)
          AND (since IS NULL OR o.created_at>=since::timestamp AT TIME ZONE 'UTC')
          AND (through IS NULL OR o.created_at<(through+1)::timestamp AT TIME ZONE 'UTC')
          AND (search='' OR starts_with(lower(p.full_name),search) OR lower(p.patient_no)=search
            OR o.id::text=search OR starts_with(lower(t.code),search) OR starts_with(lower(b.service_name),search)
            OR EXISTS (SELECT FROM public.synthetic_result_specimens(b.order_id,b.id) s
                WHERE lower(s.sample_number)=search OR s.specimen::text=search
                      OR replace(s.specimen::text,'-','')=search))
        ORDER BY o.urgent DESC,o.created_at DESC,b.id
        LIMIT 25 OFFSET start_at
    )
    SELECT p.*,coalesce(r.state,'PENDING'),s.samples,coalesce(s.entry_allowed,false),
        coalesce(s.submit_allowed,false),EXISTS (SELECT FROM public.synthetic_booking_cancellations c
            WHERE c.order_id=p.order_id AND public.synthetic_billing_scope(c.organization_id,c.branch_id)
              AND (c.item_id IS NULL OR c.item_id=p.id))
    FROM pending p LEFT JOIN LATERAL (
        SELECT rr.state FROM public.synthetic_result_revisions rr
        WHERE rr.item_id=p.id AND public.synthetic_billing_scope(rr.organization_id,rr.branch_id)
        ORDER BY rr.revision DESC LIMIT 1
    ) r ON true
    CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(DISTINCT sample_number) FILTER (WHERE sample_number IS NOT NULL),ARRAY[]::text[]) samples,
            bool_and(e.entry_allowed) entry_allowed,bool_and(e.submit_allowed) submit_allowed
        FROM public.synthetic_result_specimens(p.order_id,p.id) e
    ) s
    ORDER BY p.urgent DESC,p.created_at DESC,p.id
$$;
REVOKE ALL ON FUNCTION synthetic_laboratory_worklist(uuid,text,uuid,date,date,boolean,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_laboratory_worklist(uuid,text,uuid,date,date,boolean,integer) TO lab_runtime;
