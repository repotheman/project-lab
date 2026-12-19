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
        if (!actor.revision().equals(revision)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (actor.locked() || actor.branchId()==null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var rows = db.query("select * from verify_scope(?,?,?)", (rs,i) -> {
            if (sensitive && !rs.getTimestamp(5).toInstant().plusSeconds(policy.freshSeconds()).isAfter(clock.instant()))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return new Scope(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                             rs.getObject(3,UUID.class),rs.getString(4));
        },actor.ticket(),revision,permission);
        if (rows.size()!=1) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        Scope scope = rows.getFirst();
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
