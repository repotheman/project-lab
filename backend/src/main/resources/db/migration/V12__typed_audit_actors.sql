-- The constant LEGACY defaults apply to prior rows only. Keep existing IDs and evidence intact.
ALTER TABLE operator_journal ADD UNIQUE (organization_id,request_key,operator_ref,evidence_ref,subject_id);
ALTER TABLE audit_events
    ADD COLUMN actor_kind text NOT NULL DEFAULT 'LEGACY',
    ADD COLUMN target_scope text NOT NULL DEFAULT 'LEGACY',
    ADD COLUMN operator_ref uuid,
    ADD COLUMN evidence_ref uuid,
    ADD COLUMN subject_user_id uuid,
    ADD COLUMN system_principal text,
    ALTER COLUMN actor_id DROP NOT NULL,
    ALTER COLUMN branch_id DROP NOT NULL,
    ADD FOREIGN KEY (organization_id,subject_user_id) REFERENCES memberships(organization_id,user_id),
    ADD FOREIGN KEY (organization_id,correlation_id,operator_ref,evidence_ref,subject_user_id)
        REFERENCES operator_journal(organization_id,request_key,operator_ref,evidence_ref,subject_id)
        DEFERRABLE INITIALLY DEFERRED,
    ADD CHECK (target_scope IN ('LEGACY','BRANCH','ORGANIZATION')
        AND (branch_id IS NOT NULL OR target_scope='ORGANIZATION')
        AND ((target_scope='LEGACY')=(actor_kind='LEGACY'))),
    ADD CHECK (
        (actor_kind IN ('LEGACY','EMPLOYEE') AND actor_id IS NOT NULL
            AND num_nonnulls(operator_ref,evidence_ref,system_principal)=0)
        OR (actor_kind='OPERATOR' AND actor_id IS NULL AND system_principal IS NULL
            AND num_nonnulls(operator_ref,evidence_ref,subject_user_id)=3)
        OR (actor_kind='SYSTEM' AND system_principal IS NOT NULL AND btrim(system_principal)<>''
            AND num_nonnulls(actor_id,operator_ref,evidence_ref)=0)
    );
ALTER TABLE audit_events ALTER COLUMN actor_kind SET DEFAULT 'EMPLOYEE',
    ALTER COLUMN target_scope SET DEFAULT 'BRANCH';

-- Adapt the existing three private writers, including an older binary during upgrade.
-- PROVISION writes its journal after initialize(), so the evidence FK is checked at commit.
CREATE FUNCTION classify_audit_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF NEW.actor_kind='LEGACY' THEN RAISE check_violation; END IF;
    IF NEW.action IN ('PROVISION','GRANT_RECEPTION','GRANT_CATALOG_MANAGER') THEN
        IF current_user <> 'lab_migrator' THEN RAISE insufficient_privilege; END IF;
        IF NEW.actor_kind='EMPLOYEE' THEN
            NEW.subject_user_id:=NEW.actor_id;
            NEW.actor_id:=NULL;
            NEW.actor_kind:='OPERATOR';
            NEW.operator_ref:=(NEW.changes->>'operatorRef')::uuid;
            NEW.evidence_ref:=(NEW.changes->>'evidenceRef')::uuid;
        END IF;
        IF NEW.actor_kind <> 'OPERATOR' THEN RAISE check_violation; END IF;
    END IF;
    IF NEW.action IN ('PROVISION','GRANT_CATALOG_MANAGER','PROFILE','ENROLL','EDIT_EMPLOYEE',
        'ADD_ROLE','EDIT_ROLE','ADD_BRANCH','PATIENT_REGISTERED','PATIENT_UPDATED',
        'PATIENT_DUPLICATE_REVIEWED','DOCTOR_REGISTERED','DEPARTMENT_CREATED','DEPARTMENT_UPDATED',
        'TEST_CREATED','TEST_UPDATED') THEN
        NEW.target_scope:='ORGANIZATION';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION classify_audit_insert() FROM PUBLIC;
CREATE TRIGGER classify_actor BEFORE INSERT ON audit_events
FOR EACH ROW EXECUTE FUNCTION classify_audit_insert();
-- Keep V2 actor/branch constraints and V5 ticket guards. Originless events are private.
CREATE POLICY employee_writes ON audit_events AS RESTRICTIVE FOR INSERT TO lab_runtime
    WITH CHECK (actor_kind='EMPLOYEE' AND branch_id IS NOT NULL);
