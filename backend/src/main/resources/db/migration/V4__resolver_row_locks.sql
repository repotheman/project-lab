-- PostgreSQL applies UPDATE visibility to SELECT FOR SHARE. No new value may be written.
CREATE POLICY resolver_lock ON organizations FOR UPDATE TO lab_resolver
 USING (true) WITH CHECK (false);

CREATE FUNCTION keep_replay_result() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.result_id IS NOT NULL OR NEW.result_id IS NULL THEN
    RAISE EXCEPTION 'Replay result already sealed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER seal_replay BEFORE UPDATE OF result_id ON idempotency_records
 FOR EACH ROW EXECUTE FUNCTION keep_replay_result();
