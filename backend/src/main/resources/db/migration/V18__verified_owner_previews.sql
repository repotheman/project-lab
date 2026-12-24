-- Immutable, server-verified proposal facts for the narrow sole-owner path.
-- No default enrollments and no application-role writer or reader.
CREATE TABLE owner_grant_previews (
    organization_id uuid NOT NULL REFERENCES governance_config,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    membership_id uuid NOT NULL,
    user_id uuid NOT NULL,
    person uuid NOT NULL,
    branch_id uuid NOT NULL,
    code text NOT NULL REFERENCES authority_registry,
    tier text NOT NULL CHECK(tier IN ('R1','R2')),
    reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500 AND reason=btrim(reason)),
    authority_version bigint NOT NULL CHECK(authority_version>=0),
    governance_version bigint NOT NULL CHECK(governance_version>0),
    policy_version bigint NOT NULL CHECK(policy_version>=0),
    security_epoch bigint NOT NULL CHECK(security_epoch>=0),
    evidence_ref uuid NOT NULL UNIQUE,
    verified_at timestamptz NOT NULL CHECK(isfinite(verified_at)),
    mfa_until timestamptz NOT NULL CHECK(isfinite(mfa_until) AND mfa_until>verified_at),
    preview_until timestamptz NOT NULL CHECK(isfinite(preview_until) AND preview_until>verified_at),
    review_until timestamptz NOT NULL CHECK(isfinite(review_until) AND review_until>=preview_until),
    grant_until timestamptz NOT NULL CHECK(isfinite(grant_until) AND grant_until>=review_until),
    PRIMARY KEY(organization_id,id),
    FOREIGN KEY(organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,user_id) REFERENCES memberships(organization_id,user_id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
ALTER TABLE owner_grant_previews ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_grant_previews FORCE ROW LEVEL SECURITY;
REVOKE ALL ON owner_grant_previews FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
CREATE POLICY inspect ON owner_grant_previews FOR SELECT TO lab_migrator USING(true);
CREATE POLICY stage ON owner_grant_previews FOR INSERT TO lab_migrator WITH CHECK(true);
