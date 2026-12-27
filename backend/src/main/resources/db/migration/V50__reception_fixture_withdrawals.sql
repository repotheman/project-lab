-- Withdrawal keeps historical references available and blocks fresh selection.
CREATE TABLE reception_fixture_withdrawals (
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    test_revision uuid,
    group_revision uuid,
    CHECK (num_nonnulls(test_revision,group_revision)=1),
    UNIQUE NULLS NOT DISTINCT (organization_id,branch_id,test_revision,group_revision),
    FOREIGN KEY (organization_id,branch_id,test_revision) REFERENCES reception_fixture_tests,
    FOREIGN KEY (organization_id,branch_id,group_revision) REFERENCES reception_fixture_groups
);
ALTER TABLE reception_fixture_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE reception_fixture_withdrawals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON reception_fixture_withdrawals FROM PUBLIC,lab_runtime,lab_identity,lab_resolver;
GRANT SELECT ON reception_fixture_withdrawals TO lab_runtime;
CREATE POLICY inspect ON reception_fixture_withdrawals FOR SELECT TO lab_migrator USING (true);
CREATE POLICY fixture_load ON reception_fixture_withdrawals FOR INSERT TO lab_migrator WITH CHECK (true);
CREATE POLICY workspace ON reception_fixture_withdrawals FOR SELECT TO lab_runtime USING (
    organization_id=nullif(current_setting('lab.org',true),'')::uuid
    AND branch_id=nullif(current_setting('lab.branch',true),'')::uuid
    AND (SELECT valid_runtime_scope()) AND (SELECT reception_permission('catalog.read')));
