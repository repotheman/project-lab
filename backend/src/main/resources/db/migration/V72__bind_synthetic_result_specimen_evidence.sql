CREATE OR REPLACE FUNCTION verify_synthetic_result_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    target_order uuid;
    previous public.synthetic_result_revisions%ROWTYPE;
    current_specimens jsonb;
BEGIN
    SELECT b.order_id INTO STRICT target_order FROM public.synthetic_booked_items b
    WHERE (b.organization_id,b.branch_id,b.id,b.test_revision)=
        (NEW.organization_id,NEW.branch_id,NEW.item_id,NEW.test_revision);
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id||'/'||NEW.branch_id||'/'||target_order,660));
    SELECT * INTO previous FROM public.synthetic_result_revisions r
    WHERE (r.organization_id,r.branch_id,r.item_id)=(NEW.organization_id,NEW.branch_id,NEW.item_id)
    ORDER BY revision DESC LIMIT 1;
    IF NEW.revision<>coalesce(previous.revision,0)+1 OR previous.state='SUBMITTED'
        OR (NEW.state='SUBMITTED' AND previous.id IS NULL) THEN
        RAISE serialization_failure;
    END IF;
    SELECT jsonb_agg(jsonb_build_object('requirement',s.requirement,'specimen',s.specimen,'state',s.state,
        'sampleNumber',s.sample_number,'entryAllowed',s.entry_allowed,'submitAllowed',s.submit_allowed) ORDER BY s.requirement)
    INTO current_specimens
    FROM public.synthetic_result_specimens(target_order,NEW.item_id) s
    HAVING bool_and(s.entry_allowed AND (NEW.state<>'SUBMITTED' OR s.submit_allowed));
    IF current_specimens IS NULL OR current_specimens IS DISTINCT FROM NEW.evidence->'specimens' THEN
        RAISE check_violation;
    END IF;
    IF NEW.state='SUBMITTED' AND (
        (SELECT jsonb_agg(e->'specimen' ORDER BY e->>'requirement') FROM jsonb_array_elements(current_specimens) e)
        IS DISTINCT FROM
        (SELECT jsonb_agg(e->'specimen' ORDER BY e->>'requirement')
         FROM jsonb_array_elements(previous.evidence->'specimens') e)
        OR NEW.evidence->'manual' IS DISTINCT FROM previous.evidence->'manual'
        OR NEW.evidence->'observations' IS DISTINCT FROM previous.evidence->'observations'
    ) THEN RAISE check_violation; END IF;
    RETURN NEW;
END $$;
