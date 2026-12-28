-- Transaction identifiers are issuance evidence. Restore must retain the original values.
ALTER TABLE synthetic_booked_visits DROP CONSTRAINT synthetic_booked_visits_creation_xid_check;
ALTER TABLE synthetic_booked_orders DROP CONSTRAINT synthetic_booked_orders_creation_xid_check;
ALTER TABLE synthetic_booking_cancellations DROP CONSTRAINT synthetic_booking_cancellations_creation_xid_check;

ALTER TABLE synthetic_booked_orders ADD COLUMN sealed boolean NOT NULL DEFAULT true;
ALTER TABLE synthetic_booked_orders ALTER COLUMN sealed SET DEFAULT false;
ALTER TABLE synthetic_booking_cancellations ADD COLUMN sealed boolean NOT NULL DEFAULT true;
ALTER TABLE synthetic_booking_cancellations ALTER COLUMN sealed SET DEFAULT false;

CREATE POLICY close_booking ON synthetic_booked_orders FOR UPDATE TO lab_migrator
    USING (NOT sealed) WITH CHECK (sealed);
CREATE POLICY close_cancellation ON synthetic_booking_cancellations FOR UPDATE TO lab_migrator
    USING (NOT sealed) WITH CHECK (sealed);
CREATE POLICY new_booking_open ON synthetic_booked_orders AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (NOT sealed);
CREATE POLICY new_cancellation_open ON synthetic_booking_cancellations AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (NOT sealed);

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['synthetic_booked_items','synthetic_booked_specimens',
        'synthetic_booked_specimen_links','synthetic_booking_conversions'] LOOP
        EXECUTE format('CREATE POLICY booking_still_open ON %1$I AS RESTRICTIVE FOR INSERT TO lab_runtime
            WITH CHECK (EXISTS (SELECT FROM synthetic_booked_orders o WHERE
                (o.organization_id,o.branch_id,o.id)=(%1$I.organization_id,%1$I.branch_id,%1$I.order_id)
                AND NOT o.sealed))',tab);
    END LOOP;
END $$;

CREATE FUNCTION close_synthetic_booking_transaction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF TG_TABLE_NAME='synthetic_booked_orders' THEN
        UPDATE public.synthetic_booked_orders SET sealed=true
        WHERE (organization_id,branch_id,id)=(NEW.organization_id,NEW.branch_id,NEW.id);
    ELSE
        UPDATE public.synthetic_booking_cancellations SET sealed=true
        WHERE (organization_id,branch_id,order_id)=(NEW.organization_id,NEW.branch_id,NEW.order_id);
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION close_synthetic_booking_transaction() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER zz_close_booked_order AFTER INSERT ON synthetic_booked_orders
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION close_synthetic_booking_transaction();
CREATE CONSTRAINT TRIGGER zz_close_booking_cancellation AFTER INSERT ON synthetic_booking_cancellations
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION close_synthetic_booking_transaction();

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
            AND c.item_id IS NULL AND NOT c.sealed AND c.creation_xid=pg_current_xact_id())
    ) THEN RAISE check_violation USING MESSAGE='SYNTHETIC_BOOKING_CANCELLATION_REQUIRES_COORDINATION';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION seal_synthetic_booking_transaction() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.creation_xid IS DISTINCT FROM pg_current_xact_id() THEN
        RAISE check_violation USING MESSAGE='SYNTHETIC_BOOKING_TRANSACTION_MISMATCH';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION seal_synthetic_booking_transaction() FROM PUBLIC;
CREATE TRIGGER seal_booked_visit BEFORE INSERT ON synthetic_booked_visits
    FOR EACH ROW EXECUTE FUNCTION seal_synthetic_booking_transaction();
CREATE TRIGGER seal_booked_order BEFORE INSERT ON synthetic_booked_orders
    FOR EACH ROW EXECUTE FUNCTION seal_synthetic_booking_transaction();
CREATE TRIGGER seal_booking_cancellation BEFORE INSERT ON synthetic_booking_cancellations
    FOR EACH ROW EXECUTE FUNCTION seal_synthetic_booking_transaction();
