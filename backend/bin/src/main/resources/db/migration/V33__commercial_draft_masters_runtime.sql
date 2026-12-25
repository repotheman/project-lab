-- Phase 5C V33: Approved draft-only runtime access for Price, Discount and Package Masters (D-1..D-6).
-- Preserves V1-V32 immutable and keeps V28 enterprise governance frozen.
-- Zero auto-grants to existing roles; zero changes to frozen V11/V20 authority_registry.
-- Operational billing, live pricing, tax/rounding/stacking rules and clinical publication remain disabled.

-- 1. Seed the 7 commercial draft permissions (denied by default; unassigned).
INSERT INTO permissions(code) VALUES
    ('price.read'),
    ('price.manage'),
    ('discount.read'),
    ('discount.manage'),
    ('discount.restrict'),
    ('package.read'),
    ('package.manage')
ON CONFLICT (code) DO NOTHING;

-- Register ADR-34 classifications in V29 mvp_permissions without auto-enabling ADR-34 live assignment.
INSERT INTO mvp_permissions(code, classification, scope, enabled) VALUES
    ('price.read',        'ORDINARY',  'EITHER',       false),
    ('price.manage',      'PROTECTED', 'EITHER',       false),
    ('discount.read',     'ORDINARY',  'EITHER',       false),
    ('discount.manage',   'PROTECTED', 'EITHER',       false),
    ('discount.restrict', 'PROTECTED', 'EITHER',       false),
    ('package.read',      'ORDINARY',  'EITHER',       false),
    ('package.manage',    'ORDINARY',  'ORGANIZATION', false)
ON CONFLICT (code) DO NOTHING;

-- 2. Configurable organization-level maximum override ceiling (D-6 / senior refinement #6).
-- Nullable for backward compatibility with existing V32 staging rows; enforced whenever set.
-- Live V33 org BOUNDED_REPLACEMENT writes require an explicit ceiling in both API and UI.
ALTER TABLE discount_draft_revisions
    ADD COLUMN max_override_value numeric,
    ADD CONSTRAINT discount_max_override_finite CHECK (
        max_override_value IS NULL
        OR (max_override_value >= 0 AND max_override_value < 'Infinity'::numeric)
    ),
    ADD CONSTRAINT discount_max_override_scope CHECK (
        max_override_value IS NULL
        OR (
            branch_id IS NULL
            AND override_mode = 'BOUNDED_REPLACEMENT'
            AND max_override_value >= max_value
            AND (kind <> 'PERCENTAGE' OR max_override_value <= 100)
        )
    );

CREATE OR REPLACE FUNCTION validate_discount_draft_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    parent public.discount_draft_revisions%ROWTYPE;
BEGIN
    IF NEW.branch_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT * INTO parent
      FROM public.discount_draft_revisions
     WHERE organization_id = NEW.organization_id
       AND id = NEW.parent_revision
       AND branch_id IS NULL
       AND definition_id = NEW.definition_id;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'Branch discount override must reference an org revision of the same definition';
    END IF;
    IF parent.override_mode = 'LOCKED' THEN
        RAISE check_violation USING MESSAGE = 'Parent discount revision locks branch overrides';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.discount_draft_eligible_branches e
         WHERE e.organization_id = NEW.organization_id
           AND e.revision_id = parent.id
           AND e.branch_id = NEW.branch_id
    ) THEN
        RAISE check_violation USING MESSAGE = 'Branch is not eligible on the parent discount revision';
    END IF;
    IF parent.unit <> NEW.unit THEN
        RAISE check_violation USING MESSAGE = 'Branch override unit must match parent unit';
    END IF;
    IF NEW.effective_from < parent.effective_from
       OR (parent.effective_until IS NOT NULL AND (NEW.effective_until IS NULL OR NEW.effective_until > parent.effective_until)) THEN
        RAISE check_violation USING MESSAGE = 'Branch override window must fit inside parent effective window';
    END IF;
    IF parent.override_mode = 'TIGHTEN_ONLY' THEN
        IF NEW.max_value > parent.max_value
           OR (parent.requires_reason AND NOT NEW.requires_reason)
           OR (parent.requires_approval_ref AND NOT NEW.requires_approval_ref)
           OR (NOT parent.allow_manual_entry AND NEW.allow_manual_entry) THEN
            RAISE check_violation USING MESSAGE = 'Branch override cannot loosen a TIGHTEN_ONLY parent revision';
        END IF;
    ELSIF parent.override_mode = 'BOUNDED_REPLACEMENT' THEN
        IF parent.max_override_value IS NOT NULL AND NEW.max_value > parent.max_override_value THEN
            RAISE check_violation USING MESSAGE = 'Branch override exceeds organization max_override_value ceiling';
        END IF;
    END IF;
    RETURN NEW;
