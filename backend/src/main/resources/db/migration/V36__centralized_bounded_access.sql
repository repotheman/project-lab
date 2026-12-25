-- Phase 5 D-7 Option C: Centralized, Bounded Permission Assignment.
-- Additive migration preserving V1-V35 strictly immutable, V28 enterprise governance frozen,
-- and V29 private mvp_* pilot tables unexposed to lab_runtime.
-- Zero automatic permission grants and zero silent cutover of un-enrolled organizations.

-- 1. Extend roles with optional description, active lifecycle flag, and template marker.
ALTER TABLE roles
    ADD COLUMN description text CHECK (description IS NULL OR length(description) <= 320),
    ADD COLUMN active boolean NOT NULL DEFAULT true,
    ADD COLUMN is_template boolean NOT NULL DEFAULT false;

UPDATE roles
   SET is_template = true
 WHERE name IN ('Organization owner','Branch manager','Receptionist','Cashier',
                'Phlebotomist','Technician','Pathologist','Accountant','Auditor')
   AND created_by IS NOT NULL;

-- 2. Authoritative runtime permission catalog (read-only metadata; mirrors ADR-34 & V29/V33).
CREATE TABLE access_permission_catalog (
    code text PRIMARY KEY REFERENCES permissions(code),
    module text NOT NULL CHECK (module IN (
        'identity','organization','patient','catalog','billing',
        'specimen','laboratory','reporting','audit'
    )),
    display_name text NOT NULL,
    description text NOT NULL,
    classification text NOT NULL CHECK (classification IN ('ORDINARY','PROTECTED','RESERVED')),
    scope text NOT NULL CHECK (scope IN ('BRANCH','EITHER','ORGANIZATION')),
    assignable boolean NOT NULL DEFAULT false,
    requires_mfa boolean NOT NULL DEFAULT false,
    CHECK (NOT assignable OR classification <> 'RESERVED')
);

INSERT INTO access_permission_catalog
    (code, module, display_name, description, classification, scope, assignable, requires_mfa)
VALUES
    -- ORDINARY (implemented & assignable through ordinary workflow with explicit assignment scope)
    ('workspace.read',     'identity',     'Workspace access',           'Open the selected active branch workstation.',                                  'ORDINARY',  'BRANCH',       true,  false),
    ('patient.read',       'patient',      'View patients',              'Search and view patient identity profiles and referring doctors.',              'ORDINARY',  'BRANCH',       true,  false),
    ('patient.create',     'patient',      'Register patients',          'Create new patient records (duplicate candidate review requires View patients).','ORDINARY', 'BRANCH',       true,  false),
    ('catalog.read',       'catalog',      'View catalog',               'Browse shared departments and test definitions.',                               'ORDINARY',  'EITHER',       true,  false),
    ('price.read',         'catalog',      'View rate drafts',           'View draft price schedules, comparisons, and package draft prices.',            'ORDINARY',  'EITHER',       true,  false),
    ('discount.read',      'billing',      'View discount drafts',       'View draft discount policies, overrides, limits, and scoped audit history.',    'ORDINARY',  'EITHER',       true,  false),
    ('package.read',       'catalog',      'View package drafts',        'Browse and preview draft packages and profiles (prices require View rate drafts).','ORDINARY','EITHER',       true,  false),
    ('package.manage',     'catalog',      'Manage package drafts',      'Create and revise draft packages and profiles using Test Master drafts.',       'ORDINARY',  'ORGANIZATION', true,  false),

    -- PROTECTED (implemented & assignable ONLY via dedicated protected workflow + fresh TOTP)
    ('organization.read',  'organization', 'View lab profile',           'View laboratory profile, defaults, and numbering settings.',                    'PROTECTED', 'BRANCH',       true,  false),
    ('organization.manage','organization', 'Manage lab profile',         'Edit laboratory settings, currency, time zone, numbering, and default logo.',   'PROTECTED', 'BRANCH',       true,  true),
    ('branch.read',        'organization', 'View branches',              'List assigned active branches in the laboratory.',                              'PROTECTED', 'BRANCH',       true,  false),
    ('branch.manage',      'organization', 'Manage branches',            'Create branches, edit branch settings, and deactivate/reopen branches.',        'PROTECTED', 'BRANCH',       true,  true),
    ('employee.manage',    'organization', 'Manage employees',           'Enroll, suspend, reactivate, and manage employee branch access and grants.',    'PROTECTED', 'BRANCH',       true,  true),
    ('role.manage',        'organization', 'Manage roles & permissions', 'Create, copy, edit, and inspect custom roles and permission assignments.',      'PROTECTED', 'BRANCH',       true,  true),
    ('template.manage',    'reporting',    'Manage logos & templates',   'Upload and preview private organization or branch logo assets.',                'PROTECTED', 'BRANCH',       true,  false),
    ('patient.update',     'patient',      'Correct patient details',    'Update patient demographic details with optimistic concurrency and audit.',     'PROTECTED', 'BRANCH',       true,  false),
    ('patient.notes',      'patient',      'Restricted patient notes',   'Read, write, and clear restricted patient notes (requires View patients).',     'PROTECTED', 'BRANCH',       true,  false),
    ('doctor.manage',      'patient',      'Manage referring doctors',   'Register referring doctors for the laboratory directory.',                      'PROTECTED', 'BRANCH',       true,  false),
    ('catalog.manage',     'catalog',      'Manage catalog & drafts',    'Create/edit departments, inactive tests, and clinical draft revisions.',        'PROTECTED', 'ORGANIZATION', true,  false),
    ('price.manage',       'catalog',      'Manage rate drafts',         'Create and revise draft price categories, org defaults, and branch overrides.', 'PROTECTED', 'EITHER',       true,  true),
    ('discount.manage',    'billing',      'Manage discount drafts',     'Create and revise draft discount policies and bounded branch overrides.',       'PROTECTED', 'EITHER',       true,  true),
    ('discount.restrict',  'billing',      'Restrict employee discounts','Add and revoke employee discount ceiling restrictions with fresh TOTP.',        'PROTECTED', 'EITHER',       true,  true),

    -- PROTECTED (not yet implemented -> never assignable)
    ('audit.read',         'audit',        'Read audit logs',            'Reserved until Phase 12 audit explorer is released.',                           'PROTECTED', 'BRANCH',       false, false),
    ('invoice.create',     'billing',      'Create invoices',            'Reserved until Phase 7/8 billing engine is released.',                          'PROTECTED', 'BRANCH',       false, false),
    ('payment.collect',    'billing',      'Collect payments',           'Reserved until Phase 7 payment collection is released.',                        'PROTECTED', 'BRANCH',       false, true),
    ('result.verify',      'laboratory',   'Verify results',             'Reserved until Phase 10 clinical verification is released.',                    'PROTECTED', 'BRANCH',       false, true),
    ('report.authorize',   'laboratory',   'Authorize reports',          'Reserved until Phase 10 clinical authorization is released.',                   'PROTECTED', 'BRANCH',       false, true),

    -- RESERVED (future system/module codes -> never assignable)
    ('estimate.create',    'billing',      'Create estimates',           'Reserved for Phase 6/7 estimate workflows.',                                    'RESERVED',  'BRANCH',       false, false),
    ('estimate.read',      'billing',      'View estimates',             'Reserved for Phase 6/7 estimate workflows.',                                    'RESERVED',  'BRANCH',       false, false),
    ('estimate.cancel',    'billing',      'Cancel estimates',           'Reserved for Phase 6/7 estimate workflows.',                                    'RESERVED',  'BRANCH',       false, false),
    ('estimate.convert',   'billing',      'Convert estimates',          'Reserved for Phase 8 atomic booking conversion.',                               'RESERVED',  'BRANCH',       false, false),
    ('order.create',       'laboratory',   'Create orders',              'Reserved for Phase 6/8 order booking.',                                         'RESERVED',  'BRANCH',       false, false),
    ('sample.collect',     'specimen',     'Collect specimens',          'Reserved for Phase 8 specimen tracking.',                                       'RESERVED',  'BRANCH',       false, false),
    ('result.enter',       'laboratory',   'Enter results',              'Reserved for Phase 9 manual result entry.',                                     'RESERVED',  'BRANCH',       false, false),
    ('report.read',        'reporting',    'View released reports',      'Reserved for Phase 11 released reports.',                                       'RESERVED',  'BRANCH',       false, false),
    ('collections.read',   'billing',      'View collections',           'Reserved for Phase 7 daily reconciliation.',                                    'RESERVED',  'BRANCH',       false, false)
ON CONFLICT (code) DO NOTHING;

-- Fail closed for any unclassified code already present in permissions.
INSERT INTO access_permission_catalog
    (code, module, display_name, description, classification, scope, assignable, requires_mfa)
SELECT p.code, 'identity', p.code, 'Unclassified reserved permission.', 'RESERVED', 'BRANCH', false, false
  FROM permissions p
 WHERE NOT EXISTS (SELECT 1 FROM access_permission_catalog c WHERE c.code = p.code);

REVOKE ALL ON access_permission_catalog FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
GRANT SELECT ON access_permission_catalog TO lab_runtime, lab_resolver;

-- 3. Explicit per-organization D-7 opt-in configuration (no silent cutover of existing V8 labs).
CREATE TABLE access_org_config (
    organization_id uuid PRIMARY KEY REFERENCES organizations,
    bounded_assignment boolean NOT NULL DEFAULT false,
    enabled_by_operator uuid,
    evidence_ref uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER authority
    AFTER INSERT OR UPDATE ON access_org_config
    FOR EACH ROW EXECUTE FUNCTION bump_authority();

ALTER TABLE access_org_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_org_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON access_org_config FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE POLICY provision ON access_org_config TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY discover ON access_org_config FOR SELECT TO lab_resolver USING (true);
CREATE POLICY scoped ON access_org_config FOR SELECT TO lab_runtime
    USING (organization_id = nullif(current_setting('lab.org', true), '')::uuid);
CREATE POLICY ticket_guard ON access_org_config AS RESTRICTIVE TO lab_runtime
    USING ((SELECT public.valid_runtime_scope()));
GRANT SELECT ON access_org_config TO lab_resolver, lab_runtime;

-- 4. Private membership-to-verified-person mapping for same-person alternate-account checks.
-- Zero direct privileges to lab_runtime; queried only inside SECURITY DEFINER helpers.
CREATE TABLE access_people (
    organization_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    person_id uuid NOT NULL,
    evidence_ref uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, membership_id),
    UNIQUE (organization_id, evidence_ref),
    FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id)
);

ALTER TABLE access_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_people FORCE ROW LEVEL SECURITY;
REVOKE ALL ON access_people FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE POLICY operator_only ON access_people TO lab_migrator USING (true) WITH CHECK (true);

-- 5. Bounded, non-wildcard, append-only assignment authority allowlist (operator/recovery-only writes).
CREATE TABLE access_assignment_scopes (
    organization_id uuid NOT NULL,
    id uuid NOT NULL,
    administrator_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES access_permission_catalog(code),
    action text NOT NULL CHECK (action IN ('GRANT','REVOKE','RESTRICT','RELAX')),
    enabled boolean NOT NULL,
    operator_ref uuid NOT NULL,
    evidence_ref uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    version bigint GENERATED ALWAYS AS IDENTITY,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, administrator_id) REFERENCES memberships(organization_id, id),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id)
);
CREATE INDEX access_assignment_lookup
    ON access_assignment_scopes(organization_id, administrator_id, branch_id, code, action, version DESC);

CREATE TRIGGER authority
    AFTER INSERT ON access_assignment_scopes
    FOR EACH ROW EXECUTE FUNCTION bump_authority();

ALTER TABLE access_assignment_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_assignment_scopes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON access_assignment_scopes FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE POLICY operator_only ON access_assignment_scopes TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY discover ON access_assignment_scopes FOR SELECT TO lab_resolver USING (true);
GRANT SELECT ON access_assignment_scopes TO lab_resolver;

-- 6. Individual employee ALLOW grants (org or exact branch scope; mutated strictly via change_access).
CREATE TABLE employee_permission_grants (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES access_permission_catalog(code),
    active boolean NOT NULL DEFAULT true,
    granted_by uuid NOT NULL REFERENCES users,
    authority_id uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    revoked_by uuid REFERENCES users,
    revoke_authority_id uuid,
    revoke_reason text CHECK (revoke_reason IS NULL OR length(btrim(revoke_reason)) BETWEEN 1 AND 500),
    revoked_at timestamptz,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, authority_id) REFERENCES access_assignment_scopes(organization_id, id),
    FOREIGN KEY (organization_id, revoke_authority_id) REFERENCES access_assignment_scopes(organization_id, id),
    CHECK (active OR (revoked_by IS NOT NULL AND revoke_authority_id IS NOT NULL AND revoked_at IS NOT NULL))
);
CREATE UNIQUE INDEX emp_perm_grants_org_active
    ON employee_permission_grants(organization_id, membership_id, code)
    WHERE active AND branch_id IS NULL;
CREATE UNIQUE INDEX emp_perm_grants_branch_active
    ON employee_permission_grants(organization_id, membership_id, branch_id, code)
    WHERE active AND branch_id IS NOT NULL;
