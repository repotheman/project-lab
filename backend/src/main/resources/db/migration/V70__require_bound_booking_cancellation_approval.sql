-- Apply to future insertions only. Historical postings and completed replay records stay intact.
CREATE OR REPLACE FUNCTION verify_synthetic_booking_approval_use() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    evidence public.synthetic_financial_approvals%ROWTYPE;
    submitter uuid;
BEGIN
    SELECT * INTO evidence FROM public.synthetic_financial_approvals a
    WHERE (a.organization_id,a.branch_id,a.id)=(NEW.organization_id,NEW.branch_id,NEW.approval);
    IF NOT FOUND OR evidence.booking_order IS NULL THEN
        RAISE insufficient_privilege USING MESSAGE='FINANCE_APPROVAL_REQUIRED';
    END IF;
    SELECT t.membership_id INTO submitter FROM public.auth_tickets t
    WHERE t.id=nullif(current_setting('lab.ticket',true),'')::uuid AND t.user_id=NEW.actor_id
      AND (t.organization_id,t.branch_id)=(NEW.organization_id,NEW.branch_id)
      AND t.revision=nullif(current_setting('lab.revision',true),'')::uuid;
    IF evidence.booking_order IS DISTINCT FROM NEW.order_id OR evidence.booking_item IS DISTINCT FROM NEW.item_id
      OR evidence.submitter_membership IS DISTINCT FROM submitter
      OR public.access_same_person(NEW.organization_id,evidence.issuer_membership,submitter)
    THEN RAISE insufficient_privilege USING MESSAGE='BOOKING_APPROVAL_WRONG_SUBMITTER'; END IF;
    IF NOT EXISTS (
        SELECT FROM public.memberships m
        JOIN public.users u ON u.id=m.user_id AND u.active
        CROSS JOIN LATERAL public.available_scopes(m.user_id,m.id,NEW.branch_id) scope
        WHERE m.organization_id=NEW.organization_id AND m.id=evidence.issuer_membership AND m.active
          AND 'invoice.cancel.approve'=ANY(scope.grants)
    ) THEN RAISE insufficient_privilege USING MESSAGE='BOOKING_APPROVAL_AUTHORITY_REVOKED'; END IF;
    RETURN NEW;
END $$;

