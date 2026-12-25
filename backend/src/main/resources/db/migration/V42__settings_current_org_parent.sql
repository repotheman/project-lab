-- V42 (SR-06): Enforce current organization revision & domain lock on Turnaround and Billing Settings branch overrides.
-- Preserves V1-V41 strictly immutable. Existing historical rows and read-resolution semantics remain unchanged.

CREATE OR REPLACE FUNCTION validate_turnaround_settings_revision() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    requested public.turnaround_settings_config%ROWTYPE;
    current_org public.turnaround_settings_config%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || ':turnaround-settings', 0));
    IF NEW.branch_id IS NULL OR NEW.inherited THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.branches b
         WHERE b.organization_id = NEW.organization_id AND b.id = NEW.branch_id AND b.active
    ) THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_BRANCH_INACTIVE: Turnaround branch override requires an active branch';
    END IF;
    SELECT * INTO requested
      FROM public.turnaround_settings_config
     WHERE organization_id = NEW.organization_id
       AND id = NEW.parent_revision;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_PARENT_NOT_FOUND: Referenced organization turnaround revision was not found';
    END IF;
    IF requested.branch_id IS NOT NULL THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_PARENT_INVALID: Branch turnaround override parent must be an organization revision';
    END IF;
    SELECT * INTO current_org
      FROM public.turnaround_settings_config
     WHERE organization_id = NEW.organization_id
       AND branch_id IS NULL
     ORDER BY revision DESC
     LIMIT 1;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_PARENT_NOT_FOUND: Current organization turnaround revision was not found';
    END IF;
    IF NOT current_org.branch_override_allowed THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_OVERRIDE_NOT_ALLOWED: Branch turnaround overrides are currently disabled by the organization';
    END IF;
    IF current_org.id IS DISTINCT FROM requested.id THEN
        RAISE check_violation USING MESSAGE = 'TURNAROUND_PARENT_STALE: Referenced organization turnaround revision is no longer current';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_turnaround_settings_revision() FROM PUBLIC;

CREATE OR REPLACE FUNCTION validate_billing_settings_revision() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    requested public.billing_settings_config%ROWTYPE;
    current_org public.billing_settings_config%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || ':billing-settings', 0));
    IF NEW.branch_id IS NULL OR NEW.inherited THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.branches b
         WHERE b.organization_id = NEW.organization_id AND b.id = NEW.branch_id AND b.active
    ) THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_BRANCH_INACTIVE: Billing settings branch override requires an active branch';
    END IF;
    SELECT * INTO requested
      FROM public.billing_settings_config
     WHERE organization_id = NEW.organization_id
       AND id = NEW.parent_revision;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_PARENT_NOT_FOUND: Referenced organization billing settings revision was not found';
    END IF;
    IF requested.branch_id IS NOT NULL THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_PARENT_INVALID: Branch billing settings override parent must be an organization revision';
    END IF;
    SELECT * INTO current_org
      FROM public.billing_settings_config
     WHERE organization_id = NEW.organization_id
       AND branch_id IS NULL
     ORDER BY revision DESC
     LIMIT 1;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_PARENT_NOT_FOUND: Current organization billing settings revision was not found';
    END IF;
    IF NOT current_org.branch_override_allowed THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED: Branch billing settings overrides are currently disabled by the organization';
    END IF;
    IF current_org.id IS DISTINCT FROM requested.id THEN
        RAISE check_violation USING MESSAGE = 'BILLING_SETTINGS_PARENT_STALE: Referenced organization billing settings revision is no longer current';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_billing_settings_revision() FROM PUBLIC;