CREATE INDEX emp_perm_grants_lookup
    ON employee_permission_grants(organization_id, membership_id, branch_id)
    WHERE active;

CREATE TRIGGER authority
    AFTER INSERT OR UPDATE ON employee_permission_grants
    FOR EACH ROW EXECUTE FUNCTION bump_authority();

ALTER TABLE employee_permission_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_permission_grants FORCE ROW LEVEL SECURITY;
REVOKE ALL ON employee_permission_grants FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE POLICY operator_only ON employee_permission_grants TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY discover ON employee_permission_grants FOR SELECT TO lab_resolver USING (true);
GRANT SELECT ON employee_permission_grants TO lab_resolver;

-- 7. Explicit employee DENY restrictions (org DENY wins everywhere; branch DENY wins locally).
CREATE TABLE employee_permission_restrictions (
    id uuid NOT NULL,
    organization_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES access_permission_catalog(code),
    active boolean NOT NULL DEFAULT true,
    created_by uuid NOT NULL REFERENCES users,
    authority_id uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    removed_by uuid REFERENCES users,
    relax_authority_id uuid,
    restore_authority_id uuid,
    remove_reason text CHECK (remove_reason IS NULL OR length(btrim(remove_reason)) BETWEEN 1 AND 500),
    removed_at timestamptz,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, authority_id) REFERENCES access_assignment_scopes(organization_id, id),
    FOREIGN KEY (organization_id, relax_authority_id) REFERENCES access_assignment_scopes(organization_id, id),
    FOREIGN KEY (organization_id, restore_authority_id) REFERENCES access_assignment_scopes(organization_id, id),
    CHECK (active OR (removed_by IS NOT NULL AND relax_authority_id IS NOT NULL
        AND restore_authority_id IS NOT NULL AND removed_at IS NOT NULL))
);
CREATE UNIQUE INDEX emp_perm_restrict_org_active
    ON employee_permission_restrictions(organization_id, membership_id, code)
    WHERE active AND branch_id IS NULL;
CREATE UNIQUE INDEX emp_perm_restrict_branch_active
    ON employee_permission_restrictions(organization_id, membership_id, branch_id, code)
    WHERE active AND branch_id IS NOT NULL;
CREATE INDEX emp_perm_restrict_lookup
    ON employee_permission_restrictions(organization_id, membership_id, branch_id)
    WHERE active;

CREATE TRIGGER authority
    AFTER INSERT OR UPDATE ON employee_permission_restrictions
    FOR EACH ROW EXECUTE FUNCTION bump_authority();

ALTER TABLE employee_permission_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_permission_restrictions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON employee_permission_restrictions FROM PUBLIC, lab_runtime, lab_identity, lab_resolver;
CREATE POLICY operator_only ON employee_permission_restrictions TO lab_migrator USING (true) WITH CHECK (true);
CREATE POLICY discover ON employee_permission_restrictions FOR SELECT TO lab_resolver USING (true);
GRANT SELECT ON employee_permission_restrictions TO lab_resolver;

-- 8. Grant lab_migrator EXECUTE on read-only lab_resolver helpers needed by SECURITY DEFINER functions.
SET ROLE lab_resolver;
GRANT EXECUTE ON FUNCTION has_fresh_totp(integer), available_organization_grants(uuid, uuid) TO lab_migrator;

-- 9. Unified deterministic resolver (active role grants UNION individual grants MINUS active DENY).
-- Org DENY applies everywhere; branch DENY applies locally; inactive roles grant nothing;
-- assignment scopes NEVER enter the exercise union.
CREATE OR REPLACE FUNCTION available_organization_grants(actor uuid, selected uuid) RETURNS text[]
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 WITH raw_codes AS (
   SELECT p.code
     FROM public.memberships m
     JOIN public.organizations o ON o.id = m.organization_id AND o.active
     JOIN public.organization_role_grants og ON og.organization_id = m.organization_id AND og.membership_id = m.id
     JOIN public.roles r ON r.organization_id = og.organization_id AND r.id = og.role_id AND r.active
     JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
     JOIN public.permissions p ON p.id = rp.permission_id
    WHERE m.user_id = actor AND m.active AND m.id = selected
   UNION
   SELECT g.code
     FROM public.memberships m
     JOIN public.organizations o ON o.id = m.organization_id AND o.active
     JOIN public.employee_permission_grants g ON g.organization_id = m.organization_id AND g.membership_id = m.id
    WHERE m.user_id = actor AND m.active AND m.id = selected
      AND g.active AND g.branch_id IS NULL
 )
 SELECT coalesce(array_agg(DISTINCT rc.code ORDER BY rc.code), ARRAY[]::text[])
   FROM raw_codes rc
   JOIN public.memberships m ON m.user_id = actor AND m.id = selected AND m.active
  WHERE NOT EXISTS (
    SELECT 1 FROM public.employee_permission_restrictions d
     WHERE d.organization_id = m.organization_id
       AND d.membership_id = m.id
       AND d.active
       AND d.branch_id IS NULL
       AND d.code = rc.code
  )
$$;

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
          'report.authorize','refund.approve','price.manage','discount.manage','discount.restrict'
        )) FROM effective_grants eg WHERE eg.org_id = eb.org_id AND eg.mem_id = eb.mem_id AND eg.br_id = eb.br_id), false),
        coalesce((SELECT array_agg(DISTINCT eg.code ORDER BY eg.code)
                  FROM effective_grants eg WHERE eg.org_id = eb.org_id AND eg.mem_id = eb.mem_id AND eg.br_id = eb.br_id),
                 ARRAY[]::text[])
   FROM eligible_branches eb
  ORDER BY eb.org_name, eb.br_name
$$;

