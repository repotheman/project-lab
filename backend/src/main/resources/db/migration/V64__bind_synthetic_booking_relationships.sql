-- Make order ownership explicit in the foreign keys, including for privileged imports.
ALTER TABLE synthetic_invoices
    ADD CONSTRAINT synthetic_invoice_order_identity UNIQUE (organization_id,branch_id,order_id,id);
ALTER TABLE synthetic_booked_items
    ADD CONSTRAINT synthetic_booked_item_order_invoice FOREIGN KEY (organization_id,branch_id,order_id,invoice_id)
        REFERENCES synthetic_invoices(organization_id,branch_id,order_id,id),
    ADD CONSTRAINT synthetic_booked_item_order_identity UNIQUE (organization_id,branch_id,order_id,id);
ALTER TABLE synthetic_booking_cancellations
    ADD CONSTRAINT synthetic_cancellation_order_item FOREIGN KEY (organization_id,branch_id,order_id,item_id)
        REFERENCES synthetic_booked_items(organization_id,branch_id,order_id,id);

ALTER TABLE synthetic_booked_orders
    ADD CONSTRAINT synthetic_booked_order_patient_identity UNIQUE (organization_id,branch_id,id,patient_id);
ALTER TABLE synthetic_booking_conversions
    ADD CONSTRAINT synthetic_conversion_order_patient FOREIGN KEY (organization_id,branch_id,order_id,patient_id)
        REFERENCES synthetic_booked_orders(organization_id,branch_id,id,patient_id);
