-- Release staff need no clinical verification privilege.
CREATE FUNCTION synthetic_release_queue(search text,start_at integer) RETURNS TABLE(task jsonb)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('item',i.id,'order',o.id,'patientName',p.full_name,'patientNumber',p.patient_no,
   'testName',i.service_name,'result',r.id,'revision',r.revision,'samples',r.evidence->'specimens',
   'eligibility',public.synthetic_clinical_eligibility(i.id,r.id))
 FROM public.synthetic_clinical_decisions d
 JOIN public.synthetic_booked_items i ON (i.organization_id,i.branch_id,i.id)=(d.organization_id,d.branch_id,d.item_id)
 JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(i.organization_id,i.branch_id,i.order_id)
 JOIN public.synthetic_result_revisions r ON (r.organization_id,r.branch_id,r.id)=(d.organization_id,d.branch_id,d.result_id)
 JOIN public.patients p ON (p.organization_id,p.id)=(o.organization_id,o.patient_id)
 WHERE d.action='AUTHORIZE' AND public.synthetic_clinical_can_read(d.organization_id,d.branch_id)
 AND public.reception_permission('report.release') AND public.reception_permission('report.read')
 AND NOT EXISTS(SELECT FROM public.synthetic_result_revisions n
    WHERE (n.organization_id,n.branch_id,n.item_id)=(i.organization_id,i.branch_id,i.id) AND n.revision>r.revision)
 AND (search='' OR starts_with(lower(p.full_name),search) OR lower(p.patient_no)=search OR o.id::text=search
  OR starts_with(lower(i.service_name),search) OR EXISTS(SELECT FROM jsonb_array_elements(r.evidence->'specimens') e
   WHERE lower(e->>'sampleNumber')=search OR e->>'specimen'=search))
 ORDER BY o.urgent DESC,d.recorded_at DESC,i.id LIMIT 25 OFFSET start_at
$$;
REVOKE ALL ON FUNCTION synthetic_release_queue(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_release_queue(text,integer) TO lab_runtime;
