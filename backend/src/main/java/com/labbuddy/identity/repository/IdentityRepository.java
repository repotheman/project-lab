package com.labbuddy.identity.repository;

import com.labbuddy.identity.dto.response.ScopeResponse;
import java.util.*;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

public final class IdentityRepository {
    final JdbcTemplate db;
    private final TransactionTemplate tx;

    public IdentityRepository(JdbcTemplate db, TransactionTemplate tx) {
        this.db = db;
        this.tx = tx;
    }

    public TransactionTemplate tx() { return tx; }

    public List<ScopeResponse> scopes(UUID user, UUID membership, UUID branch) {
        return db.query("""
            select s.organization_id, s.organization_name, s.membership_id, s.branch_id, s.branch_name,
                   s.display_name, s.authorization_version, s.privileged, s.grants,
                   available_organization_grants(?, s.membership_id)
            from available_scopes(?,?,?) s
            """, (rs, i) -> {
            var orgGrants = rs.getArray(10);
            List<String> orgPerms = orgGrants == null ? List.of() : List.of((String[]) orgGrants.getArray());
            return new ScopeResponse(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
                rs.getObject(4, UUID.class), rs.getString(5), rs.getString(6), rs.getLong(7),
                rs.getBoolean(8), List.of((String[]) rs.getArray(9).getArray()), orgPerms);
        }, user, user, membership, branch);
    }

    public void event(UUID user, String action) {
        db.update("insert into security_events(actor_id,action,correlation_id) values(?,?,?::uuid)",
            user, action, MDC.get("correlationId"));
    }

    public record Account(UUID id, long epoch, String hash, byte[] secret) {}

    public UUID resolve(String host, String alias) {
        return db.queryForObject("select resolve_login(?,?)", UUID.class, host, alias);
    }

    public Account activeAccount(UUID id) {
        var users = db.query("select id,security_epoch,password_hash,mfa_secret from users where id=? and active",
            (rs,i) -> new Account(id,rs.getLong(2),rs.getString(3),rs.getBytes(4)), id);
        return users.isEmpty() ? null : users.getFirst();
    }

    public boolean acceptStep(Account account, long step) {
        return db.update("update users set last_step=? where id=? and last_step<? and security_epoch=?",
            step,account.id(),step,account.epoch()) == 1;
    }

    public void rehash(Account account, String hash) {
        db.update("""
            update users set password_hash=? where id=? and active and security_epoch=? and password_hash=?
            """,hash,account.id(),account.epoch(),account.hash());
    }

    public Optional<UUID> recoverySubject(String digest) {
        return db.queryForList("select user_id from recovery_tokens where digest=? and expires_at>now()",
            UUID.class,digest).stream().findFirst();
    }

    public boolean consume(UUID id, String digest) {
        db.queryForObject("select id from users where id=? for update",UUID.class,id);
        return db.update("delete from recovery_tokens where user_id=? and digest=? and expires_at>clock_timestamp()",
            id,digest)==1;
    }

    public void reset(UUID id, String hash) {
        db.update("update users set password_hash=?,security_epoch=security_epoch+1 where id=?",hash,id);
        db.update("delete from recovery_tokens where user_id=?",id);
    }
}
