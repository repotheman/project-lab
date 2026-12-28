package com.labbuddy.shared.tenancy;

import com.labbuddy.shared.config.AuthPolicy;
import java.time.Clock;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TenantTransactions {
    private final JdbcTemplate db;
    private final Clock clock;
    private final AuthPolicy policy;

    TenantTransactions(JdbcTemplate db, Clock clock, AuthPolicy policy) {
        this.db = db;
        this.clock = clock;
        this.policy = policy;
    }

    public record Scope(UUID actor, UUID organization, UUID branch, String label) {}

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T administer(SessionAccess actor, UUID revision, String permission, Function<Scope,T> work) {
        db.queryForMap("select lock_administration(?,?)",actor.ticket(),revision);
        return execute(actor,revision,permission,true,work);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T execute(SessionAccess actor, UUID revision, String permission, boolean sensitive,
                         Function<Scope,T> work) {
        return runWithScope(actor,revision,verify(actor,revision,"verify_scope",permission,sensitive),work);
    }

    /** Requires explicit organization-scoped role grant (never derived from branch grants). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T executeOrganization(SessionAccess actor, UUID revision, String permission, boolean sensitive,
                                     Function<Scope,T> work) {
        return runWithScope(actor,revision,verify(actor,revision,"verify_organization_scope",permission,sensitive),work);
    }

    /** All required grants must be explicit organization grants on the same verified ticket. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T executeOrganizationAll(SessionAccess actor, UUID revision, java.util.List<String> permissions,
                                        Function<Scope,T> work) {
        if (permissions.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        Scope scope=verify(actor,revision,"verify_organization_scope",permissions.getFirst(),false);
        for (String permission:permissions.subList(1,permissions.size()))
            if (!scope.equals(verify(actor,revision,"verify_organization_scope",permission,false)))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return runWithScope(actor,revision,scope,work);
    }

    /** Permits either explicit organization-scoped grant or branch-scoped grant (for shared read-only catalog views). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T executeReadOrOrganization(SessionAccess actor, UUID revision, String permission,
                                           Function<Scope,T> work) {
        return executeReadOrOrganizationAny(actor, revision, java.util.List.of(permission), work);
    }

    /** Permits the first matching explicit org or branch grant among the given permissions. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T executeReadOrOrganizationAny(SessionAccess actor, UUID revision,
                                              java.util.List<String> permissions, Function<Scope,T> work) {
        if (!actor.revision().equals(revision)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (actor.locked() || actor.branchId()==null || permissions.isEmpty())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        for (String permission : permissions) {
            var rows = queryScope(actor,revision,"verify_organization_scope",permission,false);
            if (rows.size()==1) return runWithScope(actor,revision,rows.getFirst(),work);
            rows = queryScope(actor,revision,"verify_scope",permission,false);
            if (rows.size()==1) return runWithScope(actor,revision,rows.getFirst(),work);
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    /** Requires fresh TOTP evidence bound to the current ticket revision (never password auth timestamp alone). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public <T> T executeFreshTotp(SessionAccess actor, UUID revision, String permission, boolean orgScope,
                                  Function<Scope,T> work) {
        if (!actor.revision().equals(revision)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (actor.locked() || actor.branchId()==null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var rows = db.query("select * from verify_fresh_totp_scope(?,?,?,?,?)",
            (rs,i) -> new Scope(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                rs.getObject(3,UUID.class),rs.getString(4)),
            actor.ticket(), revision, permission, policy.freshSeconds(), orgScope);
        if (rows.size()!=1) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FRESH_MFA_REQUIRED");
        return runWithScope(actor,revision,rows.getFirst(),work);
    }

    /** Checks inside an active scoped transaction whether the ticket holds the exact permission. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean hasPermission(SessionAccess actor, UUID revision, String permission, boolean orgScope) {
        if (actor.locked() || !actor.revision().equals(revision)) return false;
        return queryScope(actor, revision,
            orgScope ? "verify_organization_scope" : "verify_scope", permission, false).size() == 1;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public boolean hasFreshTotpPermission(SessionAccess actor, UUID revision, String permission) {
        return !db.queryForList("select * from verify_fresh_totp_scope(?,?,?,?,?)",
            actor.ticket(),revision,permission,policy.freshSeconds(),false).isEmpty();
    }

    /** Checks inside an active scoped transaction whether the ticket user has MFA enrolled. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean hasEnrolledMfa() {
        return Boolean.TRUE.equals(db.queryForObject("select has_enrolled_mfa()", Boolean.class));
    }

    /** Checks inside an active scoped transaction whether fresh TOTP evidence is attached to this ticket revision. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean hasFreshTotp() {
        return Boolean.TRUE.equals(db.queryForObject("select has_fresh_totp(?)", Boolean.class, policy.freshSeconds()));
    }

    private Scope verify(SessionAccess actor, UUID revision, String fn, String permission, boolean sensitive) {
        if (!actor.revision().equals(revision)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (actor.locked() || actor.branchId()==null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var rows = queryScope(actor,revision,fn,permission,sensitive);
        if (rows.size()!=1) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return rows.getFirst();
    }

    private java.util.List<Scope> queryScope(SessionAccess actor, UUID revision, String fn,
                                             String permission, boolean sensitive) {
        String sql = "verify_organization_scope".equals(fn)
            ? "select * from verify_organization_scope(?,?,?)"
            : "select * from verify_scope(?,?,?)";
        return db.query(sql, (rs,i) -> {
            if (sensitive && !rs.getTimestamp(5).toInstant().plusSeconds(policy.freshSeconds()).isAfter(clock.instant()))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return new Scope(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                             rs.getObject(3,UUID.class),rs.getString(4));
        },actor.ticket(),revision,permission);
    }

    private <T> T runWithScope(SessionAccess actor, UUID revision, Scope scope, Function<Scope,T> work) {
        if (!scope.actor().equals(actor.userId()) || !scope.branch().equals(actor.branchId()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        db.queryForMap("""
            select set_config('lab.org',?,true) as org, set_config('lab.branch',?,true) as branch,
                   set_config('lab.actor',?,true) as actor, set_config('lab.ticket',?,true) as ticket,
                   set_config('lab.revision',?,true) as revision
            """,scope.organization().toString(),scope.branch().toString(),scope.actor().toString(),
                actor.ticket().toString(),revision.toString());
        return work.apply(scope);
    }
}
