-- A line and its covered services may only be written in the document's issuance transaction.
ALTER TABLE synthetic_financial_documents ADD COLUMN issuance_xid xid8 NOT NULL DEFAULT pg_current_xact_id();

CREATE TABLE synthetic_financial_lines (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    document_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ESTIMATE','INVOICE')),
    currency text NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 1 AND 50),
    price_revision uuid NOT NULL,
    test_revision uuid,
    group_revision uuid,
    gross numeric NOT NULL CHECK (gross BETWEEN 0 AND 999999999999999999 AND scale(gross)<=6),
    discount numeric NOT NULL CHECK (discount BETWEEN 0 AND gross AND scale(discount)<=6),
    tax numeric NOT NULL CHECK (tax BETWEEN 0 AND 999999999999999999 AND scale(tax)<=6),
    total numeric NOT NULL CHECK (total BETWEEN 0 AND 999999999999999999 AND scale(total)<=6),
    PRIMARY KEY (organization_id,branch_id,document_id,position),
    FOREIGN KEY (organization_id,branch_id,document_id,kind,currency)
        REFERENCES synthetic_financial_documents(organization_id,branch_id,id,kind,currency),
    FOREIGN KEY (organization_id,branch_id,test_revision) REFERENCES reception_fixture_tests,
    FOREIGN KEY (organization_id,branch_id,group_revision) REFERENCES reception_fixture_groups,
    FOREIGN KEY (organization_id,price_revision,test_revision) REFERENCES price_draft_entries,
    FOREIGN KEY (organization_id,price_revision,group_revision) REFERENCES price_draft_packages,
    CHECK (num_nonnulls(test_revision,group_revision)=1)
);

CREATE TABLE synthetic_financial_line_services (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    document_id uuid NOT NULL,
    line_position integer NOT NULL,
    test_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,branch_id,document_id,test_revision),
    FOREIGN KEY (organization_id,branch_id,document_id,line_position) REFERENCES synthetic_financial_lines,
    FOREIGN KEY (organization_id,branch_id,test_revision) REFERENCES reception_fixture_tests
);

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['synthetic_financial_lines','synthetic_financial_line_services'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
        EXECUTE format($policy$
            CREATE POLICY scoped_read ON %1$I FOR SELECT TO lab_runtime USING (
                synthetic_billing_scope(organization_id,branch_id) AND EXISTS (
                    SELECT FROM synthetic_financial_documents d WHERE
                    (d.organization_id,d.branch_id,d.id)=(%1$I.organization_id,%1$I.branch_id,%1$I.document_id)
                    AND CASE WHEN d.kind='ESTIMATE' THEN reception_permission('estimate.read')
                             ELSE reception_permission('invoice.read') END
                )
            )$policy$,tab);
        EXECUTE format($policy$
            CREATE POLICY issuance_write ON %1$I FOR INSERT TO lab_runtime WITH CHECK (
                synthetic_billing_scope(organization_id,branch_id) AND EXISTS (
                    SELECT FROM synthetic_financial_documents d WHERE
                    (d.organization_id,d.branch_id,d.id)=(%1$I.organization_id,%1$I.branch_id,%1$I.document_id)
                    AND synthetic_billing_write(d.kind) AND d.issuance_xid=pg_current_xact_id()
                )
            )$policy$,tab);
    END LOOP;
END $$;

CREATE FUNCTION validate_synthetic_financial_lines() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actual numeric;
DECLARE expected_count int;
DECLARE line_count int;
BEGIN
    expected_count=jsonb_array_length(NEW.snapshot->'quote'->'lines');
    SELECT count(*),sum(l.total) INTO line_count,actual FROM synthetic_financial_lines l
    WHERE (l.organization_id,l.branch_id,l.document_id)=(NEW.organization_id,NEW.branch_id,NEW.id);
    IF expected_count IS NULL OR expected_count<1 OR line_count<>expected_count OR actual IS DISTINCT FROM NEW.amount
       OR EXISTS (
        SELECT FROM synthetic_financial_lines l
        WHERE (l.organization_id,l.branch_id,l.document_id)=(NEW.organization_id,NEW.branch_id,NEW.id)
          AND NOT EXISTS (
            SELECT FROM synthetic_financial_line_services s
            WHERE (s.organization_id,s.branch_id,s.document_id,s.line_position)=
                (l.organization_id,l.branch_id,l.document_id,l.position)
          )
       ) THEN
        RAISE EXCEPTION 'FINANCE_LINE_SNAPSHOT_INCOMPLETE' USING ERRCODE='23514';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION validate_synthetic_financial_lines() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER validate_synthetic_financial_lines
AFTER INSERT ON synthetic_financial_documents DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.kind IN ('ESTIMATE','INVOICE')) EXECUTE FUNCTION validate_synthetic_financial_lines();

CREATE INDEX synthetic_invoice_events_refund_source
ON synthetic_invoice_events(organization_id,branch_id,invoice_id,payment_id) WHERE payment_id IS NOT NULL;
