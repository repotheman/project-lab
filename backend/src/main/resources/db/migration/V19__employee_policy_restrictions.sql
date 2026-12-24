-- Private, typed staging. No operational permission or executable policy is seeded.
CREATE TABLE employee_policy_restrictions (
    organization_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    membership_id uuid NOT NULL,
    branch_id uuid,
    code text NOT NULL REFERENCES authority_registry(code),
    family text NOT NULL CHECK (family IN ('TEST_PRICING','DISCOUNT_LIMITS','PAYMENT_METHODS',
        'BILLING_WORKFLOWS','REPORT_TEMPLATES','TURNAROUND_TIMES','SPECIMEN_WORKFLOWS','CLINICAL_VERIFICATION')),
    resource_id uuid NOT NULL,
    field_name text NOT NULL CHECK (length(btrim(field_name)) BETWEEN 1 AND 128),
    kind text NOT NULL CHECK (kind IN ('CEILING','SUBSET','ADD_CHECKS')),
    ceiling numeric,
    unit text,
    items text[],
    valid_from timestamptz NOT NULL CHECK(isfinite(valid_from)),
    valid_until timestamptz CHECK(isfinite(valid_until) AND valid_until>valid_from),
    approved_change_ref uuid NOT NULL,
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    PRIMARY KEY (organization_id,id),
    FOREIGN KEY (organization_id,membership_id) REFERENCES memberships(organization_id,id),
    FOREIGN KEY (organization_id,branch_id,membership_id)
        REFERENCES branch_memberships(organization_id,branch_id,membership_id),
    CHECK (CASE WHEN kind='CEILING' THEN
        ceiling IS NOT NULL AND ceiling>=0 AND ceiling<'Infinity'::numeric
        AND unit IS NOT NULL AND btrim(unit)<>'' AND items IS NULL
      ELSE ceiling IS NULL AND unit IS NULL AND items IS NOT NULL AND array_ndims(items)=1
        AND cardinality(items)>0 AND array_position(items,NULL) IS NULL
        AND array_position(items,'') IS NULL END)
);

CREATE INDEX employee_policy_lookup ON employee_policy_restrictions
    (organization_id,membership_id,code,family,resource_id,branch_id,valid_from);

CREATE TABLE employee_policy_revocations (
    organization_id uuid NOT NULL,
    restriction_id uuid NOT NULL,
    approved_change_ref uuid NOT NULL,
    reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
    revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (organization_id,restriction_id),
    FOREIGN KEY (organization_id,restriction_id) REFERENCES employee_policy_restrictions
);

DO $$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['employee_policy_restrictions','employee_policy_revocations'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
        EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,lab_runtime,lab_identity,lab_resolver',tab);
        EXECUTE format('CREATE POLICY inspect ON %I FOR SELECT TO lab_migrator USING(true)',tab);
        EXECUTE format('CREATE POLICY stage ON %I FOR INSERT TO lab_migrator WITH CHECK(true)',tab);
        EXECUTE format('CREATE TRIGGER authority AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION bump_authority()',tab);
    END LOOP;
END $$;
