-- Private verified account-to-person bindings. A reviewer appointment is separate.
CREATE TABLE governance_person_enrollments (
    organization_id uuid NOT NULL REFERENCES governance_config,
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    person_id uuid NOT NULL,
    operator_ref uuid NOT NULL,
    evidence_ref uuid NOT NULL,
    enrolled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    revoked_at timestamptz,
    revocation_key uuid,
    revocation_operator uuid,
    revocation_evidence uuid,
    PRIMARY KEY (organization_id,id),
    FOREIGN KEY (organization_id,user_id) REFERENCES memberships(organization_id,user_id),
    FOREIGN KEY (organization_id,id,operator_ref,evidence_ref,user_id)
        REFERENCES operator_journal(organization_id,request_key,operator_ref,evidence_ref,subject_id),
    FOREIGN KEY (organization_id,revocation_key,revocation_operator,revocation_evidence,user_id)
        REFERENCES operator_journal(organization_id,request_key,operator_ref,evidence_ref,subject_id),
    CHECK (isfinite(enrolled_at)),
    CHECK (num_nonnulls(revoked_at,revocation_key,revocation_operator,revocation_evidence) IN (0,4)),
    CHECK (revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at>=enrolled_at AND revocation_key<>id))
);
CREATE UNIQUE INDEX active_governance_person_per_account
    ON governance_person_enrollments(organization_id,user_id) WHERE revoked_at IS NULL;

ALTER TABLE governance_person_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE governance_person_enrollments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON governance_person_enrollments FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
CREATE POLICY inspect ON governance_person_enrollments FOR SELECT TO lab_migrator USING(true);
CREATE POLICY enroll ON governance_person_enrollments FOR INSERT TO lab_migrator WITH CHECK(revoked_at IS NULL);
CREATE POLICY revoke_enrollment ON governance_person_enrollments FOR UPDATE TO lab_migrator
    USING(revoked_at IS NULL) WITH CHECK(revoked_at IS NOT NULL);

CREATE FUNCTION guard_governance_person_revocation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE evidence_fields text[] := ARRAY['revoked_at','revocation_key','revocation_operator','revocation_evidence'];
BEGIN
    IF (to_jsonb(NEW)-evidence_fields)<>(to_jsonb(OLD)-evidence_fields) THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_governance_person_revocation() FROM PUBLIC;
CREATE TRIGGER immutable_enrollment BEFORE UPDATE ON governance_person_enrollments
    FOR EACH ROW EXECUTE FUNCTION guard_governance_person_revocation();
CREATE TRIGGER authority AFTER INSERT OR UPDATE ON governance_person_enrollments
    FOR EACH ROW EXECUTE FUNCTION bump_authority();
