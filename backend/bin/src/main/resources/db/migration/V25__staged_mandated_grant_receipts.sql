-- Private provenance for a candidate branch grant exercised under an exact mandate.
ALTER TABLE employee_permission_rules ADD UNIQUE (organization_id,id);
ALTER TABLE delegation_mandates ADD UNIQUE (organization_id,id);

CREATE TABLE staged_mandated_grant_receipts (
    organization_id uuid NOT NULL,
    request_key uuid NOT NULL,
    preview_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    mandate_id uuid NOT NULL,
    issuer_enrollment_id uuid NOT NULL,
    beneficiary_enrollment_id uuid NOT NULL,
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    PRIMARY KEY (organization_id,request_key),
    UNIQUE (organization_id,preview_id),
    UNIQUE (organization_id,rule_id),
    FOREIGN KEY (organization_id,rule_id) REFERENCES employee_permission_rules(organization_id,id),
    FOREIGN KEY (organization_id,mandate_id) REFERENCES delegation_mandates(organization_id,id),
    FOREIGN KEY (organization_id,issuer_enrollment_id) REFERENCES governance_person_enrollments(organization_id,id),
    FOREIGN KEY (organization_id,beneficiary_enrollment_id) REFERENCES governance_person_enrollments(organization_id,id)
);
ALTER TABLE staged_mandated_grant_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staged_mandated_grant_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON staged_mandated_grant_receipts FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
CREATE POLICY inspect ON staged_mandated_grant_receipts FOR SELECT TO lab_migrator USING(true);
CREATE POLICY stage ON staged_mandated_grant_receipts FOR INSERT TO lab_migrator WITH CHECK(true);
