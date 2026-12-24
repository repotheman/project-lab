package com.labbuddy.identity.operator;

import com.labbuddy.shared.config.AuthPolicy;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** Private ADR-34 pilot only. No runtime datasource, web entry point or enterprise staging dependency. */
final class MvpAccess {
    enum Action { GRANT, REVOKE, RESTRICT, RELAX }
    record Scope(UUID branch,String code,Action action,boolean enable) {}
    record Evidence(UUID operatorPerson,UUID approval,UUID verification) {}
    record Inspection(boolean allowed,boolean restricted,Set<String> sources,Set<Action> assignable) {}
    private final OperatorDatabase store;
    private final JdbcTemplate db;
    private final AuthPolicy policy;

    MvpAccess(OperatorDatabase store,AuthPolicy policy) {
        this.store=store;
        this.db=store.db();
        this.policy=policy;
    }

    // Offline verifier supplies independently checked person references and lab approval.
    // An empty list only records identity. No wildcard, module-specific command or implicit new-site scope.
    static void configure(OperatorDatabase store,String host, UUID member, UUID person, Evidence proof, UUID key, List<Scope> scopes) {
        var db=store.db();
        var requested=List.copyOf(scopes);
        require(person!=null && proof.operatorPerson()!=null && !person.equals(proof.operatorPerson())
            && proof.approval()!=null && proof.verification()!=null && key!=null);
        store.tx().executeWithoutResult(status->{
            UUID org=db.queryForObject("select id from organizations where hostname=? and active for update",UUID.class,host);
            UUID user=db.queryForObject("select user_id from memberships where organization_id=? and id=? for share",
                UUID.class,org,member);
            db.update("""
                insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login)
                select ?,?,?,jsonb_build_object('operation','MVP_ACCESS','labApproval',?::uuid,'person',?::uuid),
                    user_id,organization_id,login from memberships where organization_id=? and id=?
                """,key,proof.operatorPerson(),proof.verification(),proof.approval(),person,org,member);
            db.update("insert into mvp_people values(?,?,?,?) on conflict(organization_id,membership_id) do nothing",
                org,member,person,proof.verification());
            require(person.equals(identity(db,org,member)));
            var seen=new HashSet<List<String>>();
            for (var scope:requested) {
                require(seen.add(List.of(String.valueOf(scope.branch),scope.code,scope.action.name())));
                if (scope.enable) {
                    require(supported(db,scope.code,scope.branch) && eligible(db,user,member,org));
                    if (scope.branch!=null) require(site(db,org,member,scope.branch));
                }
                UUID id=UUID.randomUUID();
                db.update("""
                    insert into mvp_assignment_scopes(organization_id,id,administrator,branch_id,code,action,enabled)
                    values(?,?,?,?,?,?,?)
                    """,org,id,member,scope.branch,scope.code,scope.action.name(),scope.enable);
                operatorAudit(db,org,user,key,proof,id,"MVP_SCOPE_CHANGED");
            }
            if (!requested.isEmpty()) invalidateTickets(db,org,member,host);
            operatorAudit(db,org,user,key,proof,member,"MVP_IDENTITY_CHECKED");
        });
    }

    private static void operatorAudit(JdbcTemplate db,UUID org,UUID user,UUID key,Evidence evidence,UUID id,String action) {
        db.update("""
            insert into audit_events(organization_id,actor_kind,target_scope,operator_ref,evidence_ref,subject_user_id,
                action,entity_type,entity_id,correlation_id)
            values(?,'OPERATOR','ORGANIZATION',?,?,?,?,'mvp_access',?,?)
            """,org,evidence.operatorPerson,evidence.verification,user,action,id,key);
    }

    // Cover every device and unselected session for this lab, without revoking another lab's login.
    private static void invalidateTickets(JdbcTemplate db,UUID org,UUID member,String host) {
        db.update("""
            delete from auth_tickets t using memberships m
            where m.organization_id=? and m.id=? and t.user_id=m.user_id and t.hostname=?
              and (t.organization_id is null or t.organization_id=m.organization_id)
            """,org,member,host);
    }

