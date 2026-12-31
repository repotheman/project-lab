-- No automatic role grants or delegation scopes.
INSERT INTO permissions(code) VALUES ('report.print'),('report.download'),('report.template.manage'),('report.release'),('report.amend');
UPDATE access_permission_catalog SET classification='ORDINARY',assignable=true,
 description='Read scoped synthetic report history.' WHERE code='report.read';
INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
SELECT code,'reporting',label,label||' for isolated synthetic reporting.',
 CASE WHEN protected THEN 'PROTECTED' ELSE 'ORDINARY' END,
 CASE WHEN code='report.template.manage' THEN 'EITHER' ELSE 'BRANCH' END,true,protected
FROM (VALUES ('report.print','Print reports',false),('report.download','Download reports',false),
 ('report.template.manage','Manage report templates',true),('report.release','Release reports',true),
 ('report.amend','Amend reports',true)) AS p(code,label,protected);

CREATE TABLE synthetic_report_templates (
 organization_id uuid NOT NULL REFERENCES organizations, branch_id uuid,
 id uuid NOT NULL DEFAULT gen_random_uuid(), version bigint GENERATED ALWAYS AS IDENTITY,
 layout jsonb NOT NULL, actor uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,id), FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
 FOREIGN KEY(organization_id,actor) REFERENCES memberships(organization_id,user_id)
);
CREATE INDEX report_templates_latest ON synthetic_report_templates(organization_id,branch_id,version DESC);
CREATE TABLE synthetic_reports (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 template_id uuid NOT NULL, previous uuid, reason text, actor uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), number bigint GENERATED ALWAYS AS IDENTITY,
 snapshot jsonb NOT NULL, intent text NOT NULL, digest text NOT NULL,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','FAILED','RELEASED')),
 lease uuid, expires timestamptz, attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 released_at timestamptz, sha256 text, bytes int,
 PRIMARY KEY(organization_id,branch_id,id), UNIQUE(organization_id,branch_id,order_id,id),
 FOREIGN KEY(organization_id,branch_id,order_id) REFERENCES synthetic_booked_orders,
 FOREIGN KEY(organization_id,template_id) REFERENCES synthetic_report_templates,
 FOREIGN KEY(organization_id,actor) REFERENCES memberships(organization_id,user_id),
 FOREIGN KEY(organization_id,branch_id,order_id,previous) REFERENCES synthetic_reports(organization_id,branch_id,order_id,id),
 CHECK(previous IS NULL OR (reason IS NOT NULL AND length(trim(reason)) BETWEEN 1 AND 500)),
 CHECK((state='RELEASED')=(released_at IS NOT NULL AND sha256 IS NOT NULL AND bytes IS NOT NULL AND bytes>0))
);
CREATE UNIQUE INDEX report_distinct_intent ON synthetic_reports(organization_id,branch_id,intent) WHERE state<>'FAILED';
CREATE UNIQUE INDEX report_one_amendment ON synthetic_reports(organization_id,branch_id,previous) WHERE state<>'FAILED';
CREATE INDEX report_search ON synthetic_reports(organization_id,branch_id,created_at DESC,id);
ALTER TABLE synthetic_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_reports FORCE ROW LEVEL SECURITY;
ALTER TABLE synthetic_report_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_report_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY report_owner ON synthetic_reports TO lab_migrator USING(true);
CREATE POLICY template_owner ON synthetic_report_templates TO lab_migrator USING(true);
CREATE POLICY report_reader ON synthetic_reports FOR SELECT TO lab_runtime USING(
 synthetic_billing_scope(organization_id,branch_id) AND reception_permission('report.read'));
CREATE POLICY report_insert ON synthetic_reports FOR INSERT TO lab_runtime WITH CHECK(
 synthetic_clinical_can_read(organization_id,branch_id) AND reception_permission('report.release')
 AND (previous IS NULL OR reception_permission('report.amend')) AND state='PENDING' AND attempts=0);
CREATE POLICY report_update ON synthetic_reports FOR UPDATE TO lab_runtime USING(
 state='PENDING' AND synthetic_clinical_can_read(organization_id,branch_id) AND reception_permission('report.release')
 AND (previous IS NULL OR reception_permission('report.amend'))) WITH CHECK(synthetic_billing_scope(organization_id,branch_id));
CREATE POLICY template_read ON synthetic_report_templates FOR SELECT TO lab_runtime USING(
 synthetic_billing_scope(organization_id,coalesce(branch_id,nullif(current_setting('lab.branch',true),'')::uuid))
 AND (reception_permission('report.template.manage') OR reception_permission('report.release')));
CREATE POLICY template_write ON synthetic_report_templates FOR INSERT TO lab_runtime WITH CHECK(
 synthetic_billing_scope(organization_id,coalesce(branch_id,nullif(current_setting('lab.branch',true),'')::uuid))
 AND reception_permission('report.template.manage') AND (branch_id IS NOT NULL OR
 EXISTS(SELECT FROM verify_organization_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
 nullif(current_setting('lab.revision',true),'')::uuid,'report.template.manage'))));
