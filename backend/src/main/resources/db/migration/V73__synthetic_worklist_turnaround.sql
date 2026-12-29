-- Evaluate only an explicit immutable test timing target with supported event anchors.
CREATE FUNCTION synthetic_result_due_at(target uuid) RETURNS timestamptz
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT o.created_at + CASE
        WHEN timing.value->>'minutes' ~ '^[1-9][0-9]{0,8}$' AND timing.value->>'hours' IS NULL
            THEN (timing.value->>'minutes')::integer * interval '1 minute'
        WHEN timing.value->>'hours' ~ '^[1-9][0-9]{0,8}$' AND timing.value->>'minutes' IS NULL
            THEN (timing.value->>'hours')::integer * interval '1 hour'
        END
    FROM public.synthetic_booked_items b
    JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
    JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
    CROSS JOIN LATERAL (SELECT d.definition->'timing' value) timing
    WHERE b.id=target AND public.synthetic_billing_scope(b.organization_id,b.branch_id)
      AND public.reception_permission('order.read') AND public.reception_permission('sample.read')
      AND public.reception_permission('patient.read')
      AND (public.reception_permission('worklist.read') OR public.reception_permission('result.read'))
      AND timing.value->>'startEvent'='ORDER_REGISTERED' AND timing.value->>'endEvent'='RESULT_ENTERED'
$$;
REVOKE ALL ON FUNCTION synthetic_result_due_at(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_result_due_at(uuid) TO lab_runtime;

-- Resolve demographics from the patient's revision at booking, never today's profile.
CREATE OR REPLACE FUNCTION synthetic_result_configuration(target uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT jsonb_build_object('definition',d.definition,'sex',patient.snapshot->>'sex',
        'birthDate',patient.snapshot->>'birthDate','bookedAt',o.created_at,'references',coalesce((
            SELECT jsonb_object_agg(r.id::text,r.definition)
            FROM public.test_draft_reference_pins pin JOIN public.reference_range_draft_revisions r
              ON (r.organization_id,r.id)=(pin.organization_id,pin.reference_revision)
            WHERE (pin.organization_id,pin.test_revision)=(b.organization_id,b.test_revision)
        ),'{}'::jsonb))
    FROM public.synthetic_booked_items b
    JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(b.organization_id,b.branch_id,b.order_id)
    JOIN public.clinical_draft_revisions d ON (d.organization_id,d.id)=(b.organization_id,b.test_revision)
    LEFT JOIN LATERAL (
        SELECT r.snapshot FROM public.patient_revisions r
        WHERE (r.organization_id,r.patient_id)=(o.organization_id,o.patient_id) AND r.recorded_at<=o.created_at
        ORDER BY r.version DESC LIMIT 1
    ) patient ON true
    WHERE b.id=target AND public.synthetic_billing_scope(b.organization_id,b.branch_id)
      AND public.reception_permission('result.read') AND public.reception_permission('order.read')
      AND public.reception_permission('sample.read') AND public.reception_permission('patient.read')
$$;