-- Enforce branch-level DENY on organization-scoped checks as well (zero legacy fallback).
CREATE OR REPLACE FUNCTION verify_organization_scope(ticket uuid, expected uuid, needed text)
RETURNS TABLE(actor uuid, org uuid, branch uuid, label text, verified_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE t public.auth_tickets%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.auth_tickets WHERE id = ticket AND revision = expected
    AND NOT locked AND expires_at > clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM public.users WHERE id = t.user_id AND active AND security_epoch = t.epoch FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM public.organizations WHERE id = t.organization_id AND active
    AND authorization_version = t.authorization_version FOR SHARE;
 IF NOT FOUND THEN RETURN; END IF;
 IF NOT needed = ANY(public.available_organization_grants(t.user_id, t.membership_id)) THEN
    RETURN;
 END IF;
 IF EXISTS (
    SELECT 1 FROM public.employee_permission_restrictions d
     WHERE d.organization_id = t.organization_id
       AND d.membership_id = t.membership_id
       AND d.active
       AND (d.branch_id IS NULL OR d.branch_id = t.branch_id)
       AND d.code = needed
 ) THEN
    RETURN;
 END IF;
 RETURN QUERY SELECT t.user_id, s.organization_id, s.branch_id, s.branch_name, t.authenticated_at
   FROM public.available_scopes(t.user_id, t.membership_id, t.branch_id) s
  WHERE s.organization_id = t.organization_id;
END $$;

CREATE OR REPLACE FUNCTION verify_fresh_totp_scope(ticket uuid, expected uuid, needed text, max_age_secs integer, use_org boolean)
RETURNS TABLE(actor uuid, org uuid, branch uuid, label text, verified_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    t public.auth_tickets%ROWTYPE;
    safe_age integer := least(greatest(max_age_secs, 1), 300);
BEGIN
    SELECT * INTO t FROM public.auth_tickets
     WHERE id = ticket AND revision = expected AND NOT locked AND expires_at > clock_timestamp()
     FOR SHARE;
    IF NOT FOUND THEN RETURN; END IF;
    IF t.totp_verified_revision IS DISTINCT FROM expected
       OR t.totp_verified_at IS NULL
       OR t.totp_verified_at > clock_timestamp()
       OR t.totp_verified_at <= clock_timestamp() - make_interval(secs => safe_age) THEN
        RETURN;
    END IF;
    PERFORM 1 FROM public.users
     WHERE id = t.user_id AND active AND security_epoch = t.epoch AND mfa_secret IS NOT NULL
     FOR SHARE;
    IF NOT FOUND THEN RETURN; END IF;
    PERFORM 1 FROM public.organizations
     WHERE id = t.organization_id AND active AND authorization_version = t.authorization_version
     FOR SHARE;
    IF NOT FOUND THEN RETURN; END IF;
    IF EXISTS (
        SELECT 1 FROM public.employee_permission_restrictions d
         WHERE d.organization_id = t.organization_id
           AND d.membership_id = t.membership_id
           AND d.active
           AND (d.branch_id IS NULL OR d.branch_id = t.branch_id)
           AND d.code = needed
    ) THEN
        RETURN;
    END IF;
    IF use_org THEN
        IF NOT needed = ANY(public.available_organization_grants(t.user_id, t.membership_id)) THEN
            RETURN;
        END IF;
        RETURN QUERY SELECT t.user_id, s.organization_id, s.branch_id, s.branch_name, t.totp_verified_at
          FROM public.available_scopes(t.user_id, t.membership_id, t.branch_id) s
         WHERE s.organization_id = t.organization_id;
    ELSE
        RETURN QUERY SELECT t.user_id, s.organization_id, s.branch_id, s.branch_name, t.totp_verified_at
          FROM public.available_scopes(t.user_id, t.membership_id, t.branch_id) s
         WHERE s.organization_id = t.organization_id AND needed = ANY(s.grants);
    END IF;
END $$;

RESET ROLE;

-- 10. Core D-7 authorization helpers (owned by lab_migrator, fixed search_path).

CREATE FUNCTION bounded_assignment_active(org uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT coalesce((SELECT c.bounded_assignment FROM public.access_org_config c WHERE c.organization_id = org), false)
$$;

CREATE FUNCTION access_same_person(org uuid, actor_member uuid, target_member uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT actor_member = target_member
   OR EXISTS (
     SELECT 1 FROM public.memberships a JOIN public.memberships b
       ON a.organization_id = b.organization_id
      WHERE a.organization_id = org AND a.id = actor_member AND b.id = target_member
        AND a.user_id = b.user_id
   )
   OR EXISTS (
     SELECT 1 FROM public.access_people ap JOIN public.access_people bp
       ON ap.organization_id = bp.organization_id AND ap.person_id = bp.person_id
      WHERE ap.organization_id = org AND ap.membership_id = actor_member AND bp.membership_id = target_member
   )
$$;

CREATE FUNCTION access_scope_id(org uuid, admin_member uuid, scope_branch uuid, p_code text, p_action text) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT id FROM (
   SELECT s.id, s.enabled
     FROM public.access_assignment_scopes s
    WHERE s.organization_id = org
      AND s.administrator_id = admin_member
      AND s.branch_id IS NOT DISTINCT FROM scope_branch
      AND s.code = p_code
      AND s.action = p_action
    ORDER BY s.version DESC
    LIMIT 1
 ) latest
 WHERE latest.enabled
$$;

CREATE FUNCTION access_require_scope(
    org uuid, admin_member uuid, scope_branch uuid, p_code text, p_action text, protected_mode boolean
) RETURNS uuid
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    cat public.access_permission_catalog%ROWTYPE;
    sid uuid;
BEGIN
    SELECT * INTO cat FROM public.access_permission_catalog WHERE code = p_code;
    IF NOT FOUND OR NOT cat.assignable OR cat.classification = 'RESERVED' THEN
        RAISE insufficient_privilege USING MESSAGE = 'PERMISSION_NOT_ASSIGNABLE';
    END IF;
    -- Org-wide DENY/RELAX is allowed for BRANCH-only codes (an org DENY applies everywhere).
    -- Org-wide GRANT/REVOKE is forbidden for BRANCH-only codes (branch rights never aggregate upward).
    IF (p_action IN ('GRANT','REVOKE') AND scope_branch IS NULL AND cat.scope = 'BRANCH')
       OR (scope_branch IS NOT NULL AND cat.scope = 'ORGANIZATION') THEN
        RAISE insufficient_privilege USING MESSAGE = 'INVALID_PERMISSION_SCOPE';
    END IF;
    IF cat.classification = 'PROTECTED' AND NOT coalesce(protected_mode, false) THEN
        RAISE insufficient_privilege USING MESSAGE = 'PROTECTED_WORKFLOW_REQUIRED';
    END IF;
    sid := public.access_scope_id(org, admin_member, scope_branch, p_code, p_action);
    IF sid IS NULL THEN
        RAISE insufficient_privilege USING MESSAGE = 'ASSIGNMENT_SCOPE_REQUIRED';
    END IF;
    RETURN sid;
END $$;

-- Check whether an org-level or branch-level assignment scope exists (for unbound custom role templates).
CREATE FUNCTION access_any_scope_id(org uuid, admin_member uuid, p_code text, p_action text, protected_mode boolean) RETURNS uuid
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    cat public.access_permission_catalog%ROWTYPE;
    sid uuid;
BEGIN
    SELECT * INTO cat FROM public.access_permission_catalog WHERE code = p_code;
    IF NOT FOUND OR NOT cat.assignable OR cat.classification = 'RESERVED' THEN
        RAISE insufficient_privilege USING MESSAGE = 'PERMISSION_NOT_ASSIGNABLE';
    END IF;
    IF cat.classification = 'PROTECTED' AND NOT coalesce(protected_mode, false) THEN
        RAISE insufficient_privilege USING MESSAGE = 'PROTECTED_WORKFLOW_REQUIRED';
    END IF;
    SELECT latest.id INTO sid FROM (
      SELECT DISTINCT ON (s.branch_id) s.id, s.enabled, s.branch_id
        FROM public.access_assignment_scopes s
        LEFT JOIN public.branches b ON b.organization_id = s.organization_id AND b.id = s.branch_id
       WHERE s.organization_id = org
         AND s.administrator_id = admin_member
         AND s.code = p_code
         AND s.action = p_action
         AND (s.branch_id IS NULL OR b.active)
       ORDER BY s.branch_id, s.version DESC
    ) latest
    WHERE latest.enabled
    ORDER BY (latest.branch_id IS NULL) DESC, latest.id
    LIMIT 1;
    IF sid IS NULL THEN
        RAISE insufficient_privilege USING MESSAGE = 'ASSIGNMENT_SCOPE_REQUIRED';
    END IF;
    RETURN sid;
END $$;

CREATE FUNCTION access_invalidate_member_tickets(org uuid, target_member uuid) RETURNS void
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
 DELETE FROM public.auth_tickets t
  USING public.memberships m
  WHERE m.organization_id = org AND m.id = target_member
    AND t.organization_id = org AND t.membership_id = target_member
$$;

CREATE FUNCTION access_ensure_last_admin(org uuid) RETURNS void
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    admin_codes text[] := ARRAY['workspace.read','branch.manage','employee.manage','organization.manage','role.manage'];
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.memberships m JOIN public.users u ON u.id = m.user_id
         WHERE m.organization_id = org AND m.active AND u.active AND u.mfa_secret IS NOT NULL
           AND public.covers_sites(org, u.id, admin_codes)
    ) THEN
        RAISE serialization_failure USING MESSAGE = 'LAST_EFFECTIVE_ADMIN';
    END IF;
END $$;

CREATE FUNCTION access_member_codes_at_scope(org uuid, member uuid, scope_branch uuid) RETURNS text[]
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 WITH raw_codes AS (
   SELECT p.code
     FROM public.organization_role_grants og
     JOIN public.roles r ON r.organization_id = og.organization_id AND r.id = og.role_id AND r.active
     JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
     JOIN public.permissions p ON p.id = rp.permission_id
    WHERE scope_branch IS NULL AND og.organization_id = org AND og.membership_id = member
   UNION
   SELECT p.code
     FROM public.branch_memberships bm
     JOIN public.role_grants g ON (g.organization_id, g.branch_id, g.branch_membership_id) = (bm.organization_id, bm.branch_id, bm.id)
     JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
     JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
     JOIN public.permissions p ON p.id = rp.permission_id
    WHERE scope_branch IS NOT NULL AND bm.organization_id = org AND bm.membership_id = member AND bm.branch_id = scope_branch
   UNION
   SELECT eg.code
     FROM public.employee_permission_grants eg
    WHERE eg.organization_id = org AND eg.membership_id = member AND eg.active
      AND eg.branch_id IS NOT DISTINCT FROM scope_branch
 )
 SELECT coalesce(array_agg(DISTINCT code ORDER BY code), ARRAY[]::text[]) FROM raw_codes
$$;

-- Extended D-7 role projection (preserves legacy V8 role_view() shape strictly unchanged).
-- SECURITY DEFINER counts all tenant branch and org bindings regardless of selected lab.branch RLS.
CREATE FUNCTION access_role_view(org uuid, rid uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
   'id', r.id,
   'name', r.name,
   'description', r.description,
   'active', r.active,
   'isTemplate', r.is_template,
   'privileged', r.privileged,
   'version', r.version,
   'assignmentCount', (
     (SELECT count(*) FROM public.role_grants g WHERE g.organization_id = org AND g.role_id = r.id)
     + (SELECT count(*) FROM public.organization_role_grants og WHERE og.organization_id = org AND og.role_id = r.id)
   ),
   'permissionCodes', coalesce((
     SELECT jsonb_agg(p.code ORDER BY p.code)
       FROM public.role_permissions rp
       JOIN public.permissions p ON p.id = rp.permission_id
      WHERE rp.organization_id = org AND rp.role_id = r.id
   ), '[]'::jsonb)
 )
 FROM public.roles r
 WHERE r.organization_id = org
   AND r.id = rid
   AND org = nullif(current_setting('lab.org', true), '')::uuid
   AND EXISTS (
     SELECT 1 FROM public.auth_tickets t
      WHERE t.id = nullif(current_setting('lab.ticket', true), '')::uuid
        AND t.revision = nullif(current_setting('lab.revision', true), '')::uuid
        AND t.user_id = nullif(current_setting('lab.actor', true), '')::uuid
        AND t.organization_id = org
        AND NOT t.locked
        AND t.expires_at > clock_timestamp()
   )
$$;

-- Update delegable_codes() so D-7 enrolled labs strictly list bounded assignment scopes instead of exercise grants.
CREATE OR REPLACE FUNCTION delegable_codes() RETURNS TABLE(code text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    admin_member uuid;
BEGIN
    PERFORM public.require_admin('role.manage', true);
    IF public.bounded_assignment_active(org) THEN
        SELECT id INTO admin_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
        RETURN QUERY
        SELECT c.code
          FROM public.access_permission_catalog c
         WHERE c.assignable
           AND c.classification = 'ORDINARY'
           AND EXISTS (
             SELECT 1 FROM (
               SELECT DISTINCT ON (s.branch_id) s.enabled, s.branch_id
                 FROM public.access_assignment_scopes s
                 LEFT JOIN public.branches b ON b.organization_id = s.organization_id AND b.id = s.branch_id
                WHERE s.organization_id = org
                  AND s.administrator_id = admin_member
                  AND s.code = c.code
                  AND s.action = 'GRANT'
                  AND (s.branch_id IS NULL OR b.active)
                ORDER BY s.branch_id, s.version DESC
             ) latest WHERE latest.enabled
           )
         ORDER BY c.code;
        RETURN;
    END IF;
    RETURN QUERY SELECT p.code FROM public.permissions p WHERE public.covers_sites(org, actor, ARRAY[p.code]);
END $$;

-- 11. Centralized transactional access mutation command (all D-7 routes execute through here).
CREATE FUNCTION change_access(cmd text, body jsonb, correlation uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    admin_member uuid;
    protected_mode boolean := coalesce((body->>'protectedMode')::boolean, false);
    change_reason text := btrim(coalesce(body->>'reason', ''));
    target_member uuid;
    target_user uuid;
    target_branch uuid;
    target_role uuid;
    source_role uuid;
    grant_id uuid;
    rest_id uuid;
    bm uuid;
    expected bigint := (body->>'expectedVersion')::bigint;
    role_rec public.roles%ROWTYPE;
    grant_rec public.employee_permission_grants%ROWTYPE;
    rest_rec public.employee_permission_restrictions%ROWTYPE;
    role_ids uuid[];
    codes text[];
    old_codes text[];
    added text[];
    removed text[];
    c text;
    b_rec record;
    auth_id uuid;
    restore_auth_id uuid;
    auth_refs jsonb := '[]'::jsonb;
    affected_members uuid[] := ARRAY[]::uuid[];
    affected_scopes jsonb := '[]'::jsonb;
    before_data jsonb := '{}'::jsonb;
    after_data jsonb := '{}'::jsonb;
    entity_type text;
    entity_id uuid;
    audit_scope text := 'ORGANIZATION';
    audit_action text := cmd;
    receipt uuid;
    result jsonb;
    mfa_needed boolean;
    priv_codes text[] := ARRAY[
        'employee.manage','role.manage','organization.manage','branch.manage',
        'report.authorize','refund.approve','price.manage','discount.manage','discount.restrict'
    ];
BEGIN
    IF NOT public.valid_runtime_scope() OR org IS NULL OR site IS NULL OR actor IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    -- Serialize with change_administration using the same organization advisory lock (310).
    PERFORM pg_advisory_xact_lock(hashtextextended(org::text, 310));
    IF NOT public.bounded_assignment_active(org) THEN
        RAISE insufficient_privilege USING MESSAGE = 'BOUNDED_ASSIGNMENT_NOT_ENABLED';
    END IF;
    IF NOT public.has_fresh_totp(300) THEN
        RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED';
    END IF;
    SELECT id INTO admin_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
    IF admin_member IS NULL THEN RAISE insufficient_privilege; END IF;
    IF length(change_reason) < 1 OR length(change_reason) > 500 THEN
        RAISE check_violation USING MESSAGE = 'REASON_REQUIRED';
    END IF;

    IF cmd IN ('CREATE_ROLE','COPY_ROLE','UPDATE_ROLE','SET_ROLE_ACTIVE') THEN
        PERFORM public.require_admin('role.manage', true);
        entity_type := 'access_role';
        IF cmd IN ('CREATE_ROLE','COPY_ROLE') THEN
            IF cmd = 'COPY_ROLE' THEN
                source_role := (body->>'sourceRoleId')::uuid;
                SELECT * INTO role_rec FROM public.roles WHERE organization_id = org AND id = source_role;
                IF NOT FOUND THEN RAISE no_data_found; END IF;
                SELECT coalesce(array_agg(p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
                  FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
                 WHERE rp.organization_id = org AND rp.role_id = source_role;
            ELSE
                codes := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'permissionCodes') ORDER BY 1);
            END IF;
            IF cardinality(codes) = 0 THEN RAISE check_violation USING MESSAGE = 'EMPTY_PERMISSIONS'; END IF;
            FOREACH c IN ARRAY codes LOOP
                auth_id := public.access_any_scope_id(org, admin_member, c, 'GRANT', protected_mode);
                auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'GRANT', 'authorityId', auth_id);
            END LOOP;
            INSERT INTO public.roles(organization_id, name, description, privileged, created_by, active, is_template)
            VALUES (
                org,
                btrim(body->>'name'),
                nullif(btrim(coalesce(body->>'description', '')), ''),
                codes && priv_codes,
                actor,
                true,
                false
            )
            RETURNING id INTO target_role;
            INSERT INTO public.role_permissions(organization_id, role_id, permission_id)
            SELECT org, target_role, p.id FROM public.permissions p WHERE p.code = ANY(codes);
            entity_id := target_role;
            result := public.access_role_view(org, target_role);
            after_data := result;
            added := codes;
            removed := ARRAY[]::text[];
        ELSIF cmd = 'UPDATE_ROLE' THEN
            target_role := (body->>'roleId')::uuid;
            SELECT * INTO role_rec FROM public.roles WHERE organization_id = org AND id = target_role FOR UPDATE;
            IF NOT FOUND THEN RAISE no_data_found; END IF;
            IF role_rec.is_template OR role_rec.name = 'Organization owner' THEN
                RAISE insufficient_privilege USING MESSAGE = 'TEMPLATE_IMMUTABLE';
            END IF;
            IF role_rec.version <> expected THEN RAISE serialization_failure; END IF;
            before_data := public.access_role_view(org, target_role);
            old_codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
            codes := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'permissionCodes') ORDER BY 1);
            IF cardinality(codes) = 0 THEN RAISE check_violation USING MESSAGE = 'EMPTY_PERMISSIONS'; END IF;
            added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes) ORDER BY x);
            removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes) ORDER BY x);

            -- Validate EVERY binding across branch role_grants (including inactive/dormant/closed) AND organization_role_grants.
            FOR b_rec IN
                SELECT bm.membership_id, g.branch_id, m.user_id, m.active AS member_active,
                       b.active AS branch_active, u.active AS user_active, (u.mfa_secret IS NOT NULL) AS has_mfa
                  FROM public.role_grants g
                  JOIN public.branch_memberships bm ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
                  JOIN public.memberships m ON m.organization_id = bm.organization_id AND m.id = bm.membership_id
                  JOIN public.branches b ON b.organization_id = bm.organization_id AND b.id = bm.branch_id
                  JOIN public.users u ON u.id = m.user_id
                 WHERE g.organization_id = org AND g.role_id = target_role
                UNION ALL
                SELECT og.membership_id, NULL::uuid AS branch_id, m.user_id, m.active AS member_active,
                       true AS branch_active, u.active AS user_active, (u.mfa_secret IS NOT NULL) AS has_mfa
                  FROM public.organization_role_grants og
                  JOIN public.memberships m ON m.organization_id = og.organization_id AND m.id = og.membership_id
                  JOIN public.users u ON u.id = m.user_id
                 WHERE og.organization_id = org AND og.role_id = target_role
            LOOP
                IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN
                    RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
                END IF;
                affected_members := array_append(affected_members, b_rec.membership_id);
                affected_scopes := affected_scopes || jsonb_build_object(
                    'membershipId', b_rec.membership_id,
                    'branchId', b_rec.branch_id,
                    'memberActive', b_rec.member_active,
                    'branchActive', b_rec.branch_active
                );
                FOREACH c IN ARRAY added LOOP
                    auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'GRANT', protected_mode);
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'GRANT', 'branchId', b_rec.branch_id, 'authorityId', auth_id);
                    SELECT requires_mfa INTO mfa_needed FROM public.access_permission_catalog WHERE code = c;
                    IF mfa_needed AND (NOT b_rec.user_active OR NOT b_rec.has_mfa) THEN
                        RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED';
                    END IF;
                END LOOP;
                FOREACH c IN ARRAY removed LOOP
                    auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'REVOKE', protected_mode);
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'REVOKE', 'branchId', b_rec.branch_id, 'authorityId', auth_id);
                END LOOP;
            END LOOP;

            -- If unbound, still validate authority over every added/removed code.
            IF cardinality(affected_members) = 0 THEN
                FOREACH c IN ARRAY added LOOP
                    auth_id := public.access_any_scope_id(org, admin_member, c, 'GRANT', protected_mode);
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'GRANT', 'authorityId', auth_id);
                END LOOP;
                FOREACH c IN ARRAY removed LOOP
                    auth_id := public.access_any_scope_id(org, admin_member, c, 'REVOKE', protected_mode);
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'REVOKE', 'authorityId', auth_id);
                END LOOP;
            END IF;

            UPDATE public.roles
               SET name = btrim(body->>'name'),
                   description = nullif(btrim(coalesce(body->>'description', '')), ''),
                   privileged = codes && priv_codes,
                   version = version + 1,
                   updated_at = now()
             WHERE organization_id = org AND id = target_role AND version = expected;
            IF NOT FOUND THEN RAISE serialization_failure; END IF;
            DELETE FROM public.role_permissions WHERE organization_id = org AND role_id = target_role;
            INSERT INTO public.role_permissions(organization_id, role_id, permission_id)
            SELECT org, target_role, p.id FROM public.permissions p WHERE p.code = ANY(codes);
            entity_id := target_role;
            result := public.access_role_view(org, target_role);
            after_data := result;
        ELSE
            -- SET_ROLE_ACTIVE
            target_role := (body->>'roleId')::uuid;
            SELECT * INTO role_rec FROM public.roles WHERE organization_id = org AND id = target_role FOR UPDATE;
            IF NOT FOUND THEN RAISE no_data_found; END IF;
            IF role_rec.is_template OR role_rec.name = 'Organization owner' THEN
                RAISE insufficient_privilege USING MESSAGE = 'TEMPLATE_IMMUTABLE';
            END IF;
            IF role_rec.version <> expected THEN RAISE serialization_failure; END IF;
            before_data := public.access_role_view(org, target_role);
            codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
            FOR b_rec IN
                SELECT bm.membership_id, g.branch_id, u.active AS user_active, (u.mfa_secret IS NOT NULL) AS has_mfa
                  FROM public.role_grants g
                  JOIN public.branch_memberships bm ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
                  JOIN public.memberships m ON m.organization_id = bm.organization_id AND m.id = bm.membership_id
                  JOIN public.users u ON u.id = m.user_id
                 WHERE g.organization_id = org AND g.role_id = target_role
                UNION ALL
                SELECT og.membership_id, NULL::uuid AS branch_id, u.active AS user_active, (u.mfa_secret IS NOT NULL) AS has_mfa
                  FROM public.organization_role_grants og
                  JOIN public.memberships m ON m.organization_id = og.organization_id AND m.id = og.membership_id
                  JOIN public.users u ON u.id = m.user_id
                 WHERE og.organization_id = org AND og.role_id = target_role
            LOOP
                IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN
                    RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
                END IF;
                affected_members := array_append(affected_members, b_rec.membership_id);
                FOREACH c IN ARRAY codes LOOP
                    IF (body->>'active')::boolean THEN
                        auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'GRANT', protected_mode);
                        SELECT requires_mfa INTO mfa_needed FROM public.access_permission_catalog WHERE code = c;
                        IF mfa_needed AND (NOT b_rec.user_active OR NOT b_rec.has_mfa) THEN
                            RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED';
                        END IF;
                    ELSE
                        auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'REVOKE', protected_mode);
                    END IF;
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'branchId', b_rec.branch_id, 'authorityId', auth_id);
                END LOOP;
            END LOOP;
            UPDATE public.roles SET active = (body->>'active')::boolean, version = version + 1, updated_at = now()
             WHERE organization_id = org AND id = target_role AND version = expected;
            IF NOT FOUND THEN RAISE serialization_failure; END IF;
            entity_id := target_role;
            result := public.access_role_view(org, target_role);
            after_data := result;
        END IF;

    ELSIF cmd = 'SET_BRANCH_ACCESS' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := (body->>'branchId')::uuid;
        PERFORM public.require_admin('employee.manage', target_branch IS DISTINCT FROM site);
        SELECT user_id INTO target_user FROM public.memberships WHERE organization_id = org AND id = target_member FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.branches WHERE organization_id = org AND id = target_branch AND active) THEN
            RAISE no_data_found;
        END IF;
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        entity_type := 'access_branch';
        entity_id := target_member;
        audit_scope := 'BRANCH';
        affected_members := ARRAY[target_member];
        SELECT id INTO bm FROM public.branch_memberships
         WHERE organization_id = org AND branch_id = target_branch AND membership_id = target_member;
        before_data := jsonb_build_object('branchId', target_branch, 'member', bm IS NOT NULL);
        IF (body->>'enabled')::boolean THEN
            INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
            VALUES (org, target_branch, target_member)
            ON CONFLICT (organization_id, branch_id, membership_id) DO NOTHING;
        ELSE
            IF bm IS NOT NULL THEN
                old_codes := public.access_member_codes_at_scope(org, target_member, target_branch);
                FOREACH c IN ARRAY old_codes LOOP
                    auth_id := public.access_require_scope(org, admin_member, target_branch, c, 'REVOKE', protected_mode);
                    auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'REVOKE', 'authorityId', auth_id);
                END LOOP;
                UPDATE public.employee_permission_grants
                   SET active = false, revoked_by = actor, revoke_authority_id = public.access_scope_id(org, admin_member, target_branch, code, 'REVOKE'),
                       revoke_reason = change_reason, revoked_at = now(), version = version + 1
                 WHERE organization_id = org AND membership_id = target_member AND branch_id = target_branch AND active;
                DELETE FROM public.role_grants
                 WHERE organization_id = org AND branch_id = target_branch AND branch_membership_id = bm;
                DELETE FROM public.branch_memberships
                 WHERE organization_id = org AND id = bm;
                removed := old_codes;
            END IF;
        END IF;
        UPDATE public.memberships SET version = version + 1, updated_at = now()
         WHERE organization_id = org AND id = target_member;
        after_data := jsonb_build_object('branchId', target_branch, 'member', (body->>'enabled')::boolean);
        result := jsonb_build_object('id', target_member, 'branchId', target_branch, 'enabled', (body->>'enabled')::boolean);

    ELSIF cmd IN ('REPLACE_BRANCH_ROLES','REPLACE_ORG_ROLES') THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := CASE WHEN cmd = 'REPLACE_BRANCH_ROLES' THEN (body->>'branchId')::uuid ELSE NULL END;
        PERFORM public.require_admin('employee.manage', cmd = 'REPLACE_ORG_ROLES' OR target_branch IS DISTINCT FROM site);
        SELECT user_id INTO target_user FROM public.memberships WHERE organization_id = org AND id = target_member AND active FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        IF target_branch IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE organization_id = org AND id = target_branch AND active) THEN
            RAISE no_data_found;
        END IF;
        role_ids := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'roleIds')::uuid);
        IF cardinality(role_ids) <> (SELECT count(*) FROM public.roles r WHERE r.organization_id = org AND r.id = ANY(role_ids) AND r.active) THEN
            RAISE insufficient_privilege USING MESSAGE = 'INVALID_ROLE';
        END IF;
        entity_type := 'access_binding';
        entity_id := target_member;
        audit_scope := CASE WHEN target_branch IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END;
        affected_members := ARRAY[target_member];

        IF target_branch IS NOT NULL THEN
            SELECT id INTO bm FROM public.branch_memberships
             WHERE organization_id = org AND branch_id = target_branch AND membership_id = target_member;
            SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO old_codes
              FROM public.role_grants g
              JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
              JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
              JOIN public.permissions p ON p.id = rp.permission_id
             WHERE g.organization_id = org AND g.branch_id = target_branch AND g.branch_membership_id = bm;
            before_data := jsonb_build_object('branchId', target_branch, 'codes', old_codes);
        ELSE
            SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO old_codes
              FROM public.organization_role_grants og
              JOIN public.roles r ON r.organization_id = og.organization_id AND r.id = og.role_id AND r.active
              JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
              JOIN public.permissions p ON p.id = rp.permission_id
             WHERE og.organization_id = org AND og.membership_id = target_member;
            before_data := jsonb_build_object('branchId', NULL, 'codes', old_codes);
        END IF;

        SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
          FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
         WHERE rp.organization_id = org AND rp.role_id = ANY(role_ids);

        added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes) ORDER BY x);
        removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes) ORDER BY x);

        FOREACH c IN ARRAY added LOOP
            auth_id := public.access_require_scope(org, admin_member, target_branch, c, 'GRANT', protected_mode);
            auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'GRANT', 'authorityId', auth_id);
            SELECT requires_mfa INTO mfa_needed FROM public.access_permission_catalog WHERE code = c;
            IF mfa_needed AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = target_user AND active AND mfa_secret IS NOT NULL) THEN
                RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED';
            END IF;
        END LOOP;
        FOREACH c IN ARRAY removed LOOP
            auth_id := public.access_require_scope(org, admin_member, target_branch, c, 'REVOKE', protected_mode);
            auth_refs := auth_refs || jsonb_build_object('code', c, 'action', 'REVOKE', 'authorityId', auth_id);
        END LOOP;

        UPDATE public.memberships SET version = version + 1, updated_at = now()
         WHERE organization_id = org AND id = target_member AND version = expected AND active;
        IF NOT FOUND THEN RAISE serialization_failure; END IF;

        IF target_branch IS NOT NULL THEN
            IF bm IS NULL THEN
                INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
                VALUES (org, target_branch, target_member) RETURNING id INTO bm;
            END IF;
            DELETE FROM public.role_grants WHERE organization_id = org AND branch_id = target_branch AND branch_membership_id = bm;
            IF cardinality(role_ids) > 0 THEN
                INSERT INTO public.role_grants(organization_id, branch_id, branch_membership_id, role_id)
                SELECT org, target_branch, bm, unnest(role_ids);
            END IF;
        ELSE
            DELETE FROM public.organization_role_grants WHERE organization_id = org AND membership_id = target_member;
            IF cardinality(role_ids) > 0 THEN
                INSERT INTO public.organization_role_grants(organization_id, membership_id, role_id, granted_by)
                SELECT org, target_member, unnest(role_ids), actor;
            END IF;
        END IF;
        after_data := jsonb_build_object('branchId', target_branch, 'roleIds', role_ids, 'codes', codes);
        result := jsonb_build_object('id', target_member, 'branchId', target_branch, 'roleIds', role_ids);

    ELSIF cmd = 'GRANT_EMPLOYEE_PERMISSION' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := nullif(body->>'branchId', '')::uuid;
        c := btrim(body->>'code');
        PERFORM public.require_admin('employee.manage', target_branch IS NULL OR target_branch IS DISTINCT FROM site);
        SELECT user_id INTO target_user FROM public.memberships WHERE organization_id = org AND id = target_member AND active FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        IF target_branch IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.branch_memberships bm JOIN public.branches b
              ON b.organization_id = bm.organization_id AND b.id = bm.branch_id
             WHERE bm.organization_id = org AND bm.membership_id = target_member AND bm.branch_id = target_branch AND b.active
        ) THEN
            RAISE no_data_found;
        END IF;
        auth_id := public.access_require_scope(org, admin_member, target_branch, c, 'GRANT', protected_mode);
        SELECT requires_mfa INTO mfa_needed FROM public.access_permission_catalog WHERE code = c;
        IF mfa_needed AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = target_user AND active AND mfa_secret IS NOT NULL) THEN
            RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED';
        END IF;
        grant_id := gen_random_uuid();
        INSERT INTO public.employee_permission_grants(id, organization_id, membership_id, branch_id, code, active, granted_by, authority_id, reason)
        VALUES (grant_id, org, target_member, target_branch, c, true, actor, auth_id, change_reason);
        entity_type := 'access_grant';
        entity_id := grant_id;
        audit_scope := CASE WHEN target_branch IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END;
        affected_members := ARRAY[target_member];
        added := ARRAY[c];
        removed := ARRAY[]::text[];
        auth_refs := jsonb_build_array(jsonb_build_object('code', c, 'action', 'GRANT', 'authorityId', auth_id));
        after_data := jsonb_build_object('grantId', grant_id, 'membershipId', target_member, 'branchId', target_branch, 'code', c);
        result := jsonb_build_object('id', grant_id, 'membershipId', target_member, 'branchId', target_branch, 'code', c);

    ELSIF cmd = 'REVOKE_EMPLOYEE_PERMISSION' THEN
        grant_id := (body->>'grantId')::uuid;
        SELECT * INTO grant_rec FROM public.employee_permission_grants
         WHERE organization_id = org AND id = grant_id FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF NOT grant_rec.active THEN RAISE serialization_failure; END IF;
        IF grant_rec.version <> expected THEN RAISE serialization_failure; END IF;
        PERFORM public.require_admin('employee.manage', grant_rec.branch_id IS NULL OR grant_rec.branch_id IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, grant_rec.membership_id) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        auth_id := public.access_require_scope(org, admin_member, grant_rec.branch_id, grant_rec.code, 'REVOKE', protected_mode);
        UPDATE public.employee_permission_grants
           SET active = false, revoked_by = actor, revoke_authority_id = auth_id,
               revoke_reason = change_reason, revoked_at = now(), version = version + 1
         WHERE organization_id = org AND id = grant_id AND version = expected;
        entity_type := 'access_grant';
        entity_id := grant_id;
        target_member := grant_rec.membership_id;
        audit_scope := CASE WHEN grant_rec.branch_id IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END;
        affected_members := ARRAY[grant_rec.membership_id];
        added := ARRAY[]::text[];
        removed := ARRAY[grant_rec.code];
        auth_refs := jsonb_build_array(jsonb_build_object('code', grant_rec.code, 'action', 'REVOKE', 'authorityId', auth_id));
        before_data := jsonb_build_object('grantId', grant_id, 'active', true, 'code', grant_rec.code);
        after_data := jsonb_build_object('grantId', grant_id, 'active', false, 'code', grant_rec.code);
        result := jsonb_build_object('id', grant_id, 'active', false);

    ELSIF cmd = 'ADD_RESTRICTION' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := nullif(body->>'branchId', '')::uuid;
        c := btrim(body->>'code');
        PERFORM public.require_admin('employee.manage', target_branch IS NULL OR target_branch IS DISTINCT FROM site);
        SELECT user_id INTO target_user FROM public.memberships WHERE organization_id = org AND id = target_member FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        IF target_branch IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE organization_id = org AND id = target_branch AND active) THEN
            RAISE no_data_found;
        END IF;
        auth_id := public.access_require_scope(org, admin_member, target_branch, c, 'RESTRICT', protected_mode);
        rest_id := gen_random_uuid();
        INSERT INTO public.employee_permission_restrictions(id, organization_id, membership_id, branch_id, code, active, created_by, authority_id, reason)
        VALUES (rest_id, org, target_member, target_branch, c, true, actor, auth_id, change_reason);
        entity_type := 'access_restriction';
        entity_id := rest_id;
        audit_scope := CASE WHEN target_branch IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END;
        affected_members := ARRAY[target_member];
        added := ARRAY[]::text[];
        removed := ARRAY[c];
        auth_refs := jsonb_build_array(jsonb_build_object('code', c, 'action', 'RESTRICT', 'authorityId', auth_id));
        after_data := jsonb_build_object('restrictionId', rest_id, 'membershipId', target_member, 'branchId', target_branch, 'code', c, 'effect', 'DENY');
        result := jsonb_build_object('id', rest_id, 'membershipId', target_member, 'branchId', target_branch, 'code', c, 'active', true);

    ELSIF cmd = 'REMOVE_RESTRICTION' THEN
        rest_id := (body->>'restrictionId')::uuid;
        SELECT * INTO rest_rec FROM public.employee_permission_restrictions
         WHERE organization_id = org AND id = rest_id FOR UPDATE;
        IF NOT FOUND THEN RAISE no_data_found; END IF;
        IF NOT rest_rec.active THEN RAISE serialization_failure; END IF;
        IF rest_rec.version <> expected THEN RAISE serialization_failure; END IF;
        PERFORM public.require_admin('employee.manage', rest_rec.branch_id IS NULL OR rest_rec.branch_id IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, rest_rec.membership_id) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        -- Removing a DENY requires RELAX at exact scope AND GRANT authority over the restored permission!
        auth_id := public.access_require_scope(org, admin_member, rest_rec.branch_id, rest_rec.code, 'RELAX', protected_mode);
        IF rest_rec.branch_id IS NULL AND EXISTS (
            SELECT 1 FROM public.access_permission_catalog WHERE code = rest_rec.code AND scope = 'BRANCH'
        ) THEN
            -- Org-wide DENY on a BRANCH-only code: require GRANT scope on every active branch where employee belongs.
            restore_auth_id := NULL;
            FOR b_rec IN
                SELECT bm.branch_id FROM public.branch_memberships bm
                  JOIN public.branches b ON b.organization_id = bm.organization_id AND b.id = bm.branch_id AND b.active
                 WHERE bm.organization_id = org AND bm.membership_id = rest_rec.membership_id
                 ORDER BY bm.branch_id
            LOOP
                restore_auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, rest_rec.code, 'GRANT', protected_mode);
            END LOOP;
            IF restore_auth_id IS NULL THEN
                -- If employee has zero branch memberships yet, require at least one branch GRANT scope.
                restore_auth_id := public.access_any_scope_id(org, admin_member, rest_rec.code, 'GRANT', protected_mode);
            END IF;
        ELSE
            restore_auth_id := public.access_require_scope(org, admin_member, rest_rec.branch_id, rest_rec.code, 'GRANT', protected_mode);
        END IF;
        SELECT requires_mfa INTO mfa_needed FROM public.access_permission_catalog WHERE code = rest_rec.code;
        IF mfa_needed AND NOT EXISTS (
            SELECT 1 FROM public.memberships m JOIN public.users u ON u.id = m.user_id
             WHERE m.organization_id = org AND m.id = rest_rec.membership_id AND u.active AND u.mfa_secret IS NOT NULL
        ) THEN
            RAISE insufficient_privilege USING MESSAGE = 'MFA_REQUIRED';
        END IF;
        UPDATE public.employee_permission_restrictions
           SET active = false, removed_by = actor, relax_authority_id = auth_id,
               restore_authority_id = restore_auth_id, remove_reason = change_reason,
               removed_at = now(), version = version + 1
         WHERE organization_id = org AND id = rest_id AND version = expected;
        entity_type := 'access_restriction';
        entity_id := rest_id;
        target_member := rest_rec.membership_id;
        audit_scope := CASE WHEN rest_rec.branch_id IS NULL THEN 'ORGANIZATION' ELSE 'BRANCH' END;
        affected_members := ARRAY[rest_rec.membership_id];
        added := ARRAY[rest_rec.code];
        removed := ARRAY[]::text[];
        auth_refs := jsonb_build_array(
            jsonb_build_object('code', rest_rec.code, 'action', 'RELAX', 'authorityId', auth_id),
            jsonb_build_object('code', rest_rec.code, 'action', 'GRANT', 'authorityId', restore_auth_id)
        );
        before_data := jsonb_build_object('restrictionId', rest_id, 'active', true, 'code', rest_rec.code);
        after_data := jsonb_build_object('restrictionId', rest_id, 'active', false, 'code', rest_rec.code);
        result := jsonb_build_object('id', rest_id, 'active', false);

    ELSE
        RAISE invalid_parameter_value USING MESSAGE = 'UNSUPPORTED_ACCESS_COMMAND';
    END IF;

    -- Always enforce last-effective-administrator protection.
    PERFORM public.access_ensure_last_admin(org);

    -- Immediately revoke active sessions of every affected target employee; keep actor's ticket synced.
    IF cardinality(affected_members) > 0 THEN
        FOREACH target_member IN ARRAY ARRAY(SELECT DISTINCT unnest(affected_members)) LOOP
            PERFORM public.access_invalidate_member_tickets(org, target_member);
        END LOOP;
    END IF;
    UPDATE public.auth_tickets
       SET authorization_version = (SELECT authorization_version FROM public.organizations WHERE id = org)
     WHERE id = ticket;

    INSERT INTO public.audit_events(
        organization_id, branch_id, actor_kind, actor_id, target_scope,
        action, entity_type, entity_id, correlation_id, changes
    )
    VALUES (
        org, site, 'EMPLOYEE', actor, audit_scope,
        audit_action, entity_type, entity_id, correlation,
        jsonb_build_object(
            'reason', change_reason,
            'protectedMode', protected_mode,
            'targetMembershipId', CASE WHEN cardinality(affected_members) = 1 THEN affected_members[1] ELSE NULL END,
            'roleId', target_role,
            'branchId', coalesce(target_branch, CASE WHEN audit_scope = 'BRANCH' THEN site ELSE NULL END),
            'added', coalesce(added, ARRAY[]::text[]),
            'removed', coalesce(removed, ARRAY[]::text[]),
            'before', before_data,
            'after', after_data,
            'authorityRefs', auth_refs,
            'affectedMemberships', coalesce(affected_members, ARRAY[]::uuid[]),
            'affectedScopes', affected_scopes
        )
    );

    INSERT INTO public.admin_receipts(organization_id, branch_id, actor_id, operation, result)
    VALUES (org, site, actor, cmd, result)
    RETURNING id INTO receipt;
    RETURN receipt;
