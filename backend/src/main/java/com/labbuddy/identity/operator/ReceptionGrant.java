package com.labbuddy.identity.operator;

import java.util.*;
import tools.jackson.databind.json.JsonMapper;

/** Run only from the private operator console after independent verification. */
final class ReceptionGrant {
    private ReceptionGrant() {}
    record Request(UUID key,UUID operator,UUID evidence,String host,String login,UUID user,UUID branch) {}

    static void grant(OperatorDatabase store,Request r) {
        var db=store.db();
        String intent=JsonMapper.builder().build().writeValueAsString(r);
        store.tx().executeWithoutResult(status->{
            db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,311))",r.key().toString());
            var prior=db.queryForList("select intent=?::jsonb from operator_journal where request_key=?",
                Boolean.class,intent,r.key());
            if (!prior.isEmpty()) {
                if (!prior.getFirst()) throw new IllegalArgumentException();
                return;
            }
            UUID org=db.queryForObject("select id from organizations where hostname=? and active for update",
                UUID.class,r.host());
            UUID binding=db.queryForObject("""
                select bm.id from branch_memberships bm
                join memberships m on m.organization_id=bm.organization_id and m.id=bm.membership_id
                join users u on u.id=m.user_id
                join branches b on b.organization_id=bm.organization_id and b.id=bm.branch_id
                where bm.organization_id=? and b.id=? and m.login=? and m.user_id=?
                  and b.active and m.active and u.active
                  and not exists(select 1 from role_grants g join roles x on x.id=g.role_id
                    join branch_memberships a on a.id=g.branch_membership_id
                    where a.membership_id=m.id and x.privileged)
                  and not exists(select 1 from organization_role_grants og join roles x on x.id=og.role_id
                    where og.organization_id=m.organization_id and og.membership_id=m.id and x.privileged)
                for share
                """,UUID.class,org,r.branch(),r.login(),r.user());
            db.update("insert into roles(organization_id,name) values(?,'Patient reception') on conflict do nothing",org);
            UUID role=db.queryForObject("select id from roles where organization_id=? and name='Patient reception' and not privileged for update",
                UUID.class,org);
            var rights=Set.of("workspace.read","patient.read","patient.create","patient.update","doctor.manage");
            var existing=db.queryForList("""
                select p.code from permissions p join role_permissions rp on rp.permission_id=p.id
                where rp.organization_id=? and rp.role_id=?
                """,String.class,org,role);
            if (existing.isEmpty()) {
                if (db.queryForObject("""
                    select exists(select 1 from role_grants where role_id=?)
                        or exists(select 1 from organization_role_grants where role_id=?)
                    """,Boolean.class,role,role))
                    throw new IllegalArgumentException();
                for (String code:rights)
                    if (db.update("insert into role_permissions select ?,?,id from permissions where code=?",org,role,code)!=1)
                        throw new IllegalStateException();
            } else if (!rights.equals(Set.copyOf(existing))) throw new IllegalArgumentException();
            db.update("insert into role_grants values(?,?,?,?) on conflict do nothing",org,r.branch(),binding,role);
            db.update("update organizations set authorization_version=authorization_version+1 where id=?",org);
            db.update("""
                insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login)
                values(?,?,?,?::jsonb,?,?,?)
                """,r.key(),r.operator(),r.evidence(),intent,r.user(),org,r.login());
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id,changes)
                values(?,?,?,'GRANT_RECEPTION','branch_membership',?,?,jsonb_build_object(
                    'operatorRef',?::uuid,'evidenceRef',?::uuid,'roleId',?::uuid))
                """,org,r.branch(),r.user(),binding,r.key(),r.operator(),r.evidence(),role);
            db.update("insert into security_events(action,correlation_id,subject_id) values('GRANT_RECEPTION',?,?)",
                r.key(),r.user());
        });
    }
}
