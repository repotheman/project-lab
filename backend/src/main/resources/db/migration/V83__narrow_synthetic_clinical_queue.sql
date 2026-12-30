-- Use pinned result custody in the queue. Opening or deciding still checks current specimen evidence.
CREATE FUNCTION synthetic_result_deadline(booked_at timestamptz,timing jsonb) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
    SELECT booked_at + CASE
        WHEN timing->>'startEvent' IS DISTINCT FROM 'ORDER_REGISTERED'
            OR timing->>'endEvent' IS DISTINCT FROM 'RESULT_ENTERED' THEN NULL
        WHEN timing->>'minutes' ~ '^[1-9][0-9]{0,8}$' AND timing->>'hours' IS NULL
            THEN (timing->>'minutes')::integer * interval '1 minute'
        WHEN timing->>'hours' ~ '^[1-9][0-9]{0,8}$' AND timing->>'minutes' IS NULL
            THEN (timing->>'hours')::integer * interval '1 hour'
        END
$$;
REVOKE ALL ON FUNCTION synthetic_result_deadline(timestamptz,jsonb) FROM PUBLIC;
CREATE OR REPLACE FUNCTION synthetic_result_due_at(target uuid) RETURNS timestamptz
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT public.synthetic_result_deadline(o.created_at,timing.value)
    FROM public.synthetic_booked_items b
    JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
    JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
    CROSS JOIN LATERAL (SELECT d.definition->'timing' value) timing
    WHERE b.id=target AND public.synthetic_billing_scope(b.organization_id,b.branch_id)
      AND public.reception_permission('order.read') AND public.reception_permission('sample.read')
      AND public.reception_permission('patient.read')
      AND (public.reception_permission('worklist.read') OR public.reception_permission('result.read'))
$$;

CREATE OR REPLACE FUNCTION synthetic_clinical_queue(search text, department uuid, since date, through date,
    priority boolean, stage text, start_at integer) RETURNS TABLE(task jsonb)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    WITH scope AS MATERIALIZED (
        SELECT s.org,s.branch,CASE WHEN search ~ '^[a-f0-9]{32}$|^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
            THEN search::uuid END AS identifier
        FROM (SELECT nullif(current_setting('lab.org',true),'')::uuid org,
                     nullif(current_setting('lab.branch',true),'')::uuid branch) s
        WHERE public.synthetic_clinical_can_read(s.org,s.branch)
            AND (public.reception_permission('result.verify') OR public.reception_permission('report.authorize')
                OR public.reception_permission('result.acknowledge'))
    ), scanned AS MATERIALIZED (
        SELECT s.order_id,s.id FROM scope a JOIN public.synthetic_booked_specimens s
            ON (s.organization_id,s.branch_id,s.id)=(a.org,a.branch,a.identifier)
        UNION
        SELECT s.order_id,s.id FROM scope a JOIN public.synthetic_booked_specimens s
            ON (s.organization_id,s.branch_id,s.sample_number)=(a.org,a.branch,upper(search)) WHERE search<>''
    ), page AS MATERIALIZED (
        SELECT a.org,a.branch,i.id AS item,o.id AS "order",p.id AS patient,p.patient_no AS "patientNumber",
            p.full_name AS "patientName",i.service_name AS "testName",t.code AS "testCode",dp.name AS department,
            o.urgent,o.created_at AS "bookedAt",r.id AS result,r.revision,r.actor AS "enteredById",
            r.recorded_at AS "recordedAt",status.stage,r.evidence->'values' AS vals,
            r.evidence->'specimens' AS custody,d.definition->'timing' AS timing
        FROM scope a JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id)=(a.org,a.branch)
        JOIN public.synthetic_booked_items i ON (i.organization_id,i.branch_id,i.order_id)=(a.org,a.branch,o.id)
        JOIN public.patients p ON (p.organization_id,p.id)=(a.org,o.patient_id)
        JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(a.org,i.test_revision)
        JOIN public.tests t ON (t.organization_id,t.id)=(a.org,d.test_id)
        JOIN public.departments dp ON (dp.organization_id,dp.id)=(a.org,d.department_id)
        CROSS JOIN LATERAL (
            SELECT rr.* FROM public.synthetic_result_revisions rr
            WHERE (rr.organization_id,rr.branch_id,rr.item_id)=(a.org,a.branch,i.id)
            ORDER BY rr.revision DESC LIMIT 1
        ) r
        CROSS JOIN LATERAL (
            SELECT CASE WHEN bool_or(cd.action IN ('RETURN','AMEND')) OR r.state='DRAFT' THEN 'RETURNED'
                WHEN bool_or(cd.action='AUTHORIZE') THEN 'AUTHORIZED'
                WHEN bool_or(cd.action='VERIFY') THEN 'PENDING_AUTHORIZATION'
                ELSE 'PENDING_VERIFICATION' END AS stage
            FROM public.synthetic_clinical_decisions cd
            WHERE (cd.organization_id,cd.branch_id,cd.result_id)=(a.org,a.branch,r.id)
        ) status
        WHERE (r.state='SUBMITTED' OR r.correction_decision_id IS NOT NULL)
            AND ($6 IS NULL OR status.stage=$6)
            AND ($2 IS NULL OR dp.id=$2)
            AND (priority IS NULL OR priority=o.urgent)
            AND (since IS NULL OR r.recorded_at>=since::timestamp AT TIME ZONE 'UTC')
            AND (through IS NULL OR r.recorded_at<(through+1)::timestamp AT TIME ZONE 'UTC')
            AND (search='' OR starts_with(lower(p.full_name),search) OR lower(p.patient_no)=search
                OR o.id=a.identifier OR starts_with(lower(t.code),search) OR starts_with(lower(i.service_name),search)
                OR CASE WHEN o.id IN (SELECT order_id FROM scanned) THEN EXISTS (
                    SELECT FROM jsonb_array_elements(r.evidence->'specimens') e
                    JOIN scanned ON scanned.order_id=o.id AND scanned.id=(e->>'specimen')::uuid
                ) OR EXISTS (
                    SELECT FROM public.synthetic_result_specimens(o.id,i.id) e
                    JOIN scanned ON scanned.order_id=o.id AND scanned.id=e.specimen
                ) ELSE false END)
        ORDER BY o.urgent DESC,r.recorded_at DESC,i.id
        LIMIT 25 OFFSET start_at
    )
    SELECT to_jsonb(p)-'vals'-'org'-'branch'-'custody'-'timing' || jsonb_build_object(
        'enteredBy',m.display_name,'dueAt',public.synthetic_result_deadline(p."bookedAt",p.timing),
        'critical',EXISTS (SELECT FROM jsonb_each(p.vals) v WHERE v.value->>'flag'='CRITICAL'),
        'abnormal',EXISTS (SELECT FROM jsonb_each(p.vals) v WHERE v.value->>'flag' IN ('HIGH','LOW','ABNORMAL')),
        'samples',(SELECT coalesce(jsonb_agg(DISTINCT e->>'sampleNumber') FILTER (WHERE e->>'sampleNumber' IS NOT NULL),'[]')
            FROM jsonb_array_elements(p.custody) e))
    FROM page p LEFT JOIN public.memberships m ON (m.organization_id,m.user_id)=(p.org,p."enteredById")
    ORDER BY p.urgent DESC,p."recordedAt" DESC,p.item;
$$;


