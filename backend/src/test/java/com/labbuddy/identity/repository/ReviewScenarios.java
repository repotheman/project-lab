package com.labbuddy.identity.repository;

import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import static com.labbuddy.identity.domain.AccessReview.State.*;
import static org.junit.jupiter.api.Assertions.*;

/** Runs only inside the disposable populated-upgrade database, after parity checks. */
public final class ReviewScenarios {
    private final JdbcTemplate db;
    private final UUID org, branch, owner, requester, person=UUID.randomUUID(), initiator=UUID.randomUUID();
    private final AccessReviewRepository reviews;

    public ReviewScenarios(JdbcTemplate db, UUID org) {
        this.db=db;
        this.org=org;
        reviews=new AccessReviewRepository(db.getDataSource(),
            new com.labbuddy.shared.config.AuthPolicy(300,1800,43200,0,300));
        branch=db.queryForObject("select id from branches",UUID.class);
        owner=db.queryForObject("select id from memberships",UUID.class);
        requester=db.queryForObject("""
            with u as (insert into users(password_hash) values('unused') returning id)
            insert into memberships(organization_id,user_id,login,display_name)
            select ?,id,'requester','Synthetic' from u returning id
            """,UUID.class,org);
    }

    private UUID request() {
        return db.queryForObject("""
            insert into access_changes(organization_id,request_key,requester_id,requester_person,
              beneficiary_id,beneficiary_person,branch_id,code,tier,owner_request,governance_version,
              policy_version,authority_version,reason,verification_ref,requested_at,expires_at,grant_until)
            select o.id,gen_random_uuid(),?,?,?,?,?,'patient.read',r.risk_tier,r.owner_request,g.version,
              g.policy_version,o.authorization_version,'synthetic',gen_random_uuid(),now(),
              now()+interval '10 minutes',now()+interval '1 hour'
            from organizations o join governance_config g on g.organization_id=o.id
            cross join authority_registry r where o.id=? and r.code='patient.read' returning id
            """,UUID.class,requester,initiator,owner,person,branch,org);
    }

    private UUID preview(boolean expired) {
        return db.queryForObject("""
            insert into owner_grant_previews(organization_id,membership_id,user_id,person,branch_id,code,tier,
              reason,authority_version,governance_version,policy_version,security_epoch,evidence_ref,verified_at,
              mfa_until,preview_until,review_until,grant_until)
            select o.id,m.id,m.user_id,?,?,'patient.read','R2','synthetic',o.authorization_version,g.version,
              g.policy_version,u.security_epoch,gen_random_uuid(),now()-interval '2 minutes',
              case when ? then now()-interval '1 minute' else now()+interval '2 minutes' end,
              now()+interval '3 minutes',now()+interval '10 minutes',now()+interval '1 hour'
            from organizations o join governance_config g on g.organization_id=o.id
            join memberships m on m.organization_id=o.id join users u on u.id=m.user_id
            where o.id=? and m.id=? returning id
            """,UUID.class,person,branch,expired,org,owner);
    }

    private void appoint(UUID who, String capacity) {
        db.update("""
              insert into governance_reviewers(organization_id,person,branch_id,code,capacity,verification_ref,
                valid_from,valid_until)
              values(?,?,?,'patient.read',?,gen_random_uuid(),now(),now()+interval '1 hour')
              """,org,who,branch,capacity);
    }

    private UUID proof(UUID change, UUID who, boolean approve, String capacity) {
        return db.queryForObject("""
            insert into access_review_evidence(organization_id,change_id,reviewer_id,person,approved,
              evidence_ref,verified_at,mfa_until)
            select organization_id,?,id,person,?,gen_random_uuid(),now(),now()+interval '2 minutes'
            from governance_reviewers where organization_id=? and person=? and capacity=? returning evidence_ref
            """,UUID.class,change,approve,org,who,capacity);
    }

    private int grants(UUID id) {
        return db.queryForObject("select count(*) from employee_permission_rules where change_id=?",Integer.class,id);
    }

