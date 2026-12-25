-- Private review provenance. No eligibility, appointments, credentials or runtime grants are seeded.
CREATE TABLE protected_grant_requests (
    organization_id uuid NOT NULL,
    change_id uuid NOT NULL,
    mandate_id uuid NOT NULL,
    mandate_version bigint NOT NULL CHECK(mandate_version>=0),
    issuer_enrollment uuid NOT NULL,
    recipient_enrollment uuid NOT NULL,
    issuer_epoch bigint NOT NULL,
    verified_at timestamptz NOT NULL,
    PRIMARY KEY(organization_id,change_id),
    FOREIGN KEY(organization_id,change_id) REFERENCES access_changes,
    FOREIGN KEY(organization_id,mandate_id) REFERENCES delegation_mandates(organization_id,id),
    FOREIGN KEY(organization_id,issuer_enrollment) REFERENCES governance_person_enrollments(organization_id,id),
    FOREIGN KEY(organization_id,recipient_enrollment) REFERENCES governance_person_enrollments(organization_id,id),
    CHECK(issuer_enrollment<>recipient_enrollment)
);
ALTER TABLE protected_grant_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE protected_grant_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON protected_grant_requests FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
CREATE POLICY inspect ON protected_grant_requests FOR SELECT TO lab_migrator USING(true);
CREATE POLICY stage ON protected_grant_requests FOR INSERT TO lab_migrator WITH CHECK(true);

-- Historical fixture and owner rows remain unchanged. Protected reviews require this binding.
ALTER TABLE access_review_evidence ADD COLUMN reviewer_epoch bigint;