END $$;

-- 12. Ensure legacy change_administration() obeys D-7 bounded assignment whenever bounded_assignment_active(org) is true!
CREATE OR REPLACE FUNCTION change_administration(cmd text, target uuid, body jsonb, correlation uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
 org uuid := nullif(current_setting('lab.org', true), '')::uuid;
 site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
 actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
 ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
 admin_member uuid;
 is_bounded boolean;
 needed text; entity text; before_data jsonb := '{}'; after_data jsonb := '{}'; result jsonb;
 new_version bigint; receipt uuid; employee uuid; bm uuid; role_id_new uuid;
 role_ids uuid[]; codes text[]; allowed text[]; old_codes text[];
 added text[]; removed text[]; c text; b_rec record; auth_id uuid;
 affected_members uuid[] := ARRAY[]::uuid[];
 expected bigint := (body->>'expectedVersion')::bigint;
 admin_codes text[] := ARRAY['workspace.read','branch.manage','employee.manage','organization.manage','role.manage'];
 priv_codes text[] := ARRAY['employee.manage','role.manage','organization.manage','branch.manage',
                            'report.authorize','refund.approve','price.manage','discount.manage','discount.restrict'];
BEGIN
 needed := CASE WHEN cmd = 'PROFILE' THEN 'organization.manage'
    WHEN cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN 'branch.manage'
    WHEN cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN 'employee.manage'
    WHEN cmd IN ('ADD_ROLE','EDIT_ROLE') THEN 'role.manage' END;
 PERFORM public.require_admin(needed, cmd NOT IN ('ASSIGN','EDIT_BRANCH'));
 is_bounded := public.bounded_assignment_active(org);
 SELECT id INTO admin_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
 SELECT s.grants INTO allowed FROM public.available_scopes(actor, NULL, site) s WHERE s.organization_id = org;

 IF is_bounded AND cmd IN ('ADD_ROLE','EDIT_ROLE','ASSIGN','ADD_BRANCH') THEN
   IF NOT public.has_fresh_totp(300) THEN RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED'; END IF;
 END IF;

 IF cmd = 'PROFILE' THEN
   entity := 'organization'; target := org;
   IF body->>'logoId' IS NOT NULL AND NOT EXISTS(
       SELECT 1 FROM public.files WHERE organization_id = org AND branch_id IS NULL AND id = (body->>'logoId')::uuid
        AND purpose = 'LOGO') THEN RAISE no_data_found; END IF;
   INSERT INTO public.organization_config(organization_id, created_by) VALUES(org, actor) ON CONFLICT DO NOTHING;
   UPDATE public.organization_config SET contact = coalesce(body->'contact', contact),
     registration = coalesce(body->>'registration', registration), accreditation = coalesce(body->>'accreditation', accreditation),
     currency = coalesce(body->>'currency', currency), timezone = coalesce(body->>'timezone', timezone),
     mobile_required = coalesce((body->>'mobileRequired')::boolean, mobile_required),
     logo_id = coalesce((body->>'logoId')::uuid, logo_id), numbering = coalesce(body->'numbering', numbering),
     version = version + 1, updated_at = now() WHERE organization_id = org AND version = expected RETURNING version INTO new_version;
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
   UPDATE public.organizations SET name = coalesce(body->>'name', name) WHERE id = org;
   SELECT jsonb_build_object('id', org, 'name', o.name, 'contact', c.contact, 'registration', c.registration,
     'accreditation', c.accreditation, 'currency', c.currency, 'timezone', c.timezone, 'mobileRequired', c.mobile_required,
     'logoId', c.logo_id, 'numbering', c.numbering, 'version', c.version) INTO result
   FROM public.organization_config c JOIN public.organizations o ON o.id = c.organization_id WHERE o.id = org;

 ELSIF cmd IN ('ADD_BRANCH','EDIT_BRANCH') THEN
   entity := 'branch';
   IF cmd = 'ADD_BRANCH' THEN
     SELECT user_id INTO employee FROM public.memberships WHERE id = (body->>'managerId')::uuid AND organization_id = org AND active;
     IF employee IS NULL OR NOT public.covers_sites(org, employee, admin_codes)
        OR NOT public.covers_sites(org, actor, admin_codes) THEN RAISE insufficient_privilege; END IF;
     SELECT r.id INTO role_id_new FROM public.roles r WHERE r.organization_id = org AND r.name = 'Organization owner'
       AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON rp.permission_id = p.id
            WHERE rp.role_id = r.id AND NOT public.covers_sites(org, actor, ARRAY[p.code]));
     IF NOT FOUND OR EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = role_id_new AND NOT public.covers_sites(org, employee, ARRAY[p.code])) THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.branches(organization_id, created_by, code, name, contact, timezone, numbering)
       VALUES(org, actor, body->>'code', body->>'name', body->'contact', body->>'timezone', coalesce(body->'numbering', '[]'))
       RETURNING id INTO target;
     -- Note: newly created branch intentionally receives ZERO access_assignment_scopes automatically.
     WITH made AS (INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
       SELECT org, target, m.id FROM public.memberships m WHERE m.organization_id = org AND m.user_id IN (employee, actor)
       RETURNING id)
     INSERT INTO public.role_grants SELECT org, target, id, role_id_new FROM made;
   ELSE
     IF target IS DISTINCT FROM site THEN RAISE no_data_found; END IF;
     IF is_bounded AND (body->>'active') IS NOT NULL AND NOT public.has_fresh_totp(300) THEN
       RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED';
     END IF;
     IF (body->>'active')::boolean = false AND NOT public.covers_sites(org, actor, ARRAY['branch.manage'])
        THEN RAISE insufficient_privilege; END IF;
     UPDATE public.branches SET name = coalesce(body->>'name', name), code = coalesce(body->>'code', code),
        contact = coalesce(body->'contact', contact), timezone = coalesce(body->>'timezone', timezone),
        numbering = coalesce(body->'numbering', numbering), active = coalesce((body->>'active')::boolean, active),
        version = version + 1, updated_at = now() WHERE id = site AND organization_id = org AND version = expected;
     IF NOT FOUND THEN RAISE serialization_failure; END IF;
   END IF;
   SELECT jsonb_build_object('id', id, 'code', code, 'name', name, 'contact', contact, 'timezone', timezone,
      'numbering', numbering, 'active', active, 'version', version) INTO result FROM public.branches WHERE id = target;

 ELSIF cmd IN ('ENROLL','EDIT_EMPLOYEE','ASSIGN') THEN
   entity := 'membership';
   IF cmd = 'ENROLL' THEN
     UPDATE public.operator_journal SET consumed_at = now() WHERE proof = (body->>'identityProofRef')::uuid
       AND organization_id = org AND login = body->>'login' AND consumed_at IS NULL AND created_at > now() - interval '24 hours'
       RETURNING subject_id INTO employee;
     IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
     INSERT INTO public.memberships(organization_id, user_id, login, display_name, created_by)
       VALUES(org, employee, body->>'login', body->>'displayName', actor) RETURNING id INTO target;
     -- Record initial person binding only if not previously linked by an operator.
     INSERT INTO public.access_people(organization_id, membership_id, person_id, evidence_ref)
       VALUES(org, target, employee, (body->>'identityProofRef')::uuid)
       ON CONFLICT DO NOTHING;
   ELSE
     SELECT user_id INTO employee FROM public.memberships WHERE id = target AND organization_id = org;
     IF NOT FOUND THEN RAISE no_data_found; END IF;
     IF employee = actor OR (is_bounded AND public.access_same_person(org, admin_member, target)) THEN
       RAISE insufficient_privilege;
     END IF;
     before_data := public.employee_view(org, site, target) - 'displayName' - 'login';
     affected_members := ARRAY[target];
     IF cmd = 'EDIT_EMPLOYEE' THEN
       IF is_bounded THEN
         IF (body->>'active') IS NOT NULL THEN
           IF NOT public.has_fresh_totp(300) THEN RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED'; END IF;
           FOR b_rec IN
             SELECT DISTINCT br.branch_id
               FROM (
                 SELECT NULL::uuid AS branch_id
                  WHERE EXISTS (SELECT 1 FROM public.organization_role_grants og WHERE og.organization_id = org AND og.membership_id = target)
                     OR EXISTS (SELECT 1 FROM public.employee_permission_grants eg WHERE eg.organization_id = org AND eg.membership_id = target AND eg.branch_id IS NULL AND eg.active)
                 UNION
                 SELECT bm.branch_id FROM public.branch_memberships bm WHERE bm.organization_id = org AND bm.membership_id = target
               ) br
           LOOP
             codes := public.access_member_codes_at_scope(org, target, b_rec.branch_id);
             FOREACH c IN ARRAY codes LOOP
               -- Suspend checks REVOKE; reactivate checks GRANT (allowing protected only when explicitly authorized).
               auth_id := public.access_require_scope(
                 org, admin_member, b_rec.branch_id, c,
                 CASE WHEN (body->>'active')::boolean THEN 'GRANT' ELSE 'REVOKE' END, true);
             END LOOP;
           END LOOP;
         END IF;
       ELSE
         IF EXISTS(SELECT 1 FROM public.available_scopes(employee, target, NULL) s
             WHERE NOT public.covers_sites(org, actor, s.grants)) THEN RAISE insufficient_privilege; END IF;
         IF (body->>'active')::boolean = true AND EXISTS(
            SELECT 1 FROM public.branch_memberships b JOIN public.role_grants g ON g.branch_membership_id = b.id
            JOIN public.role_permissions rp ON rp.role_id = g.role_id JOIN public.permissions p ON p.id = rp.permission_id
            WHERE b.membership_id = target AND NOT public.covers_sites(org, actor, ARRAY[p.code]))
            THEN RAISE insufficient_privilege; END IF;
       END IF;
       UPDATE public.memberships SET display_name = coalesce(body->>'displayName', display_name),
          active = coalesce((body->>'active')::boolean, active), version = version + 1, updated_at = now()
          WHERE organization_id = org AND id = target AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
     ELSE
       -- ASSIGN (legacy PUT /employees/{id}/roles)
       role_ids := ARRAY(SELECT jsonb_array_elements_text(body->'roleIds')::uuid);
       IF cardinality(role_ids) <> (SELECT count(*) FROM public.roles r WHERE r.organization_id = org AND r.id = ANY(role_ids) AND r.active)
           THEN RAISE insufficient_privilege; END IF;
       SELECT id INTO bm FROM public.branch_memberships WHERE membership_id = target AND branch_id = site AND organization_id = org;
       IF is_bounded THEN
         SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO old_codes
           FROM public.role_grants g
           JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
           JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
           JOIN public.permissions p ON p.id = rp.permission_id
          WHERE g.organization_id = org AND g.branch_id = site AND g.branch_membership_id = bm;
         SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
           FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
          WHERE rp.organization_id = org AND rp.role_id = ANY(role_ids);
         added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes));
         removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes));
         -- Legacy PUT /employees/{id}/roles is ordinary-only and strictly enforces access_assignment_scopes!
         FOREACH c IN ARRAY added LOOP
           PERFORM public.access_require_scope(org, admin_member, site, c, 'GRANT', false);
         END LOOP;
         FOREACH c IN ARRAY removed LOOP
           PERFORM public.access_require_scope(org, admin_member, site, c, 'REVOKE', false);
         END LOOP;
       ELSE
         IF EXISTS(SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
               WHERE (rp.role_id = ANY(role_ids) OR rp.role_id IN
                  (SELECT g.role_id FROM public.role_grants g WHERE g.branch_membership_id = bm))
               AND NOT p.code = ANY(allowed)) THEN RAISE insufficient_privilege; END IF;
       END IF;
       IF EXISTS(SELECT 1 FROM public.roles r WHERE r.id = ANY(role_ids) AND r.privileged)
           AND NOT EXISTS(SELECT 1 FROM public.users WHERE id = employee AND active AND mfa_secret IS NOT NULL)
           THEN RAISE insufficient_privilege; END IF;
       UPDATE public.memberships SET version = version + 1, updated_at = now()
           WHERE id = target AND organization_id = org AND version = expected AND active;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       IF bm IS NULL THEN
         INSERT INTO public.branch_memberships(organization_id, branch_id, membership_id)
             VALUES(org, site, target) RETURNING id INTO bm;
       END IF;
       DELETE FROM public.role_grants WHERE organization_id = org AND branch_id = site AND branch_membership_id = bm;
       INSERT INTO public.role_grants SELECT org, site, bm, unnest(role_ids);
     END IF;
   END IF;
   result := public.employee_view(org, site, target);
   after_data := result - 'displayName' - 'login';

 ELSE
   -- ADD_ROLE / EDIT_ROLE (legacy /roles routes obey D-7 when bounded_assignment_active(org)!)
   entity := 'role';
   codes := ARRAY(SELECT jsonb_array_elements_text(body->'permissionCodes'));
   IF cardinality(codes) = 0 OR cardinality(codes) <> (SELECT count(*) FROM public.permissions WHERE code = ANY(codes)) THEN
     RAISE insufficient_privilege;
   END IF;
   IF is_bounded THEN
     IF cmd = 'ADD_ROLE' THEN
       FOREACH c IN ARRAY codes LOOP
         PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', false);
       END LOOP;
       INSERT INTO public.roles(organization_id, name, created_by, privileged)
         VALUES(org, body->>'name', actor, codes && priv_codes) RETURNING id INTO target;
     ELSE
       before_data := public.access_role_view(org, target);
       IF before_data IS NULL THEN RAISE no_data_found; END IF;
       IF before_data->>'name' = 'Organization owner' OR (before_data->>'isTemplate')::boolean THEN
         RAISE insufficient_privilege;
       END IF;
       old_codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
       added := ARRAY(SELECT x FROM unnest(codes) x WHERE NOT x = ANY(old_codes));
       removed := ARRAY(SELECT x FROM unnest(old_codes) x WHERE NOT x = ANY(codes));
       FOR b_rec IN
         SELECT bm.membership_id, g.branch_id
           FROM public.role_grants g
           JOIN public.branch_memberships bm
             ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
          WHERE g.organization_id = org AND g.role_id = target
         UNION ALL
         SELECT og.membership_id, NULL::uuid AS branch_id
           FROM public.organization_role_grants og
          WHERE og.organization_id = org AND og.role_id = target
       LOOP
         IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN RAISE insufficient_privilege; END IF;
         affected_members := array_append(affected_members, b_rec.membership_id);
         FOREACH c IN ARRAY added LOOP PERFORM public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'GRANT', false); END LOOP;
         FOREACH c IN ARRAY removed LOOP PERFORM public.access_require_scope(org, admin_member, b_rec.branch_id, c, 'REVOKE', false); END LOOP;
       END LOOP;
       IF cardinality(affected_members) = 0 THEN
         FOREACH c IN ARRAY added LOOP PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', false); END LOOP;
         FOREACH c IN ARRAY removed LOOP PERFORM public.access_any_scope_id(org, admin_member, c, 'REVOKE', false); END LOOP;
       END IF;
       UPDATE public.roles SET name = body->>'name', privileged = codes && priv_codes,
          version = version + 1, updated_at = now() WHERE id = target AND organization_id = org AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       DELETE FROM public.role_permissions WHERE organization_id = org AND role_id = target;
     END IF;
   ELSE
     IF NOT public.covers_sites(org, actor, codes) THEN RAISE insufficient_privilege; END IF;
     IF cmd = 'ADD_ROLE' THEN
       INSERT INTO public.roles(organization_id, name, created_by, privileged)
         VALUES(org, body->>'name', actor, codes && admin_codes[2:5]) RETURNING id INTO target;
     ELSE
       before_data := public.role_view(org, target);
       IF before_data IS NULL THEN RAISE no_data_found; END IF;
       old_codes := ARRAY(SELECT jsonb_array_elements_text(before_data->'permissionCodes'));
       IF before_data->>'name' = 'Organization owner' OR NOT public.covers_sites(org, actor, old_codes)
          OR EXISTS(SELECT 1 FROM public.role_grants g JOIN public.branch_memberships b ON b.id = g.branch_membership_id
             JOIN public.memberships m ON m.id = b.membership_id JOIN public.users u ON u.id = m.user_id
             JOIN public.branches br ON br.id = b.branch_id
             WHERE g.role_id = target AND (m.user_id = actor OR NOT br.active OR
                (codes && admin_codes[2:5] AND u.mfa_secret IS NULL))) THEN RAISE insufficient_privilege; END IF;
       UPDATE public.roles SET name = body->>'name', privileged = codes && admin_codes[2:5],
          version = version + 1, updated_at = now() WHERE id = target AND organization_id = org AND version = expected;
       IF NOT FOUND THEN RAISE serialization_failure; END IF;
       DELETE FROM public.role_permissions WHERE organization_id = org AND role_id = target;
     END IF;
   END IF;
   INSERT INTO public.role_permissions SELECT org, target, id FROM public.permissions WHERE code = ANY(codes);
   result := public.role_view(org, target);
   after_data := result;
 END IF;

 PERFORM public.access_ensure_last_admin(org);

 IF cardinality(affected_members) > 0 THEN
   FOREACH employee IN ARRAY ARRAY(SELECT DISTINCT unnest(affected_members)) LOOP
     PERFORM public.access_invalidate_member_tickets(org, employee);
   END LOOP;
 END IF;
 UPDATE public.auth_tickets SET authorization_version = (SELECT authorization_version FROM public.organizations WHERE id = org)
   WHERE id = ticket;
 INSERT INTO public.audit_events(organization_id, branch_id, actor_id, action, entity_type, entity_id, correlation_id, changes)
 VALUES(org, site, actor, cmd, entity, target, correlation, jsonb_build_object('before', before_data, 'after', after_data,
    'version', result->'version', 'fields', ARRAY(SELECT jsonb_object_keys(body) EXCEPT SELECT 'identityProofRef')));
 INSERT INTO public.admin_receipts(organization_id, branch_id, actor_id, operation, result)
    VALUES(org, site, actor, cmd, result) RETURNING id INTO receipt;
 RETURN receipt;
