package com.labbuddy;

import com.labbuddy.identity.security.Factors;
import com.labbuddy.identity.operator.AccessOnboardingFixture;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/**
 * Full Spring Boot + PostgreSQL integration suite for Phase 5 D-7 Option C
 * (Centralized, Bounded Permission Assignment — V36).
 */
class CentralizedAccessApiTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String PASSWORD = "Synthetic!Password#2026!Long";
    private static final byte[] TOTP_SECRET = "01234567890123456789".getBytes(StandardCharsets.US_ASCII);

    private static PostgreSQLContainer database;
    private static ServletWebServerApplicationContext server;
    private static String url;
    private static String runtimePassword;
    private static String identityPassword;
    private static String migrationPassword;
    private static String authKey;
    private static JdbcTemplate admin;

    @BeforeAll
    static void start() {
        authKey = randomHex();
        if ("true".equals(System.getenv("USE_LOCAL_TEST_DB"))) {
            url = System.getenv("DB_URL");
            if (url == null || !url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/labbuddy")) {
                throw new IllegalArgumentException("Expected disposable loopback database");
            }
            runtimePassword = System.getenv("DB_PASSWORD");
            identityPassword = System.getenv("IDENTITY_DB_PASSWORD");
            migrationPassword = System.getenv("MIGRATION_DB_PASSWORD");
        } else {
            runtimePassword = UUID.randomUUID().toString();
            identityPassword = UUID.randomUUID().toString();
            migrationPassword = UUID.randomUUID().toString();
            database = new PostgreSQLContainer("postgres:18-alpine")
                .withDatabaseName("labbuddy")
                .withUsername("postgres")
                .withPassword(UUID.randomUUID().toString())
                .withEnv("DB_PASSWORD", runtimePassword)
                .withEnv("IDENTITY_DB_PASSWORD", identityPassword)
                .withEnv("MIGRATION_DB_PASSWORD", migrationPassword)
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/init.sql"),
                    "/docker-entrypoint-initdb.d/01-roles.sql")
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/identity.sql"),
                    "/docker-entrypoint-initdb.d/02-identity.sql");
            database.start();
            url = database.getJdbcUrl();
        }
        var flyway = Flyway.configure().dataSource(url, "lab_migrator", migrationPassword).load();
        flyway.migrate();
        flyway.validate();
        assertEquals(0, flyway.migrate().migrationsExecuted);
        admin = new JdbcTemplate(new DriverManagerDataSource(url, "lab_migrator", migrationPassword));

        server = (ServletWebServerApplicationContext) new SpringApplicationBuilder(LabBuddyApplication.class)
            .initializers(ctx -> ctx.getEnvironment().getPropertySources().addFirst(
                new org.springframework.core.env.MapPropertySource("d7AccessTest", Map.of(
                    "IDENTITY_DB_PASSWORD", identityPassword,
                    "AUTH_KEY", authKey,
                    "COOKIE_SECURE", "false",
                    "LOGO_DIRECTORY", "target/test-logos-d7",
                    "spring.datasource.url", url,
                    "spring.datasource.username", "lab_runtime",
                    "spring.datasource.password", runtimePassword))))
            .run("--server.port=0", "--server.address=127.0.0.1", "--springdoc.api-docs.enabled=true",
                "--spring.datasource.hikari.maximum-pool-size=4");
    }

    @AfterAll
    static void stop() {
        if (server != null) server.close();
        if (database != null) database.stop();
    }

    @Test
    void boundedAssignmentEnforcesSeparationDenyPrecedenceSharedRoleSafetyMfaIsolationAndImmediateRevocation() throws Exception {
        var factors = new Factors(authKey);
        String hash = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(PASSWORD);
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        String hostA = "d7-lab-" + suffix + ".test";

        // Tenant A with two branches (Site A1, Site A2)
        UUID orgA = admin.queryForObject(
            "insert into organizations(name,hostname) values(?, ?) returning id",
            UUID.class, "D7 Lab A " + suffix, hostA);
        UUID branchA1 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site A1') returning id", UUID.class, orgA);
        UUID branchA2 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site A2') returning id", UUID.class, orgA);

        // Enable bounded assignment explicitly (simulates verified ACCESS_SCOPE setup)
        UUID opRef = UUID.randomUUID();
        UUID evRef = UUID.randomUUID();
        admin.update("""
            insert into access_org_config(organization_id,bounded_assignment,enabled_by_operator,evidence_ref)
            values(?,true,?,?)
            """, orgA, opRef, evRef);

        // Organization owner role (exact 5 admin codes + read/template/audit — NO patient/price/discount/package exercise!)
        List<String> ownerCodes = List.of("workspace.read", "organization.read", "organization.manage",
            "branch.read", "branch.manage", "employee.manage", "role.manage", "template.manage", "audit.read");
        UUID ownerRole = admin.queryForObject(
            "insert into roles(organization_id,name,privileged,is_template) values(?,?,true,true) returning id",
            UUID.class, orgA, "Organization owner");
        for (String c : ownerCodes) {
            admin.update("insert into role_permissions select ?,?,id from permissions where code=?", orgA, ownerRole, c);
        }

        // Sole Owner (MFA enrolled, NO patient/price/discount/package exercise grants!)
        UUID ownerUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            ownerUser, hash, factors.seal(ownerUser, TOTP_SECRET));
        UUID ownerMember = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,?) returning id
            """, UUID.class, orgA, ownerUser, "owner-" + suffix, "Sole Owner");
        UUID ownerPerson = UUID.randomUUID();
        AccessOnboardingFixture.bind(admin, hostA, ownerMember, ownerPerson, null);
        UUID bmOwnerA1 = addBranchMember(orgA, branchA1, ownerMember);
        UUID bmOwnerA2 = addBranchMember(orgA, branchA2, ownerMember);
        admin.update("insert into role_grants values(?,?,?,?)", orgA, branchA1, bmOwnerA1, ownerRole);
        admin.update("insert into role_grants values(?,?,?,?)", orgA, branchA2, bmOwnerA2, ownerRole);

        // Same-person alternate account for owner (proves indirect self-escalation prevention!)
        UUID altUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            altUser, hash, factors.seal(altUser, TOTP_SECRET));
        // Staff 1 (MFA enrolled — eligible for protected commercial permissions)
        UUID emp1User = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            emp1User, hash, factors.seal(emp1User, TOTP_SECRET));
        UUID emp1Member = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,?) returning id
            """, UUID.class, orgA, emp1User, "emp1-" + suffix, "Employee One");
        bindPerson(orgA, emp1Member, UUID.randomUUID());

        // Staff 2 (NO MFA — must fail protected requires_mfa grant!)
        UUID emp2User = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", emp2User, hash);
        UUID emp2Member = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,?) returning id
            """, UUID.class, orgA, emp2User, "emp2-" + suffix, "Employee Two");
        bindPerson(orgA, emp2Member, UUID.randomUUID());

        // Dormant/inactive employee (proves shared-role edits inspect inactive memberships!)
        UUID dormantUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", dormantUser, hash);
        UUID dormantMember = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name,active) values(?,?,?,?,false) returning id
            """, UUID.class, orgA, dormantUser, "dormant-" + suffix, "Dormant Staff");
        bindPerson(orgA, dormantMember, UUID.randomUUID());
        UUID dormantBm = addBranchMember(orgA, branchA2, dormantMember);

        // Seed bounded assignment authority for Sole Owner (NO operational grants for these!)
        // Branch A1: workspace.read, patient.read, patient.create, price.read, price.manage, discount.read, discount.manage, discount.restrict
        for (UUID site : List.of(branchA1, branchA2)) {
            for (String code : List.of("workspace.read", "patient.read", "patient.create")) {
                for (String act : List.of("GRANT", "REVOKE", "RESTRICT", "RELAX")) {
                    addScope(orgA, ownerMember, site, code, act, opRef, evRef);
                }
            }
        }
        // Only at Branch A1 (NOT Branch A2!) for patient.update -> tests uncovered-branch rejection on shared role edit!
        addScope(orgA, ownerMember, branchA1, "patient.update", "GRANT", opRef, evRef);
        // Commercial Masters org scopes + Branch A1 price.read/price.manage
        for (String code : List.of("price.read", "price.manage", "discount.read", "discount.manage", "discount.restrict", "package.read", "package.manage")) {
            addScope(orgA, ownerMember, null, code, "GRANT", opRef, evRef);
            addScope(orgA, ownerMember, null, code, "REVOKE", opRef, evRef);
            addScope(orgA, ownerMember, null, code, "RESTRICT", opRef, evRef);
            addScope(orgA, ownerMember, null, code, "RELAX", opRef, evRef);
        }
        addScope(orgA, ownerMember, branchA1, "price.read", "GRANT", opRef, evRef);
        addScope(orgA, ownerMember, branchA1, "price.read", "REVOKE", opRef, evRef);
        addScope(orgA, ownerMember, branchA1, "price.manage", "GRANT", opRef, evRef);
        addScope(orgA, ownerMember, branchA1, "price.manage", "REVOKE", opRef, evRef);
        // Org-wide DENY/RELAX test (RESTRICT only without RELAX/GRANT on patient.read)
        // Add a second admin with RESTRICT only on patient.read? Tested below!
        UUID restrictedAdminUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            restrictedAdminUser, hash, factors.seal(restrictedAdminUser, TOTP_SECRET));
        UUID restrictedAdminMember = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,?) returning id
            """, UUID.class, orgA, restrictedAdminUser, "relax-only-" + suffix, "Relax Only Admin");
        bindPerson(orgA, restrictedAdminMember, UUID.randomUUID());
        UUID bmRA1 = addBranchMember(orgA, branchA1, restrictedAdminMember);
        UUID bmRA2 = addBranchMember(orgA, branchA2, restrictedAdminMember);
        admin.update("insert into role_grants values(?,?,?,?)", orgA, branchA1, bmRA1, ownerRole);
        admin.update("insert into role_grants values(?,?,?,?)", orgA, branchA2, bmRA2, ownerRole);
        // Gives RELAX on patient.create at Branch A1 WITHOUT GRANT -> removing restriction MUST fail!
        addScope(orgA, restrictedAdminMember, branchA1, "patient.create", "RELAX", opRef, evRef);

        // Tenant B for cross-tenant isolation
        UUID orgB = admin.queryForObject(
            "insert into organizations(name,hostname) values(?, 'd7-tenant-b.test') returning id",
            UUID.class, "D7 Foreign Lab B " + suffix);
        UUID branchB1 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site B1') returning id", UUID.class, orgB);
        UUID foreignOwner = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            foreignOwner, hash, factors.seal(foreignOwner, TOTP_SECRET));
        UUID foreignOwnerMember = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name) values(?,?,?,?) returning id
            """, UUID.class, orgB, foreignOwner, "foreign-" + suffix, "Foreign Owner");
        bindPerson(orgB, foreignOwnerMember, UUID.randomUUID());
        UUID foreignOwnerRole = admin.queryForObject(
            "insert into roles(organization_id,name,privileged,is_template) values(?,?,true,true) returning id",
            UUID.class, orgB, "Organization owner");
        for (String c : ownerCodes) {
            admin.update("insert into role_permissions select ?,?,id from permissions where code=?", orgB, foreignOwnerRole, c);
        }
        UUID foreignBm = addBranchMember(orgB, branchB1, foreignOwnerMember);
        admin.update("insert into role_grants values(?,?,?,?)", orgB, branchB1, foreignBm, foreignOwnerRole);

        // 1. Login as Sole Owner (fresh TOTP verified!)
        var owner = login(hostA, "owner-" + suffix, true, branchA1);
        String altLogin = "owner-alt-" + suffix;
        UUID altProof = AccessOnboardingFixture.issueProof(admin, factors, hostA, altLogin, altUser, ownerPerson);
        String altMember = expectJsonObject(owner.post("employees", UUID.randomUUID(), Map.of(
            "login", altLogin, "displayName", "Owner Alt", "identityProofRef", altProof)), 201,
            "enroll operator-attested alternate account").get("id").asText();
        assertEquals(ownerPerson, admin.queryForObject(
            "select person_id from access_people where organization_id=? and membership_id=? and verified",
            UUID.class, orgA, UUID.fromString(altMember)));
        assertThrows(IllegalArgumentException.class, () -> AccessOnboardingFixture.bind(
            admin, hostA, UUID.fromString(altMember), UUID.randomUUID(), null));

        String unresolvedLogin = "unresolved-" + suffix;
        UUID unresolvedUser = admin.queryForObject(
            "insert into users(password_hash) values(?) returning id", UUID.class, hash);
        UUID unresolvedProof = AccessOnboardingFixture.issueProof(admin, factors, hostA, unresolvedLogin, unresolvedUser, null);
        String unresolved = expectJsonObject(owner.post("employees", UUID.randomUUID(), Map.of(
            "login", unresolvedLogin, "displayName", "Unresolved Employee", "identityProofRef", unresolvedProof)), 201,
            "account-only proof enrollment").get("id").asText();
        assertEquals(0, admin.queryForObject(
            "select count(*) from access_people where organization_id=? and membership_id=?", Integer.class,
            orgA, UUID.fromString(unresolved)));
        assertEquals("VERIFIED_PERSON_REQUIRED", expectProblem(owner.post(
            "access/employees/" + unresolved + "/branches", UUID.randomUUID(),
            Map.of("branchId", branchA1, "enabled", true, "reason", "Identity unresolved")), 403,
            "unresolved branch assignment").get("code").asText());
        // Assignment without exercise: owner CANNOT hit price-drafts or patient search!
        assertEquals(403, owner.get("catalog/price-drafts/schedules").statusCode());
        assertEquals(403, owner.post("patients/search", null, Map.of("name", "syn")).statusCode());
        // Assignment scopes inspection separates assignment authority from operational permissions
        JsonNode overview = expectJsonObject(owner.get("access/permissions"), 200, "access overview");
        assertTrue(overview.get("boundedAssignment").asBoolean());
        assertTrue(overview.get("permissions").size() >= 36);

        // 2. Reserved & unimplemented permissions rejected
        expectProblem(owner.post("access/roles", UUID.randomUUID(), Map.of(
            "name", "BadReserved", "permissionCodes", List.of("estimate.create"),
            "protectedMode", false, "reason", "Should fail")), 403, "reserved permission");
        expectProblem(owner.post("access/roles", UUID.randomUUID(), Map.of(
            "name", "BadUnknown", "permissionCodes", List.of("not.a.real.code"),
            "protectedMode", false, "reason", "Should fail")), 403, "unknown permission");
        expectProblem(owner.post("access/roles", UUID.randomUUID(), Map.of(
            "name", "BadPhase10", "permissionCodes", List.of("report.authorize"),
            "protectedMode", true, "reason", "Should fail")), 403, "unimplemented protected");

        // 3. Template immutability (Organization owner cannot be edited or deactivated)
        expectProblem(owner.put("access/roles/" + ownerRole, UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "name", "Hacked", "permissionCodes", List.of("workspace.read"),
            "protectedMode", true, "reason", "Should fail")), 403, "template immutable");

        // 4. Same-person alternate account self-escalation blocked!
        assertEquals("SELF_TARGET_FORBIDDEN", expectProblem(owner.post("access/employees/" + altMember + "/grants", UUID.randomUUID(), Map.of(
            "branchId", branchA1.toString(), "code", "patient.read",
            "protectedMode", false, "reason", "Alt self grant")), 403, "same-person alt account").get("code").asText());

        // 5. Protected permission rejected via ordinary workflow AND legacy PUT /roles
        expectProblem(owner.post("access/roles", UUID.randomUUID(), Map.of(
            "name", "ProtLeak", "permissionCodes", List.of("price.manage"),
            "protectedMode", false, "reason", "Ordinary must reject")), 403, "protected in ordinary");
        expectProblem(owner.post("roles", UUID.randomUUID(), Map.of(
            "name", "LegacyLeak", "permissionCodes", List.of("price.manage"))), 403, "legacy route blocks protected");

        // 6. Invalid scope: org-wide GRANT of BRANCH-only code rejected
        expectProblem(owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
            "code", "patient.create", "protectedMode", false, "reason", "Invalid org branch code")),
            403, "org grant of branch-only");

        // 7. Branch access + Custom role creation + Copy + Shared role safety (including dormant & uncovered branch!)
        expectJsonObject(owner.post("access/employees/" + emp1Member + "/branches", UUID.randomUUID(),
            Map.of("branchId", branchA1.toString(), "enabled", true, "reason", "Assign A1")), 200, "emp1 branch A1");
        expectJsonObject(owner.post("access/employees/" + emp1Member + "/branches", UUID.randomUUID(),
            Map.of("branchId", branchA2.toString(), "enabled", true, "reason", "Assign A2")), 200, "emp1 branch A2");
        expectJsonObject(owner.post("access/employees/" + emp2Member + "/branches", UUID.randomUUID(),
            Map.of("branchId", branchA1.toString(), "enabled", true, "reason", "Assign emp2 A1")), 200, "emp2 branch A1");

        // Now that emp1 belongs to Branch A1, branch GRANT of ORG-only code MUST fail with 403 INVALID_PERMISSION_SCOPE!
        assertEquals("INVALID_PERMISSION_SCOPE", expectProblem(
            owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
                "branchId", branchA1.toString(), "code", "package.manage", "protectedMode", false, "reason", "Invalid branch org code")),
            403, "branch grant of org-only").get("code").asText());

        JsonNode deskCreated = expectJsonObject(owner.post("access/roles", UUID.randomUUID(), Map.of(
            "name", "Front Desk Custom", "description", "Ordinary reception",
            "permissionCodes", List.of("workspace.read", "patient.read"),
            "protectedMode", false, "reason", "Create custom role")), 201, "create custom role");
        String deskRoleId = deskCreated.get("id").asText();

        // Bind custom role to emp1 (A1 & A2), emp2 (A1), AND dormant employee (A2)
        expectJsonObject(owner.put("access/employees/" + emp1Member + "/branch-roles", UUID.randomUUID(), Map.of(
            "expectedVersion", 2, "branchId", branchA1.toString(), "roleIds", List.of(deskRoleId),
            "protectedMode", false, "reason", "Bind A1")), 200, "bind emp1 A1");
        expectJsonObject(owner.put("access/employees/" + emp1Member + "/branch-roles", UUID.randomUUID(), Map.of(
            "expectedVersion", 3, "branchId", branchA2.toString(), "roleIds", List.of(deskRoleId),
            "protectedMode", false, "reason", "Bind A2")), 200, "bind emp1 A2");
        expectJsonObject(owner.put("access/employees/" + emp2Member + "/branch-roles", UUID.randomUUID(), Map.of(
            "expectedVersion", 1, "branchId", branchA1.toString(), "roleIds", List.of(deskRoleId),
            "protectedMode", false, "reason", "Bind emp2 A1")), 200, "bind emp2 A1");
        admin.update("insert into role_grants values(?,?,?,?)", orgA, branchA2, dormantBm, UUID.fromString(deskRoleId));
        // Direct SQL role_grant properly bumped authorization_version; re-login owner to continue testing.
        admin.update("update users set last_step=0 where id=?", ownerUser);
        owner = login(hostA, "owner-" + suffix, true, branchA1);

        // Role impact MUST include inactive/dormant binding!
        JsonNode impact = expectJsonArray(owner.get("access/roles/" + deskRoleId + "/impact"), 200, "role impact");
        assertEquals(4, impact.size());
        assertTrue(impact.toString().contains("\"memberActive\":false"));

        // Shared role edit adding patient.update fails atomically because owner lacks patient.update at Branch A2!
        expectProblem(owner.put("access/roles/" + deskRoleId, UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "name", "Front Desk Custom",
            "permissionCodes", List.of("workspace.read", "patient.read", "patient.update"),
            "protectedMode", true, "reason", "Should fail on uncovered A2")), 403, "uncovered branch shared role");

        // Verify ZERO partial update occurred!
        JsonNode unchangedRoles = expectJsonArray(owner.get("access/roles"), 200, "roles after rejected edit");
        JsonNode deskAfterFail = findById(unchangedRoles, deskRoleId);
        assertEquals(0, deskAfterFail.get("version").asInt());
        assertEquals(2, deskAfterFail.get("permissionCodes").size());
        assertEquals(4, deskAfterFail.get("assignmentCount").asInt());

        // Authorized shared role edit (adding patient.create covered at both A1 & A2) succeeds atomically!
        expectJsonObject(owner.put("access/roles/" + deskRoleId, UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "name", "Front Desk Custom",
            "permissionCodes", List.of("workspace.read", "patient.read", "patient.create"),
            "protectedMode", false, "reason", "Add patient.create")), 200, "authorized shared role edit");

        // 8. Branch-specific DENY precedence & RELAX+GRANT requirement
        // Restrict patient.create at Branch A1 ONLY for emp1
        String restId = expectJsonObject(owner.post("access/employees/" + emp1Member + "/restrictions", UUID.randomUUID(), Map.of(
            "branchId", branchA1.toString(), "code", "patient.create",
            "protectedMode", false, "reason", "Branch A1 hold")), 201, "add A1 deny").get("id").asText();

        // Effective inspection explains DENY at A1 and ALLOWED at A2!
        JsonNode effA1 = expectJsonObject(
            owner.get("access/employees/" + emp1Member + "/effective?branchId=" + branchA1), 200, "effective A1");
        JsonNode pCreateA1 = findPerm(effA1, "patient.create");
        assertTrue(pCreateA1.get("effectiveDenied").asBoolean());
        assertFalse(pCreateA1.get("effectiveAllowed").asBoolean());
        assertTrue(pCreateA1.get("explanation").asText().contains("Branch DENY"));
        JsonNode effA2 = expectJsonObject(
            owner.get("access/employees/" + emp1Member + "/effective?branchId=" + branchA2), 200, "effective A2");
        assertTrue(findPerm(effA2, "patient.create").get("effectiveAllowed").asBoolean());

        // Individual ALLOW CANNOT override an applicable DENY!
        expectJsonObject(owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
            "branchId", branchA1.toString(), "code", "patient.create",
            "protectedMode", false, "reason", "Individual allow cannot beat DENY")), 201, "individual allow under deny");
        JsonNode effA1StillDenied = expectJsonObject(
            owner.get("access/employees/" + emp1Member + "/effective?branchId=" + branchA1), 200, "still denied");
        assertFalse(findPerm(effA1StillDenied, "patient.create").get("effectiveAllowed").asBoolean());
        assertTrue(findPerm(effA1StillDenied, "patient.create").get("effectiveDenied").asBoolean());

        // Emp1 logs into A1 (patient.create MUST be rejected!) and switches to A2 (patient.create allowed!)
        var emp1Session = login(hostA, "emp1-" + suffix, true, branchA1);
        assertEquals(200, emp1Session.post("patients/search", null, Map.of("name", "syn")).statusCode());
        assertEquals(403, emp1Session.post("patients", UUID.randomUUID(),
            Map.of("fullName", "Denied A1", "birthDate", "1990-01-01", "contacts", List.of())).statusCode());
        admin.update("update users set last_step=0 where id=?", emp1User);
        var emp1BranchB = login(hostA, "emp1-" + suffix, true, branchA2);
        expectJsonObject(emp1BranchB.post("patients", UUID.randomUUID(), Map.of(
            "fullName", "Synthetic Branch B " + suffix, "birthDate", "1991-02-01", "contacts", List.of())),
            201, "operational patient creation in unrestricted branch");
        // Operational exercise without assignment authority MUST fail!
        assertEquals(403, emp1Session.get("access/roles").statusCode());
        assertEquals(403, emp1Session.post("access/employees/" + emp2Member + "/grants", UUID.randomUUID(), Map.of(
            "branchId", branchA1.toString(), "code", "patient.read", "protectedMode", false, "reason", "No scope")).statusCode());

        // Relax-only admin CANNOT remove restriction without GRANT authority!
        var relaxOnly = login(hostA, "relax-only-" + suffix, true, branchA1);
        expectProblem(relaxOnly.post("access/restrictions/" + restId + "/remove", UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "protectedMode", false, "reason", "Missing GRANT scope")), 403, "relax without grant");

        // Owner (has BOTH RELAX and GRANT) removes restriction -> restored!
        expectJsonObject(owner.post("access/restrictions/" + restId + "/remove", UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "protectedMode", false, "reason", "Restored")), 200, "remove restriction");
        // Emp1's EXISTING session is immediately invalidated on revocation/change!
        assertEquals(401, emp1Session.post("patients/search", null, Map.of("name", "syn")).statusCode());
        admin.update("update users set last_step=0 where id=?", emp1User);
        var restored = login(hostA, "emp1-" + suffix, true, branchA1);
        expectJsonObject(restored.post("patients", UUID.randomUUID(), Map.of(
            "fullName", "Synthetic Branch A " + suffix, "birthDate", "1992-03-01", "contacts", List.of())),
            201, "operational patient creation after lifting restriction");

        // 9. Commercial Masters protected grant: requires MFA on target & fresh TOTP on admin!
        // Emp2 has NO MFA -> granting price.manage MUST fail with MFA_REQUIRED!
        expectProblem(owner.post("access/employees/" + emp2Member + "/grants", UUID.randomUUID(), Map.of(
            "code", "price.manage", "protectedMode", true, "reason", "Target lacks MFA")), 403, "target lacks MFA");

        // Emp1 has MFA -> granting org price.read + price.manage succeeds!
        String priceReadGrant = expectJsonObject(owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
            "code", "price.read", "protectedMode", false, "reason", "Grant price.read")), 201, "grant price.read").get("id").asText();
        UUID priceManageKey = UUID.randomUUID();
        String priceManageGrant = expectJsonObject(owner.post("access/employees/" + emp1Member + "/grants", priceManageKey, Map.of(
            "code", "price.manage", "protectedMode", true, "reason", "Grant price.manage")), 201, "grant price.manage").get("id").asText();

        // Emp1 logs in and CAN access Price Master drafts!
        admin.update("update users set last_step=0 where id=?", emp1User);
        var emp1PriceSession = login(hostA, "emp1-" + suffix, true, branchA1);
        expectJsonObject(emp1PriceSession.get("catalog/price-drafts/schedules"), 200, "emp1 reads price drafts");

        // Org-level DENY on price.read overrides emp1's org grant immediately!
        String priceDenyId = expectJsonObject(owner.post("access/employees/" + emp1Member + "/restrictions", UUID.randomUUID(), Map.of(
            "code", "price.read", "protectedMode", false, "reason", "Temporary freeze")), 201, "org deny price.read").get("id").asText();
        assertEquals(401, emp1PriceSession.get("catalog/price-drafts/schedules").statusCode());
        admin.update("update users set last_step=0 where id=?", emp1User);
        var emp1DeniedSession = login(hostA, "emp1-" + suffix, true, branchA1);
        assertEquals(403, emp1DeniedSession.get("catalog/price-drafts/schedules").statusCode());
        // Remove org DENY + revoke price.manage grant
        expectJsonObject(owner.post("access/restrictions/" + priceDenyId + "/remove", UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "protectedMode", false, "reason", "Lift freeze")), 200, "lift price deny");
        expectJsonObject(owner.post("access/grants/" + priceManageGrant + "/revoke", UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "protectedMode", true, "reason", "Revoke price.manage")), 200, "revoke price.manage");
        assertNotNull(priceReadGrant);

        // 10. Newly created branch starts with ZERO assignment scopes!
        UUID branchA3 = expectJsonObject(owner.post("branches", UUID.randomUUID(), Map.of(
            "code", "SITEA3", "name", "Site A3", "timezone", "Asia/Kolkata",
            "contact", Map.of("phone", "5550100", "address", "Synthetic Street"),
            "active", true, "managerId", ownerMember.toString())), 201, "add branch A3").get("id").asText()
            .transform(UUID::fromString);
        expectJsonObject(owner.post("access/employees/" + emp1Member + "/branches", UUID.randomUUID(),
            Map.of("branchId", branchA3.toString(), "enabled", true, "reason", "Assign emp1 A3")), 200, "emp1 branch A3");
        assertEquals("ASSIGNMENT_SCOPE_REQUIRED", expectProblem(
            owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
                "branchId", branchA3.toString(), "code", "patient.read", "protectedMode", false, "reason", "New branch")),
            403, "new branch has zero assignment scope").get("code").asText());

        // 11. Stale MFA rejected + stale Idempotency-Key after scope withdrawal rejected!
        admin.update("update auth_tickets set totp_verified_at = now() - interval '10 minutes' where organization_id=? and user_id=?",
            orgA, ownerUser);
        assertEquals("FRESH_MFA_REQUIRED", expectProblem(
            owner.post("access/employees/" + emp1Member + "/grants", UUID.randomUUID(), Map.of(
                "code", "discount.manage", "protectedMode", true, "reason", "Expired MFA")),
            403, "protected grant with an expired TOTP timestamp").get("code").asText());
        // Withdraw owner's price.manage scope and prove replaying priceManageKey fails closed!
        admin.update("""
            insert into access_assignment_scopes(organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason)
            values(?,?,?,?, 'price.manage','GRANT',false,?,?, 'Withdraw scope')
            """, orgA, UUID.randomUUID(), ownerMember, null, opRef, evRef);
        // Re-login as owner (fresh TOTP) and verify replay of priceManageKey fails closed (403, no restore!)
        admin.update("update users set last_step=0 where id=?", ownerUser);
        var ownerFresh = login(hostA, "owner-" + suffix, true, branchA1);
        expectProblem(ownerFresh.post("access/employees/" + emp1Member + "/grants", priceManageKey, Map.of(
            "code", "price.manage", "protectedMode", true, "reason", "Grant price.manage")),
            403, "withdrawn scope replay rejected");
        // Re-check effective access: price.manage MUST remain revoked!
        assertFalse(findPerm(expectJsonObject(ownerFresh.get("access/employees/" + emp1Member + "/effective"),
            200, "emp1 after withdrawal"), "price.manage").get("effectiveAllowed").asBoolean());

        assertThrows(IllegalArgumentException.class,
            () -> AccessOnboardingFixture.bind(admin, hostA, ownerMember, ownerPerson, false));
        for (String sql : List.of(
                "update access_org_config set bounded_assignment=false where organization_id=?",
                "delete from access_org_config where organization_id=?")) {
            var failure = assertThrows(org.springframework.dao.DataAccessException.class, () -> admin.update(sql, orgA));
            assertTrue(failure.getMostSpecificCause().getMessage().contains("BOUNDED_ASSIGNMENT_CANNOT_BE_DISABLED"));
        }
        expectProblem(ownerFresh.put("roles/" + deskRoleId, UUID.randomUUID(), Map.of(
            "expectedVersion", 1, "name", "Legacy Shared Role",
            "permissionCodes", List.of("workspace.read", "patient.create", "patient.update"))), 403,
            "legacy protected shared-role edit after failed downgrade");
        assertEquals(401, emp1PriceSession.get("catalog/price-drafts/schedules").statusCode());
        // 12. Last-effective-administrator protection: leaving zero active MFA-enrolled all-branch admins fails 40001 / LAST_EFFECTIVE_ADMIN!
        var txMgr = new org.springframework.jdbc.datasource.DataSourceTransactionManager(admin.getDataSource());
        new org.springframework.transaction.support.TransactionTemplate(txMgr).executeWithoutResult(status -> {
            status.setRollbackOnly();
            admin.update("update users set mfa_secret=? where id=?", factors.seal(unresolvedUser, TOTP_SECRET), unresolvedUser);
            for (UUID site : List.of(branchA1, branchA2, branchA3)) {
                UUID unresolvedBranch = addBranchMember(orgA, site, UUID.fromString(unresolved));
                admin.update("insert into role_grants values(?,?,?,?)", orgA, site, unresolvedBranch, ownerRole);
            }
            admin.queryForMap("select access_ensure_last_admin(?)", orgA);
            admin.update("update memberships set active=false where id in (?,?)", ownerMember, restrictedAdminMember);
            var ex = assertThrows(org.springframework.dao.DataAccessException.class, () ->
                admin.queryForObject("select access_ensure_last_admin(?)", Object.class, orgA));
            assertTrue(String.valueOf(ex.getMessage()).contains("LAST_EFFECTIVE_ADMIN"),
                "Expected LAST_EFFECTIVE_ADMIN, got: " + ex.getMessage());
        });

        // 13. Concurrent role edit race: exactly one succeeds, one gets 409!
        var pool = Executors.newFixedThreadPool(2);
        try {
            String roleToRace = deskRoleId;
            Callable<Integer> r1 = () -> ownerFresh.put("access/roles/" + roleToRace, UUID.randomUUID(), Map.of(
                "expectedVersion", 1, "name", "Race One",
                "permissionCodes", List.of("workspace.read", "patient.read"),
                "protectedMode", false, "reason", "Race 1")).statusCode();
            Callable<Integer> r2 = () -> ownerFresh.put("access/roles/" + roleToRace, UUID.randomUUID(), Map.of(
                "expectedVersion", 1, "name", "Race Two",
                "permissionCodes", List.of("workspace.read", "patient.read"),
                "protectedMode", false, "reason", "Race 2")).statusCode();
            List<Integer> outcomes = new ArrayList<>();
            for (var f : pool.invokeAll(List.of(r1, r2))) outcomes.add(f.get());
            Collections.sort(outcomes);
            assertEquals(List.of(200, 409), outcomes, "Concurrent role edits must produce one 200 and one 409");
        } finally {
            pool.shutdownNow();
        }

        // 14. Cross-tenant isolation: Tenant B sees zero Org A roles, history, or effective access!
        var foreignSession = login("d7-tenant-b.test", "foreign-" + suffix, true, branchB1);
        assertEquals(404, foreignSession.get("access/employees/" + emp1Member + "/effective").statusCode());
        assertEquals(404, foreignSession.get("access/roles/" + deskRoleId + "/impact").statusCode());
        JsonNode foreignHistory = expectJsonArray(foreignSession.get("access/history?limit=50"), 200, "foreign history");
        assertTrue(foreignHistory.isEmpty());
        verifyInterruptedCutover(orgB, branchB1, foreignOwnerMember, foreignOwnerRole, foreignOwner,
            "foreign-" + suffix, hash);

        // 15. Audit history & database least-privilege checks (audit_events & D-7 tables stay private to lab_runtime!)
        JsonNode history = expectJsonArray(ownerFresh.get("access/history?limit=50"), 200, "org A history");
        assertTrue(history.size() >= 6, "Expected >= 6 audit events, got " + history.size());
        assertFalse(history.toString().contains(PASSWORD), "Audit must never contain passwords");
        for (String table : List.of("access_people", "access_assignment_scopes",
                "employee_permission_grants", "employee_permission_restrictions")) {
            for (String priv : List.of("SELECT", "INSERT", "UPDATE", "DELETE")) {
                assertFalse(Boolean.TRUE.equals(admin.queryForObject(
                    "select has_table_privilege('lab_runtime', ?, ?)", Boolean.class, table, priv)),
                    "lab_runtime must have zero " + priv + " on " + table);
            }
        }
        assertFalse(Boolean.TRUE.equals(admin.queryForObject(
            "select has_table_privilege('lab_runtime', 'audit_events', 'SELECT')", Boolean.class)));
        try (var conn = java.sql.DriverManager.getConnection(url, "lab_runtime", runtimePassword);
             var ps = conn.prepareStatement("select * from access_change_history(null, null, 20)")) {
            assertEquals("42501", assertThrows(java.sql.SQLException.class, ps::executeQuery).getSQLState());
        }
    }

    private void verifyInterruptedCutover(UUID org, UUID branch, UUID member, UUID ownerRole, UUID ownerUser,
                                          String login, String hash) throws Exception {
        String host = "d7-tenant-b.test";
        var originalPerson = admin.queryForObject(
            "select person_id from access_people where organization_id=? and membership_id=?", UUID.class, org, member);
        var targetUser = admin.queryForObject("insert into users(password_hash) values(?) returning id", UUID.class, hash);
        var target = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name)
            values(?,?,'recovery-staff','Synthetic recovery staff') returning id
            """, UUID.class, org, targetUser);
        var bm = addBranchMember(org, branch, target);
        var role = admin.queryForObject("insert into roles(organization_id,name) values(?,'Recovery role') returning id",
            UUID.class, org);
        admin.update("""
            insert into role_permissions select ?,?,id from permissions where code in ('workspace.read','patient.create')
            """, org, role);
        admin.update("insert into role_grants values(?,?,?,?)", org, branch, bm, role);
        admin.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",
            org, target, ownerRole);
        admin.update("update users set last_step=0 where id=?", ownerUser);
        var legacy = login(host, login, true, branch);
        assertEquals(403, legacy.send("PATCH", "/api/v1/employees/" + target, Map.of(
            "expectedVersion", 0, "active", false), legacy.revision, UUID.randomUUID()).statusCode(),
            "branch exercise rights alone cannot edit employee with organization-role grants");

        UUID scope = addScope(org, member, branch, "patient.create", "RESTRICT", UUID.randomUUID(), UUID.randomUUID());
        UUID grantScope = addScope(org, member, null, "package.read", "GRANT", UUID.randomUUID(), UUID.randomUUID());
        UUID revokeScope = addScope(org, member, null, "package.read", "REVOKE", UUID.randomUUID(), UUID.randomUUID());
        admin.update("""
            insert into employee_permission_restrictions
              (id,organization_id,membership_id,branch_id,code,created_by,reason,authority_id)
            values(gen_random_uuid(),?,?,?,'patient.create',?,?,?)
            """, org, target, branch, ownerUser, "Synthetic recovery restriction", scope);
        // Record a previously revoked capability; recovery must preserve its inactive state.
        admin.update("""
            insert into employee_permission_grants
             (id,organization_id,membership_id,code,active,granted_by,authority_id,reason,
              revoked_at,revoked_by,revoke_authority_id,revoke_reason)
            values(gen_random_uuid(),?,?,'package.read',false,?,?,'Synthetic grant',now(),?,?,'Synthetic revocation')
            """, org, target, ownerUser, grantScope, ownerUser, revokeScope);

        long version = admin.queryForObject("select authorization_version from organizations where id=?", Long.class, org);
        assertThrows(IllegalArgumentException.class,
            () -> AccessOnboardingFixture.interruptEnable(admin, host, member, originalPerson));
        assertFalse(admin.queryForObject("select bounded_assignment_active(?)", Boolean.class, org));
        assertEquals(version, admin.queryForObject("select authorization_version from organizations where id=?", Long.class, org));
        assertEquals(401, legacy.get("me").statusCode());
        admin.update("update users set last_step=0 where id=?", ownerUser);
        var recovery = login(host, login, true, branch);
        assertEquals(403, recovery.put("employees/" + target + "/roles", UUID.randomUUID(),
            Map.of("expectedVersion", 0, "roleIds", List.of())).statusCode());
        assertEquals(403, recovery.put("roles/" + role, UUID.randomUUID(), Map.of(
            "expectedVersion", 0, "name", "Partial role edit", "permissionCodes", List.of("workspace.read"))).statusCode());
        var staff = login(host, "recovery-staff", false, branch);
        assertEquals(403, staff.post("patients", UUID.randomUUID(), Map.of(
            "fullName", "Denied during recovery", "birthDate", "1990-01-01", "contacts", List.of())).statusCode());
        assertEquals(403, staff.get("catalog/package-drafts").statusCode());
        assertEquals(0L, admin.queryForObject("select version from roles where id=?", Long.class, role));
        AccessOnboardingFixture.bind(admin, host, member, originalPerson, true);
        assertEquals(401, staff.get("me").statusCode());
        var recoveredStaff = login(host, "recovery-staff", false, branch);
        assertEquals(403, recoveredStaff.post("patients", UUID.randomUUID(), Map.of(
            "fullName", "Denied after recovery", "birthDate", "1990-01-01", "contacts", List.of())).statusCode());
        assertEquals(403, recoveredStaff.get("catalog/package-drafts").statusCode());
    }

    private void bindPerson(UUID org, UUID member, UUID person) {
        admin.update("insert into access_people(organization_id,membership_id,person_id,evidence_ref) values(?,?,?,?)",
            org, member, person, UUID.randomUUID());
    }

    private UUID addBranchMember(UUID org, UUID branch, UUID member) {
        return admin.queryForObject(
            "insert into branch_memberships(organization_id,branch_id,membership_id) values(?,?,?) returning id",
            UUID.class, org, branch, member);
    }

    private UUID addScope(UUID org, UUID adminMember, UUID branch, String code, String action, UUID op, UUID ev) {
        UUID id = UUID.randomUUID();
        admin.update("""
            insert into access_assignment_scopes(
                organization_id,id,administrator_id,branch_id,code,action,enabled,operator_ref,evidence_ref,reason
            ) values(?,?,?,?,?,?,true,?,?,?)
            """, org, id, adminMember, branch, code, action, op, ev, "Synthetic D-7 test scope");
        return id;
    }

    private static JsonNode findById(JsonNode arr, String id) {
        for (JsonNode n : arr) if (id.equals(n.get("id").asText())) return n;
        throw new AssertionError("Missing id " + id);
    }

    private static JsonNode findPerm(JsonNode detail, String code) {
        for (JsonNode n : detail.get("permissions")) if (code.equals(n.get("code").asText())) return n;
        throw new AssertionError("Missing permission " + code);
    }

    private static JsonNode expectJsonObject(HttpResponse<String> resp, int status, String label) {
        assertEquals(status, resp.statusCode(), label + " status: " + resp.body());
        JsonNode node = JSON.readTree(resp.body());
        assertTrue(node.isObject(), label + " expected JSON object: " + resp.body());
        return node;
    }

    private static JsonNode expectJsonArray(HttpResponse<String> resp, int status, String label) {
        assertEquals(status, resp.statusCode(), label + " status: " + resp.body());
        JsonNode node = JSON.readTree(resp.body());
        assertTrue(node.isArray(), label + " expected JSON array: " + resp.body());
        return node;
    }

    private static JsonNode expectProblem(HttpResponse<String> resp, int status, String label) {
        assertEquals(status, resp.statusCode(), label + " status: " + resp.body());
        assertTrue(resp.headers().firstValue("Content-Type").orElse("").contains("application/problem+json"),
            label + " expected RFC 9457 Content-Type");
        JsonNode node = JSON.readTree(resp.body());
        assertTrue(node.isObject() && node.has("code"), label + " expected ProblemDetail with code: " + resp.body());
        return node;
    }

    private Session login(String host, String login, boolean withTotp, UUID selectBranch) throws Exception {
        var client = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
        int port = server.getWebServer().getPort();
        var s = new Session(client, port, host);
        var loginBody = new LinkedHashMap<String, Object>();
        loginBody.put("login", login);
        loginBody.put("password", PASSWORD);
        if (withTotp) loginBody.put("otp", Factors.code(TOTP_SECRET, Instant.now().getEpochSecond() / 30));
        var resp = s.send("POST", "/api/v1/auth/login", loginBody, null, null);
        assertEquals(200, resp.statusCode(), "Login failed for " + login + ": " + resp.body());
        JsonNode node = JSON.readTree(resp.body());
        s.revision = node.get("contextRevision").asText();
        if (node.get("branchId").isNull() && selectBranch != null) {
            String memberId = "";
            for (JsonNode sc : node.get("scopes")) {
                if (sc.get("branchId").asText().equals(selectBranch.toString())) {
                    memberId = sc.get("membershipId").asText();
                    break;
                }
            }
            var ctxResp = s.send("POST", "/api/v1/context",
                Map.of("membershipId", memberId, "branchId", selectBranch.toString()), s.revision, null);
            assertEquals(200, ctxResp.statusCode());
            s.revision = JSON.readTree(ctxResp.body()).get("contextRevision").asText();
            if (withTotp) {
                long nextStep = Instant.now().getEpochSecond() / 30 + 1;
                var reauth = s.send("POST", "/api/v1/auth/reauth",
                    Map.of("password", PASSWORD, "otp", Factors.code(TOTP_SECRET, nextStep)), s.revision, null);
                assertEquals(200, reauth.statusCode(), "Reauth failed: " + reauth.body());
                s.revision = JSON.readTree(reauth.body()).get("contextRevision").asText();
            }
        }
        return s;
    }

    private static String randomHex() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static final class Session {
        final HttpClient client;
        final int port;
        final String host;
        String revision;

        Session(HttpClient client, int port, String host) {
            this.client = client;
            this.port = port;
            this.host = host;
        }

        HttpResponse<String> get(String path) throws Exception {
            return send("GET", "/api/v1/" + path, null, revision, null);
        }

        HttpResponse<String> post(String path, UUID key, Object body) throws Exception {
            return send("POST", "/api/v1/" + path, body, revision, key);
        }

        HttpResponse<String> put(String path, UUID key, Object body) throws Exception {
            return send("PUT", "/api/v1/" + path, body, revision, key);
        }

        HttpResponse<String> send(String method, String path, Object body, String rev, UUID key) throws Exception {
            var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .header("Host", host);
            if (rev != null) builder.header("X-Context-Revision", rev);
            if (key != null) builder.header("Idempotency-Key", key.toString());
            if (!"GET".equals(method)) {
                var csrfResp = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/auth/csrf"))
                    .header("Host", host).GET().build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, csrfResp.statusCode(), "CSRF fetch failed: " + csrfResp.body());
                String csrf = JSON.readTree(csrfResp.body()).get("token").asText();
                builder.header("X-CSRF-TOKEN", csrf).header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
            } else {
                builder.GET();
            }
            return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        }
    }
}
