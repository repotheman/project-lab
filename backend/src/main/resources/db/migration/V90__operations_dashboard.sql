-- Read projections only. No new employee grants or assignment scopes.
INSERT INTO permissions(code) VALUES ('dashboard.read'),('jobs.read'),('jobs.retry'),('backup.read');
UPDATE access_permission_catalog SET assignable=true,requires_mfa=true,
 description='Inspect redacted branch audit history.' WHERE code='audit.read';
INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES ('dashboard.read','organization','Daily dashboard','Show authorized daily metrics.','ORDINARY','BRANCH',true,false),
 ('jobs.read','reporting','Monitor report jobs','Show scoped job status.','ORDINARY','BRANCH',true,false),
 ('jobs.retry','reporting','Retry failed reports','Retry own unchanged report after verification.','PROTECTED','BRANCH',true,true),
 ('backup.read','organization','Backup status','Inspect organization backup checks.','PROTECTED','ORGANIZATION',true,true);

CREATE TABLE backup_status(
 organization_id uuid NOT NULL REFERENCES organizations(id),
 checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 outcome text NOT NULL CHECK(outcome IN ('SUCCESS','FAILED')),
 completed_at timestamptz CHECK(completed_at<=checked_at),
 PRIMARY KEY(organization_id,checked_at),
 CHECK(outcome<>'SUCCESS' OR completed_at IS NOT NULL));
ALTER TABLE backup_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_status FORCE ROW LEVEL SECURITY;
CREATE POLICY operator_status ON backup_status TO lab_migrator USING(true) WITH CHECK(true);

CREATE TABLE synthetic_report_retries(
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, failed uuid NOT NULL, successor uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 250),
 PRIMARY KEY(organization_id,branch_id,failed), UNIQUE(organization_id,branch_id,successor),
 FOREIGN KEY(organization_id,branch_id,failed) REFERENCES synthetic_reports(organization_id,branch_id,id),
 FOREIGN KEY(organization_id,branch_id,successor) REFERENCES synthetic_reports(organization_id,branch_id,id));
ALTER TABLE synthetic_report_retries ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_report_retries FORCE ROW LEVEL SECURITY;
CREATE POLICY inspect ON synthetic_report_retries TO lab_migrator USING(true);
CREATE POLICY link_retry ON synthetic_report_retries FOR INSERT TO lab_runtime WITH CHECK(
 synthetic_billing_scope(organization_id,branch_id) AND reception_permission('jobs.retry')
 AND reception_permission('jobs.read') AND EXISTS(
 SELECT 1 FROM synthetic_reports f JOIN synthetic_reports n USING(organization_id,branch_id,actor,digest,order_id)
 WHERE f.id=failed AND n.id=successor AND f.state='FAILED' AND n.state='PENDING'
 AND f.organization_id=synthetic_report_retries.organization_id AND f.branch_id=synthetic_report_retries.branch_id
 AND f.actor=current_setting('lab.actor')::uuid AND f.snapshot=n.snapshot));
GRANT INSERT ON synthetic_report_retries TO lab_runtime;
CREATE INDEX daily_visits ON synthetic_booked_visits(organization_id,branch_id,created_at);
CREATE INDEX daily_documents ON synthetic_financial_documents(organization_id,branch_id,business_date);
CREATE INDEX scoped_jobs ON synthetic_reports(organization_id,branch_id,created_at DESC,id);
CREATE INDEX scoped_audit_day ON audit_events(organization_id,branch_id,created_at DESC,id);

CREATE FUNCTION operations_day(chosen date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
 first_at:=chosen AT TIME ZONE zone_name;
 until_at:=(chosen+1) AT TIME ZONE zone_name;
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
REVOKE ALL ON FUNCTION operations_day(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION operations_day(date) TO lab_runtime;

CREATE FUNCTION operations_monitor(panel text, since_at timestamptz, before_at timestamptz,
 person uuid, event_name text, target uuid, job_state text, start_at int)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 org_id uuid:=current_setting('lab.org')::uuid;
 site uuid:=current_setting('lab.branch')::uuid;
BEGIN
 IF public.synthetic_billing_scope(org_id,site) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF panel='audit' AND public.reception_permission('audit.read') THEN
   RETURN QUERY SELECT jsonb_build_object('id',id,'branchId',branch_id,'actorId',actor_id,'action',action,
     'entityType',entity_type,'entityId',entity_id,'correlationId',correlation_id,'at',created_at,'scope',target_scope)
   FROM public.audit_events WHERE organization_id=org_id
    AND ((branch_id=site AND target_scope='BRANCH') OR
      (target_scope='ORGANIZATION' AND EXISTS(SELECT FROM public.verify_organization_scope(
         current_setting('lab.ticket')::uuid,current_setting('lab.revision')::uuid,'audit.read'))))
    AND created_at>=since_at AND created_at<before_at AND (person IS NULL OR actor_id=person)
    AND (event_name IS NULL OR action=event_name) AND (target IS NULL OR entity_id=target)
   ORDER BY created_at DESC,id LIMIT 25 OFFSET start_at;
 ELSIF panel='jobs' AND public.reception_permission('jobs.read') THEN
   RETURN QUERY SELECT jsonb_build_object('id',r.id,'kind','REPORT','state',r.state,'attempts',r.attempts,
     'createdAt',r.created_at,'nextRun',q.next_run,'errorCode',coalesce(q.diagnostic,
      CASE WHEN r.state='FAILED' THEN 'REVIEW_REQUIRED' END),'successor',t.successor,
     'requester',r.actor=current_setting('lab.actor')::uuid)
   FROM public.synthetic_reports r LEFT JOIN public.synthetic_render_schedule q ON
     (q.organization_id,q.branch_id,q.report_id)=(r.organization_id,r.branch_id,r.id)
   LEFT JOIN public.synthetic_report_retries t ON
     (t.organization_id,t.branch_id,t.failed)=(r.organization_id,r.branch_id,r.id)
   WHERE r.organization_id=org_id AND r.branch_id=site AND (job_state IS NULL OR r.state=job_state)
   ORDER BY r.created_at DESC,r.id LIMIT 25 OFFSET start_at;
 ELSIF panel='backup' AND EXISTS(SELECT FROM public.verify_organization_scope(
    current_setting('lab.ticket')::uuid,current_setting('lab.revision')::uuid,'backup.read') v WHERE v.org=org_id) THEN
   RETURN QUERY SELECT jsonb_build_object('checkedAt',checked_at,'completedAt',completed_at,'outcome',outcome)
    FROM public.backup_status WHERE organization_id=org_id ORDER BY checked_at DESC LIMIT 1;
 ELSE RAISE insufficient_privilege;
 END IF;
END $$;
REVOKE ALL ON FUNCTION operations_monitor(text,timestamptz,timestamptz,uuid,text,uuid,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION operations_monitor(text,timestamptz,timestamptz,uuid,text,uuid,text,int) TO lab_runtime;