END $$;

-- 13. Read-only SECURITY DEFINER inspection & audit projections (keeping private tables & audit_events write-only).

CREATE FUNCTION list_assignment_scopes(target_admin uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    actor_member uuid;
    effective_target uuid;
BEGIN
    IF NOT public.valid_runtime_scope() OR org IS NULL OR actor IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    SELECT id INTO actor_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
    IF actor_member IS NULL THEN RAISE insufficient_privilege; END IF;
    effective_target := coalesce(target_admin, actor_member);
    IF effective_target <> actor_member THEN
        IF NOT EXISTS (SELECT 1 FROM public.verify_scope(
            nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'role.manage'))
           OR NOT public.covers_sites(org, actor, ARRAY['role.manage']) THEN
            RAISE insufficient_privilege;
        END IF;
    END IF;
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'id', latest.id,
            'administratorId', latest.administrator_id,
            'branchId', latest.branch_id,
            'branchName', latest.branch_name,
            'code', latest.code,
            'displayName', latest.display_name,
            'classification', latest.classification,
            'action', latest.action,
            'enabled', latest.enabled,
            'reason', latest.reason,
            'createdAt', latest.created_at
        ) ORDER BY latest.branch_name NULLS FIRST, latest.code, latest.action)
          FROM (
            SELECT DISTINCT ON (s.branch_id, s.code, s.action)
                   s.id, s.administrator_id, s.branch_id, b.name AS branch_name,
                   s.code, c.display_name, c.classification, s.action, s.enabled,
                   s.reason, s.created_at
              FROM public.access_assignment_scopes s
              JOIN public.access_permission_catalog c ON c.code = s.code
              LEFT JOIN public.branches b ON b.organization_id = s.organization_id AND b.id = s.branch_id
             WHERE s.organization_id = org AND s.administrator_id = effective_target
             ORDER BY s.branch_id, s.code, s.action, s.version DESC
          ) latest
         WHERE latest.enabled
    ), '[]'::jsonb);