    public void compareRoleSources() {
        var reader=new RoleImpactRepository(db);
        var role=db.queryForObject("select role_id from role_grants where organization_id=?",UUID.class,org);
        var codes=java.util.Set.of("workspace.read","catalog.read");
        assertNull(reader.compare(UUID.randomUUID(),role,codes));
        var first=reader.compare(org,role,codes);
        assertEquals(java.util.List.of("patient.read","workspace.read"),first.before());
        assertEquals(java.util.List.of("catalog.read"),first.added());
        assertEquals(java.util.List.of("patient.read"),first.removed());
        assertEquals(java.util.List.of(new com.labbuddy.identity.domain.SharedRoleReview.Binding(owner,branch)),first.bindings());
        db.update("update memberships set active=false where id=?",requester);
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",
            org,requester,role);
        var next=reader.compare(org,role,codes);
        assertTrue(next.authorityVersion()>first.authorityVersion());
        assertEquals(2,next.bindings().size());
        assertTrue(next.bindings().containsAll(first.bindings()));
        assertTrue(next.bindings().contains(new com.labbuddy.identity.domain.SharedRoleReview.Binding(requester,null)));
        assertEquals(next,reader.compare(org,role,codes));
        var empty=db.queryForObject("select id from roles where organization_id=? and name='Late empty role'",UUID.class,org);
        var unbound=reader.compare(org,empty,codes);
        assertTrue(unbound.bindings().isEmpty());
        assertEquals(unbound.after(),unbound.added());
    }

    public void verify() throws Exception {
        db.update("insert into governance_config values(?,'STANDARD',null,1,1,gen_random_uuid())",org);
        db.update("update authority_registry set risk_tier='R3',owner_request=false,candidate_branch_grant=false where code='patient.read'");
        UUID custodian=UUID.randomUUID(), second=UUID.randomUUID(), third=UUID.randomUUID();
        appoint(custodian,"CUSTODIAN");
        UUID unclassified=request();
        assertEquals(STALE,reviews.review(org,unclassified,proof(unclassified,custodian,true,"CUSTODIAN")));
        db.update("update authority_registry set candidate_branch_grant=true where code='patient.read'");
        UUID changed=request();
        appoint(second,"CUSTODIAN");
        assertEquals(STALE,reviews.review(org,changed,proof(changed,second,true,"CUSTODIAN")));
        appoint(third,"CUSTODIAN");
        appoint(person,"CUSTODIAN");
        UUID id=request();
        UUID first=proof(id,custodian,true,"CUSTODIAN");
        assertNull(reviews.review(UUID.randomUUID(),id,first));
        assertNull(reviews.review(org,id,proof(id,person,true,"CUSTODIAN")));
        assertEquals(PENDING,reviews.review(org,id,first));
        assertNull(reviews.review(org,id,first));
        assertNull(reviews.review(org,id,proof(id,custodian,true,"CUSTODIAN")));
        assertEquals(0,grants(id));
        UUID yes=proof(id,second,true,"CUSTODIAN");
        UUID no=proof(id,third,false,"CUSTODIAN");
        var start=new CyclicBarrier(2);
        try (var pool=Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->{start.await(5,TimeUnit.SECONDS); return reviews.review(org,id,yes);});
            var b=pool.submit(()->{start.await(5,TimeUnit.SECONDS); return reviews.review(org,id,no);});
            var accepted=a.get(15,TimeUnit.SECONDS);
            var rejected=b.get(15,TimeUnit.SECONDS);
            assertTrue((accepted==APPLIED && rejected==null) || (accepted==null && rejected==REJECTED));
            assertEquals(accepted==APPLIED?1:0,grants(id));
            assertEquals(accepted==APPLIED?"APPLIED":"REJECTED",
                db.queryForObject("select outcome from access_outcomes where change_id=?",String.class,id));
        }
        assertEquals(2,db.queryForObject("select count(*) from access_approvals where change_id=?",Integer.class,id));
        assertEquals(0,db.update("delete from access_approvals"));
        assertEquals(0,db.update("delete from access_outcomes"));
        var denied=assertThrows(org.springframework.jdbc.BadSqlGrammarException.class,
            ()->db.update("update access_changes set reason='edited'"));
        assertEquals("42501",denied.getSQLException().getSQLState());

        UUID rejected=request();
        assertEquals(REJECTED,reviews.review(org,rejected,proof(rejected,third,false,"CUSTODIAN")));
        assertNull(reviews.review(org,rejected,proof(rejected,second,true,"CUSTODIAN")));
        assertEquals(0,grants(rejected));

        UUID accepted=request();
        assertEquals(PENDING,reviews.review(org,accepted,proof(accepted,second,true,"CUSTODIAN")));
        assertEquals(APPLIED,reviews.review(org,accepted,proof(accepted,third,true,"CUSTODIAN")));
        assertEquals(1,grants(accepted));

        UUID old=request();
        UUID prior=proof(old,custodian,true,"CUSTODIAN");
        assertEquals(PENDING,reviews.review(org,old,prior));
        db.update("""
            update governance_reviewers set revoked_at=now()
            where id=(select reviewer_id from access_review_evidence where evidence_ref=?)
            """,prior);
        assertEquals(STALE,reviews.review(org,old,proof(old,second,true,"CUSTODIAN")));
        assertEquals(0,grants(old));

        db.update("update governance_config set mode='SOLE_ADMIN', sole_person=?, version=version+1",person);
        db.update("update authority_registry set risk_tier='R2',owner_request=true where code='patient.read'");
        appoint(person,"REVIEWER");
        appoint(second,"REVIEWER");
        UUID user=db.queryForObject("select user_id from memberships where id=?",UUID.class,owner);
        var actor=new AccessReviewRepository.Actor(org,owner,user,branch);
        UUID key=UUID.randomUUID(), own=preview(false);
        assertNull(reviews.submitOwnerGrant(actor,preview(true),key));
        assertNull(reviews.submitOwnerGrant(new AccessReviewRepository.Actor(org,owner,user,UUID.randomUUID()),own,key));
        assertNull(reviews.submitOwnerGrant(new AccessReviewRepository.Actor(UUID.randomUUID(),owner,user,branch),own,key));
        assertNull(reviews.submitOwnerGrant(new AccessReviewRepository.Actor(org,requester,user,branch),own,key));
        try (var pool=Executors.newFixedThreadPool(2)) {
            var gate=new CyclicBarrier(2);
            var a=pool.submit(()->{gate.await(5,TimeUnit.SECONDS);return reviews.submitOwnerGrant(actor,own,key);});
            var b=pool.submit(()->{gate.await(5,TimeUnit.SECONDS);return reviews.submitOwnerGrant(actor,own,key);});
            assertEquals(own,a.get(15,TimeUnit.SECONDS));
            assertEquals(own,b.get(15,TimeUnit.SECONDS));
        }
        assertEquals(1,db.queryForObject("select count(*) from audit_events where correlation_id=?",Integer.class,key));
        assertNull(reviews.submitOwnerGrant(actor,preview(false),key));
        assertNull(reviews.submitOwnerGrant(actor,own,UUID.randomUUID()));
        assertEquals(0,grants(own));
        UUID independent=proof(own,second,true,"REVIEWER");
        assertNull(reviews.review(org,own,prior));
        assertNull(reviews.review(org,own,proof(own,person,true,"REVIEWER")));
        db.execute("alter table audit_events add constraint simulate_failure check(action<>'ACCESS_APPLIED') not valid");
        String version="select authorization_version from organizations where id=?";
        long before=db.queryForObject(version,Long.class,org);
        assertThrows(DataIntegrityViolationException.class,()->reviews.review(org,own,independent));
        assertEquals(0,grants(own));
        assertEquals(before,db.queryForObject(version,Long.class,org));
        assertEquals(0,db.queryForObject("select count(*) from access_approvals where change_id=?",Integer.class,own));
        db.execute("alter table audit_events drop constraint simulate_failure");
        assertEquals(APPLIED,reviews.review(org,own,independent));
        assertNull(reviews.submitOwnerGrant(actor,own,key));
        assertNull(reviews.review(org,own,independent));
        assertEquals(1,grants(own));
        assertEquals(before+1,db.queryForObject(version,Long.class,org));
        assertEquals(1,db.queryForObject("""
            select count(*) from audit_events where entity_id=? and correlation_id=? and actor_kind='SYSTEM'
            """,Integer.class,own,independent));
    }
}
