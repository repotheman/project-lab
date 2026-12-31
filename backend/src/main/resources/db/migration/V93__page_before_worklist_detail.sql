-- Use the V76 custody and search rules. Filter before paging so a tab can include later matches.
CREATE OR REPLACE FUNCTION synthetic_laboratory_bucket(bucket text, search text, department uuid, since date,
    through date, priority boolean, start_at integer)
RETURNS TABLE(item_id uuid,order_id uuid,patient_id uuid,patient_no text,patient_name text,
    test_revision uuid,test_code text,test_name text,department_id uuid,department_name text,
    urgent boolean,booked_at timestamptz,result_state text,samples text[],entry_allowed boolean,
    submit_allowed boolean,cancelled boolean,requirements jsonb)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    WITH RECURSIVE scope AS MATERIALIZED (
        SELECT active.org,active.branch,
            CASE WHEN search ~ '^[a-f0-9]{32}$|^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
                THEN search::uuid END AS identifier
        FROM (SELECT nullif(current_setting('lab.org',true),'')::uuid org,
                     nullif(current_setting('lab.branch',true),'')::uuid branch) active
        WHERE public.synthetic_billing_scope(active.org,active.branch)
          AND public.reception_permission('patient.read') AND public.reception_permission('order.read')
          AND public.reception_permission('sample.read')
          AND public.reception_permission('worklist.read')
    ), scanned AS MATERIALIZED (
        SELECT s.order_id,s.id FROM scope a JOIN public.synthetic_booked_specimens s
            ON (s.organization_id,s.branch_id,s.id)=(a.org,a.branch,a.identifier)
        UNION
        SELECT s.order_id,s.id FROM scope a JOIN public.synthetic_booked_specimens s
            ON (s.organization_id,s.branch_id,s.sample_number)=(a.org,a.branch,upper(search))
        WHERE search<>''
    ), pending AS MATERIALIZED (
        SELECT b.id,b.order_id,o.patient_id,p.patient_no,p.full_name,b.test_revision,t.code,b.service_name,
            d.department_id,dp.name,o.urgent,o.created_at,a.org,a.branch
        FROM scope a JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id)=(a.org,a.branch)
        JOIN public.synthetic_booked_items b ON (b.organization_id,b.branch_id,b.order_id)=(a.org,a.branch,o.id)
        JOIN public.patients p ON (p.organization_id,p.id)=(a.org,o.patient_id)
        JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(a.org,b.test_revision)
        JOIN public.tests t ON (t.organization_id,t.id)=(a.org,d.test_id)
        JOIN public.departments dp ON (dp.organization_id,dp.id)=(a.org,d.department_id)
        WHERE EXISTS (SELECT FROM public.synthetic_booking_sites site
              WHERE (site.organization_id,site.branch_id)=(a.org,a.branch))
          AND (department IS NULL OR d.department_id=department)
          AND (priority IS NULL OR o.urgent=priority)
          AND (since IS NULL OR o.created_at>=since::timestamp AT TIME ZONE 'UTC')
          AND (through IS NULL OR o.created_at<(through+1)::timestamp AT TIME ZONE 'UTC')
          AND (search='' OR starts_with(lower(p.full_name),search) OR lower(p.patient_no)=search
            OR o.id=a.identifier OR starts_with(lower(t.code),search) OR starts_with(lower(b.service_name),search)
            OR CASE WHEN b.order_id IN (SELECT scanned.order_id FROM scanned) THEN EXISTS (
                SELECT FROM public.synthetic_result_specimens(b.order_id,b.id) evidence
                JOIN scanned ON scanned.order_id=b.order_id AND scanned.id=evidence.specimen
            ) ELSE false END)
    ), chain AS (
        SELECT p.id AS item,l.requirement_id,l.specimen_id,0 AS depth,p.org,p.branch,p.order_id
        FROM pending p JOIN public.synthetic_booked_specimen_links l
          ON (l.organization_id,l.branch_id,l.order_id,l.test_revision)=(p.org,p.branch,p.order_id,p.test_revision)
        UNION ALL
        SELECT c.item,c.requirement_id,s.id,c.depth+1,c.org,c.branch,c.order_id
        FROM chain c JOIN public.synthetic_booked_specimens s
          ON (s.organization_id,s.branch_id,s.order_id,s.replaces_id)=(c.org,c.branch,c.order_id,c.specimen_id)
        WHERE c.depth<100
    ), active AS (
        SELECT DISTINCT ON (item,requirement_id) * FROM chain ORDER BY item,requirement_id,depth DESC
    ), readiness AS (
        -- Scope was authorized once above. Mirror V71 for tab selection only.
        SELECT p.id,bool_and(coalesce(e.state IN ('RECEIVED','PROCESSING','PROCESSED')
            AND (s.specimen_revision,s.container_revision)=(r.specimen_revision,r.container_revision)
            AND s.grouping_ref IS NOT DISTINCT FROM r.grouping_ref
            AND NOT EXISTS (SELECT FROM public.synthetic_booked_specimens child
                WHERE (child.organization_id,child.branch_id,child.order_id,child.replaces_id)=
                    (p.org,p.branch,p.order_id,s.id)),false)) AS ready
        FROM pending p JOIN public.synthetic_booking_requirements r
          ON (r.organization_id,r.branch_id,r.test_revision)=(p.org,p.branch,p.test_revision)
        LEFT JOIN active a ON (a.item,a.requirement_id)=(p.id,r.id)
        LEFT JOIN public.synthetic_booked_specimens s
          ON (s.organization_id,s.branch_id,s.order_id,s.id)=(p.org,p.branch,p.order_id,a.specimen_id)
        LEFT JOIN LATERAL (
            SELECT h.state FROM public.synthetic_specimen_events h
            WHERE (h.organization_id,h.branch_id,h.specimen_id)=(p.org,p.branch,s.id)
            ORDER BY h.version DESC LIMIT 1
        ) e ON true
        GROUP BY p.id
    ), selected AS MATERIALIZED (
        SELECT p.* FROM pending p LEFT JOIN readiness x ON x.id=p.id
        LEFT JOIN LATERAL (
            SELECT rr.state FROM public.synthetic_result_revisions rr
            WHERE (rr.organization_id,rr.branch_id,rr.item_id)=(p.org,p.branch,p.id)
            ORDER BY rr.revision DESC LIMIT 1
        ) latest ON true
        WHERE bucket=CASE
            WHEN EXISTS (SELECT FROM public.synthetic_booking_cancellations c
                WHERE (c.organization_id,c.branch_id,c.order_id)=(p.org,p.branch,p.order_id)
                  AND (c.item_id IS NULL OR c.item_id=p.id)) THEN 'WAITING'
            WHEN latest.state='SUBMITTED' THEN 'SUBMITTED'
            WHEN latest.state='DRAFT' THEN 'DRAFTS'
            WHEN x.ready THEN 'READY'
            ELSE 'WAITING' END
        ORDER BY p.urgent DESC,p.created_at DESC,p.id LIMIT 25 OFFSET start_at
    ), classified AS (
    SELECT p.id AS item_id,p.order_id,p.patient_id,p.patient_no,p.full_name,p.test_revision,p.code,p.service_name,
        p.department_id,p.name,p.urgent,p.created_at,coalesce(r.state,'PENDING') AS result_state,s.samples,
        coalesce(s.entry_allowed,false) AS entry_allowed,coalesce(s.submit_allowed,false) AS submit_allowed,EXISTS (
            SELECT FROM public.synthetic_booking_cancellations c
            WHERE (c.organization_id,c.branch_id,c.order_id)=(p.org,p.branch,p.order_id)
              AND (c.item_id IS NULL OR c.item_id=p.id)) AS cancelled,s.requirements
    FROM selected p LEFT JOIN LATERAL (
        SELECT rr.state FROM public.synthetic_result_revisions rr
        WHERE (rr.organization_id,rr.branch_id,rr.item_id)=(p.org,p.branch,p.id)
        ORDER BY rr.revision DESC LIMIT 1
    ) r ON true
    CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(DISTINCT e.sample_number) FILTER (WHERE e.sample_number IS NOT NULL),ARRAY[]::text[]) samples,
            bool_and(e.entry_allowed) entry_allowed,bool_and(e.submit_allowed) submit_allowed,
            coalesce(jsonb_agg(jsonb_build_object(
                'id',e.requirement,'material',d.definition->>'material','sampleNumber',e.sample_number,
                'state',CASE
                    WHEN e.state='PENDING_COLLECTION' AND specimen.replaces_id IS NOT NULL THEN 'REPLACEMENT_PENDING'
                    ELSE coalesce(e.state,'UNRESOLVED') END,
                'entryAllowed',e.entry_allowed,'submitAllowed',e.submit_allowed
                ) ORDER BY e.requirement),'[]'::jsonb) requirements
        FROM public.synthetic_result_specimens(p.order_id,p.id) e
        LEFT JOIN public.synthetic_booking_requirements r
            ON (r.organization_id,r.branch_id,r.id)=(p.org,p.branch,e.requirement)
        LEFT JOIN public.specimen_draft_revisions d ON (d.organization_id,d.id)=(p.org,r.specimen_revision)
        LEFT JOIN public.synthetic_booked_specimens specimen
            ON (specimen.organization_id,specimen.branch_id,specimen.order_id,specimen.id)=(p.org,p.branch,p.order_id,e.specimen)
    ) s
    )
    SELECT c.* FROM classified c
    WHERE bucket=CASE
        WHEN c.cancelled THEN 'WAITING'
        WHEN c.result_state='SUBMITTED' THEN 'SUBMITTED'
        WHEN c.result_state='DRAFT' THEN 'DRAFTS'
        WHEN c.entry_allowed THEN 'READY'
        ELSE 'WAITING' END
    ORDER BY c.urgent DESC,c.created_at DESC,c.item_id

$$;

REVOKE ALL ON FUNCTION synthetic_laboratory_bucket(text,text,uuid,date,date,boolean,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_laboratory_bucket(text,text,uuid,date,date,boolean,integer) TO lab_runtime;
