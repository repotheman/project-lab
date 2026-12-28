CREATE TABLE synthetic_booking_cancellations (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    order_id uuid NOT NULL,
    item_id uuid,
    approval uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    creation_xid xid8 NOT NULL DEFAULT pg_current_xact_id() CHECK (creation_xid=pg_current_xact_id()),
    PRIMARY KEY (organization_id,branch_id,order_id),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES synthetic_booked_orders,
    FOREIGN KEY (organization_id,branch_id,item_id) REFERENCES synthetic_booked_items(organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,approval) REFERENCES synthetic_financial_approvals,
    FOREIGN KEY (organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);
ALTER TABLE synthetic_booking_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_booking_cancellations FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON synthetic_booking_cancellations TO lab_runtime;
CREATE POLICY inspect ON synthetic_booking_cancellations FOR SELECT TO lab_migrator USING (true);
CREATE POLICY cancellation_read ON synthetic_booking_cancellations FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id)
    AND (reception_permission('order.read') OR reception_permission('sample.read') OR reception_permission('order.cancel')));
CREATE POLICY cancellation_write ON synthetic_booking_cancellations FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('order.read')
    AND reception_permission('invoice.read') AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid
    AND EXISTS (SELECT FROM verify_fresh_totp_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
        nullif(current_setting('lab.revision',true),'')::uuid,'order.cancel',300,false))
    AND (item_id IS NULL OR EXISTS (
        SELECT FROM synthetic_booked_items b WHERE (b.organization_id,b.branch_id,b.order_id,b.id)=
            (synthetic_booking_cancellations.organization_id,synthetic_booking_cancellations.branch_id,
             synthetic_booking_cancellations.order_id,synthetic_booking_cancellations.item_id)
    ))
);

CREATE OR REPLACE FUNCTION block_uncoordinated_booking_invoice_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.kind='CANCELLATION' AND EXISTS (
        SELECT FROM public.synthetic_invoices i
        JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=
            (i.organization_id,i.branch_id,i.order_id)
        WHERE (i.organization_id,i.branch_id,i.id)=(NEW.organization_id,NEW.branch_id,NEW.invoice_id)
          AND NOT EXISTS (SELECT FROM public.synthetic_booking_cancellations c WHERE
            (c.organization_id,c.branch_id,c.order_id,c.approval)=(o.organization_id,o.branch_id,o.id,NEW.approval)
            AND c.item_id IS NULL AND c.creation_xid=pg_current_xact_id())
    ) THEN RAISE check_violation USING MESSAGE='SYNTHETIC_BOOKING_CANCELLATION_REQUIRES_COORDINATION';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION verify_synthetic_booking_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM public.synthetic_invoices i JOIN public.synthetic_invoice_events e
            ON (e.organization_id,e.branch_id,e.invoice_id)=(i.organization_id,i.branch_id,i.id)
        WHERE (i.organization_id,i.branch_id,i.order_id,e.approval)=
            (NEW.organization_id,NEW.branch_id,NEW.order_id,NEW.approval)
        AND ((NEW.item_id IS NULL AND e.kind='CANCELLATION') OR
            (NEW.item_id IS NOT NULL AND e.kind='ADJUSTMENT' AND EXISTS (
                SELECT FROM public.synthetic_booked_items b JOIN public.synthetic_financial_lines l
                    ON (l.organization_id,l.branch_id,l.document_id,l.test_revision)=
                        (b.organization_id,b.branch_id,b.invoice_id,b.test_revision)
                WHERE (b.organization_id,b.branch_id,b.order_id,b.id)=
                    (NEW.organization_id,NEW.branch_id,NEW.order_id,NEW.item_id)
                  AND b.group_revision IS NULL AND l.position=e.line_position AND e.amount=-l.total
            )))
    ) THEN RAISE check_violation USING MESSAGE='SYNTHETIC_CANCELLATION_REQUIRES_FINANCIAL_EVIDENCE';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_booking_cancellation() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER synthetic_cancellation_complete AFTER INSERT ON synthetic_booking_cancellations
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_synthetic_booking_cancellation();

-- A shared pending specimen remains usable when a different associated item survives.
CREATE FUNCTION synthetic_specimen_cancelled(org uuid,site uuid,sample uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT public.synthetic_billing_scope(org,site) AND EXISTS (
        SELECT FROM public.synthetic_booked_specimens s
        JOIN public.synthetic_booking_cancellations c ON (c.organization_id,c.branch_id,c.order_id)=
            (s.organization_id,s.branch_id,s.order_id)
        WHERE (s.organization_id,s.branch_id,s.id)=(org,site,sample)
          AND (c.item_id IS NULL OR NOT EXISTS (
            SELECT FROM public.synthetic_booked_specimen_links l JOIN public.synthetic_booked_items b
              ON (b.organization_id,b.branch_id,b.order_id,b.test_revision)=
                (l.organization_id,l.branch_id,l.order_id,l.test_revision)
            WHERE (l.organization_id,l.branch_id,l.specimen_id)=(org,site,sample) AND b.id<>c.item_id
          ))
    )
$$;
REVOKE ALL ON FUNCTION synthetic_specimen_cancelled(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_specimen_cancelled(uuid,uuid,uuid) TO lab_runtime;
CREATE POLICY active_specimen_event ON synthetic_specimen_events AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (NOT synthetic_specimen_cancelled(organization_id,branch_id,specimen_id));

CREATE FUNCTION booking_has_specimen_work(target_order uuid,target_item uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT NOT public.reception_permission('order.cancel') OR EXISTS (
        SELECT FROM public.synthetic_specimen_events e
        WHERE e.order_id=target_order AND e.version>1 AND public.synthetic_billing_scope(e.organization_id,e.branch_id)
          AND (target_item IS NULL OR EXISTS (
            SELECT FROM public.synthetic_booked_specimen_links l JOIN public.synthetic_booked_items b
            ON (b.organization_id,b.branch_id,b.order_id,b.test_revision)=(l.organization_id,l.branch_id,l.order_id,l.test_revision)
            WHERE (l.organization_id,l.branch_id,l.order_id,l.specimen_id,b.id)=
                (e.organization_id,e.branch_id,e.order_id,e.specimen_id,target_item)
          ))
    )
$$;
REVOKE ALL ON FUNCTION booking_has_specimen_work(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION booking_has_specimen_work(uuid,uuid) TO lab_runtime;

CREATE FUNCTION serialize_specimen_order_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.version>1 THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id||'/'||NEW.branch_id||'/'||NEW.order_id,660));
        IF public.synthetic_specimen_cancelled(NEW.organization_id,NEW.branch_id,NEW.specimen_id)
        THEN RAISE check_violation USING MESSAGE='SYNTHETIC_SPECIMEN_CANCELLED';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION serialize_specimen_order_lifecycle() FROM PUBLIC;
CREATE TRIGGER synthetic_specimen_lifecycle_lock BEFORE INSERT ON synthetic_specimen_events
    FOR EACH ROW EXECUTE FUNCTION serialize_specimen_order_lifecycle();
