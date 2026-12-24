package com.labbuddy.identity.repository;

import com.labbuddy.identity.domain.SharedRoleReview;
import com.labbuddy.identity.domain.SharedRoleReview.Binding;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.sql.Timestamp;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import java.util.function.Predicate;
import org.springframework.jdbc.core.JdbcTemplate;
import static com.labbuddy.identity.domain.AuthorityDecision.*;
import static com.labbuddy.identity.domain.Delegation.*;

/** Called only after locking the verified ticket and organization in the private staging transaction. */
final class StagedRoleRepository {
    private final JdbcTemplate db;
    StagedRoleRepository(JdbcTemplate db) { this.db=db; }

    private record Identity(UUID enrollment, UUID person) {}
    private record Proof(UUID id,long version,Mandate mandate) {}
    private record Effect(Binding binding,UUID enrollment,String code,Action action,Proof edit,Proof direction) {}

    UUID stage(UUID org, UUID enrollment, UUID person, SessionAccess actor, UUID key, UUID role,
               long version, Set<String> proposed, String reason, Predicate<Instant> fresh) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) return null;
        if (proposed.stream().anyMatch(String::isBlank)) return null;
        var reader=new RoleImpactRepository(db);
        var impact=reader.compare(org,role,proposed);
        if (impact==null || impact.authorityVersion()!=version || impact.bindings().isEmpty()
                || impact.before().equals(impact.after())) return null;
        var operations=new HashMap<String,Operation>();
        // Only ordinary operational rights already classified for candidate grants.
        // Exclude workspace and all governance changes until succession evidence is integrated.
        db.query("""
            select code,risk_tier,owner_request from authority_registry where state='BASELINE'
              and candidate_branch_grant and risk_tier in ('R1','R2')
              and code in ('patient.read','patient.create','catalog.read') order by code for share
            """,(org.springframework.jdbc.core.RowCallbackHandler)rs->{
                String code=rs.getString(1);
                operations.put(code,new Operation(code,code.equals("catalog.read")?Scope.EITHER:Scope.BRANCH,
                    Tier.valueOf(rs.getString(2)),true,rs.getBoolean(3)));
            });
        var changes=new TreeSet<>(impact.added());
        changes.addAll(impact.removed());
        if (!operations.keySet().containsAll(changes)) return null;
        var people=new HashMap<UUID,UUID>();
        var identities=new HashMap<UUID,Identity>();
        people.put(actor.membershipId(),person);
        for (var binding:impact.bindings()) {
            var member=binding.membership();
            if (identities.containsKey(member)) continue;
            var matches=db.query("""
                select e.id,e.person_id from memberships m join governance_person_enrollments e
                on (e.organization_id,e.user_id)=(m.organization_id,m.user_id)
                where m.organization_id=? and m.id=? and e.revoked_at is null for share of m,e
                """,(rs,i)->new Identity(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class)),org,member);
            if (matches.size()!=1 || person.equals(matches.getFirst().person)) return null;
            identities.put(member,matches.getFirst());
            people.put(member,matches.getFirst().person);
        }
        var proofs=proofs(org,actor.membershipId());
        var current=reader.compare(org,role,proposed);
        var now=db.queryForObject("select clock_timestamp()",Timestamp.class).toInstant();
        if (!fresh.test(now) || !managesEveryBranch(org,actor,now)) return null;
        var context=new Context(org,actor.membershipId(),actor.branchId(),now);
        if (!SharedRoleReview.coversSourceChanges(context,impact,current,people,operations,
                proofs.stream().map(Proof::mandate).toList())) return null;
        var effects=new ArrayList<Effect>();
        for (var binding:impact.bindings()) {
            for (var code:changes) {
                Action direction=impact.added().contains(code)?Action.GRANT:Action.REVOKE;
                var edit=find(proofs,binding,code,Action.EDIT_ROLE,now);
                var grant=find(proofs,binding,code,direction,now);
                if (edit==null || grant==null) return null;
                effects.add(new Effect(binding,identities.get(binding.membership()).enrollment,code,direction,edit,grant));
            }
        }
        int inserted=db.update("""
            insert into staged_role_changes(organization_id,id,role_id,actor_id,actor_enrollment,
                authority_version,before_codes,after_codes,reason)
            values(?,?,?,?,?,?,?,?,?) on conflict do nothing
            """,org,key,role,actor.membershipId(),enrollment,version,impact.before().toArray(String[]::new),
            impact.after().toArray(String[]::new),reason);
        if (inserted!=1) return null;
        for (var e:effects) db.update("""
            insert into staged_role_effects(organization_id,change_id,membership_id,target_enrollment,
                branch_id,code,direction,edit_id,edit_version,direction_id,direction_version)
            values(?,?,?,?,?,?,?,?,?,?,?)
            """,org,key,e.binding.membership(),e.enrollment,e.binding.branch(),e.code,e.action.name(),
            e.edit.id,e.edit.version,e.direction.id,e.direction.version);
        db.update("""
            insert into audit_events(organization_id,actor_kind,actor_id,target_scope,action,entity_type,entity_id,correlation_id)
            values(?,'EMPLOYEE',?,'ORGANIZATION','ROLE_CHANGE_STAGED','role',?,?)
            """,org,actor.userId(),role,key);
        return key;
    }

    boolean managesEveryBranch(UUID org, SessionAccess actor, Instant now) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select not exists(select from branches b where b.organization_id=? and b.active and (
              not exists(select from available_scopes(?,?,b.id) s
                where s.organization_id=b.organization_id and 'role.manage'=any(s.grants))
              or exists(select from employee_permission_rules r where r.organization_id=b.organization_id
                and r.membership_id=? and (r.branch_id is null or r.branch_id=b.id)
                and r.code='role.manage' and r.effect in ('DENY','LIMIT') and r.revoked_at is null
                and r.valid_from<=? and (r.valid_until is null or r.valid_until>?))))
            """,Boolean.class,org,actor.userId(),actor.membershipId(),actor.membershipId(),Timestamp.from(now),Timestamp.from(now)));
    }

    private List<Proof> proofs(UUID org, UUID administrator) {
        return db.query("""
            select id,version,target_id,branch_id,code,action,valid_from,valid_until from delegation_mandates
            where organization_id=? and administrator_id=? and revoked_at is null
              and resource_id is null and ceiling is null and max_seconds is null
              and action in ('EDIT_ROLE','GRANT','REVOKE') order by id for share
            """,(rs,i)->{
                var end=rs.getTimestamp(8);
                return new Proof(rs.getObject(1,UUID.class),rs.getLong(2),new Mandate(org,administrator,
                    rs.getObject(3,UUID.class),rs.getObject(4,UUID.class),rs.getString(5),
                    Action.valueOf(rs.getString(6)),new Bounds(Set.of(),null),
                    new Window(rs.getTimestamp(7).toInstant(),end==null?null:end.toInstant()),null));
            },org,administrator);
    }

    private static Proof find(List<Proof> proofs, Binding target, String code, Action action, Instant now) {
        for (var proof:proofs) {
            var m=proof.mandate;
            if (m.target().equals(target.membership()) && Objects.equals(m.branch(),target.branch())
                    && m.code().equals(code) && m.action()==action && m.validity().active(now)) return proof;
        }
        return null;
    }
}
