package com.labbuddy.identity.operator;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.identity.security.Factors;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import org.bouncycastle.util.encoders.Base32;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import java.net.URI;
import java.net.http.*;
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
        String otp=Factors.code(seed,System.currentTimeMillis()/30000);
        var input=Map.of("login",alias,"password",password,"otp",otp);
        call("auth/login",input,200);
        call("auth/logout",Map.of(),204);
        call("auth/login",input,401);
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
            change("PUT",path+"/roles",Map.of("expectedVersion",1,"roleIds",List.of(UUID.randomUUID())),UUID.randomUUID(),403);
            change("PATCH",path,Map.of("expectedVersion",1,"active",false),UUID.randomUUID(),200);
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
            call("files/"+local,null,404);
            call("files/"+logo,null,200);
            assertEquals(1,db.queryForObject("select count(*) from audit_events where organization_id=? and action='PROFILE'",Integer.class,tenant));
            call("auth/logout",Map.of(),204);
            call("auth/login",Map.of("login","reception","password",password),200);
            assertEquals(1,json.readTree(call("branches",null,200).body()).get("total").asInt());
            call("employees",null,403);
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

    @Test void receptionGrantIsBoundAndAudited() throws Exception {
        var operator=new OperatorDatabase(db,new TransactionTemplate(new JdbcTransactionManager(
            java.util.Objects.requireNonNull(db.getDataSource()))));
        var r=new ReceptionGrant.Request(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),
            "127.0.0.1",alias,user,branch);
        assertThrows(org.springframework.dao.EmptyResultDataAccessException.class,()->ReceptionGrant.grant(operator,
            new ReceptionGrant.Request(r.key(),r.operator(),r.evidence(),alias+".invalid",alias,user,branch)));
        ReceptionGrant.grant(operator,r);
        ReceptionGrant.grant(operator,r);
        assertEquals(1,db.queryForObject("select count(*) from audit_events where correlation_id=? and action='GRANT_RECEPTION'",
            Integer.class,r.key()));
        login();
        call("patients/search",Map.of("name","Synthetic"),200);
        change("POST","patients",Map.of("fullName","Synthetic","birthDate","2001-01-01","contacts",List.of(),
            "restrictedNotes","Private"),UUID.randomUUID(),403);
        call("employees",null,403);
    }
}
