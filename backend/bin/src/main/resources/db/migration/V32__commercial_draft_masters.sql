-- Phase 5C additive private staging for Price, Discount and Package Draft Masters.
-- Zero runtime privileges, zero seeded commercial defaults, zero live routes or activation paths.
-- V1-V31 remain immutable; existing V19/V21/V30/V31 tables retain their exact contracts and seals.

-- Shared idempotency ledger for V32 private staging mutations.
CREATE TABLE commercial_staging_receipts (
    organization_id uuid NOT NULL REFERENCES organizations(id),
    actor_id uuid NOT NULL,
    operation text NOT NULL CHECK (length(btrim(operation)) BETWEEN 1 AND 120),
    request_key uuid NOT NULL,
    digest text NOT NULL CHECK (length(digest) = 64 AND digest ~ '^[0-9a-f]{64}$'),
    entity_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, actor_id, operation, request_key),
    FOREIGN KEY (organization_id, actor_id) REFERENCES memberships(organization_id, user_id)
);

-- =========================================================================
-- 1. Price Master metadata & category registry (extends V21/V31 cleanly)
-- =========================================================================

CREATE TABLE price_draft_categories (
    organization_id uuid NOT NULL REFERENCES organizations(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('CUSTOMER', 'CORPORATE')),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    active boolean NOT NULL DEFAULT true,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, code),
    UNIQUE (organization_id, id, kind),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

-- Optional human-readable schedule metadata bound 1:1 to V21 price_draft_lists.
-- Existing V21/V31 fixtures that write directly to price_draft_lists continue unchanged.
CREATE TABLE price_draft_list_meta (
    organization_id uuid NOT NULL,
    list_id uuid NOT NULL,
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    description text CHECK (description IS NULL OR length(btrim(description)) BETWEEN 1 AND 500),
    branch_id uuid,
    category_kind text NOT NULL CHECK (category_kind IN ('CUSTOMER', 'CORPORATE')),
    category_id uuid NOT NULL,
    currency text NOT NULL CHECK (btrim(currency) <> '' AND length(btrim(currency)) <= 16),
    active boolean NOT NULL DEFAULT true,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, list_id),
    UNIQUE (organization_id, code),
    FOREIGN KEY (organization_id, list_id) REFERENCES price_draft_lists(organization_id, id),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, category_id, category_kind)
        REFERENCES price_draft_categories(organization_id, id, kind),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

CREATE FUNCTION validate_price_list_meta() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    list_branch uuid;
BEGIN
    SELECT branch_id INTO STRICT list_branch
      FROM public.price_draft_lists
     WHERE organization_id = NEW.organization_id AND id = NEW.list_id;
    IF list_branch IS DISTINCT FROM NEW.branch_id THEN
        RAISE check_violation USING MESSAGE = 'Price schedule metadata branch must match list scope';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_price_list_meta() FROM PUBLIC;
CREATE TRIGGER price_list_meta_scope BEFORE INSERT OR UPDATE ON price_draft_list_meta
    FOR EACH ROW EXECUTE FUNCTION validate_price_list_meta();

-- =========================================================================
-- 2. Discount Master private staging (generic policy, zero defaults)
-- =========================================================================

