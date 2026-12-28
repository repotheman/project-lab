ALTER TABLE synthetic_financial_approvals
    ADD COLUMN booking_order uuid,
    ADD COLUMN booking_item uuid,
    ADD COLUMN issuer_membership uuid,
    ADD COLUMN submitter_membership uuid,
    ADD CONSTRAINT synthetic_booking_approval_order
        FOREIGN KEY (organization_id,branch_id,booking_order,invoice_id)
        REFERENCES synthetic_invoices(organization_id,branch_id,order_id,id),
    ADD CONSTRAINT synthetic_booking_approval_item
        FOREIGN KEY (organization_id,branch_id,booking_order,booking_item)
        REFERENCES synthetic_booked_items(organization_id,branch_id,order_id,id),
    ADD FOREIGN KEY (organization_id,issuer_membership) REFERENCES memberships(organization_id,id),
    ADD FOREIGN KEY (organization_id,submitter_membership) REFERENCES memberships(organization_id,id),
    ADD CHECK (
        (num_nonnulls(booking_order,booking_item,issuer_membership,submitter_membership)=0)
        OR (num_nonnulls(booking_order,issuer_membership,submitter_membership)=3
            AND issuer_membership<>submitter_membership
            AND ((kind='CANCELLATION' AND booking_item IS NULL)
                 OR (kind='ADJUSTMENT' AND booking_item IS NOT NULL)))
    );