GRANT SELECT,INSERT ON synthetic_reports,synthetic_report_templates TO lab_runtime;
GRANT UPDATE(state,lease,expires,attempts,released_at,sha256,bytes) ON synthetic_reports TO lab_runtime;

CREATE FUNCTION synthetic_report_signer(target uuid, exact_result uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',d.id,'name',m.display_name,'time',d.recorded_at,
    'verification',d.verification_id,'qualification',d.qualification_evidence,'workflow',d.workflow_id)
 FROM public.synthetic_clinical_decisions d JOIN public.memberships m
 ON (m.organization_id,m.user_id)=(d.organization_id,d.actor)
 WHERE d.item_id=target AND d.result_id=exact_result AND d.action='AUTHORIZE'
 AND public.synthetic_clinical_can_read(d.organization_id,d.branch_id)
 AND public.reception_permission('report.release')
 AND (public.synthetic_clinical_eligibility(target,exact_result)->>'eligible')::boolean
$$;
REVOKE ALL ON FUNCTION synthetic_report_signer(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_report_signer(uuid,uuid) TO lab_runtime;


CREATE FUNCTION synthetic_report_input(target uuid,exact_result uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('item',i.id,'result',r.id,'revision',r.revision,'order',o.id,
 'patient',p.id,'name',p.full_name,'number',p.patient_no,'test',i.service_name,'testRevision',i.test_revision,
 'signer',s.signer,'values',r.evidence->'values','observations',r.evidence->'observations',
 'parameters',r.evidence#>'{configuration,definition,parameters}','samples',r.evidence->'specimens',
 'bookedAt',o.created_at,'demographics',jsonb_build_object('sex',r.evidence#>>'{configuration,sex}',
 'birthDate',r.evidence#>>'{configuration,birthDate}'),
 'count',(SELECT count(*) FROM public.synthetic_booked_items b
   WHERE (b.organization_id,b.branch_id,b.order_id)=(i.organization_id,i.branch_id,i.order_id)
   AND NOT EXISTS (SELECT FROM public.synthetic_booking_cancellations c
     WHERE (c.organization_id,c.branch_id,c.order_id)=(b.organization_id,b.branch_id,b.order_id)
     AND (c.item_id IS NULL OR c.item_id=b.id))),
 'paid',f.amount+coalesce((SELECT sum(CASE WHEN e.kind='RECEIPT' THEN -e.amount ELSE e.amount END)
   FROM public.synthetic_invoice_events e WHERE (e.organization_id,e.branch_id,e.invoice_id)=
     (i.organization_id,i.branch_id,i.invoice_id)),0)=0)
 FROM public.synthetic_booked_items i
 JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=(i.organization_id,i.branch_id,i.order_id)
 JOIN public.synthetic_financial_documents f ON (f.organization_id,f.branch_id,f.id)=(i.organization_id,i.branch_id,i.invoice_id)
 JOIN public.patients p ON (p.organization_id,p.id)=(i.organization_id,o.patient_id)
 JOIN public.synthetic_result_revisions r ON (r.organization_id,r.branch_id,r.item_id)=(i.organization_id,i.branch_id,i.id)
 CROSS JOIN LATERAL (SELECT public.synthetic_report_signer(i.id,r.id) signer OFFSET 0) s
 WHERE i.id=target AND r.id=exact_result AND s.signer IS NOT NULL
 AND NOT EXISTS (SELECT FROM public.synthetic_booking_cancellations c
   WHERE (c.organization_id,c.branch_id,c.order_id)=(i.organization_id,i.branch_id,i.order_id)
   AND (c.item_id IS NULL OR c.item_id=i.id))
$$;
REVOKE ALL ON FUNCTION synthetic_report_input(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_report_input(uuid,uuid) TO lab_runtime;

CREATE FUNCTION synthetic_report_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry jsonb;
BEGIN
 IF NOT EXISTS(SELECT FROM public.auth_tickets t WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid
   AND (t.organization_id,t.branch_id,t.user_id)=(NEW.organization_id,NEW.branch_id,NEW.actor))
 THEN RAISE insufficient_privilege; END IF;
 IF TG_OP='UPDATE' AND OLD.state<>'PENDING' THEN RAISE check_violation; END IF;
 IF TG_OP='INSERT' OR NEW.state='RELEASED' THEN
   IF NOT EXISTS(SELECT FROM public.verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
       nullif(current_setting('lab.revision',true),'')::uuid,'report.release',300,false))
      OR coalesce(jsonb_array_length(NEW.snapshot->'lines'),0)=0 THEN RAISE insufficient_privilege; END IF;
   FOR entry IN SELECT value FROM jsonb_array_elements(NEW.snapshot->'lines') LOOP
     IF (entry->>'order')::uuid IS DISTINCT FROM NEW.order_id OR
       public.synthetic_report_input((entry->>'item')::uuid,(entry->>'result')::uuid) IS DISTINCT FROM entry
       THEN RAISE check_violation USING MESSAGE='REPORT_INPUT_CHANGED'; END IF;
   END LOOP;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synthetic_report_guard() FROM PUBLIC;
CREATE TRIGGER synthetic_report_guard BEFORE INSERT OR UPDATE ON synthetic_reports
 FOR EACH ROW EXECUTE FUNCTION synthetic_report_guard();

