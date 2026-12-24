-- Synthetic staging only. No runtime grants or publication path.
CREATE TABLE composition_draft_revisions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision>0),
    kind text NOT NULL CHECK (kind IN ('PROFILE','PACKAGE')),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    creation_transaction xid8 NOT NULL DEFAULT pg_current_xact_id(),
    PRIMARY KEY (organization_id,id),
    UNIQUE (organization_id,group_id,revision),
    FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);
CREATE TABLE composition_draft_members (
    organization_id uuid NOT NULL,
    group_revision uuid NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal>=0),
    definition_revision uuid NOT NULL,
    PRIMARY KEY (organization_id,group_revision,ordinal),
    UNIQUE (organization_id,group_revision,definition_revision),
    FOREIGN KEY (organization_id,group_revision) REFERENCES composition_draft_revisions,
    FOREIGN KEY (organization_id,definition_revision) REFERENCES clinical_draft_revisions
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['composition_draft_revisions','composition_draft_members'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
    END LOOP;
END $$;
CREATE FUNCTION guard_composition_member() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM public.composition_draft_revisions
        WHERE organization_id=NEW.organization_id AND id=NEW.group_revision
          AND creation_transaction=pg_current_xact_id()) THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_composition_member() FROM PUBLIC;
CREATE TRIGGER sealed BEFORE INSERT ON composition_draft_members
    FOR EACH ROW EXECUTE FUNCTION guard_composition_member();
