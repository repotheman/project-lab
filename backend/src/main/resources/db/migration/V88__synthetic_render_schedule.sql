-- Only a fingerprint of the exact authorization context leaves auth_tickets.
CREATE TABLE synthetic_render_schedule (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, report_id uuid NOT NULL,
 proof bytea NOT NULL, next_run timestamptz, token uuid, diagnostic text,
 PRIMARY KEY(organization_id,branch_id,report_id),
 FOREIGN KEY(organization_id,branch_id,report_id) REFERENCES synthetic_reports
);
ALTER TABLE synthetic_render_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_render_schedule FORCE ROW LEVEL SECURITY;
CREATE POLICY scheduler_owner ON synthetic_render_schedule TO lab_migrator USING(true);
CREATE INDEX render_due ON synthetic_render_schedule(next_run,report_id) WHERE next_run IS NOT NULL;

CREATE FUNCTION synthetic_render_wake() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE evidence bytea;
BEGIN
 IF NEW.state<>'PENDING' THEN
   UPDATE public.synthetic_render_schedule SET next_run=NULL,token=NULL,
     diagnostic=CASE WHEN NEW.state='FAILED' THEN 'REVIEW_REQUIRED' END
   WHERE (organization_id,branch_id,report_id)=(NEW.organization_id,NEW.branch_id,NEW.id);
   RETURN NEW;
 END IF;
 SELECT sha256(convert_to(concat_ws('/',t.id,t.revision,extract(epoch from t.totp_verified_at),NEW.id),'UTF8'))
 INTO evidence FROM public.auth_tickets t WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid
 AND (t.organization_id,t.branch_id,t.user_id)=(NEW.organization_id,NEW.branch_id,NEW.actor);
 INSERT INTO public.synthetic_render_schedule AS q(organization_id,branch_id,report_id,proof,next_run,token)
 VALUES(NEW.organization_id,NEW.branch_id,NEW.id,evidence,
   coalesce(NEW.expires,clock_timestamp()+interval '10 seconds'),NEW.lease)
 ON CONFLICT(organization_id,branch_id,report_id) DO UPDATE SET
   proof=excluded.proof,token=NEW.lease,
   diagnostic=CASE WHEN NEW.lease IS NOT NULL THEN NULL
      WHEN NEW.attempts<OLD.attempts THEN 'MFA_REQUIRED' ELSE 'RETRY' END,
   next_run=CASE WHEN NEW.lease IS NOT NULL THEN NEW.expires
      WHEN NEW.attempts<OLD.attempts THEN NULL
      ELSE clock_timestamp()+make_interval(secs=>5*power(2,NEW.attempts)+random()*3) END;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION synthetic_render_wake() FROM PUBLIC;
CREATE TRIGGER synthetic_render_wake AFTER INSERT OR UPDATE ON synthetic_reports
 FOR EACH ROW EXECUTE FUNCTION synthetic_render_wake();

