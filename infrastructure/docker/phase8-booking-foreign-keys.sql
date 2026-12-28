-- Run as the fixture owner against the populated Phase 8 review clone.
BEGIN;
DO $$
BEGIN
    IF current_database() NOT IN ('phase8_final_review_v63','phase8_sprint_verify','phase8_sprint_restored')
        OR current_setting('port') <> '55489' THEN
        RAISE EXCEPTION 'Use the disposable populated Phase 8 review database';
    END IF;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;

CREATE FUNCTION pg_temp.expect_booking_fk(label text, statement text, expected regclass,
    constraint_name text DEFAULT NULL, alternative regclass DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
    EXECUTE statement;
    RAISE EXCEPTION '% did not reject the invalid relationship', label;
EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS actual = CONSTRAINT_NAME;
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conname=actual AND contype='f' AND confrelid IN (expected,alternative))
       OR (constraint_name IS NOT NULL AND actual<>constraint_name) THEN
        RAISE EXCEPTION '% failed on unexpected constraint %', label, actual;
    END IF;
    RAISE NOTICE 'PASS % (%)', label, actual;
END $$;

SELECT pg_temp.expect_booking_fk('Organization and branch', $q$
    INSERT INTO synthetic_booking_sites (organization_id,branch_id,sample_prefix)
    SELECT org.id, branch.id, 'SYNFK' FROM organizations org CROSS JOIN branches branch
    WHERE org.id<>branch.organization_id LIMIT 1
$q$, 'branches');

INSERT INTO patients (id,organization_id,patient_no,full_name,birth_date,created_by)
SELECT gen_random_uuid(), o.id, 'SYN-FK-'||gen_random_uuid(), 'Synthetic foreign patient', DATE '1990-01-01', p.created_by
FROM organizations o CROSS JOIN patients p
WHERE o.id<>p.organization_id LIMIT 1;

SELECT pg_temp.expect_booking_fk('Cross-tenant patient on visit', $q$
    INSERT INTO synthetic_booked_visits (organization_id,branch_id,id,patient_id,created_by)
    SELECT v.organization_id,v.branch_id,gen_random_uuid(),p.id,v.created_by
    FROM synthetic_booked_visits v JOIN patients p ON p.organization_id<>v.organization_id
    LIMIT 1
$q$, 'patients');

SELECT pg_temp.expect_booking_fk('Visit patient mismatch on order', $q$
    UPDATE synthetic_booked_orders o SET patient_id=p.id FROM patients p
    WHERE o.ctid=(SELECT ctid FROM synthetic_booked_orders LIMIT 1)
        AND p.organization_id=o.organization_id AND p.id<>o.patient_id
$q$, 'synthetic_booked_visits');

SELECT pg_temp.expect_booking_fk('Nonexistent order for order item', $q$
    INSERT INTO synthetic_booked_items
        (organization_id,branch_id,order_id,invoice_id,test_revision,service_name)
    SELECT organization_id,branch_id,gen_random_uuid(),invoice_id,test_revision,service_name
    FROM synthetic_booked_items LIMIT 1
$q$, 'synthetic_booked_orders', NULL, 'synthetic_invoices');

SELECT pg_temp.expect_booking_fk('Incorrect invoice on same-branch order item', $q$
    UPDATE synthetic_booked_items b SET invoice_id=i.document_id FROM synthetic_financial_line_services i
    WHERE b.ctid=(SELECT ctid FROM synthetic_booked_items LIMIT 1)
        AND (b.organization_id,b.branch_id,b.test_revision)=(i.organization_id,i.branch_id,i.test_revision)
        AND b.invoice_id<>i.document_id
$q$, 'synthetic_invoices', 'synthetic_booked_item_order_invoice');

SELECT pg_temp.expect_booking_fk('Invalid configuration revision on order item', $q$
    INSERT INTO synthetic_booked_items
        (organization_id,branch_id,order_id,invoice_id,test_revision,service_name)
    SELECT organization_id,branch_id,order_id,invoice_id,gen_random_uuid(),service_name
    FROM synthetic_booked_items LIMIT 1
$q$, 'synthetic_financial_line_services');

