-- A classification alone does not authorize this operation or scope.
ALTER TABLE authority_registry ADD COLUMN candidate_branch_grant boolean NOT NULL DEFAULT false,
    ADD CHECK (NOT candidate_branch_grant OR (state='BASELINE' AND risk_tier IS NOT NULL));

-- Appointing an additional reviewer changes the independent approval chain.
CREATE TRIGGER invalidate_appointment AFTER INSERT ON governance_reviewers
    FOR EACH ROW EXECUTE FUNCTION bump_authority();