END $$;

-- 3. MFA & fresh-TOTP helpers + privileged login enforcement for protected commercial codes.
SET ROLE lab_resolver;

CREATE OR REPLACE FUNCTION available_scopes(actor uuid, selected uuid, site uuid)
RETURNS TABLE(organization_id uuid, organization_name text, membership_id uuid, branch_id uuid,
 branch_name text, display_name text, authorization_version bigint, privileged boolean, grants text[])
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT o.id, o.name, m.id, b.id, b.name, m.display_name, o.authorization_version,
   bool_or(r.privileged OR p.code IN (
     'employee.manage', 'role.manage', 'organization.manage', 'branch.manage',
     'report.authorize', 'refund.approve',
     'price.manage', 'discount.manage', 'discount.restrict'
   )),
   array_agg(DISTINCT p.code ORDER BY p.code)
 FROM public.memberships m
 JOIN public.organizations o ON o.id = m.organization_id AND o.active
 JOIN public.branch_memberships bm ON bm.organization_id = m.organization_id AND bm.membership_id = m.id
 JOIN public.branches b ON b.organization_id = o.id AND b.id = bm.branch_id AND b.active
 JOIN public.role_grants g ON (g.organization_id, g.branch_id, g.branch_membership_id) = (o.id, b.id, bm.id)
 JOIN public.roles r ON r.organization_id = o.id AND r.id = g.role_id
 JOIN public.role_permissions rp ON rp.organization_id = o.id AND rp.role_id = r.id
 JOIN public.permissions p ON p.id = rp.permission_id
 WHERE m.user_id = actor AND m.active AND (selected IS NULL OR m.id = selected) AND (site IS NULL OR b.id = site)
 GROUP BY o.id, m.id, b.id ORDER BY o.name, b.name
$$;

-- Checks whether the active ticket's user has MFA enrolled (for org-only protected commercial rights).
CREATE FUNCTION has_enrolled_mfa() RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT EXISTS (
   SELECT 1
     FROM public.auth_tickets t
     JOIN public.users u ON u.id = t.user_id
    WHERE t.id = nullif(current_setting('lab.ticket', true), '')::uuid
      AND t.revision = nullif(current_setting('lab.revision', true), '')::uuid
      AND t.organization_id = nullif(current_setting('lab.org', true), '')::uuid
      AND t.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
      AND t.user_id = nullif(current_setting('lab.actor', true), '')::uuid
      AND NOT t.locked
      AND t.expires_at > clock_timestamp()
      AND u.active
      AND u.security_epoch = t.epoch
      AND u.mfa_secret IS NOT NULL
 )
$$;

