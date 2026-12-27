package com.labbuddy.shared.repository;

import java.util.UUID;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;

@Repository
public class ReplayRepository {
    private final JdbcTemplate db;
    public ReplayRepository(JdbcTemplate db) { this.db = db; }

    public boolean reserve(Scope scope, String operation, UUID key, String digest) {
        return db.update("""
            insert into idempotency_records(organization_id,branch_id,actor_id,operation,request_key,digest)
            values(?,?,?,?,?,?) on conflict do nothing
            """,scope.organization(),scope.branch(),scope.actor(),operation,key,digest) == 1;
    }

    public List<UUID> results(Scope scope, String operation, UUID key, String digest) {
        return db.queryForList("""
                select result_id from idempotency_records where organization_id=? and branch_id=? and actor_id=?
                and operation=? and request_key=? and digest=? and created_at > now()-interval '24 hours'
                and result_id is not null
                """,UUID.class,scope.organization(),scope.branch(),scope.actor(),operation,key,digest);
    }

    public List<String> operationsWithPrefix(Scope scope, String prefix, UUID key) {
        return db.queryForList("""
            SELECT operation FROM idempotency_records
            WHERE organization_id=? AND branch_id=? AND actor_id=? AND request_key=?
              AND starts_with(operation,?)
            LIMIT 2
            """,String.class,scope.organization(),scope.branch(),scope.actor(),key,prefix);
    }

    public boolean seal(Scope scope, String operation, UUID key, UUID outcome) {
        return db.update("""
            update idempotency_records set result_id=? where organization_id=? and branch_id=? and actor_id=?
            and operation=? and request_key=? and result_id is null
            """,outcome,scope.organization(),scope.branch(),scope.actor(),operation,key) == 1;
    }

    public boolean reserveOrganization(Scope scope, String operation, UUID key, String digest) {
        return db.update("""
            insert into organization_idempotency_records(organization_id,actor_id,operation,request_key,digest,origin_branch_id)
            values(?,?,?,?,?,?) on conflict do nothing
            """,scope.organization(),scope.actor(),operation,key,digest,scope.branch()) == 1;
    }

    public List<UUID> resultsOrganization(Scope scope, String operation, UUID key, String digest) {
        return db.queryForList("""
                select result_id from organization_idempotency_records where organization_id=? and actor_id=?
                and operation=? and request_key=? and digest=? and created_at > now()-interval '24 hours'
                and result_id is not null
                """,UUID.class,scope.organization(),scope.actor(),operation,key,digest);
    }

    public boolean sealOrganization(Scope scope, String operation, UUID key, UUID outcome) {
        return db.update("""
            update organization_idempotency_records set result_id=? where organization_id=? and actor_id=?
            and operation=? and request_key=? and result_id is null
            """,outcome,scope.organization(),scope.actor(),operation,key) == 1;
    }
}
