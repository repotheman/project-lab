-- A positive factor verification for the ticket's current selected context.
-- Existing tickets have no evidence. The existing identity writer owns updates.
ALTER TABLE auth_tickets ADD COLUMN totp_verified_at timestamptz;
ALTER TABLE auth_tickets ADD COLUMN totp_verified_revision uuid;
ALTER TABLE auth_tickets ADD CONSTRAINT ticket_totp_requires_context CHECK (
    num_nonnulls(totp_verified_at,totp_verified_revision) IN (0,2)
    AND (totp_verified_at IS NULL OR (isfinite(totp_verified_at) AND organization_id IS NOT NULL))
);
