package com.labbuddy.identity.operator;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Unified independently verified setup/recovery path for D-7 bounded assignment scopes (ADR-34).
 * Single cross-module mechanism: never creates per-module provisioning commands and never runs
 * through lab_runtime or HTTP.
 */
final class AccessSetup {
    enum Action { GRANT, REVOKE, RESTRICT, RELAX }
    record ScopeGrant(UUID branchId, String code, Action action, boolean enabled, String reason) {}
    record Request(UUID key, UUID operatorRef, UUID evidenceRef, UUID labApprovalRef,
                   String host, UUID membershipId, UUID personId, Boolean boundedAssignment,
                   List<ScopeGrant> scopes) {}

    private AccessSetup() {}

    static void configure(OperatorDatabase store, Request r) {
        if (r == null || r.key() == null || r.operatorRef() == null || r.evidenceRef() == null
            || r.labApprovalRef() == null || r.host() == null || r.membershipId() == null || r.personId() == null
            || r.personId().equals(r.operatorRef())) {
            throw new IllegalArgumentException("Invalid access setup request or self-authorization attempted");
        }
        var db = store.db();
        var scopes = r.scopes() == null ? List.<ScopeGrant>of() : List.copyOf(r.scopes());
        store.tx().executeWithoutResult(status -> {
            UUID org = db.queryForObject(
                "select id from organizations where hostname=? and active", UUID.class, r.host());
            db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,310))", org.toString());
            db.queryForObject("select id from organizations where id=? and hostname=? and active for update",
                UUID.class, org, r.host());
            UUID user = db.queryForObject(
                "select user_id from memberships where organization_id=? and id=? for share",
                UUID.class, org, r.membershipId());
            if (Boolean.FALSE.equals(r.boundedAssignment())) {
                throw new IllegalArgumentException("Bounded assignment recovery cannot restore legacy delegation");
            }
            if (Boolean.TRUE.equals(r.boundedAssignment())) {
                requireEligibleAdmin(db, org, r.membershipId(), user);
                db.update("""
                    insert into access_org_config(organization_id, bounded_assignment, enabled_by_operator, evidence_ref, updated_at)
                    values(?,?,?,?,now())
                    on conflict (organization_id) do update
                      set bounded_assignment=excluded.bounded_assignment,
                          enabled_by_operator=excluded.enabled_by_operator,
                          evidence_ref=excluded.evidence_ref,
                          updated_at=now()
                    """, org, r.boundedAssignment(), r.operatorRef(), r.evidenceRef());
            }
            db.update("""
                insert into operator_journal(request_key, operator_ref, evidence_ref, intent, subject_id, organization_id, login)
                select ?,?,?,jsonb_build_object('operation','ACCESS_SCOPE','labApproval',?::uuid,'person',?::uuid,'bounded',?::boolean),
                       user_id, organization_id, login
                  from memberships where organization_id=? and id=?
                """, r.key(), r.operatorRef(), r.evidenceRef(), r.labApprovalRef(), r.personId(),
                r.boundedAssignment(), org, r.membershipId());
            db.update("""
                insert into access_people(organization_id, membership_id, person_id, evidence_ref)
                values(?,?,?,?)
                on conflict (organization_id, membership_id) do update
                    set person_id=excluded.person_id, evidence_ref=excluded.evidence_ref, verified=true
                    where not access_people.verified
                """, org, r.membershipId(), r.personId(), r.evidenceRef());
            UUID storedPerson = db.queryForObject(
                "select person_id from access_people where organization_id=? and membership_id=?",
                UUID.class, org, r.membershipId());
            if (!r.personId().equals(storedPerson)) {
                throw new IllegalArgumentException("Verified person mismatch for membership");
            }

            var seen = new HashSet<List<String>>();
            for (ScopeGrant scope : scopes) {
                if (scope.code() == null || scope.action() == null || scope.reason() == null
                    || scope.reason().isBlank() || scope.reason().length() > 500) {
                    throw new IllegalArgumentException("Invalid scope entry");
                }
                if (!seen.add(List.of(String.valueOf(scope.branchId()), scope.code(), scope.action().name()))) {
                    throw new IllegalArgumentException("Duplicate scope entry in batch");
                }
                if (scope.enabled()) {
                    validateAssignable(db, scope);
                    requireEligibleAdmin(db, org, r.membershipId(), user);
                    if (scope.branchId() != null) {
                        requireBranchMember(db, org, r.membershipId(), scope.branchId());
                    }
                }
                UUID id = UUID.randomUUID();
                db.update("""
                    insert into access_assignment_scopes(
                        organization_id, id, administrator_id, branch_id, code, action, enabled, operator_ref, evidence_ref, reason
                    ) values(?,?,?,?,?,?,?,?,?,?)
                    """, org, id, r.membershipId(), scope.branchId(), scope.code(), scope.action().name(),
                    scope.enabled(), r.operatorRef(), r.evidenceRef(), scope.reason().strip());
                operatorAudit(db, org, user, r, id, "ACCESS_SCOPE_CHANGED", scope.code(), scope.branchId());
            }
            db.update("""
                delete from auth_tickets t using memberships m
                 where m.organization_id=? and m.id=? and t.user_id=m.user_id and t.hostname=?
                   and (t.organization_id is null or t.organization_id=m.organization_id)
                """, org, r.membershipId(), r.host());
            operatorAudit(db, org, user, r, r.membershipId(), "ACCESS_IDENTITY_VERIFIED", null, null);
        });
    }

    private static void validateAssignable(JdbcTemplate db, ScopeGrant scope) {
        var rows = db.queryForList("""
            select assignable, classification, scope from access_permission_catalog where code=?
            """, scope.code());
        if (rows.size() != 1) throw new IllegalArgumentException("Unknown permission code: " + scope.code());
        var row = rows.getFirst();
        if (!Boolean.TRUE.equals(row.get("assignable")) || "RESERVED".equals(row.get("classification"))) {
            throw new IllegalArgumentException("Permission is not assignable: " + scope.code());
        }
        String catScope = (String) row.get("scope");
        boolean orgGrant = scope.branchId() == null;
        if (orgGrant && (scope.action() == Action.GRANT || scope.action() == Action.REVOKE) && "BRANCH".equals(catScope)) {
            throw new IllegalArgumentException("Cannot authorize org-wide GRANT/REVOKE for BRANCH-only code: " + scope.code());
        }
        if (!orgGrant && "ORGANIZATION".equals(catScope)) {
            throw new IllegalArgumentException("Cannot authorize branch scope for ORGANIZATION-only code: " + scope.code());
        }
    }

    private static void requireEligibleAdmin(JdbcTemplate db, UUID org, UUID membershipId, UUID userId) {
        boolean ok = Boolean.TRUE.equals(db.queryForObject("""
            select exists(select 1 from branches where organization_id=? and active)
               and exists(select 1 from users where id=? and active and mfa_secret is not null)
               and not exists(select 1 from branches b where b.organization_id=? and b.active and not exists(
                   select 1 from available_scopes(?,?,b.id) s
                    where s.organization_id=b.organization_id
                      and array['workspace.read','organization.manage','branch.manage','employee.manage','role.manage'] <@ s.grants
               ))
            """, Boolean.class, org, userId, org, userId, membershipId));
        if (!ok) {
            throw new IllegalArgumentException("Administrator must be active, MFA-enrolled, and manage all active branches");
        }
    }

    private static void requireBranchMember(JdbcTemplate db, UUID org, UUID membershipId, UUID branchId) {
        boolean ok = Boolean.TRUE.equals(db.queryForObject("""
            select exists(
                select 1 from memberships m join users u on u.id=m.user_id and u.active
                join branch_memberships bm on (bm.organization_id, bm.membership_id)=(m.organization_id, m.id)
                join branches b on (b.organization_id, b.id)=(bm.organization_id, bm.branch_id)
                where m.organization_id=? and m.id=? and m.active and b.id=? and b.active
            )
            """, Boolean.class, org, membershipId, branchId));
        if (!ok) throw new IllegalArgumentException("Administrator is not an active member of target branch");
    }

    private static void operatorAudit(JdbcTemplate db, UUID org, UUID user, Request r,
                                      UUID entityId, String action, String code, UUID branchId) {
        db.update("""
            insert into audit_events(
                organization_id, branch_id, actor_kind, target_scope, operator_ref, evidence_ref,
                subject_user_id, action, entity_type, entity_id, correlation_id, changes
            ) values(?,?,'OPERATOR',?,?,?,?,?, 'access_scope', ?, ?, jsonb_strip_nulls(jsonb_build_object(
                'labApprovalRef', ?::uuid, 'code', ?::text, 'targetMembershipId', ?::uuid
            )))
            """, org, branchId, branchId == null ? "ORGANIZATION" : "BRANCH",
            r.operatorRef(), r.evidenceRef(), user, action, entityId, r.key(),
            r.labApprovalRef(), code, r.membershipId());
    }
}
