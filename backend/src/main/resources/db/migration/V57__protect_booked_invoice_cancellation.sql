CREATE FUNCTION synthetic_booking_owns_invoice(invoice uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT EXISTS (
        SELECT FROM public.synthetic_invoices i
        JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=
            (i.organization_id,i.branch_id,i.order_id)
        WHERE i.id=invoice AND public.synthetic_billing_scope(i.organization_id,i.branch_id)
          AND public.reception_permission('invoice.read')
    )
$$;
REVOKE ALL ON FUNCTION synthetic_booking_owns_invoice(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_booking_owns_invoice(uuid) TO lab_runtime;

CREATE FUNCTION block_uncoordinated_booking_invoice_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.kind='CANCELLATION' AND EXISTS (
        SELECT FROM public.synthetic_invoices i
        JOIN public.synthetic_booked_orders o ON (o.organization_id,o.branch_id,o.id)=
            (i.organization_id,i.branch_id,i.order_id)
        WHERE (i.organization_id,i.branch_id,i.id)=(NEW.organization_id,NEW.branch_id,NEW.invoice_id)
    ) THEN
        RAISE check_violation USING MESSAGE='SYNTHETIC_BOOKING_CANCELLATION_REQUIRES_COORDINATION';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION block_uncoordinated_booking_invoice_cancellation() FROM PUBLIC;
CREATE TRIGGER guard_booked_invoice_cancellation BEFORE INSERT ON synthetic_invoice_events
    FOR EACH ROW EXECUTE FUNCTION block_uncoordinated_booking_invoice_cancellation();