END $$;

CREATE FUNCTION inspect_employee_access(target_member uuid, target_branch uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    rev uuid := nullif(current_setting('lab.revision', true), '')::uuid;
    actor_member uuid;
    mem public.memberships%ROWTYPE;
    br public.branches%ROWTYPE;
    is_self boolean;
    org_auth bigint;
    effective_branch_grants text[];
    effective_org_grants text[];
    can_admin_any boolean;
    perm_rows jsonb := '[]'::jsonb;
    cat record;
    sources text[];
    denied_by text[];
    allowed boolean;
    denied boolean;
    explanation text;
    assign_actions text[];
    a text;
    s_rec record;
BEGIN
    IF NOT public.valid_runtime_scope() OR org IS NULL OR site IS NULL OR actor IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    SELECT id INTO actor_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
    IF actor_member IS NULL THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO mem FROM public.memberships WHERE organization_id = org AND id = target_member;
    IF NOT FOUND THEN RAISE no_data_found; END IF;
    is_self := public.access_same_person(org, actor_member, target_member);
    can_admin_any := (
        (EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'employee.manage'))
            AND (public.covers_sites(org, actor, ARRAY['employee.manage']) OR coalesce(target_branch, site) = site))
        OR (EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'role.manage'))
            AND public.covers_sites(org, actor, ARRAY['role.manage']))
    );
    IF NOT is_self AND NOT can_admin_any THEN
        RAISE insufficient_privilege;
    END IF;
    SELECT * INTO br FROM public.branches WHERE organization_id = org AND id = coalesce(target_branch, site);
    IF NOT FOUND THEN RAISE no_data_found; END IF;
    SELECT authorization_version INTO org_auth FROM public.organizations WHERE id = org;

    SELECT coalesce(s.grants, ARRAY[]::text[]) INTO effective_branch_grants
      FROM public.available_scopes(mem.user_id, mem.id, br.id) s
     WHERE s.organization_id = org;
    effective_branch_grants := coalesce(effective_branch_grants, ARRAY[]::text[]);
    effective_org_grants := public.available_organization_grants(mem.user_id, mem.id);

    FOR cat IN SELECT * FROM public.access_permission_catalog ORDER BY module, code LOOP
        sources := ARRAY[]::text[];
        denied_by := ARRAY[]::text[];
        FOR s_rec IN
            SELECT r.name AS role_name FROM public.organization_role_grants og
            JOIN public.roles r ON r.organization_id = og.organization_id AND r.id = og.role_id AND r.active
            JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
            JOIN public.permissions p ON p.id = rp.permission_id
            WHERE og.organization_id = org AND og.membership_id = mem.id AND p.code = cat.code
            ORDER BY r.name
        LOOP
            sources := array_append(sources, 'Org role: ' || s_rec.role_name);
        END LOOP;
        FOR s_rec IN
            SELECT r.name AS role_name FROM public.branch_memberships bm
            JOIN public.role_grants g ON (g.organization_id, g.branch_id, g.branch_membership_id) = (bm.organization_id, bm.branch_id, bm.id)
            JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id AND r.active
            JOIN public.role_permissions rp ON rp.organization_id = r.organization_id AND rp.role_id = r.id
            JOIN public.permissions p ON p.id = rp.permission_id
            WHERE bm.organization_id = org AND bm.membership_id = mem.id AND bm.branch_id = br.id AND p.code = cat.code
            ORDER BY r.name
        LOOP
            sources := array_append(sources, 'Branch role: ' || s_rec.role_name);
        END LOOP;
        FOR s_rec IN
            SELECT eg.branch_id, eg.reason FROM public.employee_permission_grants eg
            WHERE eg.organization_id = org AND eg.membership_id = mem.id AND eg.active
              AND eg.code = cat.code AND (eg.branch_id IS NULL OR eg.branch_id = br.id)
        LOOP
            sources := array_append(sources, CASE WHEN s_rec.branch_id IS NULL THEN 'Individual org grant' ELSE 'Individual branch grant' END);
        END LOOP;
        FOR s_rec IN
            SELECT d.branch_id, d.reason FROM public.employee_permission_restrictions d
            WHERE d.organization_id = org AND d.membership_id = mem.id AND d.active
              AND d.code = cat.code AND (d.branch_id IS NULL OR d.branch_id = br.id)
        LOOP
            denied_by := array_append(denied_by,
                CASE WHEN s_rec.branch_id IS NULL THEN 'Org DENY: ' || s_rec.reason
                     ELSE 'Branch DENY (' || br.name || '): ' || s_rec.reason END);
        END LOOP;

        denied := cardinality(denied_by) > 0;
        allowed := mem.active AND br.active AND NOT denied AND (
            (cat.scope = 'ORGANIZATION' AND cat.code = ANY(effective_org_grants))
            OR (cat.scope = 'BRANCH' AND cat.code = ANY(effective_branch_grants))
            OR (cat.scope = 'EITHER' AND (cat.code = ANY(effective_org_grants) OR cat.code = ANY(effective_branch_grants)))
        );
        IF NOT cat.assignable THEN
            explanation := 'Reserved or not yet implemented permission (always denied).';
        ELSIF NOT mem.active THEN
            explanation := 'Employee membership is inactive.';
        ELSIF NOT br.active THEN
            explanation := 'Selected branch is inactive.';
        ELSIF denied THEN
            explanation := array_to_string(denied_by, '; ');
        ELSIF allowed THEN
            explanation := 'Allowed via: ' || array_to_string(sources, ', ');
        ELSE
            explanation := 'No applicable grant at this scope.';
        END IF;

        assign_actions := ARRAY[]::text[];
        IF NOT is_self AND cat.assignable THEN
            FOREACH a IN ARRAY ARRAY['GRANT','REVOKE','RESTRICT','RELAX'] LOOP
                IF public.access_scope_id(org, actor_member, br.id, cat.code, a) IS NOT NULL
                   OR public.access_scope_id(org, actor_member, NULL, cat.code, a) IS NOT NULL THEN
                    assign_actions := array_append(assign_actions, a);
                END IF;
            END LOOP;
        END IF;

        perm_rows := perm_rows || jsonb_build_object(
            'code', cat.code,
            'module', cat.module,
            'displayName', cat.display_name,
            'description', cat.description,
            'classification', cat.classification,
            'scope', cat.scope,
            'assignable', cat.assignable,
            'requiresMfa', cat.requires_mfa,
            'effectiveAllowed', allowed,
            'effectiveDenied', denied,
            'sources', sources,
            'deniedBy', denied_by,
            'explanation', explanation,
            'actorAssignableActions', assign_actions
        );
    END LOOP;

    RETURN jsonb_build_object(
        'membershipId', mem.id,
        'login', mem.login,
        'displayName', mem.display_name,
        'membershipActive', mem.active,
        'membershipVersion', mem.version,
        'branchId', br.id,
        'branchName', br.name,
        'branchActive', br.active,
        'branchMember', EXISTS (
            SELECT 1 FROM public.branch_memberships bm
             WHERE bm.organization_id = org AND bm.membership_id = mem.id AND bm.branch_id = br.id
        ),
        'authorizationVersion', org_auth,
        'boundedAssignment', public.bounded_assignment_active(org),
        'isSelf', is_self,
        'assignedBranches', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', b.id, 'name', b.name, 'active', b.active,
                'member', EXISTS (
                    SELECT 1 FROM public.branch_memberships bm
                     WHERE bm.organization_id = org AND bm.membership_id = mem.id AND bm.branch_id = b.id
                )
            ) ORDER BY b.name, b.id)
              FROM public.branches b WHERE b.organization_id = org
        ), '[]'::jsonb),
        'organizationRoles', coalesce((
            SELECT jsonb_agg(public.access_role_view(org, og.role_id) ORDER BY r.name, r.id)
              FROM public.organization_role_grants og
              JOIN public.roles r ON r.organization_id = og.organization_id AND r.id = og.role_id
             WHERE og.organization_id = org AND og.membership_id = mem.id
        ), '[]'::jsonb),
        'branchRoles', coalesce((
            SELECT jsonb_agg(public.access_role_view(org, g.role_id) ORDER BY r.name, r.id)
              FROM public.branch_memberships bm
              JOIN public.role_grants g ON (g.organization_id, g.branch_id, g.branch_membership_id) = (bm.organization_id, bm.branch_id, bm.id)
              JOIN public.roles r ON r.organization_id = g.organization_id AND r.id = g.role_id
             WHERE bm.organization_id = org AND bm.membership_id = mem.id AND bm.branch_id = br.id
        ), '[]'::jsonb),
        'individualGrants', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', eg.id, 'branchId', eg.branch_id, 'branchName', b.name,
                'code', eg.code, 'active', eg.active, 'version', eg.version,
                'reason', eg.reason, 'createdAt', eg.created_at,
                'revokedAt', eg.revoked_at, 'revokeReason', eg.revoke_reason
            ) ORDER BY eg.active DESC, eg.created_at DESC)
              FROM public.employee_permission_grants eg
              LEFT JOIN public.branches b ON b.organization_id = eg.organization_id AND b.id = eg.branch_id
             WHERE eg.organization_id = org AND eg.membership_id = mem.id
        ), '[]'::jsonb),
        'restrictions', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', d.id, 'branchId', d.branch_id, 'branchName', b.name,
                'code', d.code, 'active', d.active, 'version', d.version,
                'reason', d.reason, 'createdAt', d.created_at,
                'removedAt', d.removed_at, 'removeReason', d.remove_reason
            ) ORDER BY d.active DESC, d.created_at DESC)
              FROM public.employee_permission_restrictions d
              LEFT JOIN public.branches b ON b.organization_id = d.organization_id AND b.id = d.branch_id
             WHERE d.organization_id = org AND d.membership_id = mem.id
        ), '[]'::jsonb),
        'permissions', perm_rows,
        'targetAssignmentScopes', CASE WHEN can_admin_any AND (is_self OR EXISTS (
            SELECT 1 FROM public.verify_scope(ticket, rev, 'role.manage')) AND public.covers_sites(org, actor, ARRAY['role.manage']))
          THEN public.list_assignment_scopes(mem.id)
          ELSE '[]'::jsonb END
    );
