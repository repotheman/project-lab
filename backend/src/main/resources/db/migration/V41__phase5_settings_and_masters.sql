-- Phase 5 Final Engineering (V41):
-- 1. Approved Decisions A & B permissions (default-deny; zero auto-grants; zero assignment-scope expansion).
-- 2. Standalone Reference Range Master (org catalog.read + catalog.manage) + parameter/test pin tables.
-- 3. Standalone Container Master (org catalog.read + catalog.manage) + specimen/test pin tables.
-- 4. Clinical Profile Master presentation metadata + independent reusable parameter pin table + SELECT-only RLS.
-- 5. Turnaround Settings (turnaround.read / turnaround.manage) + read-only minimal projections.
-- 6. Generic Billing Settings (billing.settings.read / billing.settings.manage + fresh TOTP) + read-only minimal projections.
-- Preserves V1-V40 strictly immutable, V28 enterprise governance frozen, and V29 mvp_* pilot tables unexposed.

-- =========================================================================
-- 1. Approved Decisions A & B permissions (zero auto-grants)
-- =========================================================================

INSERT INTO permissions(code) VALUES
    ('billing.settings.read'),
    ('billing.settings.manage'),
    ('turnaround.read'),
    ('turnaround.manage')
ON CONFLICT (code) DO NOTHING;

