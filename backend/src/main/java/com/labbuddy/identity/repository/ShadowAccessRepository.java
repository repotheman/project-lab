package com.labbuddy.identity.repository;

import com.labbuddy.identity.domain.AuthorityDecision;
import com.labbuddy.identity.domain.AuthorityDecision.*;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Advisory comparison only. Never use as authority for a write, a read or a replay. */
@Repository
public class ShadowAccessRepository {
    public enum Probe {
        CATALOG_READ("catalog.read", Scope.EITHER),
        CATALOG_EDIT("catalog.manage", Scope.ORGANIZATION),
        PATIENT_READ("patient.read", Scope.BRANCH);

        private final String code;
        private final Scope scope;

        Probe(String code, Scope scope) {
            this.code=code;
            this.scope=scope;
        }
    }

    private final JdbcTemplate db;

    public ShadowAccessRepository(JdbcTemplate db) {
        this.db=db;
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public Result compare(Probe probe, UUID resource) {
        return db.query("select * from shadow_access_rules(?)", rows -> {
            if (!rows.next() || rows.getString("tier")==null) return Result.NO_GRANT;
            var context=new Context(rows.getObject("org",UUID.class),rows.getObject("member",UUID.class),
                rows.getObject("selected_branch",UUID.class),rows.getTimestamp("evaluated_at").toInstant());
            var op=new Operation(probe.code,probe.scope,Tier.valueOf(rows.getString("tier")),true,false);
            var rules=new java.util.ArrayList<Rule>();
            do {
                var start=rows.getTimestamp("valid_from");
                var end=rows.getTimestamp("valid_until");
                var window=new Window(start==null?Instant.MIN:start.toInstant(),end==null?null:end.toInstant());
                var id=rows.getObject("resource_id",UUID.class);
                var amount=rows.getBigDecimal("ceiling");
                var bounds=new Bounds(id==null?Set.of():Set.of(id),
                    amount==null?null:new Quantity(amount,rows.getString("unit")));
                rules.add(new Rule(context.organization(),context.membership(),rows.getObject("source_branch",UUID.class),
                    probe.code,Effect.valueOf(rows.getString("effect")),window,bounds));
            } while (rows.next());
            return AuthorityDecision.evaluate(context,op,rules,resource,null);
        },probe.code);
    }
}
