-- Phase 7 synthetic access. Assignment scope and role grants are deliberately absent.
INSERT INTO permissions(code) VALUES ('invoice.read'),('invoice.correct'),('invoice.cancel'),('refund.approve')
ON CONFLICT DO NOTHING;

INSERT INTO access_permission_catalog(code,module,display_name,description,classification,scope,assignable,requires_mfa)
VALUES ('invoice.read','billing','Read invoices','Read synthetic invoices and documents.','ORDINARY','BRANCH',true,false),
       ('invoice.correct','billing','Correct invoices','Append a synthetic financial adjustment.','PROTECTED','BRANCH',true,true),
       ('invoice.cancel','billing','Cancel invoices','Reverse and cancel an eligible synthetic invoice.','PROTECTED','BRANCH',true,true),
       ('refund.approve','billing','Record refunds','Record an approved synthetic refund.','PROTECTED','BRANCH',true,true)
ON CONFLICT DO NOTHING;
UPDATE access_permission_catalog SET assignable=true, classification='PROTECTED',
    requires_mfa=CASE WHEN code IN ('invoice.create','payment.collect') THEN true ELSE requires_mfa END
WHERE code IN ('invoice.create','payment.collect','discount.apply','collections.read');

CREATE TABLE synthetic_billing_policies (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    revision bigint NOT NULL CHECK (revision>0),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    scale int NOT NULL CHECK (scale BETWEEN 0 AND 6),
    rounding text NOT NULL CHECK (rounding IN ('HALF_UP','HALF_EVEN','DOWN')),
    tax_rate numeric NOT NULL CHECK (tax_rate BETWEEN 0 AND 100 AND scale(tax_rate)<=6),
    tax_mode text NOT NULL CHECK (tax_mode IN ('EXCLUSIVE','INCLUSIVE')),
    estimate_validity_minutes int NOT NULL CHECK (estimate_validity_minutes BETWEEN 1 AND 525600),
    payment_methods text[] NOT NULL CHECK (cardinality(payment_methods) BETWEEN 1 AND 20 AND array_position(payment_methods,NULL) IS NULL),
    prefix text NOT NULL CHECK (prefix ~ '^SYN[A-Z0-9]{0,12}$'),
    number_width int NOT NULL CHECK (number_width BETWEEN 1 AND 12),
    yearly_series boolean NOT NULL,
    terms text NOT NULL CHECK (length(terms) BETWEEN 1 AND 500),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,revision),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);

CREATE TABLE synthetic_financial_counters (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ESTIMATE','INVOICE','RECEIPT','REFUND','ADJUSTMENT','CANCELLATION')),
    period text NOT NULL CHECK (period ~ '^([0-9]{4}|ALL)$'),
    last_number bigint NOT NULL CHECK (last_number>0),
    PRIMARY KEY (organization_id,branch_id,kind,period),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);

CREATE TABLE synthetic_financial_documents (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ESTIMATE','INVOICE','RECEIPT','REFUND','ADJUSTMENT','CANCELLATION')),
    number text NOT NULL CHECK (number LIKE 'SYN%'),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    amount numeric NOT NULL CHECK (amount BETWEEN -999999999999999999 AND 999999999999999999 AND scale(amount)<=6),
    posted_at timestamptz NOT NULL,
    business_date date NOT NULL,
    zone text NOT NULL,
    actor_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,number),
    UNIQUE (organization_id,branch_id,id,kind,currency),
    FOREIGN KEY (organization_id,branch_id,policy_id) REFERENCES synthetic_billing_policies,
    FOREIGN KEY (organization_id,actor_id) REFERENCES memberships(organization_id,user_id)
);
CREATE INDEX synthetic_financial_documents_business_date
ON synthetic_financial_documents(organization_id,branch_id,business_date,currency,kind);

CREATE TABLE synthetic_issued_estimates (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    document_id uuid NOT NULL,
    kind text GENERATED ALWAYS AS ('ESTIMATE') STORED,
    currency text NOT NULL,
    estimate_id uuid NOT NULL,
    draft_revision bigint NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (organization_id,branch_id,document_id),
    UNIQUE (organization_id,branch_id,estimate_id),
    FOREIGN KEY (organization_id,branch_id,document_id,kind,currency)
        REFERENCES synthetic_financial_documents(organization_id,branch_id,id,kind,currency),
    FOREIGN KEY (organization_id,branch_id,estimate_id,draft_revision)
        REFERENCES reception_estimate_revisions(organization_id,branch_id,estimate_id,revision)
);