-- Installed without an executor. Only the isolated worker bootstrap grants EXECUTE.
CREATE FUNCTION claim_synthetic_render()
RETURNS TABLE(org uuid,site uuid,job uuid,lease uuid) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH candidate AS (
  SELECT organization_id,branch_id,report_id FROM public.synthetic_render_schedule
  WHERE next_run<=statement_timestamp() ORDER BY next_run,report_id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.synthetic_render_schedule q SET token=gen_random_uuid(),
   next_run=clock_timestamp()+interval '2 minutes'
 FROM candidate c WHERE (q.organization_id,q.branch_id,q.report_id)=(c.organization_id,c.branch_id,c.report_id)
 RETURNING q.organization_id,q.branch_id,q.report_id,q.token
$$;
REVOKE ALL ON FUNCTION claim_synthetic_render() FROM PUBLIC;

-- No credential, arbitrary query or client-supplied clinical content enters this interface.
CREATE FUNCTION synthetic_render_internal(org uuid,site uuid,job uuid,claim uuid,operation text,
 fresh_seconds integer,lock_seconds integer,checksum text,byte_count integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
 AS $$
DECLARE
 r public.synthetic_reports%ROWTYPE;
 t public.auth_tickets%ROWTYPE;
 q public.synthetic_render_schedule%ROWTYPE;
 current_template uuid;
 line jsonb;
 stale boolean;
 outcome text;
BEGIN
 IF operation IS NULL OR operation NOT IN ('LOAD','FINISH','ERROR') THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO q FROM public.synthetic_render_schedule
 WHERE (organization_id,branch_id,report_id,token)=(org,site,job,claim) AND next_run>clock_timestamp();
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.synthetic_reports WHERE (organization_id,branch_id,id)=(org,site,job);
 IF NOT FOUND OR r.state<>'PENDING' THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text||'/'||site::text||'/'||r.order_id::text,660));
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text,711));
 SELECT * INTO r FROM public.synthetic_reports WHERE (organization_id,branch_id,id)=(org,site,job) FOR UPDATE;
 SELECT * INTO q FROM public.synthetic_render_schedule
 WHERE (organization_id,branch_id,report_id,token)=(org,site,job,claim)
   AND next_run>clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR r.state<>'PENDING' THEN RETURN NULL; END IF;
 IF operation='LOAD' AND r.lease IS NOT NULL AND r.expires>clock_timestamp() THEN RETURN NULL; END IF;
 IF operation<>'LOAD' AND (r.lease IS DISTINCT FROM claim OR r.expires<=clock_timestamp()) THEN RETURN NULL; END IF;
 SELECT * INTO t FROM public.auth_tickets a
 WHERE (a.organization_id,a.branch_id,a.user_id)=(org,site,r.actor)
 AND sha256(convert_to(concat_ws('/',a.id,a.revision,extract(epoch from a.totp_verified_at),job),'UTF8'))=q.proof;
 IF t.id IS NULL OR t.locked OR t.expires_at<=clock_timestamp()
    OR t.last_activity<=clock_timestamp()-make_interval(secs=>least(lock_seconds,300))
    OR NOT EXISTS(SELECT FROM public.verify_fresh_totp_scope(t.id,t.revision,'report.release',fresh_seconds,false))
    OR (r.previous IS NOT NULL AND NOT EXISTS(SELECT FROM public.verify_fresh_totp_scope(
        t.id,t.revision,'report.amend',fresh_seconds,false))) THEN
    IF t.id IS NOT NULL AND r.lease=claim THEN
      PERFORM set_config('lab.ticket',t.id::text,true);
      UPDATE public.synthetic_reports SET lease=NULL,expires=NULL,attempts=attempts-1
        WHERE (organization_id,branch_id,id)=(org,site,job);
    END IF;
    UPDATE public.synthetic_render_schedule SET token=NULL,next_run=NULL,diagnostic='REAUTH_REQUIRED'
     WHERE (organization_id,branch_id,report_id)=(org,site,job);
    RETURN NULL;
 END IF;
 PERFORM set_config('lab.org',org::text,true),set_config('lab.branch',site::text,true),
   set_config('lab.actor',r.actor::text,true),set_config('lab.ticket',t.id::text,true),
   set_config('lab.revision',t.revision::text,true);
 IF NOT public.synthetic_report_write_scope(org,site) THEN
   UPDATE public.synthetic_render_schedule SET token=NULL,next_run=NULL,diagnostic='ACCESS_REQUIRED'
    WHERE (organization_id,branch_id,report_id)=(org,site,job);
   RETURN NULL;
 END IF;
 SELECT id INTO current_template FROM (
   SELECT DISTINCT ON (branch_id) id,branch_id,layout FROM public.synthetic_report_templates
   WHERE organization_id=org AND (branch_id IS NULL OR branch_id=site)
   ORDER BY branch_id,version DESC
 ) versions WHERE layout->>'mode'<>'INHERIT' ORDER BY branch_id NULLS LAST LIMIT 1;
 stale:=current_template IS DISTINCT FROM r.template_id OR
   r.snapshot->>'renderer' IS DISTINCT FROM 'jasper7-pdfbox3-v2';
 FOR line IN SELECT value FROM jsonb_array_elements(r.snapshot->'lines') LOOP
   IF public.synthetic_report_input((line->>'item')::uuid,(line->>'result')::uuid) IS DISTINCT FROM line
   THEN stale:=true; EXIT; END IF;
 END LOOP;
 IF stale OR (operation IN ('LOAD','ERROR') AND r.attempts>=3) THEN
   UPDATE public.synthetic_reports SET state='FAILED',lease=NULL,expires=NULL
    WHERE (organization_id,branch_id,id)=(org,site,job);
   outcome:=CASE WHEN stale THEN 'STALE' ELSE 'EXHAUSTED' END;
 ELSIF operation='LOAD' THEN
   UPDATE public.synthetic_reports SET lease=claim,expires=clock_timestamp()+interval '2 minutes',attempts=attempts+1
    WHERE (organization_id,branch_id,id)=(org,site,job);
   RETURN jsonb_build_object('snapshot',r.snapshot,'number',r.number);
 ELSIF operation='FINISH' THEN
   IF checksum IS NULL OR checksum !~ '^[a-f0-9]{64}$' OR byte_count IS NULL OR byte_count NOT BETWEEN 1 AND 32000000
     THEN RAISE invalid_parameter_value; END IF;
   UPDATE public.synthetic_reports SET state='RELEASED',sha256=checksum,bytes=byte_count,released_at=clock_timestamp()
    WHERE (organization_id,branch_id,id)=(org,site,job) AND expires>clock_timestamp();
   IF NOT FOUND THEN RETURN NULL; END IF;
   outcome:='RELEASE';
 ELSE
   UPDATE public.synthetic_reports SET lease=NULL,expires=NULL WHERE (organization_id,branch_id,id)=(org,site,job);
   outcome:='RETRY';
 END IF;
 INSERT INTO public.audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id)
 VALUES(org,site,r.actor,'SYNTHETIC_REPORT_WORKER_'||outcome,'report',job,claim);
 RETURN jsonb_build_object('outcome',outcome);
END $$;
REVOKE ALL ON FUNCTION synthetic_render_internal(uuid,uuid,uuid,uuid,text,integer,integer,text,integer) FROM PUBLIC;
CREATE FUNCTION synthetic_render_step(org uuid,site uuid,job uuid,claim uuid,operation text,
 fresh_seconds integer,lock_seconds integer,checksum text,byte_count integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE response jsonb;
BEGIN
 response:=public.synthetic_render_internal(org,site,job,claim,operation,fresh_seconds,lock_seconds,checksum,byte_count);
 PERFORM set_config('lab.org','',true),set_config('lab.branch','',true),set_config('lab.actor','',true),
   set_config('lab.ticket','',true),set_config('lab.revision','',true);
 RETURN response;
END $$;
REVOKE ALL ON FUNCTION synthetic_render_step(uuid,uuid,uuid,uuid,text,integer,integer,text,integer) FROM PUBLIC;

-- A missing database record can indicate a partial restore. Never remove such files.
CREATE FUNCTION synthetic_render_disposition(org uuid,site uuid,job uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT state FROM public.synthetic_reports WHERE (organization_id,branch_id,id)=(org,site,job)
$$;
REVOKE ALL ON FUNCTION synthetic_render_disposition(uuid,uuid,uuid) FROM PUBLIC;
