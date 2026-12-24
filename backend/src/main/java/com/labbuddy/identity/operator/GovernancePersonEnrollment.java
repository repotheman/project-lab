package com.labbuddy.identity.operator;

import java.util.Objects;
import java.util.UUID;
import tools.jackson.databind.json.JsonMapper;

/** Records independently verified identity evidence from the central offline operator console. */
final class GovernancePersonEnrollment {
    private GovernancePersonEnrollment() {}

    enum Action { ENROLL, REVOKE }

    record Request(Action action, UUID key, UUID operator, UUID evidence, UUID labApproval,
                   String host, String login, UUID user, UUID personOrEnrollment) {
        Request {
            Objects.requireNonNull(action);
            Objects.requireNonNull(key);
            Objects.requireNonNull(operator);
            Objects.requireNonNull(evidence);
            Objects.requireNonNull(labApproval);
            Objects.requireNonNull(host);
            Objects.requireNonNull(login);
            Objects.requireNonNull(user);
            Objects.requireNonNull(personOrEnrollment);
        }
    }

    static void record(OperatorDatabase store, Request request) {
        var db=store.db();
        var intent=JsonMapper.builder().build().writeValueAsString(request);
        store.tx().executeWithoutResult(status->{
            db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,311))",request.key().toString());
            var prior=db.queryForList("select intent=?::jsonb from operator_journal where request_key=?",
                Boolean.class,intent,request.key());
            if (!prior.isEmpty()) {
                if (!prior.getFirst()) throw new IllegalArgumentException("Idempotency key reused with different intent");
                return;
            }

            boolean enroll=request.action()==Action.ENROLL;
            UUID org=db.queryForObject("""
                select o.id from organizations o join governance_config g on g.organization_id=o.id
                where o.hostname=? and (o.active or not ?) for update of o
                """,UUID.class,request.host(),enroll);
            db.queryForObject("""
                select m.id from memberships m join users u on u.id=m.user_id
                where m.organization_id=? and m.login=? and m.user_id=?
                  and (not ? or (m.active and u.active and u.mfa_secret is not null))
                for share of m,u
                """,UUID.class,org,request.login(),request.user(),enroll);
            db.update("""
                insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login)
                values(?,?,?,?::jsonb,?,?,?)
                """,request.key(),request.operator(),request.evidence(),intent,request.user(),org,request.login());

            UUID enrollmentId=enroll ? request.key() : request.personOrEnrollment();
            int changed;
            if (enroll) {
                changed=db.update("""
                    insert into governance_person_enrollments(organization_id,id,user_id,person_id,operator_ref,evidence_ref)
                    values(?,?,?,?,?,?)
                    """,org,enrollmentId,request.user(),request.personOrEnrollment(),request.operator(),request.evidence());
            } else {
                changed=db.update("""
                    update governance_person_enrollments set revoked_at=clock_timestamp(), revocation_key=?,
                        revocation_operator=?,revocation_evidence=?
                    where organization_id=? and id=? and user_id=? and revoked_at is null
                    """,request.key(),request.operator(),request.evidence(),org,enrollmentId,request.user());
            }
            if (changed!=1) throw new IllegalArgumentException("Verified identity enrollment is unavailable");

            db.update("""
                insert into audit_events(organization_id,actor_kind,target_scope,operator_ref,evidence_ref,
                    subject_user_id,action,entity_type,entity_id,correlation_id,changes)
                values(?,'OPERATOR','ORGANIZATION',?,?,?,?,'governance_person_enrollment',?,?,
                    jsonb_build_object('labApprovalRef',?::uuid))
                """,org,request.operator(),request.evidence(),request.user(),
                enroll?"GOVERNANCE_IDENTITY_ENROLLED":"GOVERNANCE_IDENTITY_REVOKED",
                enrollmentId,request.key(),request.labApproval());
        });
    }
}