CREATE TABLE discount_draft_definitions (
    organization_id uuid NOT NULL REFERENCES organizations(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    kind text NOT NULL CHECK (kind IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE (organization_id, code),
    UNIQUE (organization_id, id, kind),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

CREATE TABLE discount_draft_revisions (
    creation_transaction xid8 NOT NULL DEFAULT pg_current_xact_id(),
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    definition_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    branch_id uuid,
    revision bigint NOT NULL CHECK (revision > 0),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
    active boolean NOT NULL,
    parent_revision uuid,
    max_value numeric NOT NULL CHECK (max_value >= 0 AND max_value < 'Infinity'::numeric),
    unit text NOT NULL CHECK (btrim(unit) <> '' AND length(btrim(unit)) <= 16),
    override_mode text NOT NULL CHECK (override_mode IN ('LOCKED', 'TIGHTEN_ONLY', 'BOUNDED_REPLACEMENT')),
    requires_reason boolean NOT NULL,
    requires_approval_ref boolean NOT NULL,
    allow_manual_entry boolean NOT NULL,
    effective_from timestamptz NOT NULL CHECK (isfinite(effective_from)),
    effective_until timestamptz CHECK (isfinite(effective_until) AND effective_until > effective_from),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    UNIQUE NULLS NOT DISTINCT (organization_id, definition_id, branch_id, revision),
    FOREIGN KEY (organization_id, definition_id, kind)
        REFERENCES discount_draft_definitions(organization_id, id, kind),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id),
    FOREIGN KEY (organization_id, parent_revision) REFERENCES discount_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id),
    CHECK ((branch_id IS NULL) = (parent_revision IS NULL)),
    CHECK (parent_revision IS NULL OR parent_revision <> id),
    CHECK (branch_id IS NULL OR override_mode = 'LOCKED'),
    CHECK (CASE
        WHEN kind = 'PERCENTAGE' THEN unit = 'PERCENT' AND max_value <= 100
        ELSE unit <> 'PERCENT'
    END)
);

CREATE INDEX discount_draft_rev_lookup
    ON discount_draft_revisions(organization_id, definition_id, branch_id, effective_from);

CREATE TABLE discount_draft_eligible_branches (
    organization_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    PRIMARY KEY (organization_id, revision_id, branch_id),
    FOREIGN KEY (organization_id, revision_id) REFERENCES discount_draft_revisions(organization_id, id),
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id)
);

CREATE FUNCTION guard_discount_draft_child() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.discount_draft_revisions
         WHERE organization_id = NEW.organization_id
           AND id = NEW.revision_id
           AND creation_transaction = pg_current_xact_id()
           AND branch_id IS NULL
           AND override_mode <> 'LOCKED'
    ) THEN
        RAISE check_violation USING MESSAGE = 'Eligible branches may only be sealed on an unlocked org revision creation transaction';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_discount_draft_child() FROM PUBLIC;
CREATE TRIGGER sealed BEFORE INSERT ON discount_draft_eligible_branches
    FOR EACH ROW EXECUTE FUNCTION guard_discount_draft_child();

CREATE FUNCTION validate_discount_draft_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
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
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_discount_draft_revision() FROM PUBLIC;
CREATE TRIGGER discount_scope BEFORE INSERT ON discount_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION validate_discount_draft_revision();

-- Private employee-level discount restrictions (does not alter frozen V11/V19/V20 authority_registry).
CREATE TABLE discount_draft_restrictions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    membership_id uuid NOT NULL,
    branch_id uuid,
    definition_id uuid NOT NULL,
    operation_code text NOT NULL CHECK (operation_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
    field_name text NOT NULL CHECK (field_name IN ('maxValue', 'entryModes', 'requiredChecks')),
    kind text NOT NULL CHECK (kind IN ('CEILING', 'SUBSET', 'ADD_CHECKS')),
    ceiling numeric,
    unit text,
    items text[],
    valid_from timestamptz NOT NULL CHECK (isfinite(valid_from)),
    valid_until timestamptz CHECK (isfinite(valid_until) AND valid_until > valid_from),
    approved_change_ref uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, id),
    FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
    FOREIGN KEY (organization_id, branch_id, membership_id)
        REFERENCES branch_memberships(organization_id, branch_id, membership_id),
    FOREIGN KEY (organization_id, definition_id) REFERENCES discount_draft_definitions(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id),
    CHECK (CASE
        WHEN kind = 'CEILING' THEN
            field_name = 'maxValue'
            AND ceiling IS NOT NULL AND ceiling >= 0 AND ceiling < 'Infinity'::numeric
            AND unit IS NOT NULL AND btrim(unit) <> '' AND items IS NULL
        WHEN kind = 'SUBSET' THEN
            field_name = 'entryModes'
            AND ceiling IS NULL AND unit IS NULL AND items IS NOT NULL
            AND array_ndims(items) = 1 AND cardinality(items) > 0
            AND array_position(items, NULL) IS NULL AND array_position(items, '') IS NULL
        ELSE
            field_name = 'requiredChecks'
            AND ceiling IS NULL AND unit IS NULL AND items IS NOT NULL
            AND array_ndims(items) = 1 AND cardinality(items) > 0
            AND array_position(items, NULL) IS NULL AND array_position(items, '') IS NULL
    END)
);

