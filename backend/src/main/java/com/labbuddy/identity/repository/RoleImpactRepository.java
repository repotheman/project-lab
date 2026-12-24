package com.labbuddy.identity.repository;

import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import com.labbuddy.identity.domain.SharedRoleReview.Binding;
import com.labbuddy.identity.domain.SharedRoleReview.Impact;

/** Private comparison of legacy assignment sources. Never use a source delta as an effective grant. */
final class RoleImpactRepository {
    private final JdbcTemplate db;

    RoleImpactRepository(JdbcTemplate db) {
        this.db=db;
    }

    // One MVCC snapshot. Include inactive employees and closed branches, including mixed legacy roles.
    Impact compare(UUID organization, UUID role, Set<String> proposed) {
        var after=new TreeSet<>(proposed);
        if (after.stream().anyMatch(String::isBlank)) throw new IllegalArgumentException("Empty permission code");
        return db.query("""
            with selected as (
                select r.organization_id,r.id,o.authorization_version
                from roles r join organizations o on o.id=r.organization_id
                where r.organization_id=? and r.id=?
            ), bindings as (
                select g.membership_id,null::uuid as branch_id
                from selected s join organization_role_grants g
                  on (g.organization_id,g.role_id)=(s.organization_id,s.id)
                union all
                select b.membership_id,g.branch_id
                from selected s join role_grants g on (g.organization_id,g.role_id)=(s.organization_id,s.id)
                join branch_memberships b on (b.organization_id,b.branch_id,b.id)=
                    (g.organization_id,g.branch_id,g.branch_membership_id)
            )
            select s.authorization_version,p.code,null::uuid as membership_id,null::uuid as branch_id
            from selected s left join role_permissions rp on (rp.organization_id,rp.role_id)=(s.organization_id,s.id)
            left join permissions p on p.id=rp.permission_id
            union all
            select s.authorization_version,null,b.membership_id,b.branch_id from selected s cross join bindings b
            order by membership_id nulls first,branch_id nulls first,code
            """,rs->{
                if (!rs.next()) return null;
                long version=rs.getLong(1);
                var before=new TreeSet<String>();
                var targets=new java.util.ArrayList<Binding>();
                do {
                    if (rs.getString(2)!=null) before.add(rs.getString(2));
                    if (rs.getObject(3)!=null) targets.add(new Binding(rs.getObject(3,UUID.class),rs.getObject(4,UUID.class)));
                } while (rs.next());
                return new Impact(organization,role,version,List.copyOf(before),List.copyOf(after),
                    targets);
            },organization,role);
    }
}
