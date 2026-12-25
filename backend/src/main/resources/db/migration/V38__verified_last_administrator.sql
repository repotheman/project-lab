CREATE OR REPLACE FUNCTION access_ensure_last_admin(org uuid) RETURNS void
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    admin_codes text[] := ARRAY['workspace.read','branch.manage','employee.manage','organization.manage','role.manage'];
    bounded boolean := public.bounded_assignment_active(org);
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.memberships m JOIN public.users u ON u.id = m.user_id
         WHERE m.organization_id = org AND m.active AND u.active AND u.mfa_secret IS NOT NULL
           AND (NOT bounded OR EXISTS (
                 SELECT 1 FROM public.access_people p
                  WHERE p.organization_id = org AND p.membership_id = m.id AND p.verified))
           AND public.covers_sites(org, u.id, admin_codes)
    ) THEN
        RAISE serialization_failure USING MESSAGE = 'LAST_EFFECTIVE_ADMIN';
    END IF;
END $$;