CREATE TABLE synthetic_invoice_orders (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    billing_label text NOT NULL CHECK (billing_label LIKE 'Synthetic %' AND length(billing_label)<=160),
    PRIMARY KEY (organization_id,branch_id,id),
    FOREIGN KEY (organization_id,branch_id) REFERENCES branches(organization_id,id)
);

CREATE TABLE synthetic_invoices (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    id uuid NOT NULL,
    kind text GENERATED ALWAYS AS ('INVOICE') STORED,
    currency text NOT NULL,
    order_id uuid NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version>0),
    PRIMARY KEY (organization_id,branch_id,id),
    UNIQUE (organization_id,branch_id,id,currency),
    UNIQUE (organization_id,branch_id,order_id),
    FOREIGN KEY (organization_id,branch_id,order_id) REFERENCES synthetic_invoice_orders,
    FOREIGN KEY (organization_id,branch_id,id,kind,currency)
        REFERENCES synthetic_financial_documents(organization_id,branch_id,id,kind,currency)
);

CREATE TABLE synthetic_invoice_events (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    invoice_id uuid NOT NULL,
    document_id uuid NOT NULL,
    command_id uuid NOT NULL,
    currency text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('RECEIPT','REFUND','ADJUSTMENT','CANCELLATION')),
    amount numeric NOT NULL CHECK (amount BETWEEN -999999999999999999 AND 999999999999999999 AND scale(amount)<=6),
    tender_id uuid,
    method text,
    reference text,
    payment_id uuid,
    payment_kind text GENERATED ALWAYS AS ('RECEIPT') STORED,
    line_position int CHECK (line_position BETWEEN 1 AND 50),
    reason text,
    approval uuid,
    PRIMARY KEY (organization_id,branch_id,document_id),
    UNIQUE (organization_id,branch_id,invoice_id,document_id,kind),
    UNIQUE (organization_id,branch_id,tender_id),
    UNIQUE (organization_id,branch_id,approval),
    FOREIGN KEY (organization_id,branch_id,document_id,kind,currency)
        REFERENCES synthetic_financial_documents(organization_id,branch_id,id,kind,currency),
    FOREIGN KEY (organization_id,branch_id,invoice_id,currency)
        REFERENCES synthetic_invoices(organization_id,branch_id,id,currency),
    FOREIGN KEY (organization_id,branch_id,invoice_id,payment_id,payment_kind)
        REFERENCES synthetic_invoice_events(organization_id,branch_id,invoice_id,document_id,kind),
    CHECK ((kind='RECEIPT')=(tender_id IS NOT NULL AND method IS NOT NULL)),
    CHECK ((kind='REFUND')=(payment_id IS NOT NULL)),
    CHECK ((kind='ADJUSTMENT')=(line_position IS NOT NULL)),
    CHECK ((kind='RECEIPT' AND reason IS NULL AND approval IS NULL)
           OR (kind<>'RECEIPT' AND approval IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) BETWEEN 1 AND 500)),
    CHECK (CASE WHEN kind IN ('RECEIPT','REFUND') THEN amount>0 WHEN kind='CANCELLATION' THEN amount<=0 ELSE amount<>0 END)
);
CREATE INDEX synthetic_invoice_events_invoice ON synthetic_invoice_events(organization_id,branch_id,invoice_id);
CREATE INDEX synthetic_invoice_events_command ON synthetic_invoice_events(organization_id,branch_id,command_id);
CREATE UNIQUE INDEX synthetic_invoice_cancellation_once
ON synthetic_invoice_events(organization_id,branch_id,invoice_id) WHERE kind='CANCELLATION';
CREATE UNIQUE INDEX synthetic_external_tender_once
ON synthetic_invoice_events(organization_id,branch_id,method,reference)
WHERE kind='RECEIPT' AND reference IS NOT NULL;

CREATE TABLE synthetic_financial_files (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    document_id uuid NOT NULL,
    body bytea NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 1000000),
    PRIMARY KEY (organization_id,branch_id,document_id),
    FOREIGN KEY (organization_id,branch_id,document_id) REFERENCES synthetic_financial_documents
);

