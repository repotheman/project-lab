-- Staged data for parity testing only. No live role is entitled by these rows.
-- Branch NULL denotes an explicit organization scope, never a set of branches.
CREATE TABLE employee_permission_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES authority_registry(code),
    effect text NOT NULL CHECK(effect IN ('ALLOW','DENY','LIMIT')),
    resource_id uuid,
    ceiling numeric,
    unit text,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz,
    revoked_at timestamptz,
    change_id uuid NOT NULL,
    version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
    CHECK (valid_until IS NULL OR valid_until>valid_from),
    CHECK ((ceiling IS NULL)=(unit IS NULL)),
    CHECK (ceiling IS NULL OR (ceiling>=0 AND ceiling<'Infinity'::numeric AND btrim(unit)<>'')),
    CHECK (effect<>'DENY' OR (resource_id IS NULL AND ceiling IS NULL)),
    CHECK (effect<>'LIMIT' OR resource_id IS NOT NULL OR ceiling IS NOT NULL),
    FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,branch_id,membership_id)
        REFERENCES branch_memberships(organization_id,branch_id,membership_id)
);
CREATE INDEX employee_rules_live ON employee_permission_rules(organization_id,membership_id,code,branch_id)
    WHERE revoked_at IS NULL;

-- One mandate row covers one exact recipient, scope, permission and action.
CREATE TABLE delegation_mandates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    administrator_id uuid NOT NULL,
    target_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES authority_registry(code),
    action text NOT NULL CHECK(action IN ('GRANT','REVOKE','RESTRICT','RELAX','BIND_ROLE','EDIT_ROLE','BRANCH_ACCESS')),
    resource_id uuid,
    ceiling numeric,
    unit text,
    max_seconds bigint CHECK(max_seconds>0),
    valid_from timestamptz NOT NULL,
    valid_until timestamptz,
    revoked_at timestamptz,
    change_id uuid NOT NULL,
    version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
    CHECK (administrator_id<>target_id),
    CHECK (valid_until IS NULL OR valid_until>valid_from),
    CHECK ((ceiling IS NULL)=(unit IS NULL)),
    CHECK (ceiling IS NULL OR (ceiling>=0 AND ceiling<'Infinity'::numeric AND btrim(unit)<>'')),
    FOREIGN KEY(organization_id,administrator_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,target_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE INDEX mandates_live ON delegation_mandates(organization_id,administrator_id,code,branch_id,target_id)
    WHERE revoked_at IS NULL;

CREATE FUNCTION validate_candidate_code() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS(SELECT FROM public.authority_registry WHERE code=NEW.code AND state='BASELINE') THEN
        RAISE check_violation;
    END IF;
    IF TG_OP='UPDATE' AND (NEW.organization_id<>OLD.organization_id OR NEW.id<>OLD.id
        OR NEW.version<>OLD.version+1 OR OLD.revoked_at IS NOT NULL) THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_candidate_code() FROM PUBLIC;
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['employee_permission_rules','delegation_mandates'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY staging ON %I TO lab_migrator USING(true) WITH CHECK(true)',tab);
        EXECUTE format('CREATE TRIGGER registered BEFORE INSERT OR UPDATE ON %I
            FOR EACH ROW EXECUTE FUNCTION validate_candidate_code()',tab);
        EXECUTE format('CREATE TRIGGER authority AFTER INSERT OR UPDATE OR DELETE ON %I
            FOR EACH ROW EXECUTE FUNCTION bump_authority()',tab);
    END LOOP;
END $$;
