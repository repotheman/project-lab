-- One private candidate against the live role at a given authority version. No live permission DML.
CREATE TABLE staged_role_changes (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    role_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    actor_enrollment uuid NOT NULL,
    authority_version bigint NOT NULL,
    before_codes text[] NOT NULL,
    after_codes text[] NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,role_id,authority_version),
    FOREIGN KEY(organization_id,role_id) REFERENCES roles(organization_id,id),
    FOREIGN KEY(organization_id,actor_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,actor_enrollment) REFERENCES governance_person_enrollments(organization_id,id),
    CHECK(before_codes<>after_codes)
);
CREATE TABLE staged_role_effects (
    organization_id uuid NOT NULL,
    change_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    target_enrollment uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES authority_registry(code),
    direction text NOT NULL CHECK(direction IN ('GRANT','REVOKE')),
    edit_id uuid NOT NULL,
    edit_version bigint NOT NULL,
    direction_id uuid NOT NULL,
    direction_version bigint NOT NULL,
    UNIQUE NULLS NOT DISTINCT(organization_id,change_id,membership_id,branch_id,code),
    FOREIGN KEY(organization_id,change_id) REFERENCES staged_role_changes,
    FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,target_enrollment) REFERENCES governance_person_enrollments(organization_id,id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id),
    FOREIGN KEY(organization_id,edit_id) REFERENCES delegation_mandates(organization_id,id),
    FOREIGN KEY(organization_id,direction_id) REFERENCES delegation_mandates(organization_id,id),
    CHECK(edit_id<>direction_id)
);
CREATE TRIGGER authority AFTER INSERT ON staged_role_changes FOR EACH ROW EXECUTE FUNCTION bump_authority();
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['staged_role_changes','staged_role_effects'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
    END LOOP;
END $$;