CREATE INDEX discount_draft_restrictions_lookup
    ON discount_draft_restrictions(organization_id, membership_id, definition_id, branch_id, valid_from);

CREATE TABLE discount_draft_restriction_revocations (
    organization_id uuid NOT NULL,
    restriction_id uuid NOT NULL,
    approved_change_ref uuid NOT NULL,
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, restriction_id),
    FOREIGN KEY (organization_id, restriction_id) REFERENCES discount_draft_restrictions(organization_id, id),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

-- =========================================================================
-- 3. Package & Profile identity metadata + duplicate test guard (extends V30)
-- =========================================================================

CREATE TABLE composition_draft_identities (
    organization_id uuid NOT NULL REFERENCES organizations(id),
    group_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('PROFILE', 'PACKAGE')),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,24}$'),
    description text CHECK (description IS NULL OR length(btrim(description)) BETWEEN 1 AND 500),
    active boolean NOT NULL DEFAULT true,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id, group_id),
    UNIQUE (organization_id, code),
    FOREIGN KEY (organization_id, created_by) REFERENCES memberships(organization_id, user_id)
);

-- Defense-in-depth: forbid two clinical revisions of the SAME test inside one composition revision.
CREATE FUNCTION guard_composition_unique_test() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    target_test uuid;
BEGIN
    SELECT test_id INTO STRICT target_test
      FROM public.clinical_draft_revisions
     WHERE organization_id = NEW.organization_id AND id = NEW.definition_revision;
    IF EXISTS (
        SELECT 1
          FROM public.composition_draft_members m
          JOIN public.clinical_draft_revisions d
            ON (d.organization_id, d.id) = (m.organization_id, m.definition_revision)
         WHERE m.organization_id = NEW.organization_id
           AND m.group_revision = NEW.group_revision
           AND d.test_id = target_test
    ) THEN
        RAISE unique_violation USING MESSAGE = 'Duplicate test entry in composition revision';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_composition_unique_test() FROM PUBLIC;
CREATE TRIGGER unique_test_member BEFORE INSERT ON composition_draft_members
    FOR EACH ROW EXECUTE FUNCTION guard_composition_unique_test();

-- Enforce forced RLS and migrator-only access on every new private staging table.
-- lab_runtime, lab_identity and lab_resolver receive zero privileges.
DO $$
DECLARE
    tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY[
        'commercial_staging_receipts',
        'price_draft_categories',
        'price_draft_list_meta',
        'discount_draft_definitions',
        'discount_draft_revisions',
        'discount_draft_eligible_branches',
        'discount_draft_restrictions',
        'discount_draft_restriction_revocations',
        'composition_draft_identities'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, lab_runtime, lab_identity, lab_resolver', tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING (true)', tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK (true)', tab);
    END LOOP;

    -- Only mutable directory metadata tables allow UPDATE by lab_migrator (never history/revocations/receipts).
    FOREACH tab IN ARRAY ARRAY[
        'price_draft_categories',
        'price_draft_list_meta',
        'composition_draft_identities'
    ] LOOP
        EXECUTE format('CREATE POLICY revise ON %I FOR UPDATE TO lab_migrator USING (true) WITH CHECK (true)', tab);
    END LOOP;
END $$;