CREATE FUNCTION synthetic_billing_scope(org uuid, site uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
    SELECT org=nullif(current_setting('lab.org',true),'')::uuid
       AND site=nullif(current_setting('lab.branch',true),'')::uuid AND public.valid_runtime_scope()
$$;
REVOKE ALL ON FUNCTION synthetic_billing_scope(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_billing_scope(uuid,uuid) TO lab_runtime;

CREATE FUNCTION synthetic_billing_write(document_kind text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog,public AS $$
    SELECT CASE document_kind
        WHEN 'ESTIMATE' THEN reception_permission('estimate.create') AND reception_permission('estimate.read')
        WHEN 'INVOICE' THEN reception_permission('invoice.create') AND has_enrolled_mfa()
        WHEN 'RECEIPT' THEN reception_permission('payment.collect') AND has_enrolled_mfa()
        WHEN 'REFUND' THEN reception_permission('refund.approve') AND has_fresh_totp(300)
        WHEN 'ADJUSTMENT' THEN reception_permission('invoice.correct') AND has_fresh_totp(300)
        WHEN 'CANCELLATION' THEN reception_permission('invoice.cancel') AND has_fresh_totp(300)
        ELSE false END
$$;
REVOKE ALL ON FUNCTION synthetic_billing_write(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_billing_write(text) TO lab_runtime;

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['synthetic_billing_policies','synthetic_financial_counters',
        'synthetic_financial_documents','synthetic_issued_estimates','synthetic_invoice_orders',
        'synthetic_invoices','synthetic_invoice_events','synthetic_financial_files'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('GRANT SELECT ON %I TO lab_runtime',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)',tab);
    END LOOP;
END $$;

CREATE POLICY fixture_policy ON synthetic_billing_policies FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY fixture_orders ON synthetic_invoice_orders FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY policy_read ON synthetic_billing_policies FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND
    (reception_permission('price.read') OR reception_permission('invoice.read') OR reception_permission('estimate.read')));
CREATE POLICY order_read ON synthetic_invoice_orders FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write('INVOICE'));

GRANT INSERT ON synthetic_financial_documents,synthetic_issued_estimates,synthetic_invoices,synthetic_invoice_events,
    synthetic_financial_counters TO lab_runtime;
GRANT UPDATE(last_number) ON synthetic_financial_counters TO lab_runtime;
GRANT UPDATE(version) ON synthetic_invoices TO lab_runtime;
GRANT INSERT ON synthetic_financial_files TO lab_runtime;

CREATE POLICY counter_access ON synthetic_financial_counters TO lab_runtime
USING (synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write(kind))
WITH CHECK (synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write(kind));
CREATE POLICY document_read ON synthetic_financial_documents FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND
    (CASE WHEN kind='ESTIMATE' THEN reception_permission('estimate.read')
     ELSE reception_permission('invoice.read') OR reception_permission('collections.read') END));
CREATE POLICY document_write ON synthetic_financial_documents FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write(kind)
    AND actor_id=nullif(current_setting('lab.actor',true),'')::uuid);
CREATE POLICY issued_read ON synthetic_issued_estimates FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND reception_permission('estimate.read'));
CREATE POLICY issued_write ON synthetic_issued_estimates FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write('ESTIMATE'));
CREATE POLICY invoice_read ON synthetic_invoices FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND
    (reception_permission('invoice.read') OR reception_permission('collections.read')));
CREATE POLICY invoice_create ON synthetic_invoices FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write('INVOICE'));
CREATE POLICY invoice_serialize ON synthetic_invoices FOR UPDATE TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND
    (synthetic_billing_write('RECEIPT') OR synthetic_billing_write('REFUND') OR
     synthetic_billing_write('ADJUSTMENT') OR synthetic_billing_write('CANCELLATION')))
WITH CHECK (synthetic_billing_scope(organization_id,branch_id));
CREATE POLICY event_read ON synthetic_invoice_events FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND
    (reception_permission('invoice.read') OR reception_permission('collections.read')));
CREATE POLICY event_write ON synthetic_invoice_events FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND synthetic_billing_write(kind));

CREATE POLICY file_read ON synthetic_financial_files FOR SELECT TO lab_runtime USING (
    synthetic_billing_scope(organization_id,branch_id) AND EXISTS (
        SELECT FROM synthetic_financial_documents d
        WHERE (d.organization_id,d.branch_id,d.id)=(synthetic_financial_files.organization_id,
            synthetic_financial_files.branch_id,synthetic_financial_files.document_id)
        AND CASE WHEN d.kind='ESTIMATE' THEN reception_permission('estimate.read') ELSE reception_permission('invoice.read') END
    ));