INSERT INTO mvp_permissions(code, classification, scope, enabled) VALUES
    ('billing.settings.read',   'ORDINARY',  'EITHER', false),
    ('billing.settings.manage', 'PROTECTED', 'EITHER', false),
    ('turnaround.read',         'ORDINARY',  'EITHER', false),
    ('turnaround.manage',       'ORDINARY',  'EITHER', false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO access_permission_catalog
    (code, module, display_name, description, classification, scope, assignable, requires_mfa)
VALUES
    ('billing.settings.read',   'billing',    'View billing settings',     'View organization and permitted branch generic billing settings and isolated simulations.', 'ORDINARY',  'EITHER', true, false),
    ('billing.settings.manage', 'billing',    'Manage billing settings',   'Edit organization and permitted branch generic billing settings metadata with fresh MFA.', 'PROTECTED', 'EITHER', true, true),
    ('turnaround.read',         'laboratory', 'View turnaround settings',  'View organization defaults, permitted branch overrides, and test turnaround targets.',     'ORDINARY',  'EITHER', true, false),
    ('turnaround.manage',       'laboratory', 'Manage turnaround settings','Configure organization defaults and permitted branch turnaround targets.',                 'ORDINARY',  'EITHER', true, false)
ON CONFLICT (code) DO NOTHING;

-- Include billing.settings.manage in login/context privileged MFA check (preserves V36 body verbatim).
SET ROLE lab_resolver;
CREATE OR REPLACE FUNCTION available_scopes(actor uuid, selected uuid, site uuid)
RETURNS TABLE(organization_id uuid, organization_name text, membership_id uuid, branch_id uuid,
 branch_name text, display_name text, authorization_version bigint, privileged boolean, grants text[])
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 WITH eligible_branches AS (
   SELECT o.id AS org_id, o.name AS org_name, m.id AS mem_id, b.id AS br_id, b.name AS br_name,
          m.display_name, o.authorization_version
     FROM public.memberships m
     JOIN public.organizations o ON o.id = m.organization_id AND o.active
     JOIN public.branch_memberships bm ON bm.organization_id = m.organization_id AND bm.membership_id = m.id
     JOIN public.branches b ON b.organization_id = o.id AND b.id = bm.branch_id AND b.active
    WHERE m.user_id = actor AND m.active
      AND (selected IS NULL OR m.id = selected)
      AND (site IS NULL OR b.id = site)
      AND (
        EXISTS (
          SELECT 1 FROM public.role_grants g
          JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
          WHERE g.organization_id = o.id AND g.branch_id = b.id AND g.branch_membership_id = bm.id
        )
        OR EXISTS (
          SELECT 1 FROM public.employee_permission_grants eg
          WHERE eg.organization_id = o.id AND eg.membership_id = m.id
            AND eg.branch_id = b.id AND eg.active
        )
      )
 ),
 raw_grants AS (
   SELECT eb.org_id, eb.mem_id, eb.br_id, p.code, r.privileged AS role_priv
     FROM eligible_branches eb
     JOIN public.branch_memberships bm ON bm.organization_id = eb.org_id AND bm.branch_id = eb.br_id AND bm.membership_id = eb.mem_id
     JOIN public.role_grants g ON (g.organization_id, g.branch_id, g.branch_membership_id) = (eb.org_id, eb.br_id, bm.id)
     JOIN public.roles r ON r.organization_id = eb.org_id AND r.id = g.role_id AND r.active
     JOIN public.role_permissions rp ON rp.organization_id = eb.org_id AND rp.role_id = r.id
     JOIN public.permissions p ON p.id = rp.permission_id
   UNION ALL
   SELECT eb.org_id, eb.mem_id, eb.br_id, eg.code, false AS role_priv
     FROM eligible_branches eb
     JOIN public.employee_permission_grants eg
       ON eg.organization_id = eb.org_id AND eg.membership_id = eb.mem_id AND eg.branch_id = eb.br_id AND eg.active
 ),
 effective_grants AS (
   SELECT rg.org_id, rg.mem_id, rg.br_id, rg.code, rg.role_priv
     FROM raw_grants rg
    WHERE NOT EXISTS (
      SELECT 1 FROM public.employee_permission_restrictions d
       WHERE d.organization_id = rg.org_id
         AND d.membership_id = rg.mem_id
         AND d.active
         AND (d.branch_id IS NULL OR d.branch_id = rg.br_id)
         AND d.code = rg.code
    )
 )
 SELECT eb.org_id, eb.org_name, eb.mem_id, eb.br_id, eb.br_name, eb.display_name, eb.authorization_version,
        coalesce((SELECT bool_or(eg.role_priv OR eg.code IN (
          'employee.manage','role.manage','organization.manage','branch.manage',
          'report.authorize','refund.approve','price.manage','discount.manage','discount.restrict',
          'billing.settings.manage'
        )) FROM effective_grants eg WHERE eg.org_id = eb.org_id AND eg.mem_id = eb.mem_id AND eg.br_id = eb.br_id), false),
        coalesce((SELECT array_agg(DISTINCT eg.code ORDER BY eg.code)
                  FROM effective_grants eg WHERE eg.org_id = eb.org_id AND eg.mem_id = eb.mem_id AND eg.br_id = eb.br_id),
                 ARRAY[]::text[])
   FROM eligible_branches eb
  ORDER BY eb.org_name, eb.br_name
$$;
RESET ROLE;

-- Keep roles.privileged synchronized when billing.settings.manage is added/removed via existing role mutation functions.
CREATE FUNCTION sync_role_privileged_billing_settings() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    target_org uuid;
    target_role uuid;
    target_perm uuid;
    is_billing_manage boolean;
    needs_priv boolean;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_org := OLD.organization_id;
        target_role := OLD.role_id;
        target_perm := OLD.permission_id;
    ELSE
        target_org := NEW.organization_id;
        target_role := NEW.role_id;
        target_perm := NEW.permission_id;
    END IF;
    SELECT EXISTS (SELECT 1 FROM public.permissions WHERE id = target_perm AND code = 'billing.settings.manage')
      INTO is_billing_manage;
    IF NOT is_billing_manage THEN
        RETURN COALESCE(NEW, OLD);
    END IF;
    SELECT EXISTS (
        SELECT 1
          FROM public.role_permissions rp
          JOIN public.permissions p ON p.id = rp.permission_id
         WHERE rp.organization_id = target_org
           AND rp.role_id = target_role
           AND p.code = ANY(ARRAY[
               'employee.manage','role.manage','organization.manage','branch.manage',
               'report.authorize','refund.approve','price.manage','discount.manage',
               'discount.restrict','billing.settings.manage'
           ])
    ) INTO needs_priv;
    UPDATE public.roles
       SET privileged = needs_priv
     WHERE organization_id = target_org
       AND id = target_role
       AND privileged IS DISTINCT FROM needs_priv;
    RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION sync_role_privileged_billing_settings() FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE TRIGGER sync_billing_settings_privileged
    AFTER INSERT OR DELETE ON role_permissions
    FOR EACH ROW EXECUTE FUNCTION sync_role_privileged_billing_settings();

-- =========================================================================
-- 2. Standalone Reference Range Master (org catalog.read + catalog.manage)
-- =========================================================================

CREATE TABLE reference_range_drafts (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, code)
);