-- Checks real TOTP verification evidence bound to the current ticket revision (capped at 300s).
CREATE FUNCTION has_fresh_totp(max_age_secs integer) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT EXISTS (
   SELECT 1
     FROM public.auth_tickets t
     JOIN public.users u ON u.id = t.user_id
     JOIN public.organizations o ON o.id = t.organization_id
    WHERE t.id = nullif(current_setting('lab.ticket', true), '')::uuid
      AND t.revision = nullif(current_setting('lab.revision', true), '')::uuid
      AND t.organization_id = nullif(current_setting('lab.org', true), '')::uuid
      AND t.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
      AND t.user_id = nullif(current_setting('lab.actor', true), '')::uuid
      AND NOT t.locked
      AND t.expires_at > clock_timestamp()
      AND u.active
      AND u.security_epoch = t.epoch
      AND u.mfa_secret IS NOT NULL
      AND o.active
      AND o.authorization_version = t.authorization_version
      AND t.totp_verified_revision = t.revision
      AND t.totp_verified_at IS NOT NULL
      AND t.totp_verified_at <= clock_timestamp()
      AND t.totp_verified_at > clock_timestamp() - make_interval(secs => least(greatest(max_age_secs, 1), 300))
 )
$$;

CREATE FUNCTION verify_fresh_totp_scope(ticket uuid, expected uuid, needed text, max_age_secs integer, use_org boolean)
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

-- Minimal read-only projection of active organization branches for commercial eligible-branch selectors.
CREATE FUNCTION commercial_active_branches() RETURNS TABLE(id uuid, code text, name text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT b.id, b.code, b.name
   FROM public.branches b
  WHERE public.valid_runtime_scope()
    AND b.organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND b.active
    AND (
      EXISTS (SELECT 1 FROM public.verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR EXISTS (SELECT 1 FROM public.verify_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM public.verify_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM public.verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
      OR EXISTS (SELECT 1 FROM public.verify_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
    )
  ORDER BY b.name, b.id
$$;

REVOKE ALL ON FUNCTION has_enrolled_mfa(), has_fresh_totp(integer),
    verify_fresh_totp_scope(uuid, uuid, text, integer, boolean), commercial_active_branches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION has_enrolled_mfa(), has_fresh_totp(integer),
    verify_fresh_totp_scope(uuid, uuid, text, integer, boolean), commercial_active_branches() TO lab_runtime;
GRANT EXECUTE ON FUNCTION available_scopes(uuid, uuid, uuid) TO lab_identity;

RESET ROLE;

-- 4. Least-privilege runtime grants & ticket-bound forced RLS on V21/V30/V31/V32 draft tables.
-- commercial_staging_receipts remains strictly lab_migrator-only (runtime uses organization_idempotency_records / idempotency_records).

GRANT SELECT, INSERT ON
    price_draft_categories,
    price_draft_list_meta,
    price_draft_lists,
    price_draft_revisions,
    price_draft_entries,
    price_draft_packages,
    price_draft_eligible_branches,
    composition_draft_identities,
    composition_draft_revisions,
    composition_draft_members,
    discount_draft_definitions,
    discount_draft_revisions,
    discount_draft_eligible_branches,
    discount_draft_restrictions,
    discount_draft_restriction_revocations
TO lab_runtime;

-- Column-level UPDATE only on mutable directory metadata (immutable history/revocations have zero UPDATE/DELETE).
GRANT UPDATE(name, active, version, updated_at) ON price_draft_categories TO lab_runtime;
GRANT UPDATE(name, description, active, version, updated_at) ON price_draft_list_meta TO lab_runtime;
GRANT UPDATE(description, active, version, updated_at) ON composition_draft_identities TO lab_runtime;

-- Allow SELECT-only reference reading of clinical_draft_revisions for independent package composition & pricing labels.
-- INSERT remains restricted to org catalog.read + catalog.manage (V21 policy unchanged).
CREATE POLICY commercial_read_clinical_drafts ON clinical_draft_revisions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
      OR EXISTS (SELECT 1 FROM verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
    )
);

-- Allow scoped SELECT-only reading of discount draft audit events (all other audit events stay locked to V2 policy).
CREATE POLICY discount_audit_read ON audit_events FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND entity_type IN ('discount_draft', 'discount_restriction')
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM verify_organization_scope(
          nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
      OR (
        (target_scope = 'ORGANIZATION' OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
        AND (
          EXISTS (SELECT 1 FROM verify_scope(
              nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
          OR EXISTS (SELECT 1 FROM verify_scope(
              nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
        )
      )
    )
);

-- ---- Price Master runtime RLS ----

CREATE POLICY rt_select ON price_draft_categories FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
    )
);
CREATE POLICY rt_insert ON price_draft_categories FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage'))
);
CREATE POLICY rt_update ON price_draft_categories FOR UPDATE TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage'))
) WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage'))
);
CREATE POLICY rt_author ON price_draft_categories AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON price_draft_lists FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR (
        (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      )
    )
);
CREATE POLICY rt_insert ON price_draft_lists FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
             OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read')))
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
    )
);

