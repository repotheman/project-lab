package com.labbuddy;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import static org.junit.jupiter.api.Assertions.*;

class AuthorityUpgradeTest {
    private static void employeePolicies(JdbcTemplate db, UUID org) {
        var repo=new com.labbuddy.shared.repository.EmployeePolicyRepository(db);
        var member=db.queryForObject("select id from memberships",UUID.class);
        var site=db.queryForObject("select id from branches",UUID.class);
        var resource=UUID.randomUUID();
        var subject=new com.labbuddy.shared.domain.OperationalPolicy.Subject(org,
            com.labbuddy.shared.domain.OperationalPolicy.Family.PAYMENT_METHODS,resource);
        var target=new com.labbuddy.shared.domain.EmployeePolicy.Target(subject,member,"patient.read");
        var tx=new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource()));
        String version="select authorization_version from organizations where id=? for update";
        String insert="""
            insert into employee_policy_restrictions(organization_id,membership_id,branch_id,code,
                family,resource_id,field_name,kind,items,valid_from,approved_change_ref,reason)
            values(?,?,?,'patient.read','PAYMENT_METHODS',?,'synthetic','SUBSET',array['fixture'],now(),
                gen_random_uuid(),'synthetic') returning id
            """;
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
            ()->db.queryForObject(insert,UUID.class,UUID.randomUUID(),member,null,resource));
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
            ()->db.queryForObject(insert,UUID.class,org,member,UUID.randomUUID(),resource));
        tx.executeWithoutResult(status->{
            long before=db.queryForObject(version,Long.class,org);
            var id=db.queryForObject(insert,UUID.class,org,member,site,resource);
            db.queryForObject(insert,UUID.class,org,member,null,resource);
            long after=db.queryForObject(version,Long.class,org);
            assertTrue(after>before);
            var now=db.queryForObject("select clock_timestamp()",java.sql.Timestamp.class).toInstant();
            var rows=repo.restrictions(target,site,now);
            assertEquals(2,rows.size());
            assertEquals(1,repo.restrictions(target,UUID.randomUUID(),now).size());
            assertEquals(0,db.update("delete from employee_policy_restrictions"));
            db.update("""
                insert into employee_policy_revocations(organization_id,restriction_id,approved_change_ref,reason)
                values(?,?,gen_random_uuid(),'synthetic')
                """,org,id);
            assertTrue(db.queryForObject(version,Long.class,org)>after);
            var later=db.queryForObject("select clock_timestamp()",java.sql.Timestamp.class).toInstant();
            assertEquals(1,repo.restrictions(target,site,later).size());
        });
    }

    private static void checkBarrier(JdbcTemplate db, UUID org, String insert, String version) throws Exception {
        var tx=new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource()));
        long initial=db.queryForObject(version,Long.class,org);
        var pid=new CompletableFuture<Integer>();
        try (var workers=Executors.newSingleThreadExecutor()) {
            var read=tx.execute(status -> {
                db.update(insert,org,"patient.read");
                var result=workers.submit(() -> tx.execute(other -> {
                    db.execute("set local lock_timeout='10s'");
                    pid.complete(db.queryForObject("select pg_backend_pid()",Integer.class));
                    return db.queryForObject(version+" for share",Long.class,org);
                }));
                int reader=pid.orTimeout(5,TimeUnit.SECONDS).join();
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                while (!db.queryForObject("select pg_backend_pid()=any(pg_blocking_pids(?))",Boolean.class,reader)) {
                    assertTrue(System.nanoTime()<deadline && !result.isDone(),"reader must wait on the authority update");
                    java.util.concurrent.locks.LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(10));
                }
                return result;
            });
            long committed=read.get(10,TimeUnit.SECONDS);
            assertTrue(committed>initial);
            tx.executeWithoutResult(status -> {
                db.update("update employee_permission_rules set revoked_at=now(),version=version+1 where revoked_at is null");
                assertTrue(db.queryForObject(version,Long.class,org)>committed);
                status.setRollbackOnly();
            });
            assertEquals(committed,db.queryForObject(version,Long.class,org));
            assertEquals(1,db.queryForObject("select count(*) from employee_permission_rules where revoked_at is null",Integer.class));
        }
    }

    private static void run(PostgreSQLContainer pg, String... args) throws Exception {
        var result=pg.execInContainer(args);
        assertEquals(0,result.getExitCode(),result.getStderr());
    }

    @Test void populatedUpgradePreservesAccessAndLegacyAttribution() throws Exception {
        String identity=UUID.randomUUID().toString();
        String pgPass=UUID.randomUUID().toString();
        String migration=UUID.randomUUID().toString(), runtime=UUID.randomUUID().toString();
        try (var pg=new PostgreSQLContainer("postgres:18-alpine")
                .withDatabaseName("labbuddy").withUsername("postgres").withPassword(pgPass)
                .withEnv("DB_PASSWORD",runtime).withEnv("IDENTITY_DB_PASSWORD",identity)
                .withEnv("MIGRATION_DB_PASSWORD",migration)
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/init.sql"),
                    "/docker-entrypoint-initdb.d/01-roles.sql")
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/identity.sql"),
                    "/docker-entrypoint-initdb.d/02-identity.sql")) {
            pg.start();
            var source=new DriverManagerDataSource(pg.getJdbcUrl(),"lab_migrator",migration);
            Flyway.configure().dataSource(source).target("10").load().migrate();
            var db=new JdbcTemplate(source);
            db.execute("""
                do $$
                declare o uuid; u uuid; b uuid; m uuid; r uuid; a uuid;
                begin
                  insert into organizations(name,hostname) values('Fixture','fixture.invalid') returning id into o;
                  insert into users(password_hash) values('unused') returning id into u;
                  insert into branches(organization_id,name) values(o,'North') returning id into b;
                  insert into memberships(organization_id,user_id,login,display_name)
                    values(o,u,'synthetic','Fixture') returning id into m;
                  insert into branch_memberships(organization_id,branch_id,membership_id) values(o,b,m) returning id into a;
                  insert into roles(organization_id,name) values(o,'Reception') returning id into r;
                  insert into role_permissions select o,r,id from permissions where code in ('workspace.read','patient.read');
                  insert into role_grants values(o,b,a,r);
                  insert into roles(organization_id,name) values(o,'Catalog manager') returning id into r;
                  insert into role_permissions select o,r,id from permissions where code in ('catalog.read','catalog.manage');
                  insert into organization_role_grants(organization_id,membership_id,role_id) values(o,m,r);
                  insert into auth_tickets(id,user_id,epoch,hostname,revision,organization_id,membership_id,branch_id,
                    authorization_version,expires_at)
                    select gen_random_uuid(),u,0,hostname,gen_random_uuid(),o,m,b,authorization_version,now()+interval '1 hour'
                    from organizations where id=o;
                  insert into audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id)
                    values(o,b,u,'LEGACY_FIXTURE','membership',m,gen_random_uuid());
                end $$;
                """);
            var discovery=new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(),"lab_identity",identity));
            var user=db.queryForObject("select user_id from memberships",UUID.class);
            String query="""
                select authorization_version,grants,available_organization_grants(?,s.membership_id) org_codes
                from available_scopes(?,null,null) s
                """;
            String projection="select row_to_json(x)::text from ("+query+") x";
            String before=discovery.queryForObject(projection,String.class,user,user);
            assertTrue(before.contains("patient.read"));
            assertTrue(before.contains("catalog.manage"));
            run(pg,"pg_dump","-U","postgres","-Fc","-f","/tmp/before.dump","labbuddy");
            run(pg,"createdb","-U","postgres","restore_check");
            run(pg,"pg_restore","-U","postgres","--exit-on-error","-d","restore_check","/tmp/before.dump");
            run(pg,"psql","-U","postgres","-d","restore_check","-v","ON_ERROR_STOP=1","-c",
                "do $$ begin assert (select count(*) from audit_events)=1 and (select count(*) from role_grants)=1 and (select count(*) from organization_role_grants)=1; end $$;");
            Flyway.configure().dataSource(source).target("14").load().migrate();
            assertEquals(before,discovery.queryForObject(projection,String.class,user,user));
            db.update("insert into roles(organization_id,name) select id,'Late empty role' from organizations");
            String atCapture=discovery.queryForObject(projection,String.class,user,user);
            var flyway=Flyway.configure().dataSource(source).load();
            flyway.migrate();
            flyway.validate();
            assertEquals(0,flyway.migrate().migrationsExecuted);
            assertEquals(atCapture,discovery.queryForObject(projection,String.class,user,user));
            assertEquals(1,db.queryForObject("""
                select count(*) from auth_tickets where user_id=? and totp_verified_at is null
                  and totp_verified_revision is null
                """,Integer.class,user));
            assertEquals(3,db.queryForObject("select count(*) from role_revisions where revision=1",Integer.class));
            assertEquals(4,db.queryForObject("select count(*) from role_revision_entries",Integer.class));
            assertEquals(2,db.queryForObject("""
                select count(*) from legacy_role_pins p join role_revision_entries e
                using(organization_id,role_id,revision)
                where (p.branch_id is null and e.code='catalog.manage')
                   or (p.branch_id is not null and e.code='patient.read')
                """,Integer.class));
            assertEquals(0,db.update("update role_revisions set name='changed'"));
            assertEquals(0,db.update("delete from role_revision_entries"));
            assertEquals(0,db.update("delete from legacy_role_pins"));
            assertEquals(2,db.queryForObject("select count(*) from authority_role_baseline",Integer.class));
            assertEquals(2,db.queryForObject("select count(distinct scope) from authority_binding_baseline",Integer.class));
            assertEquals(java.util.List.of("catalog.read","patient.create","patient.read","workspace.read"),
                db.queryForList("select code from authority_registry where owner_request order by code",String.class));
            assertEquals(0,db.queryForObject("""
                select count(*) from authority_registry where owner_request<>candidate_branch_grant
                or (state='BASELINE')<>(risk_tier is not null)
                """,Integer.class));
            assertEquals(0,db.queryForObject("select count(*) from permissions where code='refund.approve'",Integer.class));
            assertEquals("RESERVED",db.queryForObject("select state from authority_registry where code='refund.approve'",String.class));
            assertEquals("LEGACY",db.queryForObject("select actor_kind from audit_events where actor_id is not null and action='LEGACY_FIXTURE'",String.class));
            var org=db.queryForObject("select id from organizations",UUID.class);
            String system="""
                insert into audit_events(organization_id,actor_kind,target_scope,system_principal,
                    action,entity_type,entity_id,correlation_id)
                values(?,'SYSTEM',?,'synthetic-job','TEST','organization',?,gen_random_uuid())
                """;
            assertEquals(1,db.update(system,org,"ORGANIZATION",org));
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update(system,org,"BRANCH",org));
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update("""
                    insert into audit_events(organization_id,actor_id,actor_kind,target_scope,system_principal,
                        action,entity_type,entity_id,correlation_id)
                    values(?,?,'SYSTEM','ORGANIZATION','job','TEST','organization',?,gen_random_uuid())
                    """,org,user,org));
            String version="select authorization_version from organizations where id=?";
            long previous=db.queryForObject(version,Long.class,org);
            String insert="""
                insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,valid_from,change_id)
                select ?,m.id,b.id,?,'DENY',now(),gen_random_uuid() from memberships m cross join branches b
                """;
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update(insert,org,"refund.approve"));
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update(insert,UUID.randomUUID(),"patient.read"));
            assertEquals(previous,db.queryForObject(version,Long.class,org));
            assertEquals(1,db.update(insert,org,"patient.read"));
            long incremented=db.queryForObject(version,Long.class,org);
            assertTrue(incremented>previous);
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update("update employee_permission_rules set revoked_at=now()"));
            assertEquals(1,db.update("update employee_permission_rules set revoked_at=now(), version=version+1"));
            assertTrue(db.queryForObject(version,Long.class,org)>incremented);
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->db.update("""
                    insert into delegation_mandates(organization_id,administrator_id,target_id,code,action,valid_from,change_id)
                    select organization_id,id,id,'patient.read','GRANT',now(),gen_random_uuid() from memberships
                    """));
            checkBarrier(db,org,insert,version);
            for (String table : java.util.List.of("authority_registry","authority_role_baseline","authority_binding_baseline",
                    "employee_permission_rules","delegation_mandates","role_revisions","role_revision_entries","legacy_role_pins",
                    "governance_config","governance_reviewers","access_changes","access_review_evidence",
                    "access_approvals","access_outcomes","owner_grant_previews","employee_policy_restrictions",
                    "employee_policy_revocations","governance_person_enrollments","staged_mandated_grant_receipts","protected_grant_requests",
                    "staged_role_changes","staged_role_effects","governance_custodians",
                    "custodian_withdrawals","unbound_role_drafts","mvp_permissions","mvp_people",
                    "mvp_assignment_scopes","mvp_employee_changes","mvp_change_codes",
                    "commercial_staging_receipts",
                    "access_people","access_assignment_scopes",
                    "employee_permission_grants","employee_permission_restrictions")) {
                for (String privilege : java.util.List.of("SELECT","INSERT","UPDATE","DELETE"))
                    assertEquals(false,db.queryForObject("select has_table_privilege('lab_runtime',?,?)",Boolean.class,table,privilege));
            }
            // V33 seeds 7 commercial draft permissions unassigned by default (zero auto-grants).
            for (String code : java.util.List.of("price.read","price.manage","discount.read",
                    "discount.manage","discount.restrict","package.read","package.manage")) {
                assertEquals(1,db.queryForObject("select count(*) from permissions where code=?",Integer.class,code));
                assertEquals(1,db.queryForObject("select count(*) from mvp_permissions where code=? and not enabled",Integer.class,code));
                assertEquals(0,db.queryForObject("""
                    select count(*) from role_permissions rp join permissions p on p.id=rp.permission_id where p.code=?
                    """,Integer.class,code));
            }
            assertEquals("ORDINARY",db.queryForObject("select classification from mvp_permissions where code='price.read'",String.class));
            assertEquals("ORDINARY",db.queryForObject("select classification from mvp_permissions where code='package.manage'",String.class));
            assertEquals("PROTECTED",db.queryForObject("select classification from mvp_permissions where code='price.manage'",String.class));
            assertEquals("PROTECTED",db.queryForObject("select classification from mvp_permissions where code='discount.manage'",String.class));
            assertEquals("PROTECTED",db.queryForObject("select classification from mvp_permissions where code='discount.restrict'",String.class));
            employeePolicies(db,org);
            var reviews=new com.labbuddy.identity.repository.ReviewScenarios(db,org);
            reviews.verify();
            reviews.compareRoleSources();
            var owner=new JdbcTemplate(new DriverManagerDataSource(pg.getJdbcUrl(),"postgres",pgPass));
            CommercialMastersScenarios.verify(db,owner,org);
        }
    }
}