CREATE TABLE reference_range_draft_revisions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    reference_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND pg_column_size(definition) <= 65536),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, reference_id, revision),
    FOREIGN KEY (organization_id, reference_id) REFERENCES reference_range_drafts(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

CREATE TABLE parameter_draft_reference_pins (
    organization_id uuid NOT NULL,
    parameter_revision uuid NOT NULL,
    reference_revision uuid NOT NULL,
    PRIMARY KEY (organization_id, parameter_revision, reference_revision),
    FOREIGN KEY (organization_id, parameter_revision) REFERENCES parameter_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, reference_revision) REFERENCES reference_range_draft_revisions(organization_id, id)
);
CREATE INDEX parameter_draft_reference_usage ON parameter_draft_reference_pins(organization_id, reference_revision);

CREATE TABLE test_draft_reference_pins (
    organization_id uuid NOT NULL,
    test_revision uuid NOT NULL,
    reference_revision uuid NOT NULL,
    PRIMARY KEY (organization_id, test_revision, reference_revision),
    FOREIGN KEY (organization_id, test_revision) REFERENCES clinical_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, reference_revision) REFERENCES reference_range_draft_revisions(organization_id, id)
);
CREATE INDEX test_draft_reference_usage ON test_draft_reference_pins(organization_id, reference_revision);

DO $$
DECLARE table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'reference_range_drafts',
        'reference_range_draft_revisions',
        'parameter_draft_reference_pins',
        'test_draft_reference_pins'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, lab_runtime, lab_identity, lab_resolver', table_name);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO lab_runtime', table_name);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)', table_name);
        EXECUTE format($policy$
            CREATE POLICY workspace ON %I TO lab_runtime USING (
                organization_id = nullif(current_setting('lab.org', true), '')::uuid
                AND (SELECT public.valid_runtime_scope())
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'catalog.read'))
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'catalog.manage'))
            )
        $policy$, table_name);
    END LOOP;
END $$;
CREATE POLICY author ON reference_range_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE FUNCTION pin_parameter_draft_references() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.definition->>'referenceSourceRevision' IS NOT NULL THEN
        INSERT INTO public.parameter_draft_reference_pins(organization_id, parameter_revision, reference_revision)
        VALUES (NEW.organization_id, NEW.id, (NEW.definition->>'referenceSourceRevision')::uuid)
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pin_parameter_draft_references() FROM PUBLIC;
CREATE TRIGGER pin_reusable_references AFTER INSERT ON parameter_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION pin_parameter_draft_references();

CREATE FUNCTION pin_test_draft_references() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.test_draft_reference_pins(organization_id, test_revision, reference_revision)
     SELECT DISTINCT NEW.organization_id, NEW.id, (p->>'referenceSourceRevision')::uuid
       FROM jsonb_array_elements(coalesce(NEW.definition->'parameters', '[]'::jsonb)) p
      WHERE p->>'referenceSourceRevision' IS NOT NULL
     ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pin_test_draft_references() FROM PUBLIC;
CREATE TRIGGER pin_reusable_references AFTER INSERT ON clinical_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION pin_test_draft_references();

-- =========================================================================
-- 3. Standalone Container Master (org catalog.read + catalog.manage)
-- =========================================================================

CREATE TABLE container_drafts (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, code)
);