CREATE POLICY rt_select ON price_draft_list_meta FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      OR (
        (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
      )
    )
);
CREATE POLICY rt_insert ON price_draft_list_meta FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
             OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read')))
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
    )
);
CREATE POLICY rt_update ON price_draft_list_meta FOR UPDATE TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
             OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read')))
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
    )
) WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read'))
             OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'price.read')))
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
    )
);
CREATE POLICY rt_author ON price_draft_list_meta AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON price_draft_revisions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_lists l
       WHERE (l.organization_id, l.id) = (price_draft_revisions.organization_id, price_draft_revisions.list_id)
    )
);
CREATE POLICY rt_insert ON price_draft_revisions FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_lists l
       WHERE (l.organization_id, l.id) = (price_draft_revisions.organization_id, price_draft_revisions.list_id)
         AND (
           (l.branch_id IS NULL
             AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
           OR (l.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
             AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
         )
    )
);
CREATE POLICY rt_author ON price_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON price_draft_entries FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_revisions r
       WHERE (r.organization_id, r.id) = (price_draft_entries.organization_id, price_draft_entries.revision_id)
    )
);
CREATE POLICY rt_insert ON price_draft_entries FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_revisions r
      JOIN public.price_draft_lists l ON (l.organization_id, l.id) = (r.organization_id, r.list_id)
       WHERE (r.organization_id, r.id) = (price_draft_entries.organization_id, price_draft_entries.revision_id)
         AND (
           (l.branch_id IS NULL
             AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
           OR (l.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
             AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
         )
    )
);

CREATE POLICY rt_select ON price_draft_packages FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_revisions r
       WHERE (r.organization_id, r.id) = (price_draft_packages.organization_id, price_draft_packages.revision_id)
    )
);
CREATE POLICY rt_insert ON price_draft_packages FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_revisions r
      JOIN public.price_draft_lists l ON (l.organization_id, l.id) = (r.organization_id, r.list_id)
       WHERE (r.organization_id, r.id) = (price_draft_packages.organization_id, price_draft_packages.revision_id)
         AND (
           (l.branch_id IS NULL
             AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
           OR (l.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
             AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage')))
         )
    )
);

CREATE POLICY rt_select ON price_draft_eligible_branches FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.price_draft_revisions r
       WHERE (r.organization_id, r.id) = (price_draft_eligible_branches.organization_id, price_draft_eligible_branches.revision_id)
    )
);
CREATE POLICY rt_insert ON price_draft_eligible_branches FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'price.manage'))
);

-- ---- Package & Profile Master runtime RLS ----

CREATE POLICY rt_select ON composition_draft_identities FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);
CREATE POLICY rt_insert ON composition_draft_identities FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
);
CREATE POLICY rt_update ON composition_draft_identities FOR UPDATE TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
) WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
);
CREATE POLICY rt_author ON composition_draft_identities AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON composition_draft_revisions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);
CREATE POLICY rt_insert ON composition_draft_revisions FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
);
CREATE POLICY rt_author ON composition_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON composition_draft_members FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'package.read'))
    )
);
CREATE POLICY rt_insert ON composition_draft_members FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'package.manage'))
);

-- ---- Discount Master runtime RLS ----