END $$;

CREATE FUNCTION access_role_impact(target_role uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
BEGIN
    PERFORM public.require_admin('role.manage', true);
    IF NOT EXISTS (SELECT 1 FROM public.roles WHERE organization_id = org AND id = target_role) THEN
        RAISE no_data_found;
    END IF;
    RETURN coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'membershipId', x.membership_id,
            'displayName', x.display_name,
            'login', x.login,
            'memberActive', x.member_active,
            'scope', x.scope,
            'branchId', x.branch_id,
            'branchName', x.branch_name,
            'branchActive', x.branch_active
        ) ORDER BY x.scope, x.branch_name NULLS FIRST, x.display_name)
          FROM (
            SELECT bm.membership_id, m.display_name, m.login, m.active AS member_active,
                   'BRANCH' AS scope, g.branch_id, b.name AS branch_name, b.active AS branch_active
              FROM public.role_grants g
              JOIN public.branch_memberships bm ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
              JOIN public.memberships m ON m.organization_id = bm.organization_id AND m.id = bm.membership_id
              JOIN public.branches b ON b.organization_id = bm.organization_id AND b.id = bm.branch_id
             WHERE g.organization_id = org AND g.role_id = target_role
            UNION ALL
            SELECT og.membership_id, m.display_name, m.login, m.active AS member_active,
                   'ORGANIZATION' AS scope, NULL::uuid AS branch_id, NULL::text AS branch_name, true AS branch_active
              FROM public.organization_role_grants og
              JOIN public.memberships m ON m.organization_id = og.organization_id AND m.id = og.membership_id
             WHERE og.organization_id = org AND og.role_id = target_role
          ) x
    ), '[]'::jsonb);