CREATE POLICY file_write ON synthetic_financial_files FOR INSERT TO lab_runtime WITH CHECK (
    synthetic_billing_scope(organization_id,branch_id) AND EXISTS (
        SELECT FROM synthetic_financial_documents d
        WHERE (d.organization_id,d.branch_id,d.id)=(synthetic_financial_files.organization_id,
            synthetic_financial_files.branch_id,synthetic_financial_files.document_id)
        AND CASE WHEN d.kind='ESTIMATE' THEN reception_permission('estimate.read') ELSE reception_permission('invoice.read') END
    ));

CREATE FUNCTION validate_synthetic_invoice_event() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE original numeric;
DECLARE billed numeric;
DECLARE net numeric;
DECLARE approved_delta numeric;
DECLARE tender_remaining numeric;
DECLARE cancelled boolean;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('synthetic-finance:'||NEW.organization_id||':'||
        NEW.branch_id||':'||NEW.invoice_id,0));
    SELECT d.amount INTO STRICT original FROM synthetic_financial_documents d
        WHERE (d.organization_id,d.branch_id,d.id)=(NEW.organization_id,NEW.branch_id,NEW.invoice_id)
          AND d.kind='INVOICE';
    SELECT d.amount INTO STRICT approved_delta FROM synthetic_financial_documents d
        WHERE (d.organization_id,d.branch_id,d.id)=(NEW.organization_id,NEW.branch_id,NEW.document_id)
          AND d.kind=NEW.kind;
    SELECT original+coalesce(sum(amount) FILTER (WHERE kind IN ('ADJUSTMENT','CANCELLATION')),0),
        coalesce(sum(CASE kind WHEN 'RECEIPT' THEN amount WHEN 'REFUND' THEN -amount END),0),
        coalesce(bool_or(kind='CANCELLATION'),false)
    INTO billed,net,cancelled FROM synthetic_invoice_events e
    WHERE (e.organization_id,e.branch_id,e.invoice_id)=(NEW.organization_id,NEW.branch_id,NEW.invoice_id);
    IF cancelled OR approved_delta<>NEW.amount THEN
        RAISE EXCEPTION 'FINANCE_EVENT_INELIGIBLE' USING ERRCODE='23514';
    END IF;
    IF NEW.kind='REFUND' THEN
        SELECT sum(CASE WHEN document_id=NEW.payment_id THEN amount ELSE -amount END)
        INTO tender_remaining FROM synthetic_invoice_events e
        WHERE (e.organization_id,e.branch_id,e.invoice_id)=(NEW.organization_id,NEW.branch_id,NEW.invoice_id)
          AND (document_id=NEW.payment_id OR payment_id=NEW.payment_id);
        IF tender_remaining IS NULL OR NEW.amount>tender_remaining OR NEW.amount>net THEN
            RAISE EXCEPTION 'FINANCE_REFUND_LIMIT' USING ERRCODE='23514';
        END IF;
    ELSIF (NEW.kind='RECEIPT' AND net+NEW.amount>billed)
       OR (NEW.kind='ADJUSTMENT' AND billed+NEW.amount<net)
       OR (NEW.kind='CANCELLATION' AND (net<>0 OR NEW.amount<>-billed)) THEN
        RAISE EXCEPTION 'FINANCE_BALANCE_LIMIT' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION validate_synthetic_invoice_event() FROM PUBLIC;
CREATE TRIGGER validate_synthetic_invoice_event BEFORE INSERT ON synthetic_invoice_events
FOR EACH ROW EXECUTE FUNCTION validate_synthetic_invoice_event();

CREATE FUNCTION keep_issued_estimate_sealed() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
    IF NEW.state='DRAFT' AND EXISTS (
        SELECT 1 FROM synthetic_issued_estimates e
        WHERE (e.organization_id,e.branch_id,e.estimate_id)=(NEW.organization_id,NEW.branch_id,NEW.estimate_id)
    ) THEN
        RAISE EXCEPTION 'ISSUED_ESTIMATE_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION keep_issued_estimate_sealed() FROM PUBLIC;
CREATE TRIGGER keep_issued_estimate_sealed BEFORE INSERT ON reception_estimate_revisions
FOR EACH ROW EXECUTE FUNCTION keep_issued_estimate_sealed();
