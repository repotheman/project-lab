package com.labbuddy.identity.repository;

import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Private transaction-local projection. No authority to appoint a custodian or approve a change. */
final class GovernanceCoverageRepository {
    private final JdbcTemplate db;
    GovernanceCoverageRepository(JdbcTemplate db) { this.db=db; }

    record Coverage(Instant firstGap, List<Instant> expirations, Set<UUID> administrators,
                    Set<UUID> custodians, Set<UUID> administratorMemberships) {
        boolean safe() { return firstGap==null; }
    }

    /** Postcondition for private writes. Throwing aborts the whole transaction including authority bumps. */
    Coverage requireContinuity(UUID org) {
        var coverage=inspect(org);
        if (!coverage.safe()) throw new CoverageGap();
        return coverage;
    }

    static final class CoverageGap extends IllegalStateException {
        CoverageGap() { super("Governance coverage gap"); }
    }

    // Emergency removal only. The caller is the offline recovery process, never an employee request.
    Coverage emergencyRevoke(UUID org, UUID appointment, UUID operator, UUID evidence, UUID key) {
        inspect(org);
        int journal=db.update("""
            insert into operator_journal(request_key,operator_ref,evidence_ref,intent,subject_id,organization_id,login)
            select ?,?,?,jsonb_build_object('action','EMERGENCY_REVOKE','appointment',c.id),e.user_id,c.organization_id,m.login
            from governance_custodians c join governance_person_enrollments e
              on (c.organization_id,c.enrollment_id)=(e.organization_id,e.id)
            join memberships m on (m.organization_id,m.user_id)=(e.organization_id,e.user_id)
            where c.organization_id=? and c.id=?
            """,key,operator,evidence,org,appointment);
        if (journal!=1) throw new IllegalArgumentException("Unknown appointment");
        db.update("""
            insert into custodian_withdrawals(organization_id,appointment_id,action,evidence_ref)
            values(?,?,'EMERGENCY_REVOKE',?)
            """,org,appointment,evidence);
        var after=inspect(org);
        db.update("""
            insert into audit_events(organization_id,actor_kind,target_scope,operator_ref,evidence_ref,subject_user_id,
              action,entity_type,entity_id,correlation_id)
            select organization_id,'OPERATOR','ORGANIZATION',operator_ref,evidence_ref,subject_id,?,
              'governance_custodian',?,request_key from operator_journal where request_key=? and organization_id=?
            """,after.safe()?"CUSTODIAN_EMERGENCY_REVOKED":"GOVERNANCE_RECOVERY_REQUIRED",appointment,key,org);
        return after;
    }

    // Evaluate after tentative writes, while holding the organization lock. Each interval is [start,end).
    Coverage inspect(UUID org) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException();
        if (db.queryForList("select id from organizations where id=? and active for update",org).size()!=1)
            throw new IllegalArgumentException("Unknown governance scope");
        db.queryForList("""
            select u.id from users u join memberships m on m.user_id=u.id
            where m.organization_id=? order by u.id for share of u
            """,org);
        return db.query("""
            with params as (select ?::uuid as org,clock_timestamp() as at_time),
            eligible as (
              select m.id,e.person_id,e.id enrollment from params p
              join memberships m on m.organization_id=p.org and m.active
              join users u on u.id=m.user_id and u.active and u.mfa_secret is not null
              join governance_person_enrollments e on e.organization_id=p.org and e.user_id=u.id
              where e.revoked_at is null and e.enrolled_at<=p.at_time
            ), sites as (select b.id from branches b,params p where b.organization_id=p.org and b.active),
            required(code) as (values ('workspace.read'),('organization.manage'),('branch.manage'),
                ('employee.manage'),('role.manage')),
            appointments as (
              select c.* from governance_custodians c join params p on c.organization_id=p.org
              where not exists(select from custodian_withdrawals w
                where w.organization_id=p.org and w.appointment_id=c.id)
            ), rules as (
              select r.* from employee_permission_rules r join params p on r.organization_id=p.org
              join required k on k.code=r.code where r.revoked_at is null
            ), events(t) as (
              select at_time from params union select valid_from from rules union select valid_until from rules
              union select valid_from from appointments union select valid_until from appointments
            ), sources as (
              select bm.membership_id,bm.branch_id,k.code from params p
              join branch_memberships bm on bm.organization_id=p.org
              join role_grants g on (g.organization_id,g.branch_id,g.branch_membership_id)=(p.org,bm.branch_id,bm.id)
              join role_permissions rp on (rp.organization_id,rp.role_id)=(p.org,g.role_id)
              join permissions perm on perm.id=rp.permission_id join required k on k.code=perm.code
            )
            select t,exists(select from appointments a where a.valid_until=t) as expiry,
              a.people,
              array(select distinct e.person_id from eligible e join appointments a on a.enrollment_id=e.enrollment
                    where a.valid_from<=t and (a.valid_until is null or a.valid_until>t)) as custodians,
              a.members
            from events cross join params p cross join lateral (
              select coalesce(array_agg(distinct e.person_id),'{}'::uuid[]) as people,
                     coalesce(array_agg(distinct e.id),'{}'::uuid[]) as members
              from eligible e where exists(select from sites)
                and not exists(select from sites s cross join required k
                  where not exists(select from branch_memberships b where b.organization_id=p.org
                        and b.membership_id=e.id and b.branch_id=s.id)
                  or exists(select from rules r where r.membership_id=e.id and r.code=k.code
                        and (r.branch_id is null or r.branch_id=s.id) and r.effect in ('DENY','LIMIT')
                        and r.valid_from<=t and (r.valid_until is null or r.valid_until>t))
                  or (not exists(select from sources v where v.membership_id=e.id and v.branch_id=s.id and v.code=k.code)
                    and not exists(select from rules r where r.membership_id=e.id and r.code=k.code
                        and r.branch_id=s.id and r.effect='ALLOW' and r.resource_id is null and r.ceiling is null
                        and r.valid_from<=t and (r.valid_until is null or r.valid_until>t))))
            ) a where t>=p.at_time and isfinite(t) order by t
            """,rs->{
                var expires=new ArrayList<Instant>();
                Set<UUID> admins=null, custodians=null, members=null;
                Instant gap=null;
                while (rs.next()) {
                    var at=rs.getTimestamp(1).toInstant();
                    if (rs.getBoolean(2)) expires.add(at);
                    var a=Set.of((UUID[])rs.getArray(3).getArray());
                    var c=Set.of((UUID[])rs.getArray(4).getArray());
                    if (admins==null) {
                        admins=a;
                        custodians=c;
                        members=Set.of((UUID[])rs.getArray(5).getArray());
                    }
                    if (gap==null && (a.isEmpty() || c.isEmpty())) gap=at;
                }
                return new Coverage(gap,List.copyOf(expires),Objects.requireNonNull(admins),
                    Objects.requireNonNull(custodians),Objects.requireNonNull(members));
            },org);
    }
}