CREATE TABLE container_draft_revisions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    container_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object' AND pg_column_size(definition) <= 65536),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, container_id, revision),
    FOREIGN KEY (organization_id, container_id) REFERENCES container_drafts(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

CREATE TABLE specimen_draft_container_pins (
    organization_id uuid NOT NULL,
    specimen_revision uuid NOT NULL,
    container_revision uuid NOT NULL,
    PRIMARY KEY (organization_id, specimen_revision, container_revision),
    FOREIGN KEY (organization_id, specimen_revision) REFERENCES specimen_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, container_revision) REFERENCES container_draft_revisions(organization_id, id)
);
CREATE INDEX specimen_draft_container_usage ON specimen_draft_container_pins(organization_id, container_revision);

CREATE TABLE test_draft_container_pins (
    organization_id uuid NOT NULL,
    test_revision uuid NOT NULL,
    container_revision uuid NOT NULL,
    PRIMARY KEY (organization_id, test_revision, container_revision),
    FOREIGN KEY (organization_id, test_revision) REFERENCES clinical_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, container_revision) REFERENCES container_draft_revisions(organization_id, id)
);
CREATE INDEX test_draft_container_usage ON test_draft_container_pins(organization_id, container_revision);

DO $$
DECLARE table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'container_drafts',
        'container_draft_revisions',
        'specimen_draft_container_pins',
        'test_draft_container_pins'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, lab_runtime, lab_identity, lab_resolver', table_name);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO lab_runtime', table_name);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)', table_name);
        EXECUTE format($policy$
            CREATE POLICY workspace ON %I TO lab_runtime USING (
                organization_id = nullif(current_setting('lab.org', true), '')::uuid
                AND (SELECT public.valid_runtime_scope())
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'catalog.read'))
                AND EXISTS (SELECT FROM public.verify_organization_scope(
                    nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'catalog.manage'))
            )
        $policy$, table_name);
    END LOOP;
END $$;
CREATE POLICY author ON container_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE FUNCTION pin_specimen_draft_container() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.definition->>'containerSourceRevision' IS NOT NULL THEN
        INSERT INTO public.specimen_draft_container_pins(organization_id, specimen_revision, container_revision)
        VALUES (NEW.organization_id, NEW.id, (NEW.definition->>'containerSourceRevision')::uuid)
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pin_specimen_draft_container() FROM PUBLIC;
CREATE TRIGGER pin_reusable_container AFTER INSERT ON specimen_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION pin_specimen_draft_container();

CREATE FUNCTION pin_test_draft_containers() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO public.test_draft_container_pins(organization_id, test_revision, container_revision)
     SELECT DISTINCT NEW.organization_id, NEW.id, (s->>'containerSourceRevision')::uuid
       FROM jsonb_array_elements(coalesce(NEW.definition->'specimens', '[]'::jsonb)) s
      WHERE s->>'containerSourceRevision' IS NOT NULL
     ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pin_test_draft_containers() FROM PUBLIC;
CREATE TRIGGER pin_reusable_containers AFTER INSERT ON clinical_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION pin_test_draft_containers();

-- =========================================================================
-- 4. Clinical Profile Master presentation & independent reusable parameters
-- =========================================================================

ALTER TABLE composition_draft_revisions
    ADD COLUMN presentation jsonb CHECK (
        presentation IS NULL
        OR (jsonb_typeof(presentation) = 'object' AND pg_column_size(presentation) <= 65536)
    );

CREATE TABLE profile_draft_parameter_pins (
    organization_id uuid NOT NULL,
    group_revision uuid NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal >= 0),
    parameter_revision uuid NOT NULL,
    PRIMARY KEY (organization_id, group_revision, ordinal),
    UNIQUE (organization_id, group_revision, parameter_revision),
    FOREIGN KEY (organization_id, group_revision) REFERENCES composition_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, parameter_revision) REFERENCES parameter_draft_revisions(organization_id, id)
);
CREATE INDEX profile_draft_parameter_usage ON profile_draft_parameter_pins(organization_id, parameter_revision);

