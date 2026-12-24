-- Private candidate inputs. No application credentials, public command or default enrollment.
CREATE TABLE governance_config (
    organization_id uuid PRIMARY KEY REFERENCES organizations,
    mode text NOT NULL CHECK (mode IN ('STANDARD','SOLE_ADMIN')),
    sole_person uuid,
    version bigint NOT NULL CHECK(version>0),
    policy_version bigint NOT NULL CHECK(policy_version>=0),
    verification_ref uuid NOT NULL,
    CHECK ((mode='SOLE_ADMIN')=(sole_person IS NOT NULL))
);
CREATE TABLE governance_reviewers (
    organization_id uuid NOT NULL REFERENCES governance_config,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    person uuid NOT NULL,
    branch_id uuid NOT NULL,
    code text NOT NULL REFERENCES authority_registry,
    capacity text NOT NULL CHECK(capacity IN ('REVIEWER','CUSTODIAN')),
    verification_ref uuid NOT NULL,
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL CHECK(isfinite(valid_until) AND valid_until>valid_from),
    revoked_at timestamptz,
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,id,person),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
-- Immutable prevalidated proposal. Only new, time-bounded branch ALLOW rules.
-- The entire typed row is the diff. No client-supplied policy or approval class.
CREATE TABLE access_changes (
    organization_id uuid NOT NULL REFERENCES governance_config,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    request_key uuid NOT NULL,
    requester_id uuid NOT NULL,
    requester_person uuid NOT NULL,
    beneficiary_id uuid NOT NULL,
    beneficiary_person uuid NOT NULL,
    branch_id uuid NOT NULL,
    code text NOT NULL REFERENCES authority_registry,
    tier text NOT NULL CHECK(tier IN ('R1','R2','R3','R4')),
    owner_request boolean NOT NULL,
    governance_version bigint NOT NULL CHECK(governance_version>0),
    policy_version bigint NOT NULL CHECK(policy_version>=0),
    authority_version bigint NOT NULL CHECK(authority_version>=0),
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    verification_ref uuid NOT NULL,
    requested_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK(isfinite(expires_at) AND expires_at>requested_at),
    grant_until timestamptz NOT NULL CHECK(isfinite(grant_until) AND grant_until>=expires_at),
    PRIMARY KEY(organization_id,id),
    UNIQUE(organization_id,request_key),
    CHECK(requester_id<>beneficiary_id OR requester_person=beneficiary_person),
    FOREIGN KEY(organization_id,requester_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,beneficiary_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY(organization_id,branch_id) REFERENCES branches(organization_id,id)
);
-- Only an independent verifier may supply these facts. No runtime writer yet.
CREATE TABLE access_review_evidence (
    organization_id uuid NOT NULL,
    change_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    person uuid NOT NULL,
    approved boolean NOT NULL,
    evidence_ref uuid NOT NULL UNIQUE,
    verified_at timestamptz NOT NULL,
    mfa_until timestamptz NOT NULL CHECK(isfinite(mfa_until) AND mfa_until>verified_at),
    PRIMARY KEY(organization_id,change_id,person,evidence_ref),
    FOREIGN KEY(organization_id,change_id) REFERENCES access_changes,
    FOREIGN KEY(organization_id,reviewer_id,person) REFERENCES governance_reviewers(organization_id,id,person)
);
CREATE TABLE access_approvals (
    organization_id uuid NOT NULL,
    change_id uuid NOT NULL,
    person uuid NOT NULL,
    evidence_ref uuid NOT NULL UNIQUE,
    recorded_at timestamptz NOT NULL,
    PRIMARY KEY(organization_id,change_id,person),
    FOREIGN KEY(organization_id,change_id,person,evidence_ref) REFERENCES access_review_evidence
);
-- Absence means PENDING. One terminal record, never a mutable approved flag.
CREATE TABLE access_outcomes (
    organization_id uuid NOT NULL,
    change_id uuid NOT NULL,
    outcome text NOT NULL CHECK(outcome IN ('APPLIED','REJECTED','EXPIRED','STALE')),
    decided_at timestamptz NOT NULL,
    PRIMARY KEY(organization_id,change_id),
    FOREIGN KEY(organization_id,change_id) REFERENCES access_changes
);
DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['governance_config','governance_reviewers','access_changes',
                                'access_review_evidence','access_approvals','access_outcomes'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
    END LOOP;
END $$;
CREATE POLICY change_config ON governance_config FOR UPDATE TO lab_migrator USING(true) WITH CHECK(true);
CREATE POLICY revoke_reviewer ON governance_reviewers FOR UPDATE TO lab_migrator USING(true) WITH CHECK(true);
-- Allow row locking, never mutation of the proposal.
CREATE POLICY lock_request ON access_changes FOR UPDATE TO lab_migrator USING(true) WITH CHECK(false);
CREATE FUNCTION guard_governance_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.organization_id<>OLD.organization_id THEN RAISE check_violation; END IF;
    IF TG_TABLE_NAME='governance_config' THEN
        IF NEW.version<>OLD.version+1 OR NEW.policy_version<OLD.policy_version THEN RAISE check_violation; END IF;
    ELSIF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
          (to_jsonb(OLD)-'revoked_at')<>(to_jsonb(NEW)-'revoked_at') THEN
        RAISE check_violation;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_governance_update() FROM PUBLIC;
CREATE TRIGGER guard BEFORE UPDATE ON governance_config FOR EACH ROW EXECUTE FUNCTION guard_governance_update();
CREATE TRIGGER guard BEFORE UPDATE ON governance_reviewers FOR EACH ROW EXECUTE FUNCTION guard_governance_update();
CREATE TRIGGER authority AFTER UPDATE ON governance_config FOR EACH ROW EXECUTE FUNCTION bump_authority();
CREATE TRIGGER authority AFTER UPDATE ON governance_reviewers FOR EACH ROW EXECUTE FUNCTION bump_authority();
