package com.labbuddy.identity.operator;

import com.labbuddy.identity.repository.ShadowAccessRepository.Probe;
import com.labbuddy.identity.repository.AccessReviewRepository;
import com.labbuddy.shared.config.AuthPolicy;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.identity.security.Factors;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import org.bouncycastle.util.encoders.Base32;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import java.net.URI;
import java.net.http.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

public abstract class AuthScenarios {
    protected abstract ApplicationContext app();
    protected abstract String endpoint();
    protected abstract DriverManagerDataSource admin();

    private final String password = UUID.randomUUID().toString();
    private final String alias = "staff-" + UUID.randomUUID();
    private final UUID user = UUID.randomUUID();
    private final JsonMapper json = new JsonMapper();
    private JdbcTemplate db;
    private UUID org, membership, branch, other;
    private String cookie;
    private String revision;
    private final HttpClient http = HttpClient.newHttpClient();

    @BeforeEach
    void fixture() {
        db = new JdbcTemplate(admin());
        org = db.queryForObject("""
            insert into organizations(name,hostname) values('Fixture','127.0.0.1')
            on conflict(hostname) do update set name=excluded.name returning id
            """,UUID.class);
        other = db.queryForObject("insert into organizations(name,hostname) values('Elsewhere',?) returning id",
            UUID.class,alias+".invalid");
        String hash = app().getBean(org.springframework.security.crypto.argon2.Argon2PasswordEncoder.class).encode(password);
        db.update("insert into users(id,password_hash) values(?,?)",user,hash);
        membership = member(org,user);
        branch = grant(org,membership,"workspace.read");
    }