CREATE FUNCTION guard_profile_parameter_pin() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.composition_draft_revisions
         WHERE organization_id = NEW.organization_id
           AND id = NEW.group_revision
           AND kind = 'PROFILE'
           AND creation_transaction = pg_current_xact_id()
    ) THEN
        RAISE check_violation USING MESSAGE = 'Independent parameters may only be pinned on a PROFILE revision creation transaction';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_profile_parameter_pin() FROM PUBLIC;
CREATE TRIGGER sealed_profile_param BEFORE INSERT ON profile_draft_parameter_pins
    FOR EACH ROW EXECUTE FUNCTION guard_profile_parameter_pin();

ALTER TABLE profile_draft_parameter_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_draft_parameter_pins FORCE ROW LEVEL SECURITY;
REVOKE ALL ON profile_draft_parameter_pins FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
GRANT SELECT, INSERT ON profile_draft_parameter_pins TO lab_runtime;
CREATE POLICY inspect ON profile_draft_parameter_pins FOR SELECT TO lab_migrator USING (true);
CREATE POLICY rt_select ON profile_draft_parameter_pins FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
        OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);
CREATE POLICY rt_insert ON profile_draft_parameter_pins FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
);

-- Allow SELECT-only reading of reusable parameters for Clinical Profile composition (mirrors V33 clinical_draft_revisions).
CREATE POLICY package_read_parameter_drafts ON parameter_drafts FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
        OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);
CREATE POLICY package_read_parameter_draft_revisions ON parameter_draft_revisions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
        OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);

-- =========================================================================
-- 5. Turnaround Settings (Decision B: turnaround.read / turnaround.manage)
-- =========================================================================

CREATE TABLE turnaround_settings_config (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    branch_id uuid,
    revision bigint NOT NULL CHECK (revision > 0),
    inherited boolean NOT NULL DEFAULT false,
    branch_override_allowed boolean,
    parent_revision uuid,
    start_event text,
    end_event text,
    minutes integer CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 999999999),
    hours integer CHECK (hours IS NULL OR hours BETWEEN 1 AND 999999999),
    note text CHECK (note IS NULL OR length(btrim(note)) BETWEEN 1 AND 500),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE NULLS NOT DISTINCT (organization_id, branch_id, revision),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, parent_revision) REFERENCES turnaround_settings_config(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id),
    CHECK (
        (branch_id IS NULL AND NOT inherited AND branch_override_allowed IS NOT NULL AND parent_revision IS NULL)
        OR (branch_id IS NOT NULL AND branch_override_allowed IS NULL AND (
            (inherited AND parent_revision IS NULL)
            OR (NOT inherited AND parent_revision IS NOT NULL)
        ))
    ),
    CHECK (
        (inherited AND start_event IS NULL AND end_event IS NULL AND minutes IS NULL AND hours IS NULL)
        OR (NOT inherited
            AND start_event IS NOT NULL AND length(btrim(start_event)) BETWEEN 1 AND 120
            AND end_event IS NOT NULL AND length(btrim(end_event)) BETWEEN 1 AND 120
            AND lower(btrim(start_event)) <> lower(btrim(end_event))
            AND (minutes IS NULL) <> (hours IS NULL))
    )
);
CREATE INDEX turnaround_settings_lookup ON turnaround_settings_config(organization_id, branch_id, revision DESC);

CREATE FUNCTION validate_turnaround_settings_revision() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    parent public.turnaround_settings_config%ROWTYPE;
BEGIN
    IF NEW.branch_id IS NULL OR NEW.inherited THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.branches b
         WHERE b.organization_id = NEW.organization_id AND b.id = NEW.branch_id AND b.active
    ) THEN
        RAISE check_violation USING MESSAGE = 'Turnaround branch override requires an active branch';
    END IF;
    SELECT * INTO parent
      FROM public.turnaround_settings_config
     WHERE organization_id = NEW.organization_id
       AND id = NEW.parent_revision
       AND branch_id IS NULL;
    IF NOT FOUND OR NOT parent.branch_override_allowed THEN
        RAISE check_violation USING MESSAGE = 'Branch turnaround override is not permitted by parent organization revision';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_turnaround_settings_revision() FROM PUBLIC;
