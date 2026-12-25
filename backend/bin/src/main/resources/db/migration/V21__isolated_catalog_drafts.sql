-- A draft has no lifecycle path into the published catalog.
CREATE TABLE clinical_draft_revisions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    test_id uuid NOT NULL,
    revision bigint NOT NULL CHECK(revision>0),
    department_id uuid NOT NULL,
    definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object'
        AND definition ?& ARRAY['name','department','parameters','specimens']
        AND definition->>'department'=department_id::text
        AND jsonb_typeof(definition->'parameters')='array'
        AND jsonb_typeof(definition->'specimens')='array'
        AND pg_column_size(definition)<=262144),
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,test_id,revision),
    FOREIGN KEY(organization_id,test_id) REFERENCES tests(organization_id,id),
    FOREIGN KEY(organization_id,department_id) REFERENCES departments(organization_id,id),
    FOREIGN KEY(organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);
ALTER TABLE clinical_draft_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_draft_revisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON clinical_draft_revisions FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
GRANT SELECT,INSERT ON clinical_draft_revisions TO lab_runtime;
CREATE POLICY inspect ON clinical_draft_revisions FOR SELECT TO lab_migrator USING(true);
CREATE POLICY workspace ON clinical_draft_revisions TO lab_runtime USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT FROM verify_organization_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
        nullif(current_setting('lab.revision',true),'')::uuid,'catalog.read'))
    AND EXISTS (SELECT FROM verify_organization_scope(nullif(current_setting('lab.ticket',true),'')::uuid,
        nullif(current_setting('lab.revision',true),'')::uuid,'catalog.manage'))
);
CREATE POLICY author ON clinical_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK(created_by=nullif(current_setting('lab.actor',true),'')::uuid);

-- Private draft list identity fixes scope for every subsequent revision.
CREATE TABLE price_draft_lists (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    branch_id uuid,
    PRIMARY KEY(organization_id,id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE TABLE price_draft_revisions (
    creation_transaction xid8 NOT NULL DEFAULT pg_current_xact_id(),
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    list_id uuid NOT NULL,
    revision bigint NOT NULL CHECK(revision>0),
    currency text NOT NULL CHECK(btrim(currency)<>''),
    effective_from timestamptz NOT NULL CHECK(isfinite(effective_from)),
    effective_until timestamptz CHECK(isfinite(effective_until) AND effective_until>effective_from),
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,list_id,revision),
    FOREIGN KEY(organization_id,list_id) REFERENCES price_draft_lists,
    FOREIGN KEY(organization_id,created_by) REFERENCES memberships(organization_id,user_id)
);
CREATE TABLE price_draft_entries (
    organization_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    definition_revision uuid NOT NULL,
    amount numeric NOT NULL CHECK(amount>=0 AND amount<'Infinity'::numeric),
    PRIMARY KEY(organization_id,revision_id,definition_revision),
    FOREIGN KEY(organization_id,revision_id) REFERENCES price_draft_revisions,
    FOREIGN KEY(organization_id,definition_revision) REFERENCES clinical_draft_revisions
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['price_draft_lists','price_draft_revisions','price_draft_entries'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
    END LOOP;
END $$;
CREATE FUNCTION guard_price_draft_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM public.price_draft_revisions
        WHERE organization_id=NEW.organization_id AND id=NEW.revision_id
          AND creation_transaction=pg_current_xact_id()) THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_price_draft_entry() FROM PUBLIC;
CREATE TRIGGER sealed BEFORE INSERT ON price_draft_entries
    FOR EACH ROW EXECUTE FUNCTION guard_price_draft_entry();
