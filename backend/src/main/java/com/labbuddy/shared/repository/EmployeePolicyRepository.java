package com.labbuddy.shared.repository;

import com.labbuddy.shared.domain.EmployeePolicy.*;
import com.labbuddy.shared.domain.OperationalPolicy.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Private candidate projection. No runtime bean. Caller holds the organization lock. */
public final class EmployeePolicyRepository {
    private final JdbcTemplate db;

    public EmployeePolicyRepository(JdbcTemplate db) { this.db=db; }

    public List<Restriction> restrictions(Target target, UUID branch, Instant databaseTime) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()
                || !TransactionSynchronizationManager.hasResource(db.getDataSource()))
            throw new IllegalStateException("A scoped transaction is required");
        if (branch==null) throw new IllegalArgumentException();
        var subject=target.subject();
        return db.query("""
            select r.id,r.approved_change_ref,r.branch_id,r.field_name,r.kind,r.ceiling,r.unit,r.items,
                   r.valid_from,r.valid_until
            from employee_policy_restrictions r
            where r.organization_id=? and r.membership_id=? and r.code=? and r.family=? and r.resource_id=?
              and (r.branch_id is null or r.branch_id=?)
              and not exists(select from employee_policy_revocations v
                  where v.organization_id=r.organization_id and v.restriction_id=r.id and v.revoked_at<=?)
            order by r.id
            """,(rs,n)->{
                var end=rs.getTimestamp("valid_until");
                var kind=Kind.valueOf(rs.getString("kind"));
                Value value;
                if (kind==Kind.CEILING) value=new Quantity(rs.getBigDecimal("ceiling"),rs.getString("unit"));
                else {
                    var array=rs.getArray("items");
                    try { value=new Choices(Set.copyOf(Arrays.asList((String[])array.getArray()))); }
                    finally { array.free(); }
                }
                return new Restriction(rs.getObject("id",UUID.class),rs.getObject("approved_change_ref",UUID.class),
                    target,rs.getObject("branch_id",UUID.class),
                    new Period(rs.getTimestamp("valid_from").toInstant(),end==null?null:end.toInstant()),
                    rs.getString("field_name"),kind,value);
            },subject.organization(),target.membership(),target.operation(),subject.family().name(),subject.resource(),
            branch,Timestamp.from(databaseTime));
    }
}