CREATE TRIGGER turnaround_scope_guard BEFORE INSERT ON turnaround_settings_config
    FOR EACH ROW EXECUTE FUNCTION validate_turnaround_settings_revision();

ALTER TABLE turnaround_settings_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE turnaround_settings_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON turnaround_settings_config FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
GRANT SELECT, INSERT ON turnaround_settings_config TO lab_runtime;
CREATE POLICY inspect ON turnaround_settings_config FOR SELECT TO lab_migrator USING (true);
CREATE POLICY rt_select ON turnaround_settings_config FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
        OR (
            (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
            AND (
                EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
                OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
            )
        )
    )
);
CREATE POLICY rt_insert ON turnaround_settings_config FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        (branch_id IS NULL
            AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
            AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage')))
        OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
            AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
                 OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read')))
            AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage')))
    )
);
CREATE POLICY rt_author ON turnaround_settings_config AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE FUNCTION turnaround_active_branches() RETURNS TABLE(id uuid, code text, name text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT b.id, b.code, b.name
   FROM public.branches b
  WHERE public.valid_runtime_scope()
    AND b.organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND b.active
    AND (
        EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
    )
  ORDER BY b.name, b.id
$$;
REVOKE ALL ON FUNCTION turnaround_active_branches() FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION turnaround_active_branches() TO lab_runtime;

CREATE FUNCTION turnaround_test_targets()
RETURNS TABLE(
    test_id uuid,
    test_code text,
    test_name text,
    department_name text,
    draft_revision_id uuid,
    draft_revision bigint,
    start_event text,
    end_event text,
    minutes text,
    hours text,
    turnaround_note text
)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT t.id, t.code, t.name, dep.name, head.id, head.revision,
        head.definition->'timing'->>'startEvent',
        head.definition->'timing'->>'endEvent',
        head.definition->'timing'->>'minutes',
        head.definition->'timing'->>'hours',
        head.definition->>'turnaroundReviewNote'
   FROM public.tests t
   JOIN public.departments dep ON (dep.organization_id, dep.id) = (t.organization_id, t.department_id)
   JOIN LATERAL (
       SELECT r.id, r.revision, r.definition
         FROM public.clinical_draft_revisions r
        WHERE r.organization_id = t.organization_id AND r.test_id = t.id
        ORDER BY r.revision DESC LIMIT 1
   ) head ON true
  WHERE public.valid_runtime_scope()
    AND t.organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (
        EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'turnaround.manage'))
    )
  ORDER BY t.code, t.id
$$;
REVOKE ALL ON FUNCTION turnaround_test_targets() FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION turnaround_test_targets() TO lab_runtime;

CREATE FUNCTION turnaround_settings_audit(target_branch uuid, max_rows integer)
RETURNS TABLE(
    id uuid,
    branch_id uuid,
    actor_kind text,
    actor_id uuid,
    target_scope text,
    action text,
    entity_type text,
    entity_id uuid,
    changes_text text,
    created_at timestamptz
)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    rev uuid := nullif(current_setting('lab.revision', true), '')::uuid;
    has_org boolean;
    has_branch boolean;
    safe_limit integer := least(greatest(coalesce(max_rows, 50), 1), 100);
