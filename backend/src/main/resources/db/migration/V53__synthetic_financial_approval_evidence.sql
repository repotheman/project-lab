-- Operator-issued synthetic evidence binds high-risk corrections to a specific open invoice.
CREATE TABLE synthetic_financial_approvals (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    invoice_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('REFUND','ADJUSTMENT','CANCELLATION')),
    invoice_version bigint NOT NULL CHECK (invoice_version>0),
    amount numeric NOT NULL CHECK (amount BETWEEN -999999999999999999 AND 999999999999999999 AND scale(amount)<=6),
    expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
    payment_id uuid,
    payment_kind text GENERATED ALWAYS AS ('RECEIPT') STORED,
    line_position integer,
    PRIMARY KEY (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id,invoice_id) REFERENCES synthetic_invoices,
    FOREIGN KEY (organization_id,branch_id,invoice_id,payment_id,payment_kind)
        REFERENCES synthetic_invoice_events(organization_id,branch_id,invoice_id,document_id,kind),
    FOREIGN KEY (organization_id,branch_id,invoice_id,line_position) REFERENCES synthetic_financial_lines,
    CHECK ((kind='REFUND')=(payment_id IS NOT NULL)),
    CHECK ((kind='ADJUSTMENT')=(line_position IS NOT NULL))
);
ALTER TABLE synthetic_financial_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_financial_approvals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON synthetic_financial_approvals FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
GRANT SELECT ON synthetic_financial_approvals TO lab_runtime;
CREATE POLICY approval_inspect ON synthetic_financial_approvals FOR SELECT TO lab_migrator USING (true);
CREATE POLICY approval_fixture ON synthetic_financial_approvals FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY approved_correction ON synthetic_financial_approvals FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write(kind));

ALTER TABLE synthetic_invoice_events ADD CONSTRAINT synthetic_financial_event_line
    FOREIGN KEY (organization_id,branch_id,invoice_id,line_position) REFERENCES synthetic_financial_lines NOT VALID;
ALTER TABLE synthetic_invoice_events ADD CONSTRAINT synthetic_financial_event_approval
    FOREIGN KEY (organization_id,branch_id,approval) REFERENCES synthetic_financial_approvals NOT VALID;

CREATE FUNCTION verify_synthetic_financial_approval() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
    IF NEW.kind<>'RECEIPT' AND NOT EXISTS (
        SELECT FROM synthetic_financial_approvals a
        JOIN synthetic_invoices i ON (i.organization_id,i.branch_id,i.id)=(a.organization_id,a.branch_id,a.invoice_id)
        WHERE (a.organization_id,a.branch_id,a.id)=(NEW.organization_id,NEW.branch_id,NEW.approval)
          AND a.invoice_id=NEW.invoice_id AND a.kind=NEW.kind AND a.invoice_version=i.version
          AND a.amount=NEW.amount AND a.expires_at>statement_timestamp()
          AND a.payment_id IS NOT DISTINCT FROM NEW.payment_id
          AND a.line_position IS NOT DISTINCT FROM NEW.line_position
    ) THEN
        RAISE EXCEPTION 'FINANCE_APPROVAL_REQUIRED' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION verify_synthetic_financial_approval() FROM PUBLIC;
CREATE TRIGGER verify_synthetic_financial_approval BEFORE INSERT ON synthetic_invoice_events
FOR EACH ROW EXECUTE FUNCTION verify_synthetic_financial_approval();
