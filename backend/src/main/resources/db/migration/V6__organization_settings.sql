-- Preserve V2 identity keys. Existing branches have no verified business code yet.
ALTER TABLE branches ADD COLUMN code text, ADD COLUMN contact jsonb,
 ADD COLUMN timezone text, ADD COLUMN numbering jsonb NOT NULL DEFAULT '[]',
 ADD UNIQUE (organization_id,code), ADD CHECK(code ~ '^[A-Z0-9_-]{1,24}$');
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['memberships','branches','roles'] LOOP
   EXECUTE format('ALTER TABLE %I ADD COLUMN version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
       ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
       ADD COLUMN created_by uuid REFERENCES users,
       ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()',tab);
 END LOOP;
END $$;
ALTER TABLE audit_events ADD COLUMN changes jsonb NOT NULL DEFAULT '{}';

CREATE TABLE files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations,
 branch_id uuid, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES users,
 purpose text NOT NULL CHECK(purpose='LOGO'), storage_key text NOT NULL UNIQUE,
 storage_version text NOT NULL, mime text NOT NULL CHECK(mime='image/png'),
 bytes bigint NOT NULL CHECK(bytes BETWEEN 1 AND 524288),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 UNIQUE(organization_id,id), UNIQUE(organization_id,branch_id,id),
 FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
CREATE TABLE organization_config (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL UNIQUE REFERENCES organizations,
 created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES users,
 updated_at timestamptz NOT NULL DEFAULT now(), version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
 contact jsonb, registration text, accreditation text, currency text CHECK(currency ~ '^[A-Z]{3}$'),
 timezone text, numbering jsonb NOT NULL DEFAULT '[]', mobile_required boolean, logo_id uuid,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,logo_id) REFERENCES files(organization_id,id)
);
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['organization_config','files'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
   EXECUTE format('CREATE POLICY provision ON %I TO lab_migrator USING(true) WITH CHECK(true)',tab);
   EXECUTE format('CREATE POLICY ticket_guard ON %I AS RESTRICTIVE TO lab_runtime
       USING ((SELECT public.valid_runtime_scope())) WITH CHECK ((SELECT public.valid_runtime_scope()))',tab);
   EXECUTE format('CREATE POLICY scoped ON %I FOR SELECT TO lab_runtime
       USING (organization_id=nullif(current_setting(''lab.org'',true),'''')::uuid %s)',tab,
       CASE WHEN tab='files' THEN 'AND (branch_id IS NULL OR branch_id=nullif(current_setting(''lab.branch'',true),'''')::uuid)' ELSE '' END);
 END LOOP;
END $$;
GRANT SELECT ON organization_config,files TO lab_runtime;
INSERT INTO permissions(code) VALUES ('organization.read'),('branch.read'),('template.manage') ON CONFLICT DO NOTHING;
CREATE INDEX membership_directory ON memberships(organization_id,created_at,id);
CREATE INDEX role_directory ON roles(organization_id,created_at,id);