CREATE POLICY rt_select ON discount_draft_definitions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
      OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
    )
);
CREATE POLICY rt_insert ON discount_draft_definitions FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'discount.manage'))
);
CREATE POLICY rt_author ON discount_draft_definitions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON discount_draft_revisions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
      OR (
        (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
        AND (
          EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
          OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
        )
      )
    )
);
CREATE POLICY rt_insert ON discount_draft_revisions FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'discount.manage')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND (EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
             OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read')))
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'discount.manage')))
    )
);
CREATE POLICY rt_author ON discount_draft_revisions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (created_by = nullif(current_setting('lab.actor', true), '')::uuid);

CREATE POLICY rt_select ON discount_draft_eligible_branches FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.discount_draft_revisions r
       WHERE (r.organization_id, r.id) = (discount_draft_eligible_branches.organization_id, discount_draft_eligible_branches.revision_id)
    )
);
CREATE POLICY rt_insert ON discount_draft_eligible_branches FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_enrolled_mfa())
    AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
        nullif(current_setting('lab.revision', true), '')::uuid, 'discount.manage'))
);

CREATE POLICY rt_select ON discount_draft_restrictions FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (
      EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
      OR EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
          nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
      OR (
        (branch_id IS NULL OR branch_id = nullif(current_setting('lab.branch', true), '')::uuid)
        AND (
          EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict'))
          OR EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
              nullif(current_setting('lab.revision', true), '')::uuid, 'discount.read'))
        )
      )
    )
);
CREATE POLICY rt_insert ON discount_draft_restrictions FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_fresh_totp(300))
    AND (
      (branch_id IS NULL
        AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict')))
      OR (branch_id = nullif(current_setting('lab.branch', true), '')::uuid
        AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
            nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict')))
    )
);
-- Prevent self-targeting (no self-restriction or self-relaxation) and pin created_by to actor.
CREATE POLICY rt_author_no_self ON discount_draft_restrictions AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (
      created_by = nullif(current_setting('lab.actor', true), '')::uuid
      AND NOT EXISTS (
        SELECT 1 FROM public.memberships m
         WHERE m.organization_id = discount_draft_restrictions.organization_id
           AND m.id = discount_draft_restrictions.membership_id
           AND m.user_id = nullif(current_setting('lab.actor', true), '')::uuid
      )
    );

CREATE POLICY rt_select ON discount_draft_restriction_revocations FOR SELECT TO lab_runtime USING (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND EXISTS (
      SELECT 1 FROM public.discount_draft_restrictions r
       WHERE (r.organization_id, r.id) = (discount_draft_restriction_revocations.organization_id, discount_draft_restriction_revocations.restriction_id)
    )
);
CREATE POLICY rt_insert ON discount_draft_restriction_revocations FOR INSERT TO lab_runtime WITH CHECK (
    organization_id = nullif(current_setting('lab.org', true), '')::uuid
    AND (SELECT valid_runtime_scope())
    AND (SELECT has_fresh_totp(300))
    AND EXISTS (
      SELECT 1 FROM public.discount_draft_restrictions r
       WHERE (r.organization_id, r.id) = (discount_draft_restriction_revocations.organization_id, discount_draft_restriction_revocations.restriction_id)
         AND (
           (r.branch_id IS NULL
             AND EXISTS (SELECT 1 FROM verify_organization_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict')))
           OR (r.branch_id = nullif(current_setting('lab.branch', true), '')::uuid
             AND EXISTS (SELECT 1 FROM verify_scope(nullif(current_setting('lab.ticket', true), '')::uuid,
                 nullif(current_setting('lab.revision', true), '')::uuid, 'discount.restrict')))
         )
    )
);
CREATE POLICY rt_author_no_self ON discount_draft_restriction_revocations AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (
      created_by = nullif(current_setting('lab.actor', true), '')::uuid
      AND NOT EXISTS (
        SELECT 1 FROM public.discount_draft_restrictions r
        JOIN public.memberships m ON (m.organization_id, m.id) = (r.organization_id, r.membership_id)
         WHERE r.organization_id = discount_draft_restriction_revocations.organization_id
           AND r.id = discount_draft_restriction_revocations.restriction_id
           AND m.user_id = nullif(current_setting('lab.actor', true), '')::uuid
      )
    );