    UUID member(UUID tenant, UUID actor) {
        return db.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name)
            values(?,?,?,'Synthetic staff') returning id
            """, UUID.class,tenant,actor,alias);
    }

    UUID grant(UUID tenant, UUID member, String permission) {
        UUID b = db.queryForObject("insert into branches(organization_id,name) values(?,?) returning id",
            UUID.class,tenant,UUID.randomUUID().toString());
        UUID bm = db.queryForObject("""
            insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?) returning id
            """,UUID.class,tenant,b,member);
        UUID role = db.queryForObject("insert into roles(organization_id,name) values(?,?) returning id",
            UUID.class,tenant,UUID.randomUUID().toString());
        db.update("insert into role_permissions select ?,?,id from permissions where code=?",tenant,role,permission);
        db.update("insert into role_grants values(?,?,?,?)",tenant,b,bm,role);
        return b;
    }

    HttpResponse<String> call(String path, Object body, int expected) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create(base()+"/api/v1/"+path));
        if (body != null) {
            var token = call("auth/csrf",null,200);
            builder.header("X-CSRF-TOKEN",json.readTree(token.body()).get("token").asString());
            builder.header("Content-Type","application/json");
            builder.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        }
        if (cookie!=null) builder.header("Cookie",cookie);
        if (revision!=null) builder.header("X-Context-Revision",revision);
        var response = http.send(builder.build(),HttpResponse.BodyHandlers.ofString());
        response.headers().firstValue("Set-Cookie").ifPresent(v -> cookie=v.split(";")[0]);
        assertEquals(expected,response.statusCode(),path);
        if (expected==200 && (path.equals("me") || path.equals("context") || path.equals("auth/login")
                || path.equals("auth/unlock") || path.equals("auth/reauth"))) {
            revision = json.readTree(response.body()).get("contextRevision").asString();
        }
        return response;
    }

    void login() throws Exception {
        call("auth/login",Map.of("login",alias,"password",password),200);
    }

    @Test
    void fixationLockLogoutAndExpiry() throws Exception {
        var csrf = call("auth/csrf",null,200);
        assertTrue(csrf.headers().firstValue("Set-Cookie").orElseThrow().contains("HttpOnly"));
        String before = cookie;
        login();
        assertNoTicketTotpEvidence();
        assertNotEquals(before,cookie);
        assertTrue(call("me",null,200).body().contains(branch.toString()));
        call("workspace",null,200);
        String valid = cookie;
        cookie = before;
        call("me",null,401);
        cookie = valid;
        call("auth/lock",Map.of(),204);
        call("me",null,423);
        call("workspace",null,423);
        call("auth/unlock",Map.of("password","incorrect"),401);
        call("auth/unlock",Map.of("password",password),200);
        assertNoTicketTotpEvidence();
        assertNotEquals(valid,cookie);
        call("workspace",null,200);
        db.update("update auth_tickets set last_activity=now()-interval '6 min' where user_id=?",user);
        call("me",null,423);
        db.update("update auth_tickets set last_activity=now()-interval '31 min' where user_id=?",user);
        call("me",null,401);
        login();
        db.update("update auth_tickets set expires_at=now()-interval '1 min' where user_id=?",user);
        call("me",null,401);
        login();
        valid=cookie;
        call("auth/logout",Map.of(),204);
        cookie=valid;
        call("me",null,401);
    }

    @Test
    void selectionDenialRevisionAndRevocation() throws Exception {
        UUID second = grant(org,membership,"patient.read");
        UUID foreignMember = member(other,user);
        UUID foreignBranch = grant(other,foreignMember,"workspace.read");
        login();
        call("workspace",null,403);
        call("context",Map.of("membershipId",membership,"branchId",foreignBranch),403);
        call("context",Map.of("membershipId",membership,"branchId",second),200);
        call("workspace",null,403);
        String old = revision;
        call("context",Map.of("membershipId",foreignMember,"branchId",foreignBranch),200);
        String next = revision;
        revision=old;
        call("workspace",null,409);
        revision=next;
        assertTrue(call("workspace",null,200).body().contains(foreignBranch.toString()));
        db.update("update memberships set active=false where id=?",foreignMember);
        call("me",null,401);
        login();
        assertFalse(call("me",null,200).body().contains(foreignBranch.toString()));
    }

    @Test
    void recoveryIsSingleUseAndRevokesExistingTickets() throws Exception {
        login();
        var source = db.getDataSource();
        var operator = new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(source)));
        String code = AccountRecovery.issue(operator,app().getBean(Factors.class),user,user,UUID.randomUUID(),"RESET");
        String prior = cookie;
        cookie=null;
        var reset=Map.of("code",code,"newPassword",UUID.randomUUID().toString());
        call("auth/reset",reset,204);
        call("auth/reset",reset,422);
        cookie=prior;
        call("me",null,401);
        call("auth/login",Map.of("login",alias,"password",password),401);
        call("auth/login",Map.of("login",alias,"password",reset.get("newPassword")),200);
    }

    @Test
    void privilegedMfaAndReplayProtection() throws Exception {
        grant(org,membership,"employee.manage");
        call("auth/login",Map.of("login",alias,"password",password),401);
        byte[] seed = UUID.randomUUID().toString().getBytes();
        db.update("update users set mfa_secret=? where id=?",app().getBean(Factors.class).seal(user,seed),user);
        long loginStep=System.currentTimeMillis()/30000;
        String otp=Factors.code(seed,loginStep);
        var input=Map.of("login",alias,"password",password,"otp",otp);
        call("auth/login",input,200);
        assertNoTicketTotpEvidence();
        assertEquals(Boolean.FALSE,db.queryForObject("""
            select has_column_privilege('lab_runtime','auth_tickets','totp_verified_at','SELECT')
                or has_column_privilege('lab_runtime','auth_tickets','totp_verified_at','UPDATE')
            """,Boolean.class));
        call("context",Map.of("membershipId",membership,"branchId",branch),200);
        assertNoTicketTotpEvidence();
        call("auth/reauth",Map.of("password",password,"otp",otp),401);
        assertNoTicketTotpEvidence();
        long nextStep=Math.max(loginStep+1,System.currentTimeMillis()/30000);
        call("auth/reauth",Map.of("password",password,"otp",Factors.code(seed,nextStep)),200);
        assertCurrentTicketTotpEvidence();
        call("context",Map.of("membershipId",membership,"branchId",branch),200);
        assertNoTicketTotpEvidence();
        call("auth/logout",Map.of(),204);
        call("auth/login",input,401);
    }

    @Test
    void scopedTotpLoginEvidenceClearsOnLock() throws Exception {
        byte[] seed=UUID.randomUUID().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        db.update("update users set mfa_secret=? where id=?",app().getBean(Factors.class).seal(user,seed),user);
        String otp=Factors.code(seed,System.currentTimeMillis()/30000);
        call("auth/login",Map.of("login",alias,"password",password,"otp",otp),200);
        assertCurrentTicketTotpEvidence();
        call("auth/lock",Map.of(),204);
        assertNoTicketTotpEvidence();
    }

    private void assertCurrentTicketTotpEvidence() {
        assertEquals(Boolean.TRUE,db.queryForObject("""
            select totp_verified_at=authenticated_at and totp_verified_revision=revision and revision=?::uuid
            from auth_tickets where user_id=?
            """,Boolean.class,revision,user));
    }

    private void assertNoTicketTotpEvidence() {
        assertEquals(Boolean.TRUE,db.queryForObject("""
            select totp_verified_at is null and totp_verified_revision is null
            from auth_tickets where user_id=?
            """,Boolean.class,user));
    }

    @Test
    void verifiedGovernanceIntakeBindsTicketPersonAndExactReviewerScope() throws Exception {
        var reviews=new AccessReviewRepository(db.getDataSource(),app().getBean(AuthPolicy.class));
        assertTrue(app().getBeansOfType(AccessReviewRepository.class).isEmpty());
        UUID ownerPerson=UUID.randomUUID(), reviewerPerson=UUID.randomUUID(), wrongPerson=UUID.randomUUID();
        db.update("""
            insert into governance_config values(?,'SOLE_ADMIN',?,1,1,gen_random_uuid())
            on conflict (organization_id) do update set mode='SOLE_ADMIN',sole_person=excluded.sole_person,
                version=governance_config.version+1
            """,org,ownerPerson);
        UUID reviewer=governanceReviewer(reviewerPerson,"patient.read");
        UUID wrongCode=governanceReviewer(wrongPerson,"catalog.read");
        UUID samePerson=governanceReviewer(ownerPerson,"patient.read");
        byte[] seed=governanceEnroll(user,alias,ownerPerson);
        coverageFixture();
        call("auth/login",Map.of("login",alias,"password",password,
            "otp",Factors.code(seed,System.currentTimeMillis()/30000)),200);
        var owner=governanceTicket(user);
        var independent=syntheticReviewerTicket(reviewer);
        var wrong=syntheticReviewerTicket(wrongCode);
        var selfViaSecondAccount=syntheticReviewerTicket(samePerson);
        var at=Instant.now();
        var request=new AccessReviewRepository.OwnerGrantRequest("patient.read","synthetic review",
            at.plusSeconds(600),at.plusSeconds(3600));
        UUID key=UUID.randomUUID();
        assertNull(reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",UUID.randomUUID(),
            new AccessReviewRepository.OwnerGrantRequest("patient.read","expired",at.minusSeconds(1),at.plusSeconds(3600))));
        assertNull(reviews.submitVerifiedOwnerGrant(owner,"wrong.invalid",key,request));
        assertNull(reviews.submitVerifiedOwnerGrant(independent,"127.0.0.1",key,request));
        UUID proposal;
        try (var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",key,request));
            var second=pool.submit(()->reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",key,request));
            proposal=first.get(10,TimeUnit.SECONDS);
            assertNotNull(proposal);
            assertEquals(proposal,second.get(10,TimeUnit.SECONDS));
        }
        assertNull(reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",key,
            new AccessReviewRepository.OwnerGrantRequest("patient.read","other intent",request.reviewUntil(),request.grantUntil())));
        assertEquals(1,db.queryForObject("select count(*) from audit_events where correlation_id=?",Integer.class,key));
        assertNull(reviews.submitOwnerGrant(new AccessReviewRepository.Actor(org,membership,user,branch),proposal,key));
        UUID rehearsalProof=db.queryForObject("""
            insert into access_review_evidence(organization_id,change_id,reviewer_id,person,approved,
                evidence_ref,verified_at,mfa_until)
            select organization_id,?,id,person,true,gen_random_uuid(),now(),now()+interval '1 minute'
            from governance_reviewers where organization_id=? and person=? and code='patient.read' returning evidence_ref
            """,UUID.class,proposal,org,reviewerPerson);
        assertNull(reviews.review(org,proposal,rehearsalProof));
        assertNull(reviews.reviewVerifiedOwnerGrant(wrong,"127.0.0.1",proposal,true));
        assertNull(reviews.reviewVerifiedOwnerGrant(selfViaSecondAccount,"127.0.0.1",proposal,true));
        assertNull(reviews.reviewVerifiedOwnerGrant(new SessionAccess(independent.ticket(),reviewer,independent.membershipId(),
            branch,UUID.randomUUID(),false,0),"127.0.0.1",proposal,true));
        assertNull(reviews.reviewVerifiedOwnerGrant(new SessionAccess(independent.ticket(),reviewer,independent.membershipId(),
            UUID.randomUUID(),independent.revision(),false,independent.epoch()),"127.0.0.1",proposal,true));
        db.update("update auth_tickets set totp_verified_at=now()-interval '1 hour' where id=?",independent.ticket());
        assertNull(reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",proposal,true));
        db.update("update auth_tickets set totp_verified_at=null,totp_verified_revision=null where id=?",independent.ticket());
        assertNull(reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",proposal,true));
        assertEquals(0,db.queryForObject("""
            select count(*) from access_review_evidence where change_id=? and verified_enrollment_id is not null
            """,Integer.class,proposal));
        db.update("update auth_tickets set totp_verified_at=now(),totp_verified_revision=revision where id=?",independent.ticket());

        UUID rejected=reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",UUID.randomUUID(),request);
        assertNotNull(rejected);
        assertEquals(com.labbuddy.identity.domain.AccessReview.State.REJECTED,
            reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",rejected,false));
        assertEquals(0,db.queryForObject("select count(*) from employee_permission_rules where change_id=?",Integer.class,rejected));
        UUID stale=reviews.submitVerifiedOwnerGrant(owner,"127.0.0.1",UUID.randomUUID(),request);
        assertNotNull(stale);

        db.execute("alter table audit_events add constraint stage_audit_rollback check(action<>'ACCESS_APPLIED') not valid");
        try {
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",proposal,true));
            assertEquals(0,db.queryForObject("""
                select count(*) from access_review_evidence where change_id=? and verified_enrollment_id is not null
                """,Integer.class,proposal));
            assertEquals(0,db.queryForObject("select count(*) from employee_permission_rules where change_id=?",Integer.class,proposal));
        } finally {
            db.execute("alter table audit_events drop constraint stage_audit_rollback");
        }
        try (var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",proposal,true));
            var second=pool.submit(()->reviews.reviewVerifiedOwnerGrant(independent,"127.0.0.1",proposal,true));
            assertEquals(1,java.util.stream.Stream.of(first.get(10,TimeUnit.SECONDS),second.get(10,TimeUnit.SECONDS))
                .filter(com.labbuddy.identity.domain.AccessReview.State.APPLIED::equals).count());
        }
        assertEquals(1,db.queryForObject("""
            select count(*) from access_review_evidence e join audit_events a on a.correlation_id=e.evidence_ref
              where e.change_id=? and e.person=? and e.verified_enrollment_id is not null
                and a.action='ACCESS_REVIEW_DECIDED' and a.actor_id=?
            """,Integer.class,proposal,reviewerPerson,reviewer));
        assertEquals(1,db.queryForObject("select count(*) from employee_permission_rules where change_id=?",Integer.class,proposal));
        // An actor with a new eligible ticket cannot approve the stale proposal after authority changed.
        assertEquals(1,db.update("delete from auth_tickets where id=?",independent.ticket()));
        assertEquals(com.labbuddy.identity.domain.AccessReview.State.STALE,
            reviews.reviewVerifiedOwnerGrant(syntheticReviewerTicket(reviewer),"127.0.0.1",stale,true));
        assertEquals(0,db.queryForObject("select count(*) from access_review_evidence where change_id=?",Integer.class,stale));
        assertEquals(0,db.queryForObject("select count(*) from employee_permission_rules where change_id=?",Integer.class,stale));
        assertFalse(Boolean.TRUE.equals(db.queryForObject("""
            select 'patient.read'=any(grants) from available_scopes(?,?,?)
            """,Boolean.class,user,membership,branch)));
    }

    private byte[] governanceEnroll(UUID account, String login, UUID person) {
        byte[] seed=UUID.randomUUID().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        db.update("update users set mfa_secret=? where id=?",app().getBean(Factors.class).seal(account,seed),account);
        var store=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(db.getDataSource())));
        GovernancePersonEnrollment.record(store,new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.ENROLL,
            UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            db.queryForObject("select hostname from organizations where id=?",String.class,org),login,account,person));
        return seed;
    }

    private UUID governanceReviewer(UUID person, String code) {
        UUID account=UUID.randomUUID();
        String login="reviewer-"+account;
        db.update("insert into users(id,password_hash) values(?,'unused')",account);
        UUID member=db.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,'Synthetic reviewer') returning id
            """,UUID.class,org,account,login);
        db.update("""
            with a as (insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?) returning id)
            insert into role_grants select g.organization_id,g.branch_id,a.id,g.role_id from role_grants g
            join branch_memberships bm on bm.id=g.branch_membership_id cross join a where bm.membership_id=?
            """,org,branch,member,membership);
        governanceEnroll(account,login,person);
        db.update("""
            insert into governance_reviewers(organization_id,person,branch_id,code,capacity,verification_ref,valid_from,valid_until)
            values(?,?,?,?,'REVIEWER',gen_random_uuid(),now(),now()+interval '1 hour')
            """,org,person,branch,code);
        return account;
    }

    private SessionAccess syntheticReviewerTicket(UUID account) {
        db.update("""
            insert into auth_tickets(id,user_id,epoch,hostname,revision,organization_id,membership_id,branch_id,
                authorization_version,expires_at,totp_verified_at,totp_verified_revision)
            select gen_random_uuid(),m.user_id,u.security_epoch,o.hostname,v.revision,o.id,m.id,?,
                o.authorization_version,now()+interval '1 hour',now(),v.revision
            from organizations o join memberships m on m.organization_id=o.id join users u on u.id=m.user_id
            cross join (select gen_random_uuid() as revision) v where o.id=? and m.user_id=?
            """,branch,org,account);
        return governanceTicket(account);
    }

    private SessionAccess governanceTicket(UUID account) {
        return db.queryForObject("select * from auth_tickets where user_id=?",(rs,i)->
            new SessionAccess(rs.getObject("id",UUID.class),account,rs.getObject("membership_id",UUID.class),
                rs.getObject("branch_id",UUID.class),rs.getObject("revision",UUID.class),rs.getBoolean("locked"),
                rs.getLong("epoch")),account);
    }

    @Test
    void exactBranchMandateAllowsStagedAssignmentWithoutExerciseAuthority() throws Exception {
        var grants=new AccessReviewRepository(db.getDataSource(),app().getBean(AuthPolicy.class));
        db.update("""
            insert into governance_config values(?,'STANDARD',null,1,1,gen_random_uuid())
            on conflict (organization_id) do nothing
            """,org);
        UUID person=UUID.randomUUID();
        byte[] seed=governanceEnroll(user,alias,person);
        UUID beneficiaryUser=governanceReviewer(UUID.randomUUID(),"patient.read");
        UUID alternateAccount=governanceReviewer(person,"patient.read");
        coverageFixture();
        var beneficiary=db.queryForObject("select id from memberships where organization_id=? and user_id=?",
            UUID.class,org,beneficiaryUser);
        var alternate=db.queryForObject("select id from memberships where organization_id=? and user_id=?",
            UUID.class,org,alternateAccount);
        grantSyntheticManagementEntry();
        call("auth/login",Map.of("login",alias,"password",password,
            "otp",Factors.code(seed,System.currentTimeMillis()/30000)),200);
        SessionAccess withoutMandate=governanceTicket(user);
        var until=Instant.now().plusSeconds(600);
        var request=new AccessReviewRepository.MandatedGrantRequest(beneficiary,"patient.read","synthetic assignment",until);
        assertNull(grants.previewMandatedBranchGrant(withoutMandate,"127.0.0.1",request));

        UUID shortMandate=mandateFor(beneficiary,1);
        mandateFor(alternate,900);
        db.update("delete from auth_tickets where user_id=?",user);
        var insufficient=syntheticReviewerTicket(user);
        assertNull(grants.previewMandatedBranchGrant(insufficient,"127.0.0.1",request));
        assertNull(grants.previewMandatedBranchGrant(insufficient,"127.0.0.1",
            new AccessReviewRepository.MandatedGrantRequest(alternate,"patient.read","same person",until)));
        UUID mandate=mandateFor(beneficiary,900);
        UUID entryDenial=db.queryForObject("""
            insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,valid_from,change_id)
            values(?,?,?,'employee.manage','DENY',now(),gen_random_uuid()) returning id
            """,UUID.class,org,membership,branch);
        db.update("delete from auth_tickets where user_id=?",user);
        assertNull(grants.previewMandatedBranchGrant(syntheticReviewerTicket(user),"127.0.0.1",request));
        db.update("update employee_permission_rules set revoked_at=clock_timestamp(),version=version+1 where id=?",entryDenial);
        db.update("delete from auth_tickets where user_id=?",user);
        var authorized=syntheticReviewerTicket(user);
        assertFalse(Boolean.TRUE.equals(db.queryForObject(
            "select 'patient.read'=any(grants) from available_scopes(?,?,?)",Boolean.class,user,membership,branch)));
        var preview=grants.previewMandatedBranchGrant(authorized,"127.0.0.1",request);
        assertNotNull(preview);
        assertEquals(branch,preview.branch());
        assertEquals(request,preview.request());

        UUID key=UUID.randomUUID();
        db.execute("alter table audit_events add constraint staged_mandate_audit_failure check(action<>'MANDATED_GRANT_STAGED') not valid");
        try {
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->grants.applyMandatedBranchGrant(authorized,"127.0.0.1",key,preview));
            assertEquals(0,db.queryForObject("select count(*) from staged_mandated_grant_receipts where request_key=?",
                Integer.class,key));
            assertEquals(0,db.queryForObject("select count(*) from employee_permission_rules where membership_id=?",
                Integer.class,beneficiary));
        } finally {
            db.execute("alter table audit_events drop constraint staged_mandate_audit_failure");
        }

        UUID rule=grants.applyMandatedBranchGrant(authorized,"127.0.0.1",key,preview);
        assertNotNull(rule);
        assertEquals(mandate,db.queryForObject("select mandate_id from staged_mandated_grant_receipts where request_key=?",
            UUID.class,key));
        assertFalse(Boolean.TRUE.equals(db.queryForObject("select 'patient.read'=any(grants) from available_scopes(?,?,?)",
            Boolean.class,beneficiaryUser,beneficiary,branch)));
        db.update("delete from auth_tickets where user_id=?",user);
        var retry=syntheticReviewerTicket(user);
        assertEquals(rule,grants.applyMandatedBranchGrant(retry,"127.0.0.1",key,preview));
        assertNull(grants.applyMandatedBranchGrant(retry,"127.0.0.1",UUID.randomUUID(),preview));
        assertNull(grants.previewMandatedBranchGrant(retry,"127.0.0.1",request));

        db.update("update delegation_mandates set revoked_at=clock_timestamp(),version=version+1 where id=?",mandate);
        db.update("delete from auth_tickets where user_id=?",user);
        assertNull(grants.applyMandatedBranchGrant(syntheticReviewerTicket(user),"127.0.0.1",key,preview));
        assertEquals(1,db.queryForObject("select count(*) from employee_permission_rules where id=? and revoked_at is null",
            Integer.class,rule));
        assertNotEquals(shortMandate,mandate);
    }

    @Test
    void verifiedProtectedGrantRequiresTwoCustodians() throws Exception {
        var grants=new AccessReviewRepository(db.getDataSource(),app().getBean(AuthPolicy.class));
        db.update("insert into governance_config values(?,'STANDARD',null,1,1,gen_random_uuid()) on conflict do nothing",org);
        governanceEnroll(user,alias,UUID.randomUUID());
        UUID first=UUID.randomUUID(), second=UUID.randomUUID();
        UUID a=governanceReviewer(first,"patient.read"), b=governanceReviewer(second,"patient.read");
        UUID alternate=governanceReviewer(first,"patient.read");
        coverageFixture();
        UUID target=governanceReviewer(UUID.randomUUID(),"patient.read");
        UUID beneficiary=db.queryForObject("select id from memberships where organization_id=? and user_id=?",
            UUID.class,org,target);
        for (var person:java.util.List.of(first,second)) db.update("""
            insert into governance_reviewers(organization_id,person,branch_id,code,capacity,verification_ref,valid_from,valid_until)
            values(?,?,?,'patient.read','CUSTODIAN',gen_random_uuid(),now(),now()+interval '1 hour')
            """,org,person,branch);
        grantSyntheticManagementEntry();
        mandateFor(beneficiary,900);
        String host="127.0.0.1";
        // Synthetic classification only in this disposable database.
        db.update("update authority_registry set risk_tier='R3',owner_request=false where code='patient.read'");
        try {
            var issuer=syntheticReviewerTicket(user);
            var one=syntheticReviewerTicket(a);
            var two=syntheticReviewerTicket(b);
            var other=syntheticReviewerTicket(alternate);
            var request=new AccessReviewRepository.MandatedGrantRequest(beneficiary,"patient.read","synthetic",Instant.now().plusSeconds(600));
            assertNull(grants.previewMandatedBranchGrant(issuer,host,request));
            var preview=grants.previewProtectedGrant(issuer,host,request,Instant.now().plusSeconds(300));
            assertNotNull(preview);
            UUID key=UUID.randomUUID();
            UUID id=grants.submitProtectedGrant(issuer,host,key,preview);
            assertNotNull(id);
            assertEquals(id,grants.submitProtectedGrant(issuer,host,key,preview));
            assertNull(grants.review(org,id,UUID.randomUUID()));
            assertNull(grants.reviewProtectedGrant(one,"invalid",id,true));
            assertNull(grants.reviewProtectedGrant(syntheticReviewerTicket(target),host,id,true));
            assertEquals("PENDING",grants.reviewProtectedGrant(one,host,id,true).name());
            assertNull(grants.reviewProtectedGrant(one,host,id,true));
            assertNull(grants.reviewProtectedGrant(other,host,id,true));
            assertEquals("REJECTED",grants.reviewProtectedGrant(two,host,id,false).name());
            assertNull(grants.reviewProtectedGrant(two,host,id,true));
            assertNull(grants.submitProtectedGrant(issuer,host,UUID.randomUUID(),preview));
            UUID stale=grants.submitProtectedGrant(issuer,host,UUID.randomUUID(),
                grants.previewProtectedGrant(issuer,host,request,Instant.now().plusSeconds(300)));
            assertEquals("PENDING",grants.reviewProtectedGrant(other,host,stale,true).name());
            db.update("update users set security_epoch=security_epoch+1 where id=?",alternate);
            assertEquals("STALE",grants.reviewProtectedGrant(two,host,stale,true).name());
            UUID change=grants.submitProtectedGrant(issuer,host,UUID.randomUUID(),
                grants.previewProtectedGrant(issuer,host,request,Instant.now().plusSeconds(300)));
            assertEquals("PENDING",grants.reviewProtectedGrant(one,host,change,true).name());
            db.update("alter table audit_events add constraint synthetic_review_failure check(action<>'ACCESS_APPLIED') not valid");
            try {
                assertThrows(org.springframework.dao.DataAccessException.class,
                    ()->grants.reviewProtectedGrant(two,host,change,true));
            } finally {
                db.update("alter table audit_events drop constraint synthetic_review_failure");
            }
            String count="select count(*) from employee_permission_rules where organization_id=? and membership_id=?";
            assertEquals(0,db.queryForObject(count,Integer.class,org,beneficiary));
            try (var pool=Executors.newFixedThreadPool(2)) {
                var left=pool.submit(()->grants.reviewProtectedGrant(two,host,change,true));
                var right=pool.submit(()->grants.reviewProtectedGrant(two,host,change,true));
                assertEquals(1,java.util.stream.Stream.of(left.get(10,TimeUnit.SECONDS),right.get(10,TimeUnit.SECONDS))
                    .filter(com.labbuddy.identity.domain.AccessReview.State.APPLIED::equals).count());
            }
            assertEquals(1,db.queryForObject(count,Integer.class,org,beneficiary));
        } finally {
            db.update("update authority_registry set risk_tier='R2',owner_request=true where code='patient.read'");
        }
    }

    @Test
    void isolatedRoleRevisionsAndRecovery() throws Exception {
        var repo=new AccessReviewRepository(db.getDataSource(),app().getBean(AuthPolicy.class));
        org=other;
        String host=alias+".invalid";
        membership=member(org,user);
        branch=grant(org,membership,"workspace.read");
        db.update("insert into governance_config values(?,'STANDARD',null,1,1,gen_random_uuid())",org);
        governanceEnroll(user,alias,UUID.randomUUID());
        var appointment=coverageFixture();
        var codes=java.util.Set.of("catalog.read","catalog.manage");
        UUID key=UUID.randomUUID();
        assertNull(repo.saveDraftRole(refreshEditor(),host,key,null,0,"Synthetic",codes));
        db.update("""
            insert into role_permissions select g.organization_id,g.role_id,p.id from role_grants g
            join branch_memberships b on b.id=g.branch_membership_id cross join permissions p
            where b.membership_id=? and p.code='role.manage'
            """,membership);
        assertNull(repo.saveDraftRole(refreshEditor(),host,key,null,0,"Synthetic",codes));
        db.update("""
            insert into role_permissions select g.organization_id,g.role_id,p.id from role_grants g
            join branch_memberships b on b.id=g.branch_membership_id cross join permissions p
            where b.membership_id=? and p.code in ('branch.manage','employee.manage','organization.manage')
            """,membership);
        var editor=refreshEditor();
        for (String code:java.util.List.of("unknown.permission","refund.approve","audit.read"))
            assertNull(repo.saveDraftRole(editor,host,key,null,0,"Synthetic",java.util.Set.of(code)));
        assertNull(repo.saveDraftRole(editor,"127.0.0.1",key,null,0,"Synthetic",codes));
        long version=authorityVersion();
        var draft=repo.saveDraftRole(editor,host,key,null,0,"Synthetic",codes);
        assertNotNull(draft);
        assertEquals(draft,repo.saveDraftRole(editor,host,key,null,0,"Synthetic",codes));
        assertNull(repo.saveDraftRole(editor,host,key,null,0,"Changed",codes));
        try (var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->repo.saveDraftRole(editor,host,UUID.randomUUID(),draft.id(),1,"One",codes));
            var second=pool.submit(()->repo.saveDraftRole(editor,host,UUID.randomUUID(),draft.id(),1,"Two",codes));
            assertEquals(1,java.util.stream.Stream.of(first.get(10,TimeUnit.SECONDS),second.get(10,TimeUnit.SECONDS))
                .filter(java.util.Objects::nonNull).count());
        }
        assertEquals(2,db.queryForObject("""
            select count(*) from unbound_role_drafts d join audit_events a
            on (a.organization_id,a.correlation_id)=(d.organization_id,d.request_key)
            where d.draft_id=? and a.actor_id=? and a.action='ROLE_DRAFT_SAVED'
            """,Integer.class,draft.id(),user));
        assertEquals(0,db.update("update unbound_role_drafts set name='tamper' where draft_id=?",draft.id()));
        assertEquals(0,db.queryForObject("select count(*) from roles where id=?",Integer.class,draft.id()));
        assertEquals(0,db.queryForObject("select count(*) from delegation_mandates where organization_id=?",Integer.class,org));
        assertEquals(version,authorityVersion());
        db.update("update auth_tickets set totp_verified_at=now()-interval '1 day' where id=?",editor.ticket());
        assertNull(repo.saveDraftRole(editor,host,UUID.randomUUID(),draft.id(),2,"Stale",codes));
        db.update("""
            delete from role_permissions rp using role_grants g,branch_memberships b,permissions p
            where g.role_id=rp.role_id and b.id=g.branch_membership_id and b.membership_id=?
              and rp.permission_id=p.id and p.code='branch.manage'
            """,membership);
        new com.labbuddy.identity.repository.CoverageScenarios(db,org).verify(appointment);
        assertTrue(authorityVersion()>version);
        assertNull(repo.saveDraftRole(refreshEditor(),host,UUID.randomUUID(),draft.id(),2,"Recovery",codes));
    }

    private UUID coverageFixture() {
        UUID admin=UUID.randomUUID();
        String login="coverage-"+admin;
        db.update("insert into users(id,password_hash) values(?,'unused')",admin);
        UUID member=db.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,'Synthetic coverage') returning id
            """,UUID.class,org,admin,login);
        governanceEnroll(admin,login,UUID.randomUUID());
        UUID role=db.queryForObject("insert into roles(organization_id,name) values(?,?) returning id",UUID.class,org,login);
        db.update("""
            insert into role_permissions select ?,?,id from permissions where code in
              ('workspace.read','branch.manage','employee.manage','organization.manage','role.manage')
            """,org,role);
        db.update("""
            with sites as (insert into branch_memberships(organization_id,branch_id,membership_id)
                select organization_id,id,? from branches where organization_id=? and active returning *)
            insert into role_grants select organization_id,branch_id,id,? from sites
            """,member,org,role);
        return db.queryForObject("""
            insert into governance_custodians(organization_id,id,enrollment_id,verification_ref,valid_from)
            select organization_id,gen_random_uuid(),id,gen_random_uuid(),now() from governance_person_enrollments
            where organization_id=? and user_id=? returning id
            """,UUID.class,org,admin);
    }

    @Test
    void mvpAccessIsIndependentBoundedAndPrivate() {
        org=other;
        String host=alias+".invalid";
        membership=member(org,user);
        branch=grant(org,membership,"workspace.read");
        db.update("update users set mfa_secret=? where id=?",app().getBean(Factors.class).seal(user,
            UUID.randomUUID().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)),user);
        db.update("""
            insert into role_permissions select g.organization_id,g.role_id,p.id from role_grants g
            join branch_memberships b on b.id=g.branch_membership_id cross join permissions p
            where b.membership_id=? and p.code in ('organization.manage','employee.manage','branch.manage','role.manage')
            """,membership);
        UUID recipient=UUID.randomUUID();
        db.update("insert into users(id,password_hash) values(?,'unused')",recipient);
        UUID target=db.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,'synthetic','Synthetic') returning id
            """,UUID.class,org,recipient);
        db.update("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",org,branch,target);
        var pilot=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(db.getDataSource())));
        var service=new MvpAccess(pilot,
            app().getBean(AuthPolicy.class));
        UUID person=UUID.randomUUID();
        java.util.function.Supplier<MvpAccess.Evidence> proof=()->new MvpAccess.Evidence(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
        MvpAccess.configure(pilot,host,target,UUID.randomUUID(),proof.get(),UUID.randomUUID(),java.util.List.of());
        var scopes=new java.util.ArrayList<MvpAccess.Scope>();
        for (var action:MvpAccess.Action.values()) scopes.add(new MvpAccess.Scope(branch,"patient.read",action,true));
        scopes.add(new MvpAccess.Scope(null,"catalog.read",MvpAccess.Action.RESTRICT,true));
        scopes.add(new MvpAccess.Scope(branch,"catalog.read",MvpAccess.Action.GRANT,true));
        assertThrows(SecurityException.class,()->MvpAccess.configure(pilot,host,membership,person,
            new MvpAccess.Evidence(person,UUID.randomUUID(),UUID.randomUUID()),UUID.randomUUID(),scopes));
        MvpAccess.configure(pilot,host,membership,person,proof.get(),UUID.randomUUID(),scopes);
        var admin=refreshEditor();
        assertFalse(service.inspect(admin,host,membership,branch,"patient.read").allowed());
        assertFalse(service.inspect(admin,host,target,branch,"patient.read").allowed());
        var baseline=service.compare(admin,host,target,branch);
        assertEquals(4,baseline.size());
        assertTrue(baseline.stream().allMatch(row->row.difference()==MvpAccess.Difference.MATCH));
        assertEquals(List.of("catalog.read"),service.compare(admin,host,target,null).stream()
            .map(MvpAccess.Comparison::code).toList());
        assertThrows(SecurityException.class,()->service.compare(admin,host,target,UUID.randomUUID()));
        assertThrows(SecurityException.class,()->service.compare(admin,host,UUID.randomUUID(),branch));
        var read=java.util.Set.of("patient.read");
        var grant=MvpAccess.Action.GRANT;
        assertThrows(SecurityException.class,()->service.change(admin,host,UUID.randomUUID(),membership,branch,grant,null,read,"self"));
        assertThrows(SecurityException.class,()->service.change(admin,host,UUID.randomUUID(),target,branch,grant,null,
            java.util.Set.of("patient.read","patient.create"),"partial"));
        assertThrows(SecurityException.class,()->service.change(admin,host,UUID.randomUUID(),target,branch,grant,null,
            java.util.Set.of("patient.notes"),"protected"));
        assertThrows(SecurityException.class,()->service.inspect(admin,"wrong.invalid",target,branch,"patient.read"));
        assertThrows(SecurityException.class,()->service.inspect(admin,host,target,UUID.randomUUID(),"patient.read"));
        UUID request=UUID.randomUUID();
        var oldLogin=syntheticReviewerTicket(recipient);
        service.change(admin,host,request,target,branch,grant,null,read,"synthetic");
        assertEquals(0,db.queryForObject("select count(*) from auth_tickets where id=?",Integer.class,oldLogin.ticket()));
        assertThrows(SecurityException.class,()->service.inspect(admin,host,target,branch,"patient.read"));
        var retry=refreshEditor();
        long unchanged=authorityVersion();
        var afterLogin=syntheticReviewerTicket(recipient);
        assertEquals(MvpAccess.Difference.STAGED_GRANT,service.compare(retry,host,target,branch).stream()
            .filter(row->row.code().equals("patient.read")).findFirst().orElseThrow().difference());
        service.change(retry,host,request,target,branch,grant,null,read,"synthetic");
        assertEquals(1,db.queryForObject("select count(*) from auth_tickets where id=?",Integer.class,afterLogin.ticket()));
        assertEquals(unchanged,authorityVersion());
        assertThrows(SecurityException.class,()->service.change(retry,host,request,target,branch,grant,null,read,"changed"));
        assertTrue(service.inspect(refreshEditor(),host,target,branch,"patient.read").allowed());
        service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,MvpAccess.Action.RESTRICT,null,read,"deny");
        assertEquals(0,db.queryForObject("select count(*) from auth_tickets where id=?",Integer.class,afterLogin.ticket()));
        assertTrue(service.inspect(refreshEditor(),host,target,branch,"patient.read").restricted());
        service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,MvpAccess.Action.RELAX,null,read,"restore");
        assertTrue(service.inspect(refreshEditor(),host,target,branch,"patient.read").allowed());
        service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,MvpAccess.Action.REVOKE,null,read,"revoke");
        assertFalse(service.inspect(refreshEditor(),host,target,branch,"patient.read").allowed());
        var catalog=java.util.Set.of("catalog.read");
        UUID role=db.queryForObject("insert into roles(organization_id,name) values(?,'Synthetic MVP') returning id",UUID.class,org);
        db.update("insert into role_permissions select ?,?,id from permissions where code='catalog.read'",org,role);
        service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,grant,role,catalog,"role");
        assertTrue(service.inspect(refreshEditor(),host,target,branch,"catalog.read").allowed());
        service.change(refreshEditor(),host,UUID.randomUUID(),target,null,MvpAccess.Action.RESTRICT,null,catalog,"organization deny");
        assertFalse(service.inspect(refreshEditor(),host,target,branch,"catalog.read").allowed());
        assertEquals(6,db.queryForObject("select count(*) from audit_events where organization_id=? and action='MVP_ACCESS_CHANGED'",
            Integer.class,org));
        assertEquals(0,db.queryForObject("select count(*) from role_grants where role_id=?",Integer.class,role));
        db.update("insert into role_permissions select ?,?,id from permissions where code='patient.create'",org,role);
        assertFalse(service.inspect(refreshEditor(),host,target,branch,"patient.create").allowed());
        MvpAccess.configure(pilot,host,membership,person,proof.get(),UUID.randomUUID(),
            List.of(new MvpAccess.Scope(branch,"catalog.read",MvpAccess.Action.REVOKE,true)));
        service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,MvpAccess.Action.REVOKE,role,catalog,"unpin");
        assertTrue(service.inspect(refreshEditor(),host,target,branch,"catalog.read").sources().isEmpty());

        UUID original=branch;
        branch=grant(org,membership,"workspace.read");
        db.update("""
            insert into role_permissions select g.organization_id,g.role_id,p.id from role_grants g
            join branch_memberships b on b.id=g.branch_membership_id cross join permissions p
            where b.membership_id=? and b.branch_id=? and p.code in
                ('organization.manage','employee.manage','branch.manage','role.manage')
            """,membership,branch);
        db.update("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",org,branch,target);
        var second=refreshEditor();
        assertTrue(service.inspect(second,host,target,branch,"patient.read").assignable().isEmpty());
        assertThrows(SecurityException.class,()->service.change(second,host,UUID.randomUUID(),target,branch,grant,null,read,"new site"));
        assertThrows(SecurityException.class,()->service.change(second,host,UUID.randomUUID(),target,original,grant,null,read,"wrong site"));
        MvpAccess.configure(pilot,host,membership,person,proof.get(),UUID.randomUUID(),
            List.of(new MvpAccess.Scope(branch,"patient.read",grant,true)));
        var enabled=refreshEditor();
        assertEquals(java.util.Set.of(grant),service.inspect(enabled,host,target,branch,"patient.read").assignable());
        long before=authorityVersion();
        var preservedLogin=syntheticReviewerTicket(recipient);
        db.execute("alter table audit_events add constraint mvp_audit_failure check(action<>'MVP_ACCESS_CHANGED') not valid");
        try {
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->service.change(enabled,host,UUID.randomUUID(),target,branch,grant,null,read,"rollback"));
        } finally {
            db.execute("alter table audit_events drop constraint mvp_audit_failure");
        }
        assertEquals(1,db.queryForObject("select count(*) from auth_tickets where id=?",Integer.class,preservedLogin.ticket()));
        assertEquals(before,authorityVersion());
        assertFalse(service.inspect(enabled,host,target,branch,"patient.read").allowed());
        MvpAccess.configure(pilot,host,membership,person,proof.get(),UUID.randomUUID(),
            List.of(new MvpAccess.Scope(branch,"patient.read",grant,false)));
        assertEquals(0,db.queryForObject("select count(*) from auth_tickets where id=?",Integer.class,enabled.ticket()));
        assertThrows(SecurityException.class,()->service.change(refreshEditor(),host,UUID.randomUUID(),target,branch,grant,null,read,"disabled"));

        // Check private comparisons against the actual scoped runtime connection, not just staging SQL.
        UUID desk=db.queryForObject("insert into roles(organization_id,name) values(?,'Synthetic workspace') returning id",
            UUID.class,org);
        db.update("insert into role_permissions select ?,?,id from permissions where code='workspace.read'",org,desk);
        db.update("""
            insert into role_grants select organization_id,branch_id,id,? from branch_memberships
            where organization_id=? and membership_id=? and branch_id=?
            """,desk,org,target,branch);
        UUID reader=db.queryForObject("insert into roles(organization_id,name) values(?,'Synthetic catalog') returning id",
            UUID.class,org);
        db.update("insert into role_permissions select ?,?,id from permissions where code='catalog.read'",org,reader);
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",org,target,reader);
        var editor=refreshEditor();
        var directory=app().getBean(com.labbuddy.organization.service.EmployeeService.class);
        var view=directory.access(editor,editor.revision(),target);
        assertEquals(List.of("catalog.read"),view.organizationGrants());
        assertEquals(1,view.branchRoles().size());
        assertEquals(List.of("workspace.read"),view.branchRoles().getFirst().permissionCodes());
        var projected=service.compare(editor,host,target,branch);
        for (var row:projected) {
            boolean inDirectory=view.organizationGrants().contains(row.code()) ||
                view.branchRoles().stream().anyMatch(r->r.permissionCodes().contains(row.code()));
            assertEquals(inDirectory,row.current(),row.code());
            assertEquals(row.code().equals("catalog.read")?MvpAccess.Difference.STAGED_RESTRICTION:
                MvpAccess.Difference.MATCH,row.difference(),row.code());
        }
        // The organization-wide candidate restriction applies on this new branch too.
        // It is not live: verify V10 still checks the actual organization grant and stops on withdrawal.
        db.update("delete from auth_tickets where user_id=?",recipient);
        var viewer=syntheticReviewerTicket(recipient);
        var liveCatalog=app().getBean(com.labbuddy.catalog.service.CatalogService.class);
        assertNotNull(liveCatalog.listDepartments(viewer,viewer.revision(),null,null,0,10,"name"));
        db.update("delete from organization_role_grants where organization_id=? and membership_id=? and role_id=?",
            org,target,reader);
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
            ()->liveCatalog.listDepartments(viewer,viewer.revision(),null,null,0,10,"name"));
        db.update("delete from auth_tickets where user_id=?",recipient);
        var renewed=syntheticReviewerTicket(recipient);
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
            ()->liveCatalog.listDepartments(renewed,renewed.revision(),null,null,0,10,"name"));
    }

    private long authorityVersion() {
        return db.queryForObject("select authorization_version from organizations where id=?",Long.class,org);
    }

    private SessionAccess refreshEditor() {
        db.update("delete from auth_tickets where user_id=?",user);
        return syntheticReviewerTicket(user);
    }

    private void roleMandate(UUID target, UUID site, String action) {
        db.update("""
            insert into delegation_mandates(organization_id,administrator_id,target_id,branch_id,code,action,
                valid_from,change_id) values(?,?,?,?,'catalog.read',?,now(),gen_random_uuid())
            """,org,membership,target,site,action);
    }

    @Test
    void sharedRoleRequiresBothMandatesAcrossDormantAndActiveScopes() throws Exception {
        var repo=new AccessReviewRepository(db.getDataSource(),app().getBean(AuthPolicy.class));
        org=other;
        String host=alias+".invalid";
        membership=member(org,user);
        branch=grant(org,membership,"workspace.read");
        db.update("insert into governance_config values(?,'STANDARD',null,1,1,gen_random_uuid())",org);
        UUID person=UUID.randomUUID();
        governanceEnroll(user,alias,person);
        UUID account=governanceReviewer(UUID.randomUUID(),"catalog.read");
        UUID target=db.queryForObject("select id from memberships where user_id=?",UUID.class,account);
        UUID alt=governanceReviewer(person,"catalog.read");
        UUID activeAccount=governanceReviewer(UUID.randomUUID(),"catalog.read");
        UUID active=db.queryForObject("select id from memberships where user_id=?",UUID.class,activeAccount);
        UUID second=grant(org,membership,"workspace.read");
        coverageFixture();
        UUID self=db.queryForObject("select id from memberships where user_id=?",UUID.class,alt);
        UUID role=db.queryForObject("insert into roles(organization_id,name) values(?,'Synthetic shared') returning id",UUID.class,org);
        db.update("""
            insert into role_permissions select g.organization_id,g.role_id,p.id from role_grants g
            join branch_memberships b on b.id=g.branch_membership_id cross join permissions p
            where b.membership_id=? and p.code='role.manage'
            """,membership);
        var codes=java.util.Set.of("catalog.read");
        UUID key=UUID.randomUUID();
        assertNull(repo.stageRoleChange(refreshEditor(),host,key,role,authorityVersion(),codes,"unbound"));
        db.update("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",org,second,target);
        db.update("insert into role_grants select organization_id,branch_id,id,? from branch_memberships where membership_id=?",role,target);
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",org,target,role);
        db.update("update memberships set active=false where id=?",target);
        db.update("insert into role_grants select organization_id,branch_id,id,? from branch_memberships where membership_id=?",role,active);
        roleMandate(active,branch,"EDIT_ROLE");
        roleMandate(active,branch,"GRANT");
        for (UUID site:java.util.Arrays.asList(branch,second,null)) {
            if (site!=null) roleMandate(target,site,"EDIT_ROLE");
            if (!second.equals(site)) roleMandate(target,site,"GRANT");
        }
        assertNull(repo.stageRoleChange(refreshEditor(),host,key,role,authorityVersion(),codes,"incomplete coverage"));
        roleMandate(target,second,"GRANT");
        assertNull(repo.stageRoleChange(refreshEditor(),host,key,role,authorityVersion(),codes,"missing organization edit"));
        roleMandate(target,null,"EDIT_ROLE");
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",org,self,role);
        roleMandate(self,null,"EDIT_ROLE");
        roleMandate(self,null,"GRANT");
        assertNull(repo.stageRoleChange(refreshEditor(),host,key,role,authorityVersion(),codes,"same person"));
        db.update("delete from organization_role_grants where membership_id=? and role_id=?",self,role);
        var editor=refreshEditor();
        long version=authorityVersion();
        assertNull(repo.stageRoleChange(editor,"127.0.0.1",key,role,version,codes,"wrong tenant"));
        assertNull(repo.stageRoleChange(editor,host,key,role,version,java.util.Set.of("catalog.manage"),"protected"));
        db.execute("alter table audit_events add constraint staged_edit_failure check(action<>'ROLE_CHANGE_STAGED') not valid");
        try {
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                ()->repo.stageRoleChange(editor,host,key,role,version,codes,"rollback"));
        } finally {
            db.execute("alter table audit_events drop constraint staged_edit_failure");
        }
        assertEquals(version,authorityVersion());
        assertEquals(0,db.queryForObject("select count(*) from staged_role_effects where change_id=?",Integer.class,key));
        assertEquals(0,db.queryForObject("select count(*) from staged_role_changes where id=?",Integer.class,key));
        assertEquals(key,repo.stageRoleChange(editor,host,key,role,version,codes,"synthetic"));
        assertEquals(1,db.queryForObject("select count(*) from staged_role_effects where change_id=? and membership_id=?",
            Integer.class,key,active));
        assertTrue(authorityVersion()>version);
        assertNull(repo.stageRoleChange(editor,host,UUID.randomUUID(),role,version,codes,"stale"));
        assertEquals(3,db.queryForObject("""
            select count(*) from staged_role_effects e join audit_events a
            on a.organization_id=e.organization_id and a.correlation_id=e.change_id
            where e.change_id=? and a.actor_id=? and e.membership_id=? and e.edit_id<>e.direction_id
            """,Integer.class,key,user,target));
        assertEquals(0,db.queryForObject("select count(*) from role_permissions where role_id=?",Integer.class,role));

        var next=refreshEditor();
        long previous=authorityVersion();
        try (var pool=Executors.newSingleThreadExecutor(); var connection=db.getDataSource().getConnection()) {
            connection.setAutoCommit(false);
            try (var update=connection.prepareStatement("update memberships set active=true where id=?")) {
                update.setObject(1,target);
                assertEquals(1,update.executeUpdate());
            }
            var attempted=pool.submit(()->repo.stageRoleChange(next,host,UUID.randomUUID(),role,previous,codes,"race"));
            boolean waiting=false;
            long limit=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
            try (var check=connection.createStatement()) {
                while (!waiting && System.nanoTime()<limit && !attempted.isDone()) {
                    try (var rows=check.executeQuery("""
                        select exists(select from pg_locks where not granted and pid is not null
                            and pg_backend_pid()=any(pg_blocking_pids(pid)))
                        """)) {
                        rows.next();
                        waiting=rows.getBoolean(1);
                    }
                    if (!waiting) Thread.sleep(20);
                }
            }
            connection.commit();
            assertTrue(waiting,"The stale edit must overlap the membership change");
            assertNull(attempted.get(10,TimeUnit.SECONDS));
        }
        // Seed a distinct live source for removal. The prior candidate did not publish it.
        db.update("insert into role_permissions select ?,?,id from permissions where code='catalog.read'",org,role);
        var empty=java.util.Set.<String>of();
        UUID removal=UUID.randomUUID();
        assertNull(repo.stageRoleChange(refreshEditor(),host,removal,role,authorityVersion(),empty,"missing revoke"));
        for (UUID site:java.util.Arrays.asList(branch,second,null)) roleMandate(target,site,"REVOKE");
        roleMandate(active,branch,"REVOKE");
        UUID deny=db.queryForObject("""
            insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,valid_from,change_id)
            values(?,?,?,'role.manage','DENY',now(),gen_random_uuid()) returning id
            """,UUID.class,org,membership,second);
        assertNull(repo.stageRoleChange(refreshEditor(),host,removal,role,authorityVersion(),empty,"restricted editor"));
        db.update("update employee_permission_rules set revoked_at=clock_timestamp(),version=version+1 where id=?",deny);
        assertEquals(removal,repo.stageRoleChange(refreshEditor(),host,removal,role,authorityVersion(),empty,"synthetic removal"));
        assertEquals(4,db.queryForObject("select count(*) from staged_role_effects where change_id=? and direction='REVOKE'",
            Integer.class,removal));
        assertEquals(1,db.queryForObject("select count(*) from role_permissions where role_id=?",Integer.class,role));
    }

    private void grantSyntheticManagementEntry() {
        db.update("""
            with role as (insert into roles(organization_id,name) values(?,?) returning id),
            assigned as (
                insert into role_grants select bm.organization_id,bm.branch_id,bm.id,role.id
                from branch_memberships bm cross join role where bm.organization_id=? and bm.membership_id=?
            )
            insert into role_permissions select ?,role.id,p.id from role cross join permissions p
                where p.code='employee.manage'
            """,org,"Synthetic staged assignment "+membership,org,membership,org);
    }

    private UUID mandateFor(UUID target, long seconds) {
        return db.queryForObject("""
            insert into delegation_mandates(organization_id,administrator_id,target_id,branch_id,code,action,
                max_seconds,valid_from,valid_until,change_id)
            values(?,?,?,?,'patient.read','GRANT',?,now(),now()+interval '1 hour',gen_random_uuid()) returning id
            """,UUID.class,org,membership,target,branch,seconds);
    }

    @Test
    void offlineGovernanceEnrollmentIsBoundAuditedAndRevocable() {
        var operatorStore=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(db.getDataSource())));
        db.update("""
            insert into governance_config(organization_id,mode,version,policy_version,verification_ref)
            values(?,'STANDARD',1,0,gen_random_uuid()) on conflict do nothing
            """,org);
        db.update("""
            insert into governance_config(organization_id,mode,version,policy_version,verification_ref)
            values(?,'STANDARD',1,0,gen_random_uuid())
            """,other);
        UUID enrollment=UUID.randomUUID(), operator=UUID.randomUUID(), person=UUID.randomUUID();
        UUID evidence=UUID.randomUUID(), approval=UUID.randomUUID();
        var bind=new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.ENROLL,enrollment,
            operator,evidence,approval,"127.0.0.1",alias,user,person);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,
            ()->GovernancePersonEnrollment.record(operatorStore,bind));
        assertEquals(0,db.queryForObject("select count(*) from operator_journal where request_key=?",Integer.class,enrollment));

        byte[] seed=UUID.randomUUID().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        db.update("update users set mfa_secret=? where id=?",app().getBean(Factors.class).seal(user,seed),user);
        var wrongLab=new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.ENROLL,UUID.randomUUID(),
            operator,UUID.randomUUID(),approval,alias+".invalid",alias,user,person);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,
            ()->GovernancePersonEnrollment.record(operatorStore,wrongLab));
        assertEquals(0,db.queryForObject("select count(*) from operator_journal where request_key=?",Integer.class,wrongLab.key()));

        var baseline=db.queryForObject("select authorization_version from organizations where id=?",Long.class,org);
        GovernancePersonEnrollment.record(operatorStore,bind);
        GovernancePersonEnrollment.record(operatorStore,bind);
        assertEquals(person,db.queryForObject("""
            select person_id from governance_person_enrollments where organization_id=? and id=? and revoked_at is null
            """,UUID.class,org,enrollment));
        var enrolledVersion=db.queryForObject("select authorization_version from organizations where id=?",Long.class,org);
        assertTrue(enrolledVersion>baseline);
        assertEquals(1,db.queryForObject("""
            select count(*) from audit_events where correlation_id=? and actor_kind='OPERATOR'
              and actor_id is null and subject_user_id=? and target_scope='ORGANIZATION' and branch_id is null
              and operator_ref=? and evidence_ref=?
            """,Integer.class,enrollment,user,operator,evidence));
        assertEquals(0,db.queryForObject("select count(*) from governance_reviewers where organization_id=? and person=?",
            Integer.class,org,person));

        var duplicate=new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.ENROLL,UUID.randomUUID(),
            operator,UUID.randomUUID(),approval,"127.0.0.1",alias,user,UUID.randomUUID());
        assertThrows(org.springframework.dao.DuplicateKeyException.class,
            ()->GovernancePersonEnrollment.record(operatorStore,duplicate));
        assertEquals(0,db.queryForObject("select count(*) from operator_journal where request_key=?",Integer.class,duplicate.key()));
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,()->db.update("""
            update governance_person_enrollments set revoked_at=clock_timestamp(),person_id=?
            where organization_id=? and id=?
            """,UUID.randomUUID(),org,enrollment));

        var stale=new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.REVOKE,UUID.randomUUID(),
            operator,UUID.randomUUID(),approval,"127.0.0.1",alias,user,UUID.randomUUID());
        assertThrows(IllegalArgumentException.class,()->GovernancePersonEnrollment.record(operatorStore,stale));
        assertEquals(0,db.queryForObject("select count(*) from operator_journal where request_key=?",Integer.class,stale.key()));
        db.update("update users set active=false where id=?",user);
        var revoke=new GovernancePersonEnrollment.Request(GovernancePersonEnrollment.Action.REVOKE,UUID.randomUUID(),
            operator,UUID.randomUUID(),approval,"127.0.0.1",alias,user,enrollment);
        GovernancePersonEnrollment.record(operatorStore,revoke);
        GovernancePersonEnrollment.record(operatorStore,revoke);
        assertTrue(db.queryForObject("select authorization_version from organizations where id=?",Long.class,org)>enrolledVersion);
        assertEquals(revoke.key(),db.queryForObject("""
            select revocation_key from governance_person_enrollments
            where organization_id=? and id=? and person_id=? and revoked_at is not null
            """,UUID.class,org,enrollment,person));
        assertEquals(0,db.update("delete from governance_person_enrollments where id=?",enrollment));
    }

    @Test
    void upgradesOlderHashOnlyAfterAuthentication() throws Exception {
        var older = new org.springframework.security.crypto.argon2.Argon2PasswordEncoder(16,32,1,16384,2);
        var original = older.encode(password);
        db.update("update users set password_hash=? where id=?",original,user);
        call("auth/login",Map.of("login",alias,"password","incorrect"),401);
        assertEquals(original,db.queryForObject("select password_hash from users where id=?",String.class,user));
        login();
        var current = db.queryForObject("select password_hash from users where id=?",String.class,user);
        var encoder = app().getBean(org.springframework.security.crypto.argon2.Argon2PasswordEncoder.class);
        assertNotEquals(original,current);
        assertFalse(encoder.upgradeEncoding(current));
        assertTrue(encoder.matches(password,current));
    }

    @Test
    void throttle() throws Exception {
        var wrong = Map.of("login",alias,"password","wrong");
        for (int i=0;i<5;i++) call("auth/login",wrong,401);
        var blocked=call("auth/login",wrong,429);
        assertTrue(blocked.headers().firstValueAsLong("Retry-After").orElseThrow() >= 1);
    }

    @Test
    void sameAliasResolvesByHostAndPermissionsDoNotCrossBranches() throws Exception {
        UUID different = db.queryForObject("insert into users(password_hash) values('disabled') returning id",UUID.class);
        UUID alternate = member(other,different);
        grant(other,alternate,"workspace.read");
        var identity = new JdbcTemplate(app().getBean("identityPool",javax.sql.DataSource.class));
        assertEquals(different,identity.queryForObject("select resolve_login(?,?)",UUID.class,alias+".invalid",alias));
        assertNull(identity.queryForObject("select resolve_login(?,?)",UUID.class,"unmapped.invalid",alias));
        assertThrows(org.springframework.dao.DataAccessException.class,
            () -> identity.queryForList("select id from organizations"));
        login();
        var response = call("me",null,200);
        assertFalse(response.body().contains(different.toString()));
        db.update("delete from role_grants where branch_id=?",branch);
        call("workspace",null,401);
    }

    @Test
    void accountLockAndOneTimeCodeVector() throws Exception {
        assertEquals("287082",Factors.code("12345678901234567890".getBytes(),1));
        login();
        call("auth/reauth",Map.of("password",password),200);
        db.update("update users set active=false where id=?",user);
        call("me",null,401);
        call("auth/login",Map.of("login",alias,"password",password),401);
    }

    @Test
    void rejectsUnknownInputAndUntrustedOrigins() throws Exception {
        var token = call("auth/csrf",null,200);
        var request = HttpRequest.newBuilder(URI.create(base()+"/api/v1/auth/logout"))
            .header("Cookie",cookie)
            .header("Origin","https://untrusted.invalid")
            .header("X-CSRF-TOKEN",json.readTree(token.body()).get("token").asString())
            .POST(HttpRequest.BodyPublishers.noBody()).build();
        assertEquals(403,http.send(request,HttpResponse.BodyHandlers.ofString()).statusCode());
        call("auth/login",Map.of("login",alias,"password",password,"organizationId",other),400);
    }

    @Test
    void forcedScopeRollbackReplayAndCrossTenantConstraints() throws Exception {
        UUID sibling=grant(org,membership,"workspace.read");
        UUID outsider=member(other,user);
        UUID foreign=grant(other,outsider,"workspace.read");
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> db.update(
            "insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?)",org,foreign,membership));
        login();
        call("context",Map.of("membershipId",membership,"branchId",branch),200);
        UUID ticket=db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var actor=new SessionAccess(ticket,user,membership,branch,UUID.fromString(revision),false,0);
        var tx=app().getBean(TenantTransactions.class);
        var replay=app().getBean(IdempotencyService.class);
        var audit=app().getBean(AuditService.class);
        var runtime=app().getBean(JdbcTemplate.class);
        tx.execute(actor,actor.revision(),"workspace.read",false,scope -> {
            runtime.queryForMap("select set_config('lab.org',?,true) as org, set_config('lab.branch',?,true) as branch",
                other.toString(), foreign.toString());
            for (String table : List.of("organizations","branches","memberships","roles","role_permissions",
                    "branch_memberships","role_grants","idempotency_records"))
                assertTrue(runtime.queryForList("select * from " + table).isEmpty(), table);
            return null;
        });
        var key=UUID.randomUUID();
        var result=UUID.randomUUID();
        var calls=new AtomicInteger();
        var ready=new java.util.concurrent.CountDownLatch(2);
        Callable<UUID> run=() -> tx.execute(actor,actor.revision(),"workspace.read",false,scope -> {
            ready.countDown();
            try {
                assertTrue(ready.await(15,java.util.concurrent.TimeUnit.SECONDS));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(e);
            }
            assertEquals(List.of(branch),runtime.queryForList("select id from branches",UUID.class));
            assertEquals(List.of(org),runtime.queryForList("select id from organizations",UUID.class));
            return replay.once(scope,"fixture",key,new byte[]{1},() -> {
                calls.incrementAndGet();
                audit.append(scope,"PROBE","branch",branch);
                return result;
            });
        });
        var config=runtime.getDataSource().unwrap(com.zaxxer.hikari.HikariDataSource.class).getHikariConfigMXBean();
        int original=config.getMaximumPoolSize();
        config.setMaximumPoolSize(2);
        try (var pool=Executors.newFixedThreadPool(2)) {
            for (var response:pool.invokeAll(List.of(run,run))) assertEquals(result,response.get());
        } finally {
            config.setMaximumPoolSize(original);
        }
        assertEquals(1,calls.get());
        assertThrows(ResponseStatusException.class,() -> tx.execute(actor,actor.revision(),"workspace.read",false,
            scope -> replay.once(scope,"fixture",key,new byte[]{2},UUID::randomUUID)));
        db.update("update idempotency_records set created_at=now()-interval '25 hours' where request_key=?",key);
        assertEquals(409,assertThrows(ResponseStatusException.class,run::call).getStatusCode().value());
        assertEquals(1,calls.get());
        db.update("update auth_tickets set authenticated_at=now()-interval '6 minutes' where id=?",ticket);
        assertEquals(403,assertThrows(ResponseStatusException.class,() -> tx.execute(
            actor,actor.revision(),"workspace.read",true,scope -> scope)).getStatusCode().value());
        assertThrows(IllegalStateException.class,() -> tx.execute(actor,actor.revision(),"workspace.read",false,scope -> {
            audit.append(scope,"ROLLED_BACK","branch",branch);
            throw new IllegalStateException();
        }));
        assertEquals(1,db.queryForObject("select count(*) from audit_events where actor_id=?",Integer.class,user));
        assertTrue(runtime.queryForList("select id from branches").isEmpty());
        assertThrows(org.springframework.dao.DataAccessException.class,() -> tx.execute(
            actor,actor.revision(),"workspace.read",false,scope -> {
                audit.append(new TenantTransactions.Scope(user,org,sibling,""),"DENIED","branch",sibling);
                return null;
            }));
        assertTrue(runtime.queryForList("select id from branches").isEmpty());
        call("context",Map.of("membershipId",outsider,"branchId",foreign),200);
        call("workspace",null,200);
        assertThrows(ResponseStatusException.class,() -> run.call());
        assertTrue(runtime.queryForList("select id from organizations").isEmpty());
    }
    private boolean operatorLab;
    private String base() { return operatorLab ? endpoint().replace("127.0.0.1","localhost") : endpoint(); }

    private tools.jackson.databind.JsonNode change(String method,String path,Object body,UUID key,int expected) throws Exception {
        var token=call("auth/csrf",null,200);
        var request=HttpRequest.newBuilder(URI.create(base()+"/api/v1/"+path))
            .header("Cookie",cookie).header("X-Context-Revision",revision)
            .header("X-CSRF-TOKEN",json.readTree(token.body()).get("token").asString())
            .header("Idempotency-Key",key.toString()).header("Content-Type","application/json")
            .method(method,HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
        var result=http.send(request,HttpResponse.BodyHandlers.ofString());
        assertEquals(expected,result.statusCode(),method+" "+path+" "+result.body());
        return json.readTree(result.body());
    }

    @Test void forbidsStaffAdministration() throws Exception {
        login();
        call("patients/search",Map.of("name","Synthetic"),403);
        for (String path:List.of("employees","roles","permissions","branches","organization"))
            call(path,null,403);
        change("POST","roles",Map.of("name","Escalate","permissionCodes",List.of("role.manage")),UUID.randomUUID(),403);
    }

    private UUID upload(String scope,UUID key,int status) throws Exception {
        var token=call("auth/csrf",null,200);
        var bytes=new java.io.ByteArrayOutputStream();
        String boundary="Lab"+UUID.randomUUID();
        bytes.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"../a.png\"\r\n"
            +"Content-Type: image/png\r\n\r\n").getBytes());
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(3,3,1),"png",bytes);
        bytes.write(("\r\n--"+boundary+"--\r\n").getBytes());
        var req=HttpRequest.newBuilder(URI.create(base()+"/api/v1/files?purpose=LOGO&scope="+scope))
            .header("Content-Type","multipart/form-data; boundary="+boundary)
            .header("Cookie",cookie).header("X-Context-Revision",revision)
            .header("X-CSRF-TOKEN",json.readTree(token.body()).get("token").asString())
            .header("Idempotency-Key",key.toString()).POST(HttpRequest.BodyPublishers.ofByteArray(bytes.toByteArray())).build();
        var response=http.send(req,HttpResponse.BodyHandlers.ofString());
        assertEquals(status,response.statusCode(),response.body());
        return status==201?UUID.fromString(json.readTree(response.body()).get("id").asString()):null;
    }

    @Test void operatorAndManagementLifecycle() throws Exception {
        operatorLab=true;
        var source=db.getDataSource();
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(source)));
        var factors=app().getBean(Factors.class);
        var input=new Provisioning.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            "localhost",alias,null,"Laboratory","Main","MAIN","Test owner");
        var owner=Provisioning.issue(operator,factors,input,password.toCharArray());
        UUID tenant=owner.organization();
        try {
            assertNull(Provisioning.issue(operator,factors,input,password.toCharArray()).secret());
            byte[] seed=Base32.decode(owner.secret());
            var auth=call("auth/login",Map.of("login",alias,"password",password,"otp",
                Factors.code(seed,System.currentTimeMillis()/30000)),200);
            var view=json.readTree(auth.body());
            assertFalse(auth.body().contains("patient.read"));
            String self=view.get("membershipId").asString();
            String site=view.get("branchId").asString();
            call("organization",null,200);
            call("employees?size=0",null,400);
            call("employees?sort=injected",null,400);
            call("permissions",null,200);
            call("roles",null,200);
            var uploadKey=UUID.randomUUID();
            var logo=upload("ORGANIZATION",uploadKey,201);
            assertEquals(logo,upload("ORGANIZATION",uploadKey,201));
            var local=upload("BRANCH",UUID.randomUUID(),201);
            call("files/"+logo,null,200);
            change("PATCH","organization",Map.of("expectedVersion",0,"logoId",local),UUID.randomUUID(),404);
            var profile=Map.of("name","New name","expectedVersion",0,"currency","INR","timezone","Asia/Kolkata","logoId",logo);
            UUID key=UUID.randomUUID();
            var saved=change("PATCH","organization",profile,key,200);
            assertEquals(saved,change("PATCH","organization",profile,key,200));
            change("PATCH","organization",profile,UUID.randomUUID(),409);
            change("PATCH","organization",Map.of("expectedVersion",1,"name","Other"),key,409);
            change("PATCH","organization",Map.of("expectedVersion",1,"timezone","invalid"),UUID.randomUUID(),422);
            var staff=new Provisioning.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),"localhost",
                "reception",null,null,null,null,null);
            var proof=Provisioning.issue(operator,factors,staff,password.toCharArray());
            var wrong=Map.of("login","other","displayName","Test receptionist","identityProofRef",proof.proof());
            change("POST","employees",wrong,UUID.randomUUID(),403);
            var foreign=Provisioning.issue(operator,factors,new Provisioning.Request(UUID.randomUUID(),UUID.randomUUID(),
                UUID.randomUUID(),alias+".invalid","reception",proof.user(),null,null,null,null),password.toCharArray());
            change("POST","employees",Map.of("login","reception","displayName","Elsewhere",
                "identityProofRef",foreign.proof()),UUID.randomUUID(),403);
            var enrollment=Map.of("login","reception","displayName","Test receptionist","identityProofRef",proof.proof());
            var employee=change("POST","employees",enrollment,UUID.randomUUID(),201);
            String path="employees/"+employee.get("id").asString();
            change("POST","employees",enrollment,UUID.randomUUID(),403);
            change("PATCH","employees/"+self,Map.of("active",false,"expectedVersion",0),UUID.randomUUID(),403);
            change("PATCH","employees/"+membership,Map.of("active",false,"expectedVersion",0),UUID.randomUUID(),404);
            change("POST","roles",Map.of("name","Excess","permissionCodes",List.of("patient.read")),UUID.randomUUID(),403);
            var role=change("POST","roles",Map.of("name","Front desk","permissionCodes",List.of("workspace.read")),UUID.randomUUID(),201);
            String rid=role.get("id").asString();
            change("PUT","roles/"+rid,Map.of("expectedVersion",0,"name","Desk","permissionCodes",List.of("workspace.read","branch.read")),UUID.randomUUID(),200);
            change("PUT","employees/"+self+"/roles",Map.of("expectedVersion",0,"roleIds",List.of(rid)),UUID.randomUUID(),403);
            change("PUT",path+"/roles",Map.of("expectedVersion",0,"roleIds",List.of(rid)),UUID.randomUUID(),200);
            var accessView=json.readTree(call(path+"/access",null,200).body());
            assertEquals(rid,accessView.get("branchRoles").get(0).get("id").asString());
            assertEquals(2,accessView.get("branchRoles").get(0).get("permissionCodes").size());
            assertTrue(accessView.get("organizationGrants").isEmpty());
            call("employees/"+membership+"/access",null,404);
            change("PUT",path+"/roles",Map.of("expectedVersion",1,"roleIds",List.of(UUID.randomUUID())),UUID.randomUUID(),403);
            change("PATCH",path,Map.of("expectedVersion",1,"active",false),UUID.randomUUID(),200);
            assertFalse(json.readTree(call(path+"/access",null,200).body()).get("membershipActive").asBoolean());
            change("PATCH",path,Map.of("expectedVersion",2,"active",true),UUID.randomUUID(),200);
            var contact=Map.of("address","Synthetic address","phone","5550100");
            change("PATCH","branches/"+site,Map.of("expectedVersion",0,"contact",contact),UUID.randomUUID(),200);
            change("PATCH","branches/"+site,Map.of("expectedVersion",1,"active",false),UUID.randomUUID(),409);
            var second=change("POST","branches",Map.of("code","EAST","name","East","contact",contact,
                "timezone","Asia/Kolkata","active",true,"managerId",self),UUID.randomUUID(),201);
            change("PATCH","branches/"+second.get("id").asString(),Map.of("expectedVersion",0,"name","Wrong"),UUID.randomUUID(),404);
            var sites=json.readTree(call("branches?size=1",null,200).body());
            assertEquals(2,sites.get("total").asInt());
            assertEquals(1,sites.get("items").size());
            call("context",Map.of("membershipId",self,"branchId",second.get("id").asString()),200);
            assertTrue(json.readTree(call(path+"/access",null,200).body()).get("branchRoles").isEmpty());
            call("files/"+local,null,404);
            call("files/"+logo,null,200);
            assertEquals(1,db.queryForObject("select count(*) from audit_events where organization_id=? and action='PROFILE'",Integer.class,tenant));
            call("auth/logout",Map.of(),204);
            call("auth/login",Map.of("login","reception","password",password),200);
            assertEquals(1,json.readTree(call("branches",null,200).body()).get("total").asInt());
            call("employees",null,403);
            call(path+"/access",null,403);
            upload("BRANCH",UUID.randomUUID(),403);
            db.update("update memberships set active=false where organization_id=? and user_id=?",tenant,proof.user());
            call("me",null,401);
            call("auth/login",Map.of("login","reception","password",password),401);
        } finally {
            db.update("update organizations set hostname=? where id=?",alias+".test",tenant);
        }
    }


    @Test
    void hibernateAndJdbcShareOneScopedTransactionAndRollback() throws Exception {
        db.update("""
            insert into role_permissions(organization_id,role_id,permission_id)
            select g.organization_id,g.role_id,p.id from role_grants g cross join permissions p
            where g.branch_id=? and p.code='template.manage'
            """,branch);
        login();
        UUID ticket = db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var actor = new SessionAccess(ticket,user,membership,branch,UUID.fromString(revision),false,0);
        var tx = app().getBean(TenantTransactions.class);
        var jdbc = app().getBean(JdbcTemplate.class);
        var emf = app().getBean(jakarta.persistence.EntityManagerFactory.class);
        var logos = app().getBean(com.labbuddy.organization.repository.LogoRepository.class);
        var writer = app().getBean(com.labbuddy.organization.repository.LogoWriter.class);
        UUID id = UUID.randomUUID();
        var rollback = new IllegalStateException("Rollback probe");
        assertSame(rollback,assertThrows(IllegalStateException.class,()->tx.execute(
            actor,actor.revision(),"template.manage",false,scope->{
                var em = EntityManagerFactoryUtils.getTransactionalEntityManager(emf);
                assertNotNull(em);
                assertEquals(jdbc.queryForObject("select pg_backend_pid()",Integer.class),
                    em.createNativeQuery("select pg_backend_pid()").getSingleResult());
                writer.insert(new com.labbuddy.organization.entity.LogoFile(id,org,branch,user,10,"a".repeat(64)));
                assertEquals(1,jdbc.queryForObject("select count(*) from files where id=?",Integer.class,id));
                em.clear();
                assertTrue(logos.findByIdAndOrganizationIdAndPurpose(id,org,"LOGO").isPresent());
                assertTrue(logos.findByIdAndOrganizationIdAndPurpose(id,other,"LOGO").isEmpty());
                throw rollback;
            })));
        assertEquals(0,db.queryForObject("select count(*) from files where id=?",Integer.class,id));
        assertTrue(jdbc.queryForList("select id from organizations").isEmpty());
    }

    @Test void syntheticPatientToPrint() throws Exception {
        db.update("""
            insert into role_permissions(organization_id,role_id,permission_id)
            select g.organization_id,g.role_id,p.id from role_grants g cross join permissions p
            where g.branch_id=? and p.code in ('patient.read','patient.create')
            """,branch);
        login();
        var fixture=Map.of("fullName","Synthetic Print Fixture","birthDate","2000-03-02",
            "contacts",List.of(Map.of("kind","MOBILE","value","555 010 9824")));
        UUID key=UUID.randomUUID();
        var patient=change("POST","patients",fixture,key,201);
        assertEquals(patient,change("POST","patients",fixture,key,201));
        UUID patientId=UUID.fromString(patient.get("id").asString());
        call("patients/"+patientId,null,200);
        com.labbuddy.workflow.domain.SyntheticJourney.run(org,branch,patientId,patient.get("patientNo").asString());
    }

    @Test void patientLifecycle() throws Exception {
        db.update("""
            insert into role_permissions(organization_id,role_id,permission_id)
            select g.organization_id,g.role_id,p.id from role_grants g cross join permissions p
            where g.branch_id=? and p.code in ('patient.read','patient.create','patient.update','doctor.manage')
            """,branch);
        login();
        var doctor=change("POST","doctors",Map.of("name","Synthetic Referral"),UUID.randomUUID(),201);
        var body=new java.util.HashMap<String,Object>();
        body.put("fullName","Synthetic Person");
        body.put("age",Map.of("value",3,"unit","MONTHS","observedOn","2025-01-01"));
        body.put("doctorId",doctor.get("id").asString());
        body.put("contacts",List.of(Map.of("kind","MOBILE","value","555 010 1234")));
        body.put("restrictedNotes","private");
        change("POST","patients",body,UUID.randomUUID(),403);
        body.remove("restrictedNotes");
        body.put("birthDate","2024-10-01");
        change("POST","patients",body,UUID.randomUUID(),422);
        body.remove("birthDate");
        UUID key=UUID.randomUUID();
        var created=change("POST","patients",body,key,201);
        assertEquals(created,change("POST","patients",body,key,201));
        String id=created.get("id").asString();
        call("patients/"+id,null,200);
        var result=call("patients/search",Map.of("mobile","5550101234"),200).body();
        assertTrue(result.contains(id));
        assertFalse(result.contains("5550101234"));
        call("patients/search",Map.of(),422);
        body.put("fullName","Synthetic Sibling");
        var warning=change("POST","patients",body,UUID.randomUUID(),409);
        body.put("review",warning.get("review").asString());
        body.put("duplicateReason","Shared family phone");
        var sibling=change("POST","patients",body,UUID.randomUUID(),201);
        assertNotEquals(created.get("patientNo"),sibling.get("patientNo"));
        body.remove("review");
        body.remove("duplicateReason");
        body.put("contacts",List.of());
        body.put("expectedVersion",0);
        assertEquals("POSSIBLE_DUPLICATE",change("PATCH","patients/"+id,body,UUID.randomUUID(),409).get("code").asString());
        body.put("fullName","Corrected Person");
        change("PATCH","patients/"+id,body,UUID.randomUUID(),200);
        change("PATCH","patients/"+id,body,UUID.randomUUID(),409);
        assertEquals(2,db.queryForObject("select count(*) from patient_revisions where patient_id=?::uuid",Integer.class,id));
        UUID foreign=UUID.randomUUID();
        db.update("insert into patients(id,organization_id,patient_no,full_name,birth_date,created_by) values(?,?,'X','Invisible','2001-01-01',?)",foreign,other,user);
        call("patients/"+foreign,null,404);
        change("PATCH","patients/"+foreign,body,UUID.randomUUID(),404);
        assertFalse(call("patients/search",Map.of("name","Invisible"),200).body().contains(foreign.toString()));
    }

    @Test void simultaneousRegistrationsAndNotes() throws Exception {
        db.update("""
            insert into role_permissions(organization_id,role_id,permission_id)
            select g.organization_id,g.role_id,p.id from role_grants g cross join permissions p
            where g.branch_id=? and p.code in ('patient.read','patient.create','patient.notes','patient.update')
            """,branch);
        login();
        UUID ticket=db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var actor=new SessionAccess(ticket,user,membership,branch,UUID.fromString(revision),false,0);
        var service=app().getBean(com.labbuddy.patient.service.PatientService.class);
        var start=new java.util.concurrent.CountDownLatch(1);
        var numbers=new java.util.HashSet<String>();
        try (var pool=java.util.concurrent.Executors.newFixedThreadPool(3)) {
            var tasks=java.util.stream.IntStream.range(0,3).mapToObj(i->pool.submit(()->{
                start.await();
                var request=new com.labbuddy.patient.dto.request.PatientRequest("Synthetic "+ticket+i,
                    java.time.LocalDate.of(2000,1,1),null,null,List.of(),null,"Confidential",null,null,null);
                return service.save(actor,actor.revision(),UUID.randomUUID(),null,request);
            })).toList();
            start.countDown();
            for (var future:tasks) {
                var row=future.get(30,java.util.concurrent.TimeUnit.SECONDS);
                assertEquals("Confidential",row.restrictedNotes());
                assertTrue(numbers.add(row.patientNo()));
                assertFalse(call("patients/search",Map.of("patientNo",row.patientNo()),200).body().contains("Confidential"));
            }
        }
        var jdbc=app().getBean(JdbcTemplate.class);
        assertTrue(jdbc.queryForList("select id from patients").isEmpty());
    }

    @Test void shadowRulesUseOnlyTheVerifiedMembershipAndNeverReplaceLiveAuthority() throws Exception {
        // Exercise the approved candidate classifications without changing live authority.
        UUID role=db.queryForObject("insert into roles(organization_id,name) values(?,?) returning id",
            UUID.class,org,UUID.randomUUID().toString());
        db.update("insert into role_permissions select ?,?,id from permissions where code='catalog.read'",org,role);
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",org,membership,role);
        db.update("""
            insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,valid_from,change_id)
            values(?,?,?,'catalog.read','DENY',now(),gen_random_uuid()),
                  (?,?,?,'catalog.manage','ALLOW',now(),gen_random_uuid()),
                  (?,?,?,'patient.read','ALLOW',now(),gen_random_uuid())
            """,org,membership,branch,org,membership,branch,org,membership,branch);
        login();
        var runtime=app().getBean(JdbcTemplate.class);
        var tx=app().getBean(TenantTransactions.class);
        var shadow=app().getBean(com.labbuddy.identity.repository.ShadowAccessRepository.class);
        UUID ticket=db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var actor=new SessionAccess(ticket,user,membership,branch,UUID.fromString(revision),false,0);
        tx.execute(actor,actor.revision(),"workspace.read",false,scope->{
            assertEquals("EXPLICIT_DENY",shadow.compare(Probe.CATALOG_READ,null).name());
            assertEquals("NO_GRANT",shadow.compare(Probe.CATALOG_EDIT,null).name());
            assertEquals("ALLOW",shadow.compare(Probe.PATIENT_READ,null).name());
            runtime.queryForMap("select set_config('lab.org',?,true)",other.toString());
            assertEquals("NO_GRANT",shadow.compare(Probe.PATIENT_READ,null).name());
            return null;
        });
        assertTrue(runtime.queryForList("select * from shadow_access_rules('patient.read')").isEmpty());
        call("patients/search",Map.of("name","Synthetic"),403);
        call("catalog/departments",null,200);
    }

    @Test void stagedAuthorityChangesInvalidateExistingTickets() throws Exception {
        login();
        UUID ticket=db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var runtime=app().getBean(JdbcTemplate.class);
        String verify="select count(*) from verify_scope(?,?,?)";
        assertEquals(1,runtime.queryForObject(verify,Integer.class,ticket,UUID.fromString(revision),"workspace.read"));
        UUID rule=db.queryForObject("""
            insert into employee_permission_rules(organization_id,membership_id,branch_id,code,effect,valid_from,change_id)
            values(?,?,?,'patient.read','DENY',now(),gen_random_uuid()) returning id
            """,UUID.class,org,membership,branch);
        assertEquals(0,runtime.queryForObject(verify,Integer.class,ticket,UUID.fromString(revision),"workspace.read"));
        assertEquals(1,db.update("update employee_permission_rules set revoked_at=now(),version=version+1 where id=?",rule));
        assertEquals(0,runtime.queryForObject(verify,Integer.class,ticket,UUID.fromString(revision),"workspace.read"));
    }

    @Test void receptionGrantRejectsOrganizationPrivilege() {
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(
            java.util.Objects.requireNonNull(db.getDataSource()))));
        UUID role=db.queryForObject("insert into roles(organization_id,name,privileged) values(?,?,true) returning id",
            UUID.class,org,UUID.randomUUID().toString());
        db.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",org,membership,role);
        var request=new ReceptionGrant.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            "127.0.0.1",alias,user,branch);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,()->ReceptionGrant.grant(operator,request));
        assertEquals(0,db.queryForObject("select count(*) from operator_journal where request_key=?",Integer.class,request.key()));
    }

    @Test void receptionGrantIsBoundAndAudited() throws Exception {
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(
            java.util.Objects.requireNonNull(db.getDataSource()))));
        var r=new ReceptionGrant.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            "127.0.0.1",alias,user,branch);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,()->ReceptionGrant.grant(operator,
            new ReceptionGrant.Request(r.key(),r.operator(),r.evidence(),alias+".invalid",alias,user,branch)));
        ReceptionGrant.grant(operator,r);
        ReceptionGrant.grant(operator,r);
        assertEquals(1,db.queryForObject("select count(*) from audit_events where correlation_id=? and action='GRANT_RECEPTION' and actor_kind='OPERATOR' and actor_id is null and subject_user_id is not null and target_scope='BRANCH'",
            Integer.class,r.key()));
        login();
        call("patients/search",Map.of("name","Synthetic"),200);
        change("POST","patients",Map.of("fullName","Synthetic","birthDate","2001-01-01","contacts",List.of(),
            "restrictedNotes","Private"),UUID.randomUUID(),403);
        call("employees",null,403);
    }

    @Test void catalogAuthorityIsolationReplayAndLifecycle() throws Exception {
        // Branch-scoped catalog.read + catalog.manage across ALL branches MUST allow read ONLY, never org-wide writes.
        db.update("""
            insert into role_permissions(organization_id,role_id,permission_id)
            select g.organization_id,g.role_id,p.id from role_grants g cross join permissions p
            where g.branch_id=? and p.code in ('catalog.read','catalog.manage')
            """,branch);
        login();
        call("catalog/departments",null,200);
        call("catalog/tests",null,200);
        change("POST","catalog/departments",Map.of("code","HEM","name","Hematology"),UUID.randomUUID(),403);

        // Add a second active branch for the same membership (no org grant yet).
        UUID branch2 = db.queryForObject("insert into branches(organization_id,name) values(?,?) returning id",
            UUID.class,org,"Second-"+UUID.randomUUID());
        UUID bm2 = db.queryForObject("""
            insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?) returning id
            """,UUID.class,org,branch2,membership);
        UUID branchRole = db.queryForObject("insert into roles(organization_id,name) values(?,?) returning id",
            UUID.class,org,"BranchRole-"+UUID.randomUUID());
        db.update("""
            insert into role_permissions select ?,?,id from permissions
            where code in ('workspace.read','catalog.read','catalog.manage')
            """,org,branchRole);
        db.update("insert into role_grants values(?,?,?,?)",org,branch2,bm2,branchRole);

        // Still denied org-wide writes even when holding branch-scoped catalog.manage in EVERY active branch!
        login();
        call("context",Map.of("membershipId",membership,"branchId",branch2),200);
        change("POST","catalog/departments",Map.of("code","HEM","name","Hematology"),UUID.randomUUID(),403);
        call("catalog/tests/"+UUID.randomUUID()+"/drafts",null,403);

        // Unauthorized CatalogGrant attempts: wrong host, missing approval, privileged employee.
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(
            java.util.Objects.requireNonNull(db.getDataSource()))));
        UUID approval = UUID.randomUUID();
        UUID privRole = db.queryForObject("insert into roles(organization_id,name,privileged) values(?,?,'true') returning id",
            UUID.class,org,"Priv-"+UUID.randomUUID());
        UUID privUser = UUID.randomUUID();
        db.update("insert into users(id,password_hash) values(?,?)",privUser,"unused");
        UUID privMember = db.queryForObject("insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,'Priv') returning id",
            UUID.class,org,privUser,"priv-"+UUID.randomUUID().toString().substring(0,8));
        UUID privBm = db.queryForObject("insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?) returning id",
            UUID.class,org,branch,privMember);
        db.update("insert into role_grants values(?,?,?,?)",org,branch,privBm,privRole);
        String privLogin = db.queryForObject("select login from memberships where id=?",String.class,privMember);
        var grantReq = new CatalogGrant.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            approval,"127.0.0.1",alias,user,branch);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,()->CatalogGrant.grant(operator,
            new CatalogGrant.Request(grantReq.key(),grantReq.operator(),grantReq.evidence(),approval,
                alias+".invalid",alias,user,branch)));
        assertThrows(IllegalArgumentException.class,()->CatalogGrant.grant(operator,
            new CatalogGrant.Request(grantReq.key(),grantReq.operator(),grantReq.evidence(),null,
                "127.0.0.1",alias,user,branch)));
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,()->CatalogGrant.grant(operator,
            new CatalogGrant.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),approval,
                "127.0.0.1",privLogin,privUser,branch)));

        // Valid CatalogGrant (idempotent + audited with scope=ORGANIZATION and labApprovalRef).
        CatalogGrant.grant(operator,grantReq);
        CatalogGrant.grant(operator,grantReq);
        assertThrows(IllegalArgumentException.class,()->CatalogGrant.grant(operator,
            new CatalogGrant.Request(grantReq.key(),grantReq.operator(),UUID.randomUUID(),approval,
                "127.0.0.1",alias,user,branch)));
        assertEquals(1,db.queryForObject(
            "select count(*) from audit_events where correlation_id=? and action='GRANT_CATALOG_MANAGER' and actor_kind='OPERATOR' and actor_id is null and subject_user_id is not null and target_scope='ORGANIZATION' and changes->>'scope'='ORGANIZATION' and changes->>'labApprovalRef'=?",
            Integer.class,grantReq.key(),approval.toString()));

        // Re-login after authorization_version bump; verify organizationPermissions exposed separately.
        login();
        call("context",Map.of("membershipId",membership,"branchId",branch),200);
        var me = json.readTree(call("me",null,200).body());
        boolean hasOrgManage = false;
        for (var s : me.get("scopes")) {
            if (s.get("branchId").asString().equals(branch.toString())) {
                var orgPerms = s.get("organizationPermissions").toString();
                assertTrue(orgPerms.contains("catalog.manage"));
                assertFalse(orgPerms.contains("catalog.publish"));
                assertFalse(orgPerms.contains("price.manage"));
                hasOrgManage = true;
            }
        }
        assertTrue(hasOrgManage);

        // Create department from branch 1 with lowercase/whitespace code -> normalized to HEM.
        UUID deptKey = UUID.randomUUID();
        var dept = change("POST","catalog/departments",Map.of("code","  hem ","name","Hematology"),deptKey,201);
        assertEquals("HEM",dept.get("code").asString());
        assertTrue(dept.get("active").asBoolean());
        assertEquals(0,dept.get("version").asLong());
        String deptId = dept.get("id").asString();

        // Duplicate normalized code rejected with 409.
        change("POST","catalog/departments",Map.of("code","HEM","name","Duplicate"),UUID.randomUUID(),409);
        // Invalid code rejected with 422.
        change("POST","catalog/departments",Map.of("code","HEM 1!","name","Invalid"),UUID.randomUUID(),422);

        // Switch to branch 2 and retry the SAME idempotency key -> returns SAME record without duplicate!
        call("context",Map.of("membershipId",membership,"branchId",branch2),200);
        var replayed = change("POST","catalog/departments",Map.of("code","hem","name","Hematology"),deptKey,201);
        assertEquals(deptId,replayed.get("id").asString());
        // Same key with different payload -> 409!
        change("POST","catalog/departments",Map.of("code","BIO","name","Biochemistry"),deptKey,409);
        assertEquals(1,db.queryForObject("select count(*) from departments where organization_id=? and code='HEM'",
            Integer.class,org));

        // Create second department BIO and verify search/filter/sort.
        var bio = change("POST","catalog/departments",Map.of("code","BIO","name","Biochemistry"),UUID.randomUUID(),201);
        String bioId = bio.get("id").asString();
        assertTrue(call("catalog/departments?q=bio&active=true",null,200).body().contains(bioId));
        assertFalse(call("catalog/departments?q=bio&active=false",null,200).body().contains(bioId));

        // Edit department name + optimistic concurrency check.
        var updatedDept = change("PATCH","catalog/departments/"+deptId,
            Map.of("expectedVersion",0,"name","Hematology & Coag"),UUID.randomUUID(),200);
        assertEquals(1,updatedDept.get("version").asLong());
        // Stale expectedVersion -> 409.
        change("PATCH","catalog/departments/"+deptId,
            Map.of("expectedVersion",0,"name","Stale"),UUID.randomUUID(),409);
        // Attempt to change immutable code -> 400 (unknown property rejected).
        change("PATCH","catalog/departments/"+deptId,
            Map.of("expectedVersion",1,"code","HEM2"),UUID.randomUUID(),400);

        // Create inactive test definition (active is always false).
        UUID testKey = UUID.randomUUID();
        var test = change("POST","catalog/tests",
            Map.of("code"," cbc ","name","Complete Blood Count","departmentId",deptId),testKey,201);
        assertEquals("CBC",test.get("code").asString());
        assertFalse(test.get("active").asBoolean());
        String testId = test.get("id").asString();
        String drafts="catalog/tests/"+testId+"/drafts";
        var emptyHistory=json.readTree(call(drafts,null,200).body());
        assertEquals(0,emptyHistory.get("total").asLong());
        assertTrue(emptyHistory.get("items").isEmpty());
        var definition=Map.of("name","Synthetic draft","department",deptId,
            "parameters",List.of(Map.of("code","DEMO","label","Fixture","kind","NUMERIC",
                "unit",Map.of("code","demo","label","Synthetic"),"options",List.of(),"ranges",List.of())),
            "specimens",List.of(Map.of("material","Synthetic")));
        var draft=Map.of("expectedRevision",0,"definition",definition,"reason","synthetic");
        UUID draftKey=UUID.randomUUID();
        var saved=change("POST",drafts,draft,draftKey,201);
        assertEquals(1,saved.get("revision").asLong());
        assertEquals(saved.get("id"),change("POST",drafts,draft,draftKey,201).get("id"));
        change("POST",drafts,draft,UUID.randomUUID(),409);
        change("POST",drafts,Map.of("expectedRevision",1,"definition",definition,"reason","second"),draftKey,409);
        var extended=new java.util.HashMap<String,Object>(definition);
        var derived=new java.util.HashMap<String,Object>();
        derived.put("code","DERIVED");
        derived.put("label","Synthetic");
        derived.put("kind","NUMERIC");
        derived.put("unit",Map.of("code","demo","label","Synthetic"));
        derived.put("options",List.of());
        derived.put("ranges",List.of(Map.of("criteria","fixture","display","synthetic","purpose","CRITICAL",
            "upper",5,"includeUpper",true,"applicability",Map.of("sex","fixture","ageUnit","DAYS","minAge","1","maxAge","3"))));
        extended.put("parameters",List.of(((List<?>)definition.get("parameters")).get(0),derived));
        extended.put("specimens",List.of(Map.of("material","Synthetic","container","Fixture",
            "quantity","1.2500","quantityUnit","fixture")));
        extended.put("shortName","SYN");
        extended.put("reportLabel","Fixture panel");
        extended.put("timing",Map.of("startEvent","A","endEvent","B","minutes","9"));
        UUID retryKey=UUID.randomUUID();
        for(String expression:List.of("[DERIVED]","[UNKNOWN]")) {
            derived.put("formula",expression);
            change("POST",drafts,Map.of("expectedRevision",1,"definition",extended,"reason","second"),retryKey,400);
        }
        derived.put("formula","[DEMO] + [DEMO]");
        change("POST",drafts,Map.of("expectedRevision",1,"definition",extended,"reason","second"),retryKey,201);
        assertTrue(call(drafts,null,200).body().contains(saved.get("id").asString()));
        var newestPage=json.readTree(call(drafts+"?size=1",null,200).body());
        assertEquals(2,newestPage.get("total").asLong());
        assertEquals(2,newestPage.get("items").get(0).get("revision").asLong());
        var snapshot=newestPage.get("items").get(0).get("definition");
        assertEquals("9",snapshot.get("timing").get("minutes").asString());
        assertEquals("Fixture",snapshot.get("specimens").get(0).get("container").asString());
        assertEquals("[DEMO] + [DEMO]",snapshot.get("parameters").get(1).get("formula").asString());
        assertEquals("3",snapshot.get("parameters").get(1).get("ranges").get(0).get("applicability").get("maxAge").asString());
        var pastEnd=json.readTree(call(drafts+"?size=1&page=2",null,200).body());
        assertEquals(2,pastEnd.get("total").asLong());
        assertTrue(pastEnd.get("items").isEmpty());
        call(drafts+"?size=26",null,400);
        change("POST",drafts,Map.of("expectedRevision",2,"definition",definition,"reason","test","approved",true),UUID.randomUUID(),400);
        assertEquals(2,db.queryForObject("select count(*) from clinical_draft_revisions where test_id=?::uuid",Integer.class,testId));
        assertEquals(1,db.queryForObject("select count(*) from audit_events where action='CLINICAL_DRAFT_CREATED' and target_scope='ORGANIZATION' and entity_id=?::uuid",
            Integer.class,saved.get("id").asString()));
        com.labbuddy.catalog.repository.PriceDraftScenarios.verify(db,org,branch2,UUID.fromString(saved.get("id").asString()));
        // Unknown 'active' field rejected on POST.
        change("POST","catalog/tests",
            Map.of("code","ESR","name","ESR","departmentId",deptId,"active",true),UUID.randomUUID(),400);
        // Cross-branch idempotent retry on test creation.
        call("context",Map.of("membershipId",membership,"branchId",branch),200);
        assertEquals(testId,change("POST","catalog/tests",
            Map.of("code","CBC","name","Complete Blood Count","departmentId",deptId),testKey,201).get("id").asString());

        // Attempt to activate test -> 409 CLINICAL_APPROVAL_REQUIRED.
        var blocked = change("PATCH","catalog/tests/"+testId,
            Map.of("expectedVersion",0,"active",true),UUID.randomUUID(),409);
        assertEquals("CLINICAL_APPROVAL_REQUIRED",blocked.get("code").asString());

        // Edit inactive test name and reassign to BIO.
        var moved = change("PATCH","catalog/tests/"+testId,
            Map.of("expectedVersion",0,"name","CBC Panel","departmentId",bioId),UUID.randomUUID(),200);
        assertEquals(1,moved.get("version").asLong());
        assertEquals(bioId,moved.get("departmentId").asString());
        assertTrue(call("catalog/tests?departmentId="+bioId+"&q=cbc",null,200).body().contains(testId));

        // Deactivate HEM (no active tests), then verify assigning a test to inactive HEM fails with 422.
        var deactivated = change("PATCH","catalog/departments/"+deptId,
            Map.of("expectedVersion",1,"active",false),UUID.randomUUID(),200);
        assertFalse(deactivated.get("active").asBoolean());
        change("POST","catalog/tests",
            Map.of("code","PLT","name","Platelet","departmentId",deptId),UUID.randomUUID(),422);
        change("PATCH","catalog/tests/"+testId,
            Map.of("expectedVersion",1,"departmentId",deptId),UUID.randomUUID(),422);

        // Cross-tenant isolation: create foreign department and test in `other`.
        UUID foreignDept = UUID.randomUUID();
        UUID foreignTest = UUID.randomUUID();
        db.update("insert into departments(id,organization_id,code,name,created_by) values(?,?,'FOR','Foreign',?)",
            foreignDept,other,user);
        db.update("insert into tests(id,organization_id,code,name,department_id,created_by) values(?,?,'FT','Foreign Test',?,?)",
            foreignTest,other,foreignDept,user);
        assertFalse(call("catalog/departments",null,200).body().contains(foreignDept.toString()));
        assertFalse(call("catalog/tests",null,200).body().contains(foreignTest.toString()));
        call("catalog/tests/"+foreignTest+"/drafts",null,404);
        change("POST","catalog/tests/"+foreignTest+"/drafts",draft,UUID.randomUUID(),404);
        change("PATCH","catalog/departments/"+foreignDept,
            Map.of("expectedVersion",0,"name","Hijack"),UUID.randomUUID(),404);
        change("PATCH","catalog/tests/"+foreignTest,
            Map.of("expectedVersion",0,"name","Hijack"),UUID.randomUUID(),404);

        // Database-level CHECK prevents activating tests even by migrator.
        assertEquals("23514",assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
            ()->db.update("update tests set active=true where id=?::uuid",testId))
            .getMostSpecificCause() instanceof java.sql.SQLException sql ? sql.getSQLState() : "");

        // Database-level column grant prevents runtime from modifying immutable code or active on tests.
        var runtimeJdbc = app().getBean(JdbcTemplate.class);
        assertThrows(org.springframework.dao.DataAccessException.class,
            ()->runtimeJdbc.update("update departments set code='NEW' where id=?::uuid",deptId));
        assertThrows(org.springframework.dao.DataAccessException.class,
            ()->runtimeJdbc.update("update tests set active=true where id=?::uuid",testId));

        // Audit consistency: org-scoped mutations record scope='ORGANIZATION' and the selected branch_id.
        assertEquals(1,db.queryForObject(
            "select count(*) from audit_events where organization_id=? and action='DEPARTMENT_CREATED' and entity_id=?::uuid and changes->>'scope'='ORGANIZATION' and branch_id=?",
            Integer.class,org,deptId,branch));
        assertEquals(1,db.queryForObject(
            "select count(*) from audit_events where organization_id=? and action='TEST_CREATED' and entity_id=?::uuid and changes->>'scope'='ORGANIZATION' and branch_id=?",
            Integer.class,org,testId,branch2));
        assertEquals(1,db.queryForObject(
            "select count(*) from audit_events where organization_id=? and action='TEST_UPDATED' and entity_id=?::uuid and changes->>'scope'='ORGANIZATION'",
            Integer.class,org,testId));

        String copyPath="catalog/tests/"+testId+"/duplicate";
        var copyInput=Map.of("code","SYN_COPY","name","Independent","departmentId",bioId,"expectedRevision",2);
        UUID copyKey=UUID.randomUUID();
        change("POST","catalog/tests/"+foreignTest+"/duplicate",copyInput,UUID.randomUUID(),404);
        change("POST",copyPath,Map.of("code","SYN_COPY","name","Independent","departmentId",bioId,
            "expectedRevision",1),copyKey,409);
        var copied=change("POST",copyPath,copyInput,copyKey,201);
        assertFalse(copied.get("active").asBoolean());
        assertEquals(copied.get("id"),change("POST",copyPath,copyInput,copyKey,201).get("id"));
        var historyCopy=json.readTree(call("catalog/tests/"+copied.get("id").asString()+"/drafts",null,200).body());
        assertEquals(1,historyCopy.get("total").asInt());
        var copiedDefinition=historyCopy.get("items").get(0).get("definition");
        assertEquals("Independent",copiedDefinition.get("name").asString());
        assertEquals(bioId,copiedDefinition.get("department").asString());
        assertEquals("SYN",copiedDefinition.get("shortName").asString());
        assertEquals("1.2500",copiedDefinition.get("specimens").get(0).get("quantity").asString());
        assertEquals(snapshot.get("parameters"),copiedDefinition.get("parameters"));
        assertEquals(1,db.queryForObject("select count(*) from audit_events where action='TEST_DUPLICATED' and entity_id=?::uuid",
            Integer.class,copied.get("id").asString()));
        // Branch grants remain present. Neither explicit organization grant alone may expose drafts.
        UUID sharedRole=db.queryForObject("""
            select role_id from organization_role_grants where organization_id=? and membership_id=?
            """,UUID.class,org,membership);
        for (var missing:List.of("catalog.read","catalog.manage")) {
            assertEquals(1,db.update("""
                delete from role_permissions where organization_id=? and role_id=?
                  and permission_id=(select id from permissions where code=?)
                """,org,sharedRole,missing));
            login();
            call("context",Map.of("membershipId",membership,"branchId",branch2),200);
            call("catalog/tests",null,200);
            call(drafts,null,403);
            change("POST",drafts,draft,draftKey,403);
            change("POST",copyPath,copyInput,copyKey,403);
            db.update("insert into role_permissions select ?,?,id from permissions where code=?",org,sharedRole,missing);
        }
    }

    @Test void catalogConcurrentDepartmentUpdateAndPrivilegeCheck() throws Exception {
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(
            java.util.Objects.requireNonNull(db.getDataSource()))));
        CatalogGrant.grant(operator,new CatalogGrant.Request(UUID.randomUUID(),UUID.randomUUID(),
            UUID.randomUUID(),UUID.randomUUID(),"127.0.0.1",alias,user,branch));
        login();
        UUID ticket=db.queryForObject("select id from auth_tickets where user_id=?",UUID.class,user);
        var actor=new SessionAccess(ticket,user,membership,branch,UUID.fromString(revision),false,0);
        var service=app().getBean(com.labbuddy.catalog.service.CatalogService.class);
        var created=service.createDepartment(actor,actor.revision(),UUID.randomUUID(),
            new com.labbuddy.catalog.dto.request.CreateDepartmentRequest("MIC","Microbiology"));
        var start=new java.util.concurrent.CountDownLatch(1);
        var successes=new java.util.concurrent.atomic.AtomicInteger();
        var conflicts=new java.util.concurrent.atomic.AtomicInteger();
        try (var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var tasks=java.util.stream.IntStream.range(0,2).mapToObj(i->pool.submit(()->{
                start.await();
                try {
                    service.updateDepartment(actor,actor.revision(),UUID.randomUUID(),created.id(),
                        new com.labbuddy.catalog.dto.request.UpdateDepartmentRequest(0L,"Micro "+i,null));
                    successes.incrementAndGet();
                } catch (org.springframework.web.server.ResponseStatusException ex) {
                    if (ex.getStatusCode().value()==409) conflicts.incrementAndGet();
                    else throw ex;
                }
                return null;
            })).toList();
            start.countDown();
            for (var f:tasks) f.get(30,java.util.concurrent.TimeUnit.SECONDS);
        }
        assertEquals(1,successes.get());
        assertEquals(1,conflicts.get());

        // Catalog manager must NOT gain admin/patient/owner powers.
        call("employees",null,403);
        call("patients/search",Map.of("name","Synthetic"),403);
    }
}