BEGIN
    IF org IS NULL OR site IS NULL OR ticket IS NULL OR rev IS NULL OR NOT public.valid_runtime_scope() THEN
        RAISE insufficient_privilege;
    END IF;
    has_org := EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'turnaround.manage'));
    has_branch := EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'turnaround.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'turnaround.manage'));
    IF NOT has_org AND NOT has_branch THEN
        RAISE insufficient_privilege;
    END IF;
    IF target_branch IS NOT NULL AND NOT has_org AND target_branch <> site THEN
        RAISE insufficient_privilege;
    END IF;
    RETURN QUERY
    SELECT a.id, a.branch_id, a.actor_kind, a.actor_id, a.target_scope,
           a.action, a.entity_type, a.entity_id,
           coalesce(a.changes::text, '{}'), a.created_at
      FROM public.audit_events a
     WHERE a.organization_id = org
       AND a.entity_type = 'turnaround_settings'
       AND (has_org OR a.target_scope = 'ORGANIZATION' OR a.branch_id = site)
       AND (target_branch IS NULL OR a.branch_id = target_branch OR a.target_scope = 'ORGANIZATION')
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT safe_limit;
END $$;
REVOKE ALL ON FUNCTION turnaround_settings_audit(uuid, integer) FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION turnaround_settings_audit(uuid, integer) TO lab_runtime;

-- =========================================================================
-- 6. Generic Billing Settings (Decision A: billing.settings.read / manage)
-- =========================================================================

CREATE TABLE billing_settings_config (
    organization_id uuid NOT NULL REFERENCES organizations,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    branch_id uuid,
    revision bigint NOT NULL CHECK (revision > 0),
    inherited boolean NOT NULL DEFAULT false,
    branch_override_allowed boolean,
    parent_revision uuid,
    settings jsonb CHECK (
        settings IS NULL
        OR (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) <= 65536)
    ),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE NULLS NOT DISTINCT (organization_id, branch_id, revision),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, parent_revision) REFERENCES billing_settings_config(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id),
    CHECK (
        (branch_id IS NULL AND NOT inherited AND branch_override_allowed IS NOT NULL AND parent_revision IS NULL)
        OR (branch_id IS NOT NULL AND branch_override_allowed IS NULL AND (
            (inherited AND parent_revision IS NULL)
            OR (NOT inherited AND parent_revision IS NOT NULL)
        ))
    ),
    CHECK (
        (inherited AND settings IS NULL)
        OR (NOT inherited AND settings IS NOT NULL)
    )
);
CREATE INDEX billing_settings_lookup ON billing_settings_config(organization_id, branch_id, revision DESC);

CREATE FUNCTION validate_billing_settings_revision() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    parent public.billing_settings_config%ROWTYPE;
BEGIN
    IF NEW.branch_id IS NULL OR NEW.inherited THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.branches b
         WHERE b.organization_id = NEW.organization_id AND b.id = NEW.branch_id AND b.active
    ) THEN
        RAISE check_violation USING MESSAGE = 'Billing settings branch override requires an active branch';
    END IF;
    SELECT * INTO parent
      FROM public.billing_settings_config
     WHERE organization_id = NEW.organization_id
       AND id = NEW.parent_revision
       AND branch_id IS NULL;
    IF NOT FOUND OR NOT parent.branch_override_allowed THEN
        RAISE check_violation USING MESSAGE = 'Branch billing settings override is not permitted by parent organization revision';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_billing_settings_revision() FROM PUBLIC;
CREATE TRIGGER billing_settings_scope_guard BEFORE INSERT ON billing_settings_config
    FOR EACH ROW EXECUTE FUNCTION validate_billing_settings_revision();

