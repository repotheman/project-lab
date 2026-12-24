package com.labbuddy.identity.operator;

import java.util.*;
import tools.jackson.databind.json.JsonMapper;

/** Run only from the private operator console after independent verification and lab approval (ADR-31). */
final class CatalogGrant {
    static final String ROLE_NAME = "Catalog manager";
    static final Set<String> ALLOWED_PERMISSIONS = Set.of("workspace.read", "catalog.read", "catalog.manage");

    private CatalogGrant() {}

    record Request(UUID key, UUID operator, UUID evidence, UUID labApproval,
                   String host, String login, UUID user, UUID branch) {}

    static void grant(OperatorDatabase store, Request r) {
        if (r.key() == null || r.operator() == null || r.evidence() == null || r.labApproval() == null
            || r.user() == null || r.branch() == null
            || r.host() == null || !r.host().matches("[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?") || r.host().contains("..")
            || r.login() == null || !r.login().matches("[a-z0-9._-]{1,64}")) {
            throw new IllegalArgumentException("Invalid catalog grant request");
        }
        var db = store.db();
        String intent = JsonMapper.builder().build().writeValueAsString(r);
        store.tx().executeWithoutResult(status -> {
            db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,311))", r.key().toString());
            var prior = db.queryForList("select intent=?::jsonb from operator_journal where request_key=?",
                Boolean.class, intent, r.key());
            if (!prior.isEmpty()) {
                if (!prior.getFirst()) throw new IllegalArgumentException("Idempotency key reused with different intent");
                return;
            }
            UUID org = db.queryForObject(
                "select id from organizations where hostname=? and active for update",
                UUID.class, r.host());
            UUID member = db.queryForObject("""
                select m.id from branch_memberships bm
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
                """, UUID.class, org, r.branch(), r.login(), r.user());
            db.update("insert into roles(organization_id,name,privileged) values(?,?,false) on conflict do nothing",
                org, ROLE_NAME);
            UUID role = db.queryForObject(
                "select id from roles where organization_id=? and name=? and not privileged for update",
                UUID.class, org, ROLE_NAME);
            var existing = db.queryForList("""
                select p.code from permissions p join role_permissions rp on rp.permission_id=p.id
                where rp.organization_id=? and rp.role_id=?
                """, String.class, org, role);
            if (existing.isEmpty()) {
                if (Boolean.TRUE.equals(db.queryForObject(
                        "select exists(select 1 from role_grants where role_id=?) or exists(select 1 from organization_role_grants where role_id=?)",
                        Boolean.class, role, role))) {
                    throw new IllegalArgumentException("Catalog manager role already assigned without expected permissions");
                }
                for (String code : ALLOWED_PERMISSIONS) {
                    if (db.update("insert into role_permissions select ?,?,id from permissions where code=?",
                            org, role, code) != 1) {
                        throw new IllegalStateException("Missing permission " + code);
                    }
                }
            } else if (!ALLOWED_PERMISSIONS.equals(Set.copyOf(existing))) {
                throw new IllegalArgumentException("Catalog manager role permissions have drifted");
            }
            // Explicit organization-scoped grant only. Does NOT write branch role_grants.
            // Offline operator identity is recorded in operator_journal and audit_events.changes.
            db.update("""
                insert into organization_role_grants(organization_id,membership_id,role_id,granted_by)
                values(?,?,?,null) on conflict do nothing
                """, org, member, role);
            db.update("update organizations set authorization_version=authorization_version+1 where id=?", org);
            db.update("""
                insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login)
                values(?,?,?,?::jsonb,?,?,?)
                """, r.key(), r.operator(), r.evidence(), intent, r.user(), org, r.login());
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id,changes)
                values(?,?,?,'GRANT_CATALOG_MANAGER','membership',?,?,jsonb_build_object(
                    'scope','ORGANIZATION','operatorRef',?::uuid,'evidenceRef',?::uuid,
                    'labApprovalRef',?::uuid,'roleId',?::uuid))
                """, org, r.branch(), r.user(), member, r.key(), r.operator(), r.evidence(), r.labApproval(), role);
            db.update("insert into security_events(action,correlation_id,subject_id) values('GRANT_CATALOG_MANAGER',?,?)",
                r.key(), r.user());
        });
    }
}
