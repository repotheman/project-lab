-- Approved for candidate comparisons only. No role, membership, mandate or live authority changes.
WITH reviewed(code,tier,eligible) AS (VALUES
    ('workspace.read','R1',true), ('organization.read','R1',false),
    ('organization.manage','R4',false), ('branch.read','R2',false),
    ('branch.manage','R4',false), ('employee.manage','R4',false),
    ('role.manage','R4',false), ('template.manage','R3',false),
    ('patient.read','R2',true), ('patient.create','R2',true),
    ('patient.update','R3',false), ('patient.notes','R3',false),
    ('doctor.manage','R2',false), ('catalog.read','R1',true), ('catalog.manage','R3',false)
)
UPDATE authority_registry a SET risk_tier=r.tier,owner_request=r.eligible,candidate_branch_grant=r.eligible
FROM reviewed r WHERE a.code=r.code AND a.state='BASELINE';
DO $$
BEGIN
    IF (SELECT count(*) FROM authority_registry WHERE risk_tier IS NOT NULL)<>15 OR
       (SELECT count(*) FROM authority_registry WHERE owner_request)<>4 THEN
        RAISE EXCEPTION 'Unexpected candidate registry. Review classifications before continuing.';
    END IF;
END $$;
