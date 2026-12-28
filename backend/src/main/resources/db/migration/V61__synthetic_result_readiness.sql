CREATE FUNCTION synthetic_order_item_readiness(target_order uuid,target_item uuid)
RETURNS TABLE(patient uuid,visit uuid,test_revision uuid,parameter_revisions uuid[],reference_revisions uuid[],
              requirement uuid,specimen uuid,state text,blocked boolean)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    WITH RECURSIVE item AS (
        SELECT b.organization_id,b.branch_id,b.order_id,b.test_revision,o.patient_id,o.visit_id,
            EXISTS (SELECT FROM public.synthetic_booking_cancellations c
                WHERE (c.organization_id,c.branch_id,c.order_id)=(b.organization_id,b.branch_id,b.order_id)
                  AND (c.item_id IS NULL OR c.item_id=b.id)) AS cancelled
        FROM public.synthetic_booked_items b JOIN public.synthetic_booked_orders o
            ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
        WHERE (b.order_id,b.id)=(target_order,target_item)
            AND public.synthetic_billing_scope(b.organization_id,b.branch_id)
            AND public.reception_permission('sample.read') AND public.reception_permission('order.read')
    ), chain AS (
        SELECT i.organization_id,i.branch_id,i.order_id,l.requirement_id,l.specimen_id,0 AS depth
        FROM item i JOIN public.synthetic_booked_specimen_links l ON
            (l.organization_id,l.branch_id,l.order_id,l.test_revision)=(i.organization_id,i.branch_id,i.order_id,i.test_revision)
        UNION ALL
        SELECT c.organization_id,c.branch_id,c.order_id,c.requirement_id,s.id,c.depth+1
        FROM chain c JOIN public.synthetic_booked_specimens s
            ON (s.organization_id,s.branch_id,s.order_id,s.replaces_id)=
                (c.organization_id,c.branch_id,c.order_id,c.specimen_id)
        WHERE c.depth<100
    ), active AS (
        SELECT DISTINCT ON (requirement_id) * FROM chain ORDER BY requirement_id,depth DESC
    )
    SELECT i.patient_id,i.visit_id,i.test_revision,
        ARRAY(SELECT p.parameter_revision FROM public.test_draft_parameter_pins p
            WHERE (p.organization_id,p.test_revision)=(i.organization_id,i.test_revision) ORDER BY p.parameter_revision),
        ARRAY(SELECT r.reference_revision FROM public.test_draft_reference_pins r
            WHERE (r.organization_id,r.test_revision)=(i.organization_id,i.test_revision) ORDER BY r.reference_revision),
        r.id,a.specimen_id,e.state,
        i.cancelled OR a.depth IS NULL OR a.depth>=100 OR e.state IS DISTINCT FROM 'PROCESSED'
    FROM item i LEFT JOIN public.synthetic_booking_requirements r
        ON (r.organization_id,r.branch_id,r.test_revision)=(i.organization_id,i.branch_id,i.test_revision)
    LEFT JOIN active a ON a.requirement_id=r.id
    LEFT JOIN LATERAL (
        SELECT h.state FROM public.synthetic_specimen_events h
        WHERE (h.organization_id,h.branch_id,h.specimen_id)=(a.organization_id,a.branch_id,a.specimen_id)
        ORDER BY h.version DESC LIMIT 1
    ) e ON true
    ORDER BY r.id
$$;
REVOKE ALL ON FUNCTION synthetic_order_item_readiness(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_order_item_readiness(uuid,uuid) TO lab_runtime;