    private static UUID identity(JdbcTemplate db,UUID org,UUID membership) {
        return db.queryForList("select person_id from mvp_people where organization_id=? and membership_id=?",
            UUID.class,org,membership).stream().findFirst().orElseThrow(SecurityException::new);
    }

    private static boolean eligible(JdbcTemplate db,UUID user,UUID member,UUID org) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from branches where organization_id=? and active)
            and exists(select from users where id=? and active and mfa_secret is not null)
            and not exists(select from branches b where b.organization_id=? and b.active and not exists(
                select from available_scopes(?,?,b.id) s where s.organization_id=b.organization_id and
                array['workspace.read','organization.manage','branch.manage','employee.manage','role.manage'] <@ s.grants))
            """,Boolean.class,org,user,org,user,member));
    }

    private static boolean site(JdbcTemplate db,UUID org, UUID member, UUID branch) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from memberships m join users u on u.id=m.user_id and u.active
                join branch_memberships bm on (bm.organization_id,bm.membership_id)=(m.organization_id,m.id)
                join branches b on (b.organization_id,b.id)=(bm.organization_id,bm.branch_id)
                where m.organization_id=? and m.id=? and m.active and b.id=? and b.active)
            """,Boolean.class,org,member,branch));
    }

    private static boolean supported(JdbcTemplate db,String code,UUID branch) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from mvp_permissions where code=? and enabled and classification='ORDINARY'
                and scope in ('EITHER',?))
            """,Boolean.class,code,branch==null?"ORGANIZATION":"BRANCH"));
    }

    private UUID lock(SessionAccess actor,String host) {
        require(actor!=null && !actor.locked() && actor.membershipId()!=null && actor.branchId()!=null);
        var rows=db.queryForList("""
            select t.organization_id from auth_tickets t join users u on u.id=t.user_id
              join organizations o on o.id=t.organization_id and o.hostname=t.hostname
            where t.id=? and t.user_id=? and t.membership_id=? and t.branch_id=? and t.revision=?
              and t.hostname=? and t.epoch=? and u.security_epoch=t.epoch and u.active and o.active
              and not t.locked and t.authorization_version=o.authorization_version
            for update of t,o for share of u
            """,UUID.class,actor.ticket(),actor.userId(),actor.membershipId(),actor.branchId(),actor.revision(),host,actor.epoch());
        require(rows.size()==1);
        UUID org=rows.getFirst();
        require(eligible(db,actor.userId(),actor.membershipId(),org) && site(db,org,actor.membershipId(),actor.branchId()));
        require(Boolean.TRUE.equals(db.queryForObject("""
            select expires_at>clock_timestamp() and last_activity>clock_timestamp()-make_interval(secs=>?)
                and totp_verified_revision=revision and totp_verified_at<=clock_timestamp()
                and totp_verified_at>clock_timestamp()-make_interval(secs=>?) from auth_tickets where id=?
            """,Boolean.class,policy.lockSeconds(),policy.freshSeconds(),actor.ticket())));
        return org;
    }

    private UUID authority(UUID org,UUID admin,UUID branch,String code,Action action) {
        var ids=db.queryForList("""
            select id from (select id,enabled from mvp_assignment_scopes
              where organization_id=? and administrator=? and branch_id is not distinct from ? and code=? and action=?
              order by version desc limit 1) s where enabled
            """,UUID.class,org,admin,branch,code,action.name());
        return ids.isEmpty()?null:ids.getFirst();
    }

    void change(SessionAccess actor,String host,UUID key,UUID employee,UUID branch,Action action,
                UUID role,Set<String> requested,String reason) {
        var codes=new TreeSet<>(requested);
        require(!codes.isEmpty() && key!=null && reason!=null && !reason.isBlank() && reason.length()<=500);
        store.tx().executeWithoutResult(status->{
            UUID org=lock(actor,host);
            UUID admin=actor.membershipId();
            require(!identity(db,org,admin).equals(identity(db,org,employee)));
            require(site(db,org,employee,actor.branchId()) && (branch==null || branch.equals(actor.branchId())));
            if (role!=null) {
                require(action==Action.GRANT || action==Action.REVOKE);
                // Grants pin the reviewed code set. Removal must still work if the template has since changed.
                var actual=action==Action.REVOKE ? db.queryForList("""
                    select k.code from mvp_change_codes k where k.organization_id=? and k.request_id=(
                      select request_id from mvp_employee_changes where organization_id=? and employee=?
                      and branch_id is not distinct from ? and role_id=? and action='GRANT' order by version desc limit 1)
                    """,String.class,org,org,employee,branch,role) : db.queryForList("""
                    select p.code from roles r join role_permissions rp on (r.organization_id,r.id)=(rp.organization_id,rp.role_id)
                    join permissions p on p.id=rp.permission_id where r.organization_id=? and r.id=?
                    """,String.class,org,role);
                require(codes.equals(new TreeSet<>(actual)));
                if (action==Action.GRANT) require(!Boolean.TRUE.equals(db.queryForObject("""
                    select coalesce((select action='GRANT' and request_id<>? from mvp_employee_changes
                      where organization_id=? and employee=? and branch_id is not distinct from ? and role_id=?
                      order by version desc limit 1),false)
                    """,Boolean.class,key,org,employee,branch,role)));
            }
            // Never remove or deny workspace access to an administrator through the pilot.
            if (codes.contains("workspace.read") && (action==Action.RESTRICT || action==Action.REVOKE))
                require(!Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select from memberships m join lateral available_scopes(m.user_id,m.id,?) s on true
                     where m.organization_id=? and m.id=? and 'role.manage'=any(s.grants))
                    """,Boolean.class,branch,org,employee)));
            int inserted=db.update("""
                insert into mvp_employee_changes(organization_id,request_id,actor,employee,branch_id,action,role_id,reason)
                values(?,?,?,?,?,?,?,?) on conflict do nothing
                """,org,key,admin,employee,branch,action.name(),role,reason.strip());
            if (inserted==0) {
                var prior=db.queryForList("""
                    select k.code from mvp_employee_changes c join mvp_change_codes k using(organization_id,request_id)
                    where c.organization_id=? and c.request_id=? and c.actor=? and c.employee=?
                      and c.branch_id is not distinct from ? and c.action=? and c.role_id is not distinct from ?
                      and c.reason=? and not exists(select from mvp_employee_changes later
                        join mvp_change_codes item using(organization_id,request_id)
                        where later.organization_id=c.organization_id and later.employee=c.employee
                        and item.code=k.code and later.version>c.version)
                    """,String.class,org,key,admin,employee,branch,action.name(),role,reason.strip());
                require(codes.equals(new TreeSet<>(prior)));
            }
            for (var code:codes) {
                require(supported(db,code,branch));
                UUID scope=authority(org,admin,branch,code,action);
                UUID restore=action==Action.RELAX?authority(org,admin,branch,code,Action.GRANT):null;
                require(scope!=null && (action!=Action.RELAX || restore!=null));
                if (inserted==1) db.update("insert into mvp_change_codes values(?,?,?,?,?)",org,key,code,scope,restore);
                else require(Boolean.TRUE.equals(db.queryForObject("""
                    select authority_id=? and restored_by is not distinct from ? from mvp_change_codes
                    where organization_id=? and request_id=? and code=?
                    """,Boolean.class,scope,restore,org,key,code)));
            }
            if (inserted==0) return;
            invalidateTickets(db,org,employee,host);
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_kind,actor_id,target_scope,action,entity_type,entity_id,correlation_id)
                values(?,?,'EMPLOYEE',?,?,'MVP_ACCESS_CHANGED','membership',?,?)
                """,org,branch,actor.userId(),branch==null?"ORGANIZATION":"BRANCH",employee,key);
        });
    }

    enum Difference { MATCH, STAGED_GRANT, STAGED_RESTRICTION, UNEXPLAINED }
    record Comparison(String code,boolean current,Inspection proposed,Difference difference) {}

    // Compare permission sources only. Never use a staging result to authorize an operation.
    List<Comparison> compare(SessionAccess actor,String host,UUID employee,UUID branch) {
        return store.tx().execute(status->{
            UUID org=lock(actor,host);
            require(site(db,org,employee,actor.branchId()) && (branch==null || branch.equals(actor.branchId())));
            // V10's SECURITY DEFINER function is intentionally unavailable to staging.
            // Project its membership/role joins without broadening any database privilege.
            var current=new HashSet<>(db.queryForList("""
                select distinct p.code from memberships m
                join organizations o on o.id=m.organization_id and o.active
                join organization_role_grants g on (g.organization_id,g.membership_id)=(m.organization_id,m.id)
                join roles r on (r.organization_id,r.id)=(g.organization_id,g.role_id)
                join role_permissions rp on (rp.organization_id,rp.role_id)=(r.organization_id,r.id)
                join permissions p on p.id=rp.permission_id
                where m.organization_id=? and m.id=? and m.active
                """,String.class,org,employee));
            if (branch!=null) current.addAll(db.queryForList("""
                select unnest(s.grants) from memberships m join lateral available_scopes(m.user_id,m.id,?) s on true
                where m.organization_id=? and m.id=?
                """,String.class,branch,org,employee));
            var results=new ArrayList<Comparison>();
            for (String code:db.queryForList("""
                select code from mvp_permissions where enabled and classification='ORDINARY'
                and scope in ('EITHER',?) order by code
                """,String.class,branch==null?"ORGANIZATION":"BRANCH")) {
                var candidate=inspect(actor,host,employee,branch,code);
                boolean live=current.contains(code);
                var difference=Difference.UNEXPLAINED;
                if (live==candidate.allowed()) difference=Difference.MATCH;
                else if (live && candidate.restricted()) difference=Difference.STAGED_RESTRICTION;
                else if (!live && candidate.sources().stream().anyMatch(source->
                    source.endsWith("_INDIVIDUAL") || source.contains("_ROLE:")))
                    difference=Difference.STAGED_GRANT;
                results.add(new Comparison(code,live,candidate,difference));
            }
            return List.copyOf(results);
        });
    }

    Inspection inspect(SessionAccess actor,String host,UUID employee,UUID branch,String code) {
        return store.tx().execute(status->{
            UUID org=lock(actor,host);
            require(site(db,org,employee,actor.branchId()) && (branch==null || branch.equals(actor.branchId())));
            require(supported(db,code,branch));
            var sources=new TreeSet<String>();
            var actions=EnumSet.noneOf(Action.class);
            if (!identity(db,org,employee).equals(identity(db,org,actor.membershipId()))) {
                for (var action:Action.values())
                    if (authority(org,actor.membershipId(),branch,code,action)!=null) actions.add(action);
                if (!actions.contains(Action.GRANT)) actions.remove(Action.RELAX);
            }
            if (branch!=null && Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from memberships m join lateral available_scopes(m.user_id,m.id,?) s on true
                  where m.organization_id=? and m.id=? and ?=any(s.grants))
                """,Boolean.class,branch,org,employee,code))) sources.add("BRANCH_ROLE");
            if (supported(db,code,null) && Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from organization_role_grants g
                  join role_permissions r on (r.organization_id,r.role_id)=(g.organization_id,g.role_id)
                  join permissions p on p.id=r.permission_id
                  where p.code=? and g.organization_id=? and g.membership_id=?)
                """,Boolean.class,code,org,employee))) sources.add("ORGANIZATION_ROLE");
            var effective=db.queryForList("""
                select distinct on (c.branch_id,c.role_id,(c.action in ('RESTRICT','RELAX')))
                    c.branch_id,c.role_id,c.action from mvp_employee_changes c
                join mvp_change_codes k using(organization_id,request_id)
                where c.organization_id=? and c.employee=? and k.code=? and (c.branch_id is null or c.branch_id=?)
                order by c.branch_id,c.role_id,(c.action in ('RESTRICT','RELAX')),c.version desc
                """,org,employee,code,branch);
            boolean restricted=false;
            for (var row:effective) {
                String scope=row.get("branch_id")==null?"ORGANIZATION":"BRANCH";
                if ("RESTRICT".equals(row.get("action"))) restricted=true;
                if ("GRANT".equals(row.get("action")))
                    sources.add(scope+(row.get("role_id")==null?"_INDIVIDUAL":"_ROLE:"+row.get("role_id")));
            }
            return new Inspection(!restricted && !sources.isEmpty(),restricted,Set.copyOf(sources),Set.copyOf(actions));
        });
    }

    private static void require(boolean allowed) {
        if (!allowed) throw new SecurityException("Access denied");
    }
}
