-- Independent private evidence. No runtime privileges, live bindings or implicit appointments.
CREATE TABLE governance_custodians (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    enrollment_id uuid NOT NULL,
    verification_ref uuid NOT NULL,
    valid_from timestamptz NOT NULL CHECK(isfinite(valid_from)),
    valid_until timestamptz CHECK(isfinite(valid_until) AND valid_until>valid_from),
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,verification_ref),
    FOREIGN KEY(organization_id,enrollment_id) REFERENCES governance_person_enrollments(organization_id,id)
);
CREATE TABLE custodian_withdrawals (
    organization_id uuid NOT NULL,
    appointment_id uuid NOT NULL,
    action text NOT NULL CHECK(action IN ('SUSPEND','REVOKE','EMERGENCY_REVOKE')),
    evidence_ref uuid NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(organization_id,appointment_id,action),
    UNIQUE(organization_id,evidence_ref),
    FOREIGN KEY(organization_id,appointment_id) REFERENCES governance_custodians
);
CREATE TABLE unbound_role_drafts (
    organization_id uuid NOT NULL,
    draft_id uuid NOT NULL,
    revision bigint NOT NULL CHECK(revision>0),
    request_key uuid NOT NULL,
    actor_enrollment uuid NOT NULL,
    authority_version bigint NOT NULL,
    name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
    codes text[] NOT NULL CHECK(cardinality(codes)>0 AND array_position(codes,NULL) IS NULL),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(organization_id,draft_id,revision),
    UNIQUE(organization_id,request_key),
    FOREIGN KEY(organization_id,actor_enrollment) REFERENCES governance_person_enrollments(organization_id,id)
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['governance_custodians','custodian_withdrawals','unbound_role_drafts'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        IF tab<>'unbound_role_drafts' THEN
            EXECUTE format('CREATE TRIGGER authority AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION bump_authority()',tab);
        END IF;
    END LOOP;
END $$;
