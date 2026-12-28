-- The selected scope and requested permission are constant within a statement.
-- Keep tenant and branch comparisons on each row and keep all write policies.
ALTER POLICY specimen_tracking ON synthetic_booked_specimens USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
    AND (SELECT public.valid_runtime_scope() AND public.reception_permission('sample.read'))
);

ALTER POLICY specimen_order_tracking ON synthetic_booked_orders USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
    AND (SELECT public.valid_runtime_scope() AND (public.reception_permission('sample.read')
        OR public.reception_permission('order.read') OR public.reception_permission('visit.read')))
);

ALTER POLICY read_history ON synthetic_specimen_events USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
    AND (SELECT public.valid_runtime_scope() AND public.reception_permission('sample.read'))
);