ALTER TABLE billing_settings_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_settings_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON billing_settings_config FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
GRANT SELECT, INSERT ON billing_settings_config TO lab_runtime;
CREATE POLICY inspect ON billing_settings_config FOR SELECT TO lab_migrator USING (true);
CREATE POLICY rt_select ON billing_settings_config FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
        EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
        OR EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
        OR (
            (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
            AND (
                EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
                OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
            )
        )
    )
);
CREATE POLICY rt_insert ON billing_settings_config FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_fresh_totp(300))
    AND (
        (branch_id IS NULL
            AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
            AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage')))
        OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
            AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
                 OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                    nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read')))
            AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage')))
    )
);
CREATE POLICY rt_author ON billing_settings_config AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE FUNCTION billing_settings_active_branches() RETURNS TABLE(id uuid, code text, name text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT b.id, b.code, b.name
   FROM public.branches b
  WHERE public.valid_runtime_scope()
    AND b.organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND b.active
    AND (
        EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
    )
  ORDER BY b.name, b.id
$$;
REVOKE ALL ON FUNCTION billing_settings_active_branches() FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION billing_settings_active_branches() TO lab_runtime;

-- Minimal read-only metadata options for rate category & discount policy associations (ZERO prices or ceilings).
CREATE FUNCTION billing_settings_reference_options()
RETURNS TABLE(kind text, id uuid, code text, name text, active boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 WITH auth AS (
     SELECT public.valid_runtime_scope()
        AND (
            EXISTS (SELECT 1 FROM public.verify_organization_scope(
                nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
            OR EXISTS (SELECT 1 FROM public.verify_scope(
                nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.read'))
            OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
                nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
            OR EXISTS (SELECT 1 FROM public.verify_scope(
                nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'billing.settings.manage'))
        ) AS ok,
        nullif(current_setting('lab.org', true), '')::uuid AS org
 )
 SELECT 'RATE_CATEGORY'::text, c.id, c.code, c.name, c.active
   FROM public.price_draft_categories c, auth
  WHERE auth.ok AND c.organization_id = auth.org
 UNION ALL
 SELECT 'DISCOUNT_DEFINITION'::text, d.id, d.code, coalesce(head.name, d.code), coalesce(head.active, true)
   FROM public.discount_draft_definitions d
   CROSS JOIN auth
   LEFT JOIN LATERAL (
       SELECT r.name, r.active
         FROM public.discount_draft_revisions r
        WHERE r.organization_id = d.organization_id AND r.definition_id = d.id AND r.branch_id IS NULL
        ORDER BY r.revision DESC LIMIT 1
   ) head ON true
  WHERE auth.ok AND d.organization_id = auth.org
  ORDER BY 1, 3, 2
$$;
REVOKE ALL ON FUNCTION billing_settings_reference_options() FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION billing_settings_reference_options() TO lab_runtime;

CREATE FUNCTION billing_settings_audit(target_branch uuid, max_rows integer)
RETURNS TABLE(
    id uuid,
    branch_id uuid,
    actor_kind text,
    actor_id uuid,
    target_scope text,
    action text,
    entity_type text,
    entity_id uuid,
    changes_text text,
    created_at timestamptz
)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    rev uuid := nullif(current_setting('lab.revision', true), '')::uuid;
    has_org boolean;
    has_branch boolean;
    safe_limit integer := least(greatest(coalesce(max_rows, 50), 1), 100);
BEGIN
    IF org IS NULL OR site IS NULL OR ticket IS NULL OR rev IS NULL OR NOT public.valid_runtime_scope() THEN
        RAISE insufficient_privilege;
    END IF;
    has_org := EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'billing.settings.read'))
        OR EXISTS (SELECT 1 FROM public.verify_organization_scope(ticket, rev, 'billing.settings.manage'));
    has_branch := EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'billing.settings.read'))
        OR EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'billing.settings.manage'));
    IF NOT has_org AND NOT has_branch THEN
        RAISE insufficient_privilege;
    END IF;
    IF target_branch IS NOT NULL AND NOT has_org AND target_branch <> site THEN
        RAISE insufficient_privilege;
    END IF;
    RETURN QUERY
    SELECT a.id, a.branch_id, a.actor_kind, a.actor_id, a.target_scope,
           a.action, a.entity_type, a.entity_id,
           coalesce(a.changes::text, '{}'), a.created_at
      FROM public.audit_events a
     WHERE a.organization_id = org
       AND a.entity_type = 'billing_settings'
       AND (has_org OR a.target_scope = 'ORGANIZATION' OR a.branch_id = site)
       AND (target_branch IS NULL OR a.branch_id = target_branch OR a.target_scope = 'ORGANIZATION')
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT safe_limit;
END $$;
REVOKE ALL ON FUNCTION billing_settings_audit(uuid, integer) FROM PUBLIC, lab_identity, lab_resolver;
GRANT EXECUTE ON FUNCTION billing_settings_audit(uuid, integer) TO lab_runtime;