SELECT pg_temp.expect_booking_fk('Unknown financial order identity on invoice', $q$
    UPDATE synthetic_invoices SET order_id=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_invoices LIMIT 1)
$q$, 'synthetic_invoice_orders');

SELECT pg_temp.expect_booking_fk('Financial line covers a service outside its document', $q$
    UPDATE synthetic_financial_line_services s SET line_position=s.line_position+1000000
    WHERE s.ctid=(SELECT ctid FROM synthetic_financial_line_services LIMIT 1)
$q$, 'synthetic_financial_lines');

SELECT pg_temp.expect_booking_fk('Unknown source estimate revision on conversion', $q$
    UPDATE synthetic_booking_conversions SET estimate_revision=estimate_revision+1000000
    WHERE ctid=(SELECT ctid FROM synthetic_booking_conversions LIMIT 1)
$q$, 'reception_estimate_revisions');

SELECT pg_temp.expect_booking_fk('Invoice assigned to the wrong branch', $q$
    INSERT INTO synthetic_booked_items
        (organization_id,branch_id,order_id,invoice_id,test_revision,service_name)
    SELECT b.organization_id,site.id,b.order_id,b.invoice_id,b.test_revision,b.service_name
    FROM synthetic_booked_items b JOIN branches site ON site.organization_id=b.organization_id
    WHERE site.id<>b.branch_id LIMIT 1
$q$, 'synthetic_financial_line_services', NULL, 'synthetic_invoices');

SELECT pg_temp.expect_booking_fk('Same-tenant wrong patient on estimate conversion', $q$
    UPDATE synthetic_booking_conversions c SET patient_id=p.id FROM patients p
    WHERE c.ctid=(SELECT ctid FROM synthetic_booking_conversions LIMIT 1)
        AND p.organization_id=c.organization_id AND p.id<>c.patient_id
$q$, 'synthetic_booked_orders', 'synthetic_conversion_order_patient');

SELECT pg_temp.expect_booking_fk('Wrong container on specimen', $q$
    UPDATE synthetic_booked_specimens SET container_revision=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_booked_specimens LIMIT 1)
$q$, 'specimen_draft_container_pins');

SELECT pg_temp.expect_booking_fk('Specimen link points to a different order', $q$
    UPDATE synthetic_booked_specimen_links l SET specimen_id=s.id FROM synthetic_booked_specimens s
    WHERE l.ctid=(SELECT ctid FROM synthetic_booked_specimen_links LIMIT 1)
        AND (s.organization_id,s.branch_id)=(l.organization_id,l.branch_id) AND s.order_id<>l.order_id
$q$, 'synthetic_booked_specimens');

SELECT pg_temp.expect_booking_fk('Specimen link targets an unordered service', $q$
    UPDATE synthetic_booked_specimen_links SET test_revision=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_booked_specimen_links LIMIT 1)
$q$, 'synthetic_booked_items', NULL, 'synthetic_booking_requirements');

SELECT pg_temp.expect_booking_fk('Replacement from a different order', $q$
    UPDATE synthetic_booked_specimens child SET replaces_id=parent.id
    FROM synthetic_booked_specimens parent
    WHERE child.ctid=(SELECT ctid FROM synthetic_booked_specimens WHERE replaces_id IS NOT NULL LIMIT 1)
        AND (parent.organization_id,parent.branch_id)=(child.organization_id,child.branch_id)
        AND parent.order_id<>child.order_id AND parent.replaces_id IS NULL
        AND NOT EXISTS (SELECT FROM synthetic_booked_specimens WHERE replaces_id=parent.id)
$q$, 'synthetic_booked_specimens');

SELECT pg_temp.expect_booking_fk('Event references a specimen outside its order', $q$
    UPDATE synthetic_specimen_events e SET order_id=s.order_id FROM synthetic_booked_specimens s
    WHERE e.ctid=(SELECT ctid FROM synthetic_specimen_events WHERE prior_version IS NULL LIMIT 1)
        AND (s.organization_id,s.branch_id)=(e.organization_id,e.branch_id) AND s.order_id<>e.order_id
$q$, 'synthetic_booked_specimens');

SELECT pg_temp.expect_booking_fk('Label event without archived label', $q$
    UPDATE synthetic_specimen_label_events SET specimen_id=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_specimen_label_events LIMIT 1)