END $$;

CREATE FUNCTION access_change_history(target_member uuid, target_role uuid, max_rows integer)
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
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    ticket uuid := nullif(current_setting('lab.ticket', true), '')::uuid;
    rev uuid := nullif(current_setting('lab.revision', true), '')::uuid;
    safe_limit integer := least(greatest(coalesce(max_rows, 50), 1), 100);
BEGIN
    IF NOT public.valid_runtime_scope() OR org IS NULL OR actor IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    IF NOT (
        (EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'role.manage')) AND public.covers_sites(org, actor, ARRAY['role.manage']))
        OR (EXISTS (SELECT 1 FROM public.verify_scope(ticket, rev, 'employee.manage')) AND public.covers_sites(org, actor, ARRAY['employee.manage']))
    ) THEN
        RAISE insufficient_privilege;
    END IF;
    RETURN QUERY
    SELECT a.id, a.branch_id, a.actor_kind, a.actor_id, a.target_scope,
           a.action, a.entity_type, a.entity_id,
           coalesce(a.changes::text, '{}'), a.created_at
      FROM public.audit_events a
     WHERE a.organization_id = org
       AND a.entity_type IN (
         'access_role','access_binding','access_grant','access_restriction',
         'access_branch','access_scope','role','membership','branch'
       )
       AND (target_member IS NULL
            OR a.entity_id = target_member
            OR a.changes->>'targetMembershipId' = target_member::text
            OR (a.changes->'affectedMemberships') @> to_jsonb(ARRAY[target_member::text]))
       AND (target_role IS NULL
            OR a.entity_id = target_role
            OR a.changes->>'roleId' = target_role::text)
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT safe_limit;
END $$;

-- Revalidate bounded assignment authority on idempotent replays before returning any cached receipt.
CREATE FUNCTION check_access_replay_scope(cmd text, body jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    org uuid := nullif(current_setting('lab.org', true), '')::uuid;
    site uuid := nullif(current_setting('lab.branch', true), '')::uuid;
    actor uuid := nullif(current_setting('lab.actor', true), '')::uuid;
    admin_member uuid;
    protected_mode boolean := coalesce((body->>'protectedMode')::boolean, false);
    target_member uuid;
    target_branch uuid;
    target_role uuid;
    grant_rec public.employee_permission_grants%ROWTYPE;
    rest_rec public.employee_permission_restrictions%ROWTYPE;
    codes text[];
    c text;
    b_rec record;
    restore_auth_id uuid;
    role_ids uuid[];
BEGIN
    IF NOT public.valid_runtime_scope() OR org IS NULL OR site IS NULL OR actor IS NULL THEN
        RAISE insufficient_privilege;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(org::text, 310));
    IF NOT public.bounded_assignment_active(org) THEN
        RAISE insufficient_privilege USING MESSAGE = 'BOUNDED_ASSIGNMENT_NOT_ENABLED';
    END IF;
    IF NOT public.has_fresh_totp(300) THEN
        RAISE insufficient_privilege USING MESSAGE = 'FRESH_MFA_REQUIRED';
    END IF;
    SELECT id INTO admin_member FROM public.memberships WHERE organization_id = org AND user_id = actor AND active;
    IF admin_member IS NULL THEN RAISE insufficient_privilege; END IF;

    IF cmd = 'GRANT_EMPLOYEE_PERMISSION' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := nullif(body->>'branchId', '')::uuid;
        PERFORM public.require_admin('employee.manage', target_branch IS NULL OR target_branch IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        PERFORM public.access_require_scope(org, admin_member, target_branch, btrim(body->>'code'), 'GRANT', protected_mode);
    ELSIF cmd = 'REVOKE_EMPLOYEE_PERMISSION' THEN
        SELECT * INTO grant_rec FROM public.employee_permission_grants
         WHERE organization_id = org AND id = (body->>'grantId')::uuid;
        IF FOUND THEN
            PERFORM public.require_admin('employee.manage', grant_rec.branch_id IS NULL OR grant_rec.branch_id IS DISTINCT FROM site);
            IF public.access_same_person(org, admin_member, grant_rec.membership_id) THEN
                RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
            END IF;
            PERFORM public.access_require_scope(org, admin_member, grant_rec.branch_id, grant_rec.code, 'REVOKE', protected_mode);
        END IF;
    ELSIF cmd = 'ADD_RESTRICTION' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := nullif(body->>'branchId', '')::uuid;
        PERFORM public.require_admin('employee.manage', target_branch IS NULL OR target_branch IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        PERFORM public.access_require_scope(org, admin_member, target_branch, btrim(body->>'code'), 'RESTRICT', protected_mode);
    ELSIF cmd = 'REMOVE_RESTRICTION' THEN
        SELECT * INTO rest_rec FROM public.employee_permission_restrictions
         WHERE organization_id = org AND id = (body->>'restrictionId')::uuid;
        IF FOUND THEN
            PERFORM public.require_admin('employee.manage', rest_rec.branch_id IS NULL OR rest_rec.branch_id IS DISTINCT FROM site);
            IF public.access_same_person(org, admin_member, rest_rec.membership_id) THEN
                RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
            END IF;
            PERFORM public.access_require_scope(org, admin_member, rest_rec.branch_id, rest_rec.code, 'RELAX', protected_mode);
            IF rest_rec.branch_id IS NULL AND EXISTS (
                SELECT 1 FROM public.access_permission_catalog WHERE code = rest_rec.code AND scope = 'BRANCH'
            ) THEN
                restore_auth_id := NULL;
                FOR b_rec IN
                    SELECT bm.branch_id FROM public.branch_memberships bm
                      JOIN public.branches b ON b.organization_id = bm.organization_id AND b.id = bm.branch_id AND b.active
                     WHERE bm.organization_id = org AND bm.membership_id = rest_rec.membership_id
                     ORDER BY bm.branch_id
                LOOP
                    restore_auth_id := public.access_require_scope(org, admin_member, b_rec.branch_id, rest_rec.code, 'GRANT', protected_mode);
                END LOOP;
                IF restore_auth_id IS NULL THEN
                    PERFORM public.access_any_scope_id(org, admin_member, rest_rec.code, 'GRANT', protected_mode);
                END IF;
            ELSE
                PERFORM public.access_require_scope(org, admin_member, rest_rec.branch_id, rest_rec.code, 'GRANT', protected_mode);
            END IF;
        END IF;
    ELSIF cmd = 'SET_BRANCH_ACCESS' THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := (body->>'branchId')::uuid;
        PERFORM public.require_admin('employee.manage', target_branch IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
    ELSIF cmd IN ('REPLACE_BRANCH_ROLES','REPLACE_ORG_ROLES') THEN
        target_member := (body->>'employeeId')::uuid;
        target_branch := CASE WHEN cmd = 'REPLACE_BRANCH_ROLES' THEN (body->>'branchId')::uuid ELSE NULL END;
        PERFORM public.require_admin('employee.manage', cmd = 'REPLACE_ORG_ROLES' OR target_branch IS DISTINCT FROM site);
        IF public.access_same_person(org, admin_member, target_member) THEN
            RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
        END IF;
        role_ids := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'roleIds')::uuid);
        SELECT coalesce(array_agg(DISTINCT p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
          FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
         WHERE rp.organization_id = org AND rp.role_id = ANY(role_ids);
        FOREACH c IN ARRAY codes LOOP
            PERFORM public.access_require_scope(org, admin_member, target_branch, c, 'GRANT', protected_mode);
        END LOOP;
    ELSIF cmd IN ('CREATE_ROLE','COPY_ROLE','UPDATE_ROLE','SET_ROLE_ACTIVE') THEN
        PERFORM public.require_admin('role.manage', true);
        IF cmd = 'CREATE_ROLE' THEN
            codes := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'permissionCodes') ORDER BY 1);
            FOREACH c IN ARRAY codes LOOP
                PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', protected_mode);
            END LOOP;
        ELSIF cmd = 'COPY_ROLE' THEN
            target_role := (body->>'sourceRoleId')::uuid;
            SELECT coalesce(array_agg(p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
              FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
             WHERE rp.organization_id = org AND rp.role_id = target_role;
            FOREACH c IN ARRAY codes LOOP
                PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', protected_mode);
            END LOOP;
        ELSIF cmd = 'UPDATE_ROLE' THEN
            target_role := (body->>'roleId')::uuid;
            codes := ARRAY(SELECT DISTINCT jsonb_array_elements_text(body->'permissionCodes') ORDER BY 1);
            FOREACH c IN ARRAY codes LOOP
                PERFORM public.access_any_scope_id(org, admin_member, c, 'GRANT', protected_mode);
            END LOOP;
            FOR b_rec IN
                SELECT bm.membership_id FROM public.role_grants g
                  JOIN public.branch_memberships bm ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
                 WHERE g.organization_id = org AND g.role_id = target_role
                UNION ALL
                SELECT og.membership_id FROM public.organization_role_grants og
                 WHERE og.organization_id = org AND og.role_id = target_role
            LOOP
                IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN
                    RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
                END IF;
            END LOOP;
        ELSIF cmd = 'SET_ROLE_ACTIVE' THEN
            target_role := (body->>'roleId')::uuid;
            SELECT coalesce(array_agg(p.code ORDER BY p.code), ARRAY[]::text[]) INTO codes
              FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
             WHERE rp.organization_id = org AND rp.role_id = target_role;
            FOR b_rec IN
                SELECT bm.membership_id, g.branch_id FROM public.role_grants g
                  JOIN public.branch_memberships bm ON (bm.organization_id, bm.branch_id, bm.id) = (g.organization_id, g.branch_id, g.branch_membership_id)
                 WHERE g.organization_id = org AND g.role_id = target_role
                UNION ALL
                SELECT og.membership_id, NULL::uuid AS branch_id FROM public.organization_role_grants og
                 WHERE og.organization_id = org AND og.role_id = target_role
            LOOP
                IF public.access_same_person(org, admin_member, b_rec.membership_id) THEN
                    RAISE insufficient_privilege USING MESSAGE = 'SELF_TARGET_FORBIDDEN';
                END IF;
                FOREACH c IN ARRAY codes LOOP
                    PERFORM public.access_require_scope(
                        org, admin_member, b_rec.branch_id, c,
                        CASE WHEN (body->>'active')::boolean THEN 'GRANT' ELSE 'REVOKE' END,
                        protected_mode);
                END LOOP;
            END LOOP;
        END IF;
    END IF;
END $$;

REVOKE ALL ON FUNCTION
    bounded_assignment_active(uuid),
    access_same_person(uuid, uuid, uuid),
    access_scope_id(uuid, uuid, uuid, text, text),
    access_require_scope(uuid, uuid, uuid, text, text, boolean),
    access_any_scope_id(uuid, uuid, text, text, boolean),
    access_invalidate_member_tickets(uuid, uuid),
    access_ensure_last_admin(uuid),
    access_member_codes_at_scope(uuid, uuid, uuid),
    access_role_view(uuid, uuid),
    change_access(text, jsonb, uuid),
    check_access_replay_scope(text, jsonb),
    list_assignment_scopes(uuid),
    inspect_employee_access(uuid, uuid),
    access_role_impact(uuid),
    access_change_history(uuid, uuid, integer)
FROM PUBLIC, lab_identity, lab_resolver;

GRANT EXECUTE ON FUNCTION
    bounded_assignment_active(uuid),
    access_role_view(uuid, uuid),
    change_access(text, jsonb, uuid),
    check_access_replay_scope(text, jsonb),
    list_assignment_scopes(uuid),
    inspect_employee_access(uuid, uuid),
    access_role_impact(uuid),
    access_change_history(uuid, uuid, integer)
TO lab_runtime;
