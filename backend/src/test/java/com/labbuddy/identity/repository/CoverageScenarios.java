package com.labbuddy.identity.repository;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

public final class CoverageScenarios {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final GovernanceCoverageRepository guard;
    private final UUID org;

    public CoverageScenarios(JdbcTemplate db, UUID org) {
        this.db=db;
        this.org=org;
        tx=new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource()));
        guard=new GovernanceCoverageRepository(db);
    }

    private void blocked(String sql, Object... args) {
        assertThrows(GovernanceCoverageRepository.CoverageGap.class,()->tx.executeWithoutResult(status->{
            guard.requireContinuity(org);
            assertTrue(db.update(sql,args)>0);
            guard.requireContinuity(org);
        }));
        tx.executeWithoutResult(status->assertTrue(guard.inspect(org).safe()));
    }

    public void verify(UUID appointment) throws Exception {
        UUID admin=db.queryForObject("""
            select m.id from governance_custodians c join governance_person_enrollments e
              on (c.organization_id,c.enrollment_id)=(e.organization_id,e.id)
            join memberships m on (m.organization_id,m.user_id)=(e.organization_id,e.user_id)
            where c.organization_id=? and c.id=?
            """,UUID.class,org,appointment);
        tx.executeWithoutResult(status->{
            var current=guard.requireContinuity(org);
            assertEquals(1,current.administrators().size());
            assertEquals(current.administrators(),current.custodians());
            assertEquals(1,current.custodians().size());
        });
        blocked("update memberships set active=false where id=?",admin);
        blocked("update users set mfa_secret=null where id=(select user_id from memberships where id=?)",admin);
        blocked("insert into branches(organization_id,name) values(?,'Synthetic gap')",org);
        var closed=db.queryForObject("insert into branches(organization_id,name,active) values(?,'Closed',false) returning id",
            UUID.class,org);
        blocked("update branches set active=true where id=?",closed);
        blocked("update branches set active=false where organization_id=? and active",org);
        blocked("""
            delete from role_permissions rp using role_grants g,branch_memberships m,permissions p
            where g.role_id=rp.role_id and g.branch_membership_id=m.id and m.membership_id=?
              and p.id=rp.permission_id and p.code='branch.manage'
            """,admin);
        blocked("""
            insert into employee_permission_rules(organization_id,membership_id,code,effect,valid_from,change_id)
            values(?,?,'employee.manage','DENY',now()+interval '1 month',gen_random_uuid())
            """,org,admin);
        for (String action:java.util.List.of("SUSPEND","REVOKE"))
            blocked("""
                insert into custodian_withdrawals(organization_id,appointment_id,action,evidence_ref)
                values(?,?,?,gen_random_uuid())
                """,org,appointment,action);
        tx.executeWithoutResult(status->{
            db.update("""
                insert into governance_custodians(organization_id,id,enrollment_id,verification_ref,valid_from,valid_until)
                select organization_id,gen_random_uuid(),enrollment_id,gen_random_uuid(),now(),now()+interval '2 days'
                from governance_custodians where organization_id=? and id=?
                """,org,appointment);
            assertEquals(1,guard.requireContinuity(org).expirations().size());
            db.update("""
                insert into custodian_withdrawals(organization_id,appointment_id,action,evidence_ref)
                values(?,?,'SUSPEND',gen_random_uuid())
                """,org,appointment);
            var future=guard.inspect(org);
            assertEquals(future.expirations().getFirst(),future.firstGap());
            status.setRollbackOnly();
        });
        UUID backup=db.queryForObject("""
            insert into governance_custodians(organization_id,id,enrollment_id,verification_ref,valid_from)
            select organization_id,gen_random_uuid(),enrollment_id,gen_random_uuid(),now()
            from governance_custodians where organization_id=? and id=? returning id
            """,UUID.class,org,appointment);
        tx.executeWithoutResult(status->assertEquals(1,guard.inspect(org).custodians().size()));
        var barrier=new java.util.concurrent.CyclicBarrier(2);
        UUID survivor;
        try (var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->withdraw(barrier,appointment));
            var b=pool.submit(()->withdraw(barrier,backup));
            boolean first=a.get(15,java.util.concurrent.TimeUnit.SECONDS);
            assertNotEquals(first,b.get(15,java.util.concurrent.TimeUnit.SECONDS));
            survivor=first?backup:appointment;
        }
        var key=UUID.randomUUID();
        tx.executeWithoutResult(status->assertFalse(guard.emergencyRevoke(org,survivor,UUID.randomUUID(),
            UUID.randomUUID(),key).safe()));
        assertEquals("GOVERNANCE_RECOVERY_REQUIRED",db.queryForObject(
            "select action from audit_events where organization_id=? and correlation_id=?",String.class,org,key));
        tx.executeWithoutResult(status->assertTrue(guard.inspect(org).custodians().isEmpty()));
    }

    private boolean withdraw(java.util.concurrent.CyclicBarrier barrier,UUID id) throws Exception {
        barrier.await(10,java.util.concurrent.TimeUnit.SECONDS);
        try {
            tx.executeWithoutResult(status->{
                guard.requireContinuity(org);
                db.update("""
                    insert into custodian_withdrawals(organization_id,appointment_id,action,evidence_ref)
                    values(?,?,'REVOKE',gen_random_uuid())
                    """,org,id);
                guard.requireContinuity(org);
            });
            return true;
        } catch (GovernanceCoverageRepository.CoverageGap denied) {
            return false;
        }
    }
}