CREATE FUNCTION issue_synthetic_booking_approval(target_order uuid,target_item uuid,expected_version bigint,
    expected_amount numeric,submitter_login text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    ticket_id uuid := nullif(current_setting('lab.ticket',true),'')::uuid;
    context_revision uuid := nullif(current_setting('lab.revision',true),'')::uuid;
    organization uuid := nullif(current_setting('lab.org',true),'')::uuid;
    site uuid := nullif(current_setting('lab.branch',true),'')::uuid;
    issuer uuid;
    submitter uuid;
    invoice uuid;
    amount numeric;
    line integer;
    approval uuid := gen_random_uuid();
    permission text := CASE WHEN target_item IS NULL THEN 'invoice.cancel' ELSE 'invoice.correct' END;
    correction text := CASE WHEN target_item IS NULL THEN 'CANCELLATION' ELSE 'ADJUSTMENT' END;
BEGIN
    IF NOT public.synthetic_billing_scope(organization,site)
      OR NOT public.reception_permission('order.read') OR NOT public.reception_permission('invoice.read')
      OR NOT EXISTS (SELECT FROM public.synthetic_booking_sites s
            WHERE (s.organization_id,s.branch_id)=(organization,site))
      OR NOT EXISTS (SELECT FROM public.verify_fresh_totp_scope(ticket_id,context_revision,'order.cancel',300,false))
      OR NOT EXISTS (SELECT FROM public.verify_fresh_totp_scope(ticket_id,context_revision,permission,300,false))
    THEN RAISE insufficient_privilege; END IF;

    SELECT t.membership_id INTO STRICT issuer FROM public.auth_tickets t WHERE t.id=ticket_id;
    SELECT m.id INTO submitter FROM public.memberships m JOIN public.branch_memberships b
      ON (b.organization_id,b.membership_id)=(m.organization_id,m.id)
    WHERE m.organization_id=organization AND b.branch_id=site
      AND m.login=lower(btrim(submitter_login)) AND m.active;
    IF submitter IS NULL OR public.access_same_person(organization,issuer,submitter)
    THEN RAISE insufficient_privilege USING MESSAGE='BOOKING_APPROVAL_REQUIRES_DISTINCT_PEOPLE'; END IF;

    SELECT i.id,-d.amount INTO invoice,amount
    FROM public.synthetic_booked_orders o JOIN public.synthetic_invoices i
      ON (i.organization_id,i.branch_id,i.order_id)=(o.organization_id,o.branch_id,o.id)
    JOIN public.synthetic_financial_documents d ON (d.organization_id,d.branch_id,d.id)=(i.organization_id,i.branch_id,i.id)
    WHERE (o.organization_id,o.branch_id,o.id)=(organization,site,target_order)
      AND i.version=expected_version AND i.version=1
      AND NOT EXISTS (SELECT FROM public.synthetic_booking_cancellations c
        WHERE (c.organization_id,c.branch_id,c.order_id)=(organization,site,target_order));
    IF target_item IS NOT NULL THEN
        SELECT l.position,-l.total INTO line,amount FROM public.synthetic_booked_items b
        JOIN public.synthetic_financial_lines l ON (l.organization_id,l.branch_id,l.document_id,l.test_revision)=
          (b.organization_id,b.branch_id,b.invoice_id,b.test_revision)
        WHERE (b.organization_id,b.branch_id,b.order_id,b.id)=(organization,site,target_order,target_item)
          AND b.invoice_id=invoice AND b.group_revision IS NULL AND l.total>0;
    END IF;
    IF invoice IS NULL OR amount IS DISTINCT FROM expected_amount OR (target_item IS NOT NULL AND line IS NULL)
      OR public.booking_has_specimen_work(target_order,target_item)
    THEN RAISE serialization_failure USING MESSAGE='BOOKING_APPROVAL_TARGET_CHANGED'; END IF;

    INSERT INTO public.synthetic_financial_approvals
      (organization_id,branch_id,id,invoice_id,kind,invoice_version,amount,expires_at,line_position,
       booking_order,booking_item,issuer_membership,submitter_membership)
    VALUES (organization,site,approval,invoice,correction,expected_version,amount,
      clock_timestamp()+interval '5 minutes',line,target_order,target_item,issuer,submitter);
    RETURN approval;
END $$;
REVOKE ALL ON FUNCTION issue_synthetic_booking_approval(uuid,uuid,bigint,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_synthetic_booking_approval(uuid,uuid,bigint,numeric,text) TO lab_runtime;

CREATE FUNCTION verify_synthetic_booking_approval_use() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    evidence public.synthetic_financial_approvals%ROWTYPE;
    submitter uuid;
BEGIN
    SELECT * INTO evidence FROM public.synthetic_financial_approvals a
    WHERE (a.organization_id,a.branch_id,a.id)=(NEW.organization_id,NEW.branch_id,NEW.approval);
    IF evidence.booking_order IS NULL THEN RETURN NEW; END IF;
    SELECT t.membership_id INTO submitter FROM public.auth_tickets t
    WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid AND t.user_id=NEW.actor_id
      AND (t.organization_id,t.branch_id)=(NEW.organization_id,NEW.branch_id)
      AND t.revision=nullif(current_setting('lab.revision',true),'')::uuid;
    IF evidence.booking_order<>NEW.order_id OR evidence.booking_item IS DISTINCT FROM NEW.item_id
      OR evidence.submitter_membership IS DISTINCT FROM submitter
      OR public.access_same_person(NEW.organization_id,evidence.issuer_membership,submitter)
    THEN RAISE insufficient_privilege USING MESSAGE='BOOKING_APPROVAL_WRONG_SUBMITTER'; END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_booking_approval_use() FROM PUBLIC;
CREATE TRIGGER verify_synthetic_booking_approval_use BEFORE INSERT ON synthetic_booking_cancellations
    FOR EACH ROW EXECUTE FUNCTION verify_synthetic_booking_approval_use();

CREATE FUNCTION preserve_synthetic_booking_approval_purpose() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF EXISTS (
        SELECT FROM public.synthetic_financial_approvals a
        WHERE (a.organization_id,a.branch_id,a.id)=(NEW.organization_id,NEW.branch_id,NEW.approval)
          AND a.booking_order IS NOT NULL
          AND NOT EXISTS (
            SELECT FROM public.synthetic_booking_cancellations c
            WHERE (c.organization_id,c.branch_id,c.approval)=(a.organization_id,a.branch_id,a.id)
              AND c.order_id=a.booking_order AND c.item_id IS NOT DISTINCT FROM a.booking_item
              AND c.creation_xid=pg_current_xact_id() AND NOT c.sealed)
    ) THEN RAISE insufficient_privilege USING MESSAGE='BOOKING_APPROVAL_REQUIRES_COORDINATION'; END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION preserve_synthetic_booking_approval_purpose() FROM PUBLIC;
CREATE TRIGGER preserve_synthetic_booking_approval_purpose BEFORE INSERT ON synthetic_invoice_events
    FOR EACH ROW EXECUTE FUNCTION preserve_synthetic_booking_approval_purpose();