$q$, 'synthetic_specimen_labels');

SELECT pg_temp.expect_booking_fk('Cancellation item from a different order', $q$
    UPDATE synthetic_booking_cancellations c SET item_id=b.id FROM synthetic_booked_items b
    WHERE c.ctid=(SELECT ctid FROM synthetic_booking_cancellations LIMIT 1)
        AND (b.organization_id,b.branch_id)=(c.organization_id,c.branch_id) AND b.order_id<>c.order_id
$q$, 'synthetic_booked_items', 'synthetic_cancellation_order_item');

SELECT pg_temp.expect_booking_fk('Unknown cancellation approval', $q$
    UPDATE synthetic_booking_cancellations SET approval=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_booking_cancellations LIMIT 1)
$q$, 'synthetic_financial_approvals');

SELECT to_regclass('synthetic_estimate_successors') IS NOT NULL AS verify_successors \gset
\if :verify_successors
SELECT pg_temp.expect_booking_fk('Successor requires an issued source in its scope', $q$
    UPDATE synthetic_estimate_successors SET source_estimate=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_estimate_successors LIMIT 1)
$q$, 'synthetic_issued_estimates');

SELECT pg_temp.expect_booking_fk('Successor requires an issued lineage root in its scope', $q$
    UPDATE synthetic_estimate_successors SET root_estimate=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_estimate_successors LIMIT 1)
$q$, 'synthetic_issued_estimates');

SELECT pg_temp.expect_booking_fk('Approval evidence binds the order to the invoice', $q$
    UPDATE synthetic_financial_approvals SET booking_order=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_financial_approvals
        WHERE booking_order IS NOT NULL AND booking_item IS NULL LIMIT 1)
$q$, 'synthetic_invoices', 'synthetic_booking_approval_order');

SELECT pg_temp.expect_booking_fk('Approval evidence binds the item to the order', $q$
    UPDATE synthetic_financial_approvals SET booking_item=gen_random_uuid()
    WHERE ctid=(SELECT ctid FROM synthetic_financial_approvals WHERE booking_item IS NOT NULL LIMIT 1)
$q$, 'synthetic_booked_items', 'synthetic_booking_approval_item');

DO $$
DECLARE link synthetic_estimate_successors%ROWTYPE;
BEGIN
    SELECT l.* INTO STRICT link FROM synthetic_estimate_successors l
    JOIN synthetic_issued_estimates i USING (organization_id,branch_id,estimate_id)
    LIMIT 1;
    BEGIN
        INSERT INTO synthetic_estimate_successors
            (organization_id,branch_id,estimate_id,source_estimate,root_estimate,created_by)
        VALUES (link.organization_id,link.branch_id,link.source_estimate,link.estimate_id,
            link.root_estimate,link.created_by);
        RAISE EXCEPTION 'An issued source was reparented to its own successor';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS cannot create a cycle by reparenting an issued estimate';
    END;
END $$;
\endif

SET LOCAL ROLE lab_runtime;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
       OR EXISTS (SELECT FROM synthetic_booked_orders)
       OR EXISTS (SELECT FROM synthetic_booked_specimens)
       OR EXISTS (SELECT FROM synthetic_specimen_labels)
       OR EXISTS (SELECT FROM synthetic_invoices)
       OR has_table_privilege(current_user,'synthetic_financial_approvals','INSERT')
       OR has_table_privilege(current_user,'synthetic_booked_orders','UPDATE') THEN
        RAISE EXCEPTION 'Runtime access escaped the missing-context and mutation restrictions';
    END IF;
    RAISE NOTICE 'PASS restricted runtime role and empty reads without tenant context';
END $$;
\if :verify_successors
DO $$
BEGIN
    IF EXISTS (SELECT FROM synthetic_estimate_successors)
       OR has_table_privilege(current_user,'synthetic_estimate_successors','UPDATE')
       OR has_table_privilege(current_user,'synthetic_estimate_successors','DELETE') THEN
        RAISE EXCEPTION 'Runtime access escaped successor isolation or immutability';
    END IF;
    RAISE NOTICE 'PASS successor links are hidden without context and immutable to runtime';
END $$;
\endif
ROLLBACK;
