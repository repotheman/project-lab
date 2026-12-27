CREATE INDEX reception_estimates_branch_created
    ON reception_estimates (organization_id,branch_id,created_at DESC,id);

CREATE INDEX reception_estimates_branch_creator_created
    ON reception_estimates (organization_id,branch_id,created_by,created_at DESC,id);
