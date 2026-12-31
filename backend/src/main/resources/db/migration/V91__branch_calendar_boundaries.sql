CREATE OR REPLACE FUNCTION operations_day(chosen date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 org uuid:=current_setting('lab.org')::uuid;
 site uuid:=current_setting('lab.branch')::uuid;
 zone_name text; first_at timestamptz; until_at timestamptz; data jsonb; details jsonb;
 invoices boolean:=public.reception_permission('invoice.read');
 cash boolean:=public.reception_permission('collections.read');
 tasks boolean:=public.reception_permission('worklist.read') AND public.reception_permission('order.read')
   AND public.reception_permission('sample.read') AND public.reception_permission('patient.read');
 results boolean:=public.reception_permission('result.read');
BEGIN
 IF (public.synthetic_billing_scope(org,site) AND public.reception_permission('dashboard.read')) IS NOT TRUE THEN
   RAISE insufficient_privilege;
 END IF;
 SELECT coalesce(b.timezone,c.timezone,'UTC') INTO STRICT zone_name FROM public.branches b
 LEFT JOIN public.organization_config c USING(organization_id) WHERE b.organization_id=org AND b.id=site;
 chosen:=coalesce(chosen,(now() AT TIME ZONE zone_name)::date);
 first_at:=chosen::timestamp AT TIME ZONE zone_name;
 until_at:=(chosen+1)::timestamp AT TIME ZONE zone_name;
 data:=jsonb_build_object('branchId',site,'date',chosen,'zone',zone_name);
 IF public.reception_permission('visit.read') AND public.reception_permission('patient.read') THEN
   SELECT data||jsonb_build_object('visits',count(*)) INTO data FROM public.synthetic_booked_visits
    WHERE organization_id=org AND branch_id=site AND created_at>=first_at AND created_at<until_at;
 END IF;
 IF public.reception_permission('report.read') THEN
   SELECT data||jsonb_build_object('releasedReports',count(*)) INTO data FROM public.synthetic_reports
    WHERE organization_id=org AND branch_id=site AND released_at>=first_at AND released_at<until_at AND state='RELEASED';
 END IF;
 IF invoices OR cash THEN
   SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('currency',currency,
     'billed',CASE WHEN invoices THEN billed::text END,'collected',CASE WHEN cash THEN paid::text END,
     'refunded',CASE WHEN cash THEN refunded::text END,'net',CASE WHEN cash THEN (paid-refunded)::text END,
     'outstanding',CASE WHEN invoices AND cash THEN balance::text END)) ORDER BY currency),'[]') INTO details
   FROM (SELECT currency,
     sum(CASE WHEN business_date=chosen AND kind IN ('INVOICE','ADJUSTMENT','CANCELLATION') THEN amount ELSE 0 END) billed,
     sum(CASE WHEN business_date=chosen AND kind='RECEIPT' THEN amount ELSE 0 END) paid,
     sum(CASE WHEN business_date=chosen AND kind='REFUND' THEN amount ELSE 0 END) refunded,
     sum(CASE WHEN kind='RECEIPT' THEN -amount ELSE amount END) balance
     FROM public.synthetic_financial_documents WHERE organization_id=org AND branch_id=site
     AND business_date<=chosen AND ((invoices AND kind IN ('INVOICE','ADJUSTMENT','CANCELLATION'))
       OR (cash AND kind IN ('RECEIPT','REFUND'))) GROUP BY currency) ledger;
   data:=data||jsonb_build_object('money',details);
 END IF;
 IF public.reception_permission('sample.read') AND public.reception_permission('order.read') THEN
   SELECT data||jsonb_build_object('pendingSamples',count(*)) INTO data
   FROM public.synthetic_booked_specimens s
   JOIN LATERAL (SELECT state FROM public.synthetic_specimen_events e WHERE e.organization_id=org AND e.branch_id=site
     AND e.specimen_id=s.id ORDER BY version DESC LIMIT 1) last_event ON true
   WHERE s.organization_id=org AND s.branch_id=site AND s.created_at>=first_at AND s.created_at<until_at
   AND last_event.state NOT IN ('PROCESSED','REJECTED') AND EXISTS(
     SELECT FROM public.synthetic_booked_specimen_links l JOIN public.synthetic_booked_items i
       USING(organization_id,branch_id,order_id,test_revision)
     WHERE l.organization_id=org AND l.branch_id=site AND l.specimen_id=s.id AND NOT EXISTS(
       SELECT FROM public.synthetic_booking_cancellations x WHERE x.organization_id=org AND x.branch_id=site
         AND x.order_id=i.order_id AND (x.item_id IS NULL OR x.item_id=i.id)));
 END IF;
 IF tasks THEN
   WITH queue AS (
    SELECT i.id, r.state, decision.action,public.synthetic_result_deadline(o.created_at,d.definition->'timing') deadline
    FROM public.synthetic_booked_items i JOIN public.synthetic_booked_orders o
      ON o.organization_id=org AND o.branch_id=site AND o.id=i.order_id
    JOIN public.clinical_draft_revisions d ON d.organization_id=org AND d.id=i.test_revision
    LEFT JOIN LATERAL (SELECT id,state FROM public.synthetic_result_revisions t WHERE t.organization_id=org
      AND t.branch_id=site AND t.item_id=i.id ORDER BY revision DESC LIMIT 1) r ON true
    LEFT JOIN LATERAL (SELECT action FROM public.synthetic_clinical_decisions a WHERE a.organization_id=org
      AND a.branch_id=site AND a.result_id=r.id AND action IN ('RETURN','AMEND','AUTHORIZE')
      ORDER BY recorded_at DESC,id DESC LIMIT 1) decision ON true
    WHERE i.organization_id=org AND i.branch_id=site AND o.created_at>=first_at AND o.created_at<until_at
     AND NOT EXISTS(SELECT FROM public.synthetic_booking_cancellations x WHERE x.organization_id=org
       AND x.branch_id=site AND x.order_id=i.order_id AND (x.item_id IS NULL OR x.item_id=i.id)))
   SELECT data||jsonb_strip_nulls(jsonb_build_object(
     'pendingTests',count(*) FILTER(WHERE state IS DISTINCT FROM 'SUBMITTED' OR action IN ('RETURN','AMEND')),
     'pendingApprovals',CASE WHEN results THEN count(*) FILTER(WHERE state='SUBMITTED' AND action IS NULL) END,
     'overdueTests',count(*) FILTER(WHERE action IS DISTINCT FROM 'AUTHORIZE' AND deadline<now()))) INTO data FROM queue;
 END IF;
 RETURN data;
END $$;
