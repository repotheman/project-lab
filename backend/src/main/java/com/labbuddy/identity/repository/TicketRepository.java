package com.labbuddy.identity.repository;

import com.labbuddy.identity.dto.response.ScopeResponse;
import com.labbuddy.shared.config.AuthPolicy;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class TicketRepository {
    private final JdbcTemplate db;
    public TicketRepository(IdentityRepository identity) { this.db=identity.db; }

    public record State(SessionAccess access, Instant activity, Instant expires, long version) {}

    public List<State> lockTicket(UUID ticket,String host) {
        return db.query("""
                select t.* from auth_tickets t join users u on u.id=t.user_id
                where t.id=? and t.hostname=? and u.active and u.security_epoch=t.epoch for update of t
                """, (rs,i) -> new State(new SessionAccess(ticket,rs.getObject("user_id",UUID.class),
                    rs.getObject("membership_id",UUID.class),rs.getObject("branch_id",UUID.class),
                    rs.getObject("revision",UUID.class),rs.getBoolean("locked"),rs.getLong("epoch")),
                    rs.getTimestamp("last_activity").toInstant(),rs.getTimestamp("expires_at").toInstant(),
                    rs.getLong("authorization_version")),ticket,host);
    }

    public void touch(UUID ticket) {
        db.update("update auth_tickets set last_activity=now() where id=?",ticket);
    }

    public void open(SessionAccess access, UUID prior, String host, ScopeResponse scope, AuthPolicy policy,
                     boolean totpVerified) {
        UUID active = db.queryForObject(
            "select id from users where id=? and active and security_epoch=? for update",
            UUID.class,access.userId(),access.epoch());
        if (prior != null) db.update("delete from auth_tickets where id=?",prior);
        db.update("delete from auth_tickets where user_id=? and (expires_at<=now() or epoch<>?)",
            active,access.epoch());
        if (policy.maxSessions()>0) {
            db.update("""
                delete from auth_tickets where id in (select id from auth_tickets where user_id=?
                order by last_activity desc offset ?)
                """,active,policy.maxSessions()-1);
        }
        UUID verifiedRevision=totpVerified && scope!=null ? access.revision() : null;
        db.update("""
            insert into auth_tickets(id,user_id,epoch,hostname,revision,organization_id,
                membership_id,branch_id,authorization_version,expires_at,totp_verified_at,totp_verified_revision)
            values (?,?,?,?,?,?,?,?,?,now()+? * interval '1 second',case when ?::uuid is not null then now() end,?)
            """,access.ticket(),active,access.epoch(),host,access.revision(),
            scope==null?null:scope.organizationId(),access.membershipId(),access.branchId(),
            scope==null?null:scope.authorizationVersion(),policy.absoluteSeconds(),verifiedRevision,verifiedRevision);
    }

    public boolean enrolled(UUID user) {
        return Boolean.TRUE.equals(db.queryForObject("select mfa_secret is not null from users where id=?",Boolean.class,user));
    }

    public int select(SessionAccess actor, ScopeResponse choice, UUID next) {
        return db.update("""
            update auth_tickets set organization_id=?,membership_id=?,branch_id=?,authorization_version=?,revision=?,
                totp_verified_at=null,totp_verified_revision=null
            where id=? and revision=? and not locked
            """,choice.organizationId(),choice.membershipId(),choice.branchId(),choice.authorizationVersion(),next,
            actor.ticket(),actor.revision());
    }

    public int resume(SessionAccess actor, long epoch, UUID next, boolean totpVerified) {
        UUID verifiedRevision=totpVerified && actor.branchId()!=null ? next : null;
        return db.update("""
            update auth_tickets set locked=false,last_activity=now(),authenticated_at=now(),revision=?,
                totp_verified_at=case when ?::uuid is not null then now() end,totp_verified_revision=?
            where id=? and revision=? and epoch=? and locked=?
            """,next,verifiedRevision,verifiedRevision,actor.ticket(),actor.revision(),epoch,actor.locked());
    }

    public int lock(SessionAccess actor) {
        return db.update("""
            update auth_tickets set locked=true,revision=gen_random_uuid(),
                totp_verified_at=null,totp_verified_revision=null
            where id=? and revision=?
            """,actor.ticket(),actor.revision());
    }

    public List<UUID> users(UUID id) {
        return db.queryForList("select user_id from auth_tickets where id=?",UUID.class,id);
    }

    public void revoke(UUID id) { db.update("delete from auth_tickets where id=?",id); }
}
