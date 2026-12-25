package com.labbuddy;

import com.labbuddy.audit.repository.AuditRepository;
import com.labbuddy.identity.security.Factors;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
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
 * Real Spring Boot + PostgreSQL HTTP integration suite for V33 Commercial Draft Masters:
 * Price Master, Package Master (independent of price.read), Discount Master (maxOverrideValue),
 * Employee Discount Restrictions (fresh TOTP MFA + self-relaxation guard), CSRF, idempotency,
 * concurrent conflicts, cross-tenant isolation, and explicit audit target_scope.
 */
class CommercialMastersApiTest {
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
        admin = new JdbcTemplate(new DriverManagerDataSource(url, "lab_migrator", migrationPassword));

        server = (ServletWebServerApplicationContext) new SpringApplicationBuilder(LabBuddyApplication.class)
            .initializers(ctx -> ctx.getEnvironment().getPropertySources().addFirst(
                new org.springframework.core.env.MapPropertySource("commercialApiTest", Map.of(
                    "IDENTITY_DB_PASSWORD", identityPassword,
                    "AUTH_KEY", authKey,
                    "COOKIE_SECURE", "false",
                    "LOGO_DIRECTORY", "target/test-logos-commercial",
                    "spring.datasource.url", url,
                    "spring.datasource.username", "lab_runtime",
                    "spring.datasource.password", runtimePassword))))
            .run("--server.port=0", "--server.address=127.0.0.1", "--springdoc.api-docs.enabled=true",
                "--spring.datasource.hikari.maximum-pool-size=2");
    }

    @AfterAll
    static void stop() {
        if (server != null) server.close();
        if (database != null) database.stop();
    }

    @Test
    void auditRepositoryRejectsInvalidTargetScope() {
        var repo = new AuditRepository(admin);
        assertThrows(IllegalArgumentException.class, () ->
            repo.insertWithChanges(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "GLOBAL", "TEST", "test", UUID.randomUUID(), UUID.randomUUID(), "{}"));
    }

    @Test
    void commercialDraftWorkflowsEnforcePermissionsMfaIsolationConcurrencyAndAudit() throws Exception {
        var factors = new Factors(authKey);
        String hash = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(PASSWORD);
        String suffix = UUID.randomUUID().toString().substring(0, 6);

        // Tenant A with two branches
        UUID orgA = admin.queryForObject(
            "insert into organizations(name,hostname) values(?, '127.0.0.1') returning id",
            UUID.class, "Commercial Lab A " + suffix);
        UUID branchA1 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site A1') returning id", UUID.class, orgA);
        UUID branchA2 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site A2') returning id", UUID.class, orgA);

        // Full commercial admin in Org A (MFA enrolled)
        UUID adminUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            adminUser, hash, factors.seal(adminUser, TOTP_SECRET));
        UUID adminMember = seedMember(orgA, adminUser, "comm-admin-" + suffix, "Commercial Admin", branchA1,
            List.of("workspace.read", "employee.manage", "price.read", "price.manage",
                    "discount.read", "discount.manage", "discount.restrict", "package.read"), true);
        grantBranch(orgA, branchA2, adminMember, List.of("workspace.read", "price.read", "price.manage"));
        grantOrg(orgA, adminMember, List.of("catalog.read", "catalog.manage", "price.read", "price.manage",
            "discount.read", "discount.manage", "discount.restrict", "package.read", "package.manage"), true);

        // Package-only user (NO price.read, NO catalog.manage)
        UUID pkgUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", pkgUser, hash);
        UUID pkgMember = seedMember(orgA, pkgUser, "pkg-only-" + suffix, "Package Composer", branchA1,
            List.of("workspace.read"), false);
        grantOrg(orgA, pkgMember, List.of("package.read", "package.manage"), false);

        // Catalog-only user (NO price/package/discount permissions)
        UUID catUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", catUser, hash);
        UUID catMember = seedMember(orgA, catUser, "cat-only-" + suffix, "Catalog Only", branchA1,
            List.of("workspace.read", "catalog.read"), false);

        // Branch-only price manager without org grant
        UUID brUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            brUser, hash, factors.seal(brUser, TOTP_SECRET));
        seedMember(orgA, brUser, "br-price-" + suffix, "Branch Price Mgr", branchA1,
            List.of("workspace.read", "price.read", "price.manage"), true);

        // Target employee (separate person) for discount restriction test
        UUID targetUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", targetUser, hash);
        UUID targetMember = seedMember(orgA, targetUser, "cashier-" + suffix, "Cashier", branchA1,
            List.of("workspace.read"), false);

        // Branch-only discount readers (Site A1 vs Site A2) for discount audit branch-isolation verification
        UUID brDiscA1User = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", brDiscA1User, hash);
        seedMember(orgA, brDiscA1User, "br-disc-a1-" + suffix, "Branch A1 Disc Reader", branchA1,
            List.of("workspace.read", "discount.read"), false);
        UUID brDiscA2User = UUID.randomUUID();
        admin.update("insert into users(id,password_hash) values(?,?)", brDiscA2User, hash);
        seedMember(orgA, brDiscA2User, "br-disc-a2-" + suffix, "Branch A2 Disc Reader", branchA2,
            List.of("workspace.read", "discount.read"), false);

        // Tenant B (separate org) with commercial admin to verify cross-tenant isolation
        UUID orgB = admin.queryForObject(
            "insert into organizations(name,hostname) values(?, 'tenant-b.test') returning id",
            UUID.class, "Foreign Lab B " + suffix);
        UUID branchB1 = admin.queryForObject(
            "insert into branches(organization_id,name) values(?,'Site B1') returning id", UUID.class, orgB);
        UUID foreignUser = UUID.randomUUID();
        admin.update("insert into users(id,password_hash,mfa_secret) values(?,?,?)",
            foreignUser, hash, factors.seal(foreignUser, TOTP_SECRET));
        UUID foreignMember = seedMember(orgB, foreignUser, "foreign-admin-" + suffix, "Foreign Admin", branchB1,
            List.of("workspace.read", "price.read", "discount.read", "package.read"), true);
        grantOrg(orgB, foreignMember, List.of("price.read", "price.manage", "discount.read", "discount.manage",
            "package.read", "package.manage", "catalog.read", "catalog.manage"), true);

        // Login as Commercial Admin in Org A (Site A1) with real TOTP
        var adminSession = login("127.0.0.1", "comm-admin-" + suffix, true, branchA1);
        assertEquals(200, adminSession.get("catalog/departments", null).statusCode());

        // Seed 1 dept + 2 inactive tests + 2 clinical draft revisions via HTTP
        var dept = adminSession.post("catalog/departments", UUID.randomUUID(),
            Map.of("code", "SYN", "name", "Synthetic Dept"));
        String deptId = expectJsonObject(dept, 201, "create dept").get("id").asText();

        var test1 = adminSession.post("catalog/tests", UUID.randomUUID(),
            Map.of("code", "SYN1", "name", "Synthetic One", "departmentId", deptId));
        var test2 = adminSession.post("catalog/tests", UUID.randomUUID(),
            Map.of("code", "SYN2", "name", "Synthetic Two", "departmentId", deptId));
        String test1Id = expectJsonObject(test1, 201, "create test1").get("id").asText();
        String test2Id = expectJsonObject(test2, 201, "create test2").get("id").asText();
        String defRev1 = expectJsonObject(adminSession.post("catalog/tests/" + test1Id + "/drafts", UUID.randomUUID(),
            draftPayload("Synthetic One", deptId)), 201, "test1 draft v1").get("id").asText();
        String defRev1v2 = expectJsonObject(adminSession.post("catalog/tests/" + test1Id + "/drafts", UUID.randomUUID(),
            draftPayloadV2("Synthetic One", deptId)), 201, "test1 draft v2").get("id").asText();
        String defRev2 = expectJsonObject(adminSession.post("catalog/tests/" + test2Id + "/drafts", UUID.randomUUID(),
            draftPayload("Synthetic Two", deptId)), 201, "test2 draft v1").get("id").asText();

        // 1. Catalog-only user denied ALL commercial draft endpoints
        var catSession = login("127.0.0.1", "cat-only-" + suffix, false, branchA1);
        assertEquals(403, catSession.get("catalog/price-drafts/schedules", null).statusCode());
        assertEquals(403, catSession.get("catalog/package-drafts", null).statusCode());
        assertEquals(403, catSession.get("billing/discount-drafts", null).statusCode());

        // 2. Package-only user creates package (no price.read, no catalog.manage needed!), duplicate test rejected!
        var pkgSession = login("127.0.0.1", "pkg-only-" + suffix, false, branchA1);
        var avail = pkgSession.get("catalog/package-drafts/available-tests", null);
        JsonNode availJson = expectJsonArray(avail, 200, "available-tests");
        assertEquals(2, availJson.size());

        // Duplicate test identity across two DIFFERENT revisions -> 409!
        var dupTestResp = pkgSession.post("catalog/package-drafts", UUID.randomUUID(), Map.of(
            "kind", "PACKAGE", "code", "DUPPKG", "name", "Dup Test", "reason", "Should fail",
            "definitionRevisions", List.of(defRev1, defRev1v2)));
        assertEquals("COMPOSITION_DUPLICATE_TEST",
            expectProblem(dupTestResp, 409, "duplicate test in package").get("code").asText());

        UUID pkgKey = UUID.randomUUID();
        var pkgCreated = pkgSession.post("catalog/package-drafts", pkgKey, Map.of(
            "kind", "PACKAGE", "code", "SYN_PKG", "name", "Synthetic Package", "reason", "Initial package",
            "definitionRevisions", List.of(defRev1, defRev2)));
        JsonNode pkgCreatedJson = expectJsonObject(pkgCreated, 201, "create package");
        String pkgGroupId = pkgCreatedJson.get("groupId").asText();
        String pkgRevId = pkgCreatedJson.get("id").asText();
        // Idempotent replay returns same ID
        var pkgReplay = pkgSession.post("catalog/package-drafts", pkgKey, Map.of(
            "kind", "PACKAGE", "code", "SYN_PKG", "name", "Synthetic Package", "reason", "Initial package",
            "definitionRevisions", List.of(defRev1, defRev2)));
        assertEquals(pkgRevId, expectJsonObject(pkgReplay, 201, "package replay").get("id").asText());
        // Package-only user cannot read prices!
        assertEquals(403, pkgSession.get("catalog/price-drafts/schedules", null).statusCode());

        // 3. Price Master: category, org default, bulk revision, replay, conflict, branch override
        var catCreated = adminSession.post("catalog/price-drafts/categories", UUID.randomUUID(),
            Map.of("kind", "CUSTOMER", "code", "WALK", "name", "Walk-in"));
        String catId = expectJsonObject(catCreated, 201, "create price category").get("id").asText();

        // Branch-only price manager CANNOT create org-default schedule!
        var brSession = login("127.0.0.1", "br-price-" + suffix, true, branchA1);
        assertEquals(403, brSession.post("catalog/price-drafts/schedules", UUID.randomUUID(), Map.of(
            "code", "NOORG", "name", "No org", "categoryKind", "CUSTOMER", "categoryId", catId, "currency", "SYN")).statusCode());

        var orgSched = adminSession.post("catalog/price-drafts/schedules", UUID.randomUUID(), Map.of(
            "code", "ORG_SYN", "name", "Org Default", "categoryKind", "CUSTOMER", "categoryId", catId, "currency", "SYN"));
        String orgListId = expectJsonObject(orgSched, 201, "create org schedule").get("listId").asText();

        var orgBulk1 = adminSession.post("catalog/price-drafts/schedules/" + orgListId + "/revisions", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "currency", "SYN",
            "effectiveFrom", "2027-01-01T00:00:00Z", "effectiveUntil", "2027-12-31T00:00:00Z",
            "reason", "Initial org draft rates", "categoryKind", "CUSTOMER", "categoryId", catId,
            "eligibleBranches", List.of(branchA1.toString()),
            "testEntries", List.of(Map.of("definitionRevision", defRev1, "amount", "100.2500"),
                                   Map.of("definitionRevision", defRev2, "amount", "50.0000")),
            "packageEntries", List.of(Map.of("packageRevision", pkgRevId, "amount", "130.0000"))));
        String orgPriceRevId = expectJsonObject(orgBulk1, 201, "org bulk rev 1").get("id").asText();

        // Stale revision conflict (expectedRevision = 0 again) -> 409
        var stale = adminSession.post("catalog/price-drafts/schedules/" + orgListId + "/revisions", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "currency", "SYN",
            "effectiveFrom", "2027-01-01T00:00:00Z", "effectiveUntil", "2027-12-31T00:00:00Z",
            "reason", "Stale write", "categoryKind", "CUSTOMER", "categoryId", catId,
            "eligibleBranches", List.of(branchA1.toString()),
            "testEntries", List.of(Map.of("definitionRevision", defRev1, "amount", "101.00")),
            "packageEntries", List.of()));
        expectProblem(stale, 409, "stale price revision");

        // Package preview shows pricesVisible=false for package-only user and pricesVisible=true for admin!
        JsonNode pkgOnlyPreview = expectJsonObject(
            pkgSession.get("catalog/package-drafts/revisions/" + pkgRevId + "/preview", null), 200, "pkg-only preview");
        assertFalse(pkgOnlyPreview.get("pricesVisible").asBoolean());
        assertTrue(pkgOnlyPreview.get("proposedPrices").isArray());
        assertEquals(0, pkgOnlyPreview.get("proposedPrices").size());
        JsonNode adminPreview = expectJsonObject(
            adminSession.get("catalog/package-drafts/revisions/" + pkgRevId + "/preview", null), 200, "admin preview");
        assertTrue(adminPreview.get("pricesVisible").asBoolean());
        assertTrue(adminPreview.get("proposedPrices").isArray());
        assertEquals(1, adminPreview.get("proposedPrices").size());
        JsonNode pkgPriceAmount = adminPreview.get("proposedPrices").get(0).get("amount");
        assertTrue(pkgPriceAmount.isTextual(), "Package proposed price must serialize as plain decimal string");
        assertEquals("130.0000", pkgPriceAmount.asText());

        // Branch override at eligible Site A1 succeeds and compare shows OVERRIDDEN vs INHERITED
        var brSched = adminSession.post("catalog/price-drafts/schedules", UUID.randomUUID(), Map.of(
            "code", "BR1_SYN", "name", "Site A1 Override", "branchId", branchA1.toString(),
            "categoryKind", "CUSTOMER", "categoryId", catId, "currency", "SYN"));
        String brListId = expectJsonObject(brSched, 201, "create branch schedule").get("listId").asText();
        var brBulk1 = adminSession.post("catalog/price-drafts/schedules/" + brListId + "/revisions", UUID.randomUUID(), Map.ofEntries(
            Map.entry("expectedRevision", 0), Map.entry("currency", "SYN"),
            Map.entry("effectiveFrom", "2027-02-01T00:00:00Z"), Map.entry("effectiveUntil", "2027-06-01T00:00:00Z"),
            Map.entry("reason", "Site A1 override"), Map.entry("categoryKind", "CUSTOMER"), Map.entry("categoryId", catId),
            Map.entry("parentRevision", orgPriceRevId), Map.entry("eligibleBranches", List.of()),
            Map.entry("testEntries", List.of(Map.of("definitionRevision", defRev1, "amount", "88.5000"))),
            Map.entry("packageEntries", List.of())));
        String brPriceRevId = expectJsonObject(brBulk1, 201, "branch bulk rev 1").get("id").asText();
        JsonNode compare = expectJsonArray(adminSession.get(
            "catalog/price-drafts/compare?branchId=" + branchA1 + "&orgRevisionId=" + orgPriceRevId + "&branchRevisionId=" + brPriceRevId,
            null), 200, "price compare");
        assertEquals(3, compare.size());
        Map<String, JsonNode> compareByCode = new HashMap<>();
        compare.forEach(row -> compareByCode.put(row.get("itemCode").asText(), row));
        assertEquals("OVERRIDDEN", compareByCode.get("SYN1").get("inheritanceStatus").asText());
        assertTrue(compareByCode.get("SYN1").get("organizationAmount").isTextual());
        assertEquals("100.2500", compareByCode.get("SYN1").get("organizationAmount").asText());
        assertTrue(compareByCode.get("SYN1").get("branchAmount").isTextual());
        assertEquals("88.5000", compareByCode.get("SYN1").get("branchAmount").asText());
        assertEquals("INHERITED", compareByCode.get("SYN2").get("inheritanceStatus").asText());
        assertTrue(compareByCode.get("SYN2").get("organizationAmount").isTextual());
        assertEquals("50.0000", compareByCode.get("SYN2").get("organizationAmount").asText());
        assertEquals("INHERITED", compareByCode.get("SYN_PKG").get("inheritanceStatus").asText());

        // Reversed price effective interval (effectiveUntil <= effectiveFrom) rejected with 422
        var badPriceWindow = adminSession.post("catalog/price-drafts/schedules/" + orgListId + "/revisions", UUID.randomUUID(), Map.of(
            "expectedRevision", 1, "currency", "SYN",
            "effectiveFrom", "2028-06-01T00:00:00Z", "effectiveUntil", "2028-06-01T00:00:00Z",
            "reason", "Invalid zero-length window", "categoryKind", "CUSTOMER", "categoryId", catId,
            "eligibleBranches", List.of(branchA1.toString()),
            "testEntries", List.of(Map.of("definitionRevision", defRev1, "amount", "100.2500")),
            "packageEntries", List.of()));
        expectProblem(badPriceWindow, 422, "invalid price interval");

        // 4. Discount Master: BOUNDED_REPLACEMENT requires maxOverrideValue and rejects override > ceiling
        var discCreated = adminSession.post("billing/discount-drafts", UUID.randomUUID(), Map.ofEntries(
            Map.entry("code", "BND_FIX"), Map.entry("kind", "FIXED_AMOUNT"), Map.entry("name", "Bounded Fix"),
            Map.entry("active", true), Map.entry("maxValue", "50.00"), Map.entry("maxOverrideValue", "120.00"),
            Map.entry("unit", "SYN"), Map.entry("overrideMode", "BOUNDED_REPLACEMENT"),
            Map.entry("requiresReason", true), Map.entry("requiresApprovalRef", false), Map.entry("allowManualEntry", true),
            Map.entry("effectiveFrom", "2027-01-01T00:00:00Z"), Map.entry("effectiveUntil", "2027-12-31T00:00:00Z"),
            Map.entry("eligibleBranches", List.of(branchA1.toString())), Map.entry("reason", "Initial bounded policy")));
        JsonNode discCreatedJson = expectJsonObject(discCreated, 201, "create discount");
        String discId = discCreatedJson.get("definitionId").asText();
        String discOrgRev = discCreatedJson.get("id").asText();

        // Reversed discount interval rejected with 422
        var badDiscWindow = adminSession.post("billing/discount-drafts", UUID.randomUUID(), Map.ofEntries(
            Map.entry("code", "BAD_WIN"), Map.entry("kind", "FIXED_AMOUNT"), Map.entry("name", "Bad Window"),
            Map.entry("active", true), Map.entry("maxValue", "10.00"),
            Map.entry("unit", "SYN"), Map.entry("overrideMode", "LOCKED"),
            Map.entry("requiresReason", true), Map.entry("requiresApprovalRef", false), Map.entry("allowManualEntry", true),
            Map.entry("effectiveFrom", "2029-05-01T00:00:00Z"), Map.entry("effectiveUntil", "2029-04-30T00:00:00Z"),
            Map.entry("eligibleBranches", List.of()), Map.entry("reason", "Reversed window")));
        expectProblem(badDiscWindow, 422, "reversed discount interval");

        // Sub-micro plain decimal values preserve exact string scale (never scientific notation like 1E-7)
        var microDisc = adminSession.post("billing/discount-drafts", UUID.randomUUID(), Map.ofEntries(
            Map.entry("code", "MICRO_FIX"), Map.entry("kind", "FIXED_AMOUNT"), Map.entry("name", "Micro Fixed"),
            Map.entry("active", true), Map.entry("maxValue", "0.0000001"), Map.entry("maxOverrideValue", "0.0000005"),
            Map.entry("unit", "SYN"), Map.entry("overrideMode", "BOUNDED_REPLACEMENT"),
            Map.entry("requiresReason", true), Map.entry("requiresApprovalRef", false), Map.entry("allowManualEntry", true),
            Map.entry("effectiveFrom", "2029-01-01T00:00:00Z"), Map.entry("effectiveUntil", "2030-01-01T00:00:00Z"),
            Map.entry("eligibleBranches", List.of(branchA1.toString())), Map.entry("reason", "Plain decimal precision")));
        String microDiscId = expectJsonObject(microDisc, 201, "create micro discount").get("definitionId").asText();
        var microListResp = adminSession.get("billing/discount-drafts?page=0&size=50", null);
        JsonNode microListJson = expectJsonObject(microListResp, 200, "list discounts with micro");
        assertTrue(microListResp.body().contains("\"0.0000001\""), "Raw JSON must contain plain 0.0000001: " + microListResp.body());
        assertTrue(microListResp.body().contains("\"0.0000005\""), "Raw JSON must contain plain 0.0000005: " + microListResp.body());
        assertFalse(microListResp.body().contains("1E-7") || microListResp.body().contains("5E-7"),
            "Raw JSON must not emit scientific notation: " + microListResp.body());
        JsonNode bndItem = null;
        JsonNode microItem = null;
        for (JsonNode item : microListJson.get("items")) {
            if (discId.equals(item.get("definitionId").asText())) bndItem = item;
            if (microDiscId.equals(item.get("definitionId").asText())) microItem = item;
        }
        assertNotNull(bndItem);
        assertTrue(bndItem.get("orgMaxValue").isTextual() && "50.00".equals(bndItem.get("orgMaxValue").asText()));
        assertTrue(bndItem.get("maxOverrideValue").isTextual() && "120.00".equals(bndItem.get("maxOverrideValue").asText()));
        assertNotNull(microItem);
        assertTrue(microItem.get("orgMaxValue").isTextual() && "0.0000001".equals(microItem.get("orgMaxValue").asText()));
        assertTrue(microItem.get("maxOverrideValue").isTextual() && "0.0000005".equals(microItem.get("maxOverrideValue").asText()));
        assertEquals(Instant.parse("2029-01-01T00:00:00Z"), Instant.parse(microItem.get("effectiveFrom").asText()));
        assertEquals(Instant.parse("2030-01-01T00:00:00Z"), Instant.parse(microItem.get("effectiveUntil").asText()));

        // Exceeding org maxOverrideValue (125 > 120) rejected!
        var tooHigh = adminSession.post("billing/discount-drafts/" + discId + "/revisions", UUID.randomUUID(), Map.ofEntries(
            Map.entry("expectedRevision", 0), Map.entry("branchId", branchA1.toString()),
            Map.entry("parentRevision", discOrgRev), Map.entry("name", "Too high"),
            Map.entry("active", true), Map.entry("maxValue", "125.00"), Map.entry("unit", "SYN"),
            Map.entry("overrideMode", "LOCKED"), Map.entry("requiresReason", true),
            Map.entry("requiresApprovalRef", false), Map.entry("allowManualEntry", true),
            Map.entry("effectiveFrom", "2027-02-01T00:00:00Z"), Map.entry("effectiveUntil", "2027-06-01T00:00:00Z"),
            Map.entry("eligibleBranches", List.of()), Map.entry("reason", "Exceeds ceiling")));
        assertEquals("DISCOUNT_OVERRIDE_EXCEEDS_ORG_CEILING",
            expectProblem(tooHigh, 422, "discount exceeds ceiling").get("code").asText());

        // Within ceiling (100 <= 120) succeeds
        var brDisc = adminSession.post("billing/discount-drafts/" + discId + "/revisions", UUID.randomUUID(), Map.ofEntries(
            Map.entry("expectedRevision", 0), Map.entry("branchId", branchA1.toString()),
            Map.entry("parentRevision", discOrgRev), Map.entry("name", "Branch allowed"),
            Map.entry("active", true), Map.entry("maxValue", "100.00"), Map.entry("unit", "SYN"),
            Map.entry("overrideMode", "LOCKED"), Map.entry("requiresReason", true),
            Map.entry("requiresApprovalRef", false), Map.entry("allowManualEntry", true),
            Map.entry("effectiveFrom", "2027-02-01T00:00:00Z"), Map.entry("effectiveUntil", "2027-06-01T00:00:00Z"),
            Map.entry("eligibleBranches", List.of()), Map.entry("reason", "Within ceiling")));
        String brDiscRevId = expectJsonObject(brDisc, 201, "branch discount override").get("id").asText();

        // 5. Employee discount restrictions: self-target blocked; fresh TOTP required; add + revoke succeed!
        var selfAttempt = adminSession.post("billing/discount-drafts/" + discId + "/restrictions", UUID.randomUUID(), Map.ofEntries(
            Map.entry("membershipId", adminMember.toString()), Map.entry("branchId", branchA1.toString()),
            Map.entry("operationCode", "discount.apply"), Map.entry("fieldName", "maxValue"),
            Map.entry("kind", "CEILING"), Map.entry("ceiling", "10.00"), Map.entry("unit", "SYN"),
            Map.entry("validFrom", "2027-01-01T00:00:00Z"), Map.entry("approvedChangeRef", UUID.randomUUID().toString()),
            Map.entry("reason", "Self attempt")));
        assertEquals("SELF_TARGET_FORBIDDEN",
            expectProblem(selfAttempt, 403, "self restriction attempt").get("code").asText());

        var resAdded = adminSession.post("billing/discount-drafts/" + discId + "/restrictions", UUID.randomUUID(), Map.ofEntries(
            Map.entry("membershipId", targetMember.toString()), Map.entry("branchId", branchA1.toString()),
            Map.entry("operationCode", "discount.apply"), Map.entry("fieldName", "maxValue"),
            Map.entry("kind", "CEILING"), Map.entry("ceiling", "15.00"), Map.entry("unit", "SYN"),
            Map.entry("validFrom", "2026-01-01T00:00:00Z"), Map.entry("approvedChangeRef", UUID.randomUUID().toString()),
            Map.entry("reason", "Cashier ceiling")));
        String restrictionId = expectJsonObject(resAdded, 201, "add restriction").get("id").asText();

        JsonNode resList = expectJsonArray(
            adminSession.get("billing/discount-drafts/restrictions?definitionId=" + discId, null), 200, "list restrictions");
        assertEquals(1, resList.size());
        assertTrue(resList.get(0).get("ceiling").isTextual(), "Restriction ceiling must serialize as plain decimal string");
        assertEquals("15.00", resList.get(0).get("ceiling").asText());
        assertEquals(Instant.parse("2026-01-01T00:00:00Z"), Instant.parse(resList.get(0).get("validFrom").asText()));

        // Effective preview evaluates branch override (100) at 2027-03-01 and active restriction (15) at clock.instant() -> 15!
        var eff = adminSession.post("billing/discount-drafts/" + discId + "/preview", null, Map.of(
            "branchId", branchA1.toString(), "orgRevisionId", discOrgRev,
            "branchOverrideRevisionId", brDiscRevId,
            "membershipId", targetMember.toString(), "operationCode", "discount.apply",
            "eventTime", "2027-03-01T00:00:00Z"));
        JsonNode effJson = expectJsonObject(eff, 200, "effective discount preview");
        assertTrue(effJson.has("maxValue") && effJson.get("maxValue").isTextual());
        assertEquals("15.00", effJson.get("maxValue").asText());
        assertTrue(effJson.get("maxOverrideValue").isTextual());
        assertEquals("120.00", effJson.get("maxOverrideValue").asText());

        // Clear totp_verified_at directly to simulate stale MFA -> revoke MUST fail closed with FRESH_MFA_REQUIRED!
        admin.update("update auth_tickets set totp_verified_at = now() - interval '10 minutes' where organization_id=? and totp_verified_revision is not null", orgA);
        var staleMfaRevoke = adminSession.post("billing/discount-drafts/restrictions/" + restrictionId + "/revoke",
            UUID.randomUUID(), Map.of("approvedChangeRef", UUID.randomUUID().toString(), "reason", "Stale MFA"));
        assertEquals("FRESH_MFA_REQUIRED",
            expectProblem(staleMfaRevoke, 403, "stale MFA revoke").get("code").asText());

        // Re-verify fresh TOTP via login + reauth (not merely password!) -> revoke succeeds!
        admin.update("update users set last_step=0 where id=?", adminUser);
        var freshAdmin = login("127.0.0.1", "comm-admin-" + suffix, true, branchA1);
        var revoked = freshAdmin.post("billing/discount-drafts/restrictions/" + restrictionId + "/revoke",
            UUID.randomUUID(), Map.of("approvedChangeRef", UUID.randomUUID().toString(), "reason", "Approved lift"));
        expectJsonObject(revoked, 200, "revoke restriction");

        // Audit events recorded with explicit EMPLOYEE actor_kind and exact target_scope!
        assertTrue(admin.queryForObject("""
            select count(*) from audit_events where organization_id=? and actor_kind='EMPLOYEE'
              and target_scope='ORGANIZATION' and action='PRICE_DRAFT_BULK_STAGED'
            """, Integer.class, orgA) >= 1);
        assertTrue(admin.queryForObject("""
            select count(*) from audit_events where organization_id=? and actor_kind='EMPLOYEE'
              and target_scope='BRANCH' and action='DISCOUNT_BRANCH_OVERRIDE_STAGED'
            """, Integer.class, orgA) >= 1);
        assertTrue(admin.queryForObject("""
            select count(*) from audit_events where organization_id=? and entity_type='discount_restriction'
            """, Integer.class, orgA) >= 2);
        // Discount audit endpoint: authorized org access, invalid limit, unauthorized denial, branch isolation,
        // cross-tenant isolation, and confirmation that audit_events stays write-only for lab_runtime!
        JsonNode auditJson = expectJsonArray(
            freshAdmin.get("billing/discount-drafts/" + discId + "/audit?limit=20", null), 200, "org discount audit");
        assertTrue(auditJson.size() >= 4, "Expected >= 4 discount audit rows, got " + auditJson.size());
        Set<String> orgActions = new HashSet<>();
        auditJson.forEach(n -> orgActions.add(n.get("action").asText()));
        assertTrue(orgActions.containsAll(Set.of(
            "DISCOUNT_DRAFT_CREATED", "DISCOUNT_BRANCH_OVERRIDE_STAGED",
            "DISCOUNT_RESTRICTION_ADDED", "DISCOUNT_RESTRICTION_REVOKED")), "Actions: " + orgActions);
        assertEquals(400, freshAdmin.get("billing/discount-drafts/" + discId + "/audit?limit=0", null).statusCode());
        assertEquals(400, freshAdmin.get("billing/discount-drafts/" + discId + "/audit?limit=101", null).statusCode());

        // Unauthorized callers denied audit projection
        assertEquals(403, catSession.get("billing/discount-drafts/" + discId + "/audit?limit=20", null).statusCode());
        assertEquals(403, pkgSession.get("billing/discount-drafts/" + discId + "/audit?limit=20", null).statusCode());
        assertEquals(403, brSession.get("billing/discount-drafts/" + discId + "/audit?limit=20", null).statusCode());

        // Branch isolation: Branch A2 reader sees ORGANIZATION rows ONLY (zero Branch A1 rows); Branch A1 sees both.
        var brDiscA2Session = login("127.0.0.1", "br-disc-a2-" + suffix, false, branchA2);
        JsonNode a2Audit = expectJsonArray(
            brDiscA2Session.get("billing/discount-drafts/" + discId + "/audit?limit=20", null), 200, "branch A2 audit");
        assertTrue(a2Audit.size() >= 1, "Branch A2 reader must still see org-scoped discount creation event");
        for (JsonNode entry : a2Audit) {
            assertEquals("ORGANIZATION", entry.get("targetScope").asText(),
                "Branch A2 must not receive Branch A1 events: " + entry);
        }
        var brDiscA1Session = login("127.0.0.1", "br-disc-a1-" + suffix, false, branchA1);
        JsonNode a1Audit = expectJsonArray(
            brDiscA1Session.get("billing/discount-drafts/" + discId + "/audit?limit=20", null), 200, "branch A1 audit");
        Set<String> a1Actions = new HashSet<>();
        a1Audit.forEach(n -> a1Actions.add(n.get("action").asText()));
        assertTrue(a1Actions.containsAll(Set.of(
            "DISCOUNT_DRAFT_CREATED", "DISCOUNT_BRANCH_OVERRIDE_STAGED",
            "DISCOUNT_RESTRICTION_ADDED", "DISCOUNT_RESTRICTION_REVOKED")), "A1 actions: " + a1Actions);

        // Database-level privilege checks: zero table/column SELECT on audit_events, no identity/resolver EXECUTE,
        // and un-ticketed / spoofed direct SQL calls to discount_draft_audit fail closed (42501).
        assertFalse(Boolean.TRUE.equals(admin.queryForObject(
            "select has_table_privilege('lab_runtime','audit_events','SELECT')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(admin.queryForObject(
            "select has_any_column_privilege('lab_runtime','audit_events','SELECT')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(admin.queryForObject(
            "select has_function_privilege('lab_identity','discount_draft_audit(uuid,integer)','EXECUTE')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(admin.queryForObject(
            "select has_function_privilege('lab_resolver','discount_draft_audit(uuid,integer)','EXECUTE')", Boolean.class)));
        assertEquals(0, admin.queryForObject(
            "select count(*) from pg_policies where tablename='audit_events' and policyname='discount_audit_read'",
            Integer.class));
        try (var conn = java.sql.DriverManager.getConnection(url, "lab_runtime", runtimePassword);
             var ps = conn.prepareStatement("select * from discount_draft_audit(?, 20)")) {
            ps.setObject(1, UUID.fromString(discId));
            assertEquals("42501", assertThrows(java.sql.SQLException.class, ps::executeQuery).getSQLState());
            conn.setAutoCommit(false);
            try (var spoof = conn.prepareStatement(
                "select set_config('lab.org', ?, true), set_config('lab.branch', ?, true), set_config('lab.ticket', ?, true), set_config('lab.revision', ?, true)")) {
                spoof.setString(1, orgA.toString());
                spoof.setString(2, branchA1.toString());
                spoof.setString(3, UUID.randomUUID().toString());
                spoof.setString(4, UUID.randomUUID().toString());
                spoof.executeQuery();
            }
            assertEquals("42501", assertThrows(java.sql.SQLException.class, ps::executeQuery).getSQLState());
            conn.rollback();
        }

        // 6. Cross-tenant isolation: Tenant B sees zero Org A schedules/packages/discounts/audit and gets 404/empty!
        var foreignSession = login("tenant-b.test", "foreign-admin-" + suffix, true, branchB1);
        var parameterDefinition = Map.of("code","REUSE","label","Synthetic parameter","kind","DESCRIPTIVE",
            "options",List.of(),"ranges",List.of());
        var parameterRequest = Map.of("expectedRevision",0,"reason","Synthetic parameter","definition",parameterDefinition);
        UUID parameterKey=UUID.randomUUID();
        var parameter = expectJsonObject(adminSession.post("catalog/parameters",parameterKey,parameterRequest),201,"parameter draft");
        var replayed = expectJsonObject(adminSession.post("catalog/parameters",parameterKey,parameterRequest),201,"parameter replay");
        assertEquals(parameter.get("id"),replayed.get("id"));
        String parameterPath="catalog/parameters/"+parameter.get("parameterId").asText()+"/revisions";
        assertEquals(403,pkgSession.get("catalog/parameters",null).statusCode());
        var foreignParameterHistory=foreignSession.get(parameterPath,null);
        assertEquals(200,foreignParameterHistory.statusCode());
        assertTrue(JSON.readTree(foreignParameterHistory.body()).isEmpty());
        assertEquals(404,foreignSession.post(parameterPath,UUID.randomUUID(),parameterRequest).statusCode());
        assertEquals(409,adminSession.post(parameterPath,UUID.randomUUID(),parameterRequest).statusCode());

        var specimenDefinition=Map.of("material","Synthetic specimen","container","Original container",
            "quantity","1.2500","quantityUnit","fixture","handling","Synthetic handling");
        var specimenRequest=Map.of("code","FIXTURE","expectedRevision",0,"reason","Synthetic specimen",
            "definition",specimenDefinition);
        var specimen=expectJsonObject(adminSession.post("catalog/specimens",UUID.randomUUID(),specimenRequest),
            201,"create reusable specimen");
        String specimenPath="catalog/specimens/"+specimen.get("specimenId").asText()+"/revisions";
        assertEquals(403,pkgSession.get("catalog/specimens",null).statusCode());
        var foreignSpecimenHistory=foreignSession.get(specimenPath,null);
        assertEquals(200,foreignSpecimenHistory.statusCode());
        assertTrue(JSON.readTree(foreignSpecimenHistory.body()).isEmpty());
        assertEquals(404,foreignSession.post(specimenPath,UUID.randomUUID(),specimenRequest).statusCode());

        var draftRequest=Map.of("expectedRevision",1,"reason","Pin synthetic specimen",
            "definition",Map.of("name","Synthetic Two","department",deptId,"parameters",List.of(),
                "specimens",List.of(Map.of("sourceRevision",specimen.get("id").asText()))));
        String draftPath="catalog/tests/"+test2Id+"/drafts";
        expectJsonObject(adminSession.post(draftPath,UUID.randomUUID(),draftRequest),201,"pin specimen in new test draft");
        expectJsonObject(adminSession.post(specimenPath,UUID.randomUUID(),
            Map.of("code","FIXTURE","expectedRevision",1,"reason","Revised synthetic container",
                "definition",Map.of("material","Synthetic specimen","container","New container"))),201,
            "revise reusable specimen");
        var pinnedSpecimen=expectJsonObject(adminSession.get(draftPath,null),200,"read pinned specimen")
            .get("items").get(0).get("definition").get("specimens").get(0);
        assertEquals(specimen.get("id"),pinnedSpecimen.get("sourceRevision"));
        assertEquals("Original container",pinnedSpecimen.get("container").asText());
        assertEquals("1.2500",pinnedSpecimen.get("quantity").asText());
        JsonNode foreignPrices = expectJsonObject(
            foreignSession.get("catalog/price-drafts/schedules", null), 200, "foreign prices");
        assertEquals(0, foreignPrices.get("total").asInt());
        assertTrue(foreignPrices.get("items").isArray() && foreignPrices.get("items").isEmpty());
        JsonNode foreignPkgs = expectJsonObject(
            foreignSession.get("catalog/package-drafts", null), 200, "foreign packages");
        assertEquals(0, foreignPkgs.get("total").asInt());
        assertTrue(foreignPkgs.get("items").isArray() && foreignPkgs.get("items").isEmpty());
        JsonNode foreignDiscs = expectJsonObject(
            foreignSession.get("billing/discount-drafts", null), 200, "foreign discounts");
        assertEquals(0, foreignDiscs.get("total").asInt());
        assertTrue(foreignDiscs.get("items").isArray() && foreignDiscs.get("items").isEmpty());
        JsonNode foreignDiscHistory = expectJsonObject(
            foreignSession.get("billing/discount-drafts/" + discId + "/history", null), 200, "foreign discount history");
        assertEquals(0, foreignDiscHistory.get("total").asInt());
        assertTrue(foreignDiscHistory.get("items").isArray() && foreignDiscHistory.get("items").isEmpty());
        JsonNode foreignAudit = expectJsonArray(
            foreignSession.get("billing/discount-drafts/" + discId + "/audit?limit=20", null), 200, "foreign discount audit");
        assertTrue(foreignAudit.isEmpty(), "Cross-tenant discount audit must return []");
        assertEquals(404, foreignSession.get("catalog/package-drafts/" + pkgGroupId + "/history", null).statusCode());
        assertEquals(404, foreignSession.get("catalog/price-drafts/schedules/" + orgListId + "/history", null).statusCode());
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

    private static Map<String, Object> draftPayload(String name, String deptId) {
        return Map.of("expectedRevision", 0, "reason", "Initial fixture",
            "definition", Map.of("name", name, "department", deptId, "parameters", List.of(), "specimens", List.of()));
    }

    private static Map<String, Object> draftPayloadV2(String name, String deptId) {
        return Map.of("expectedRevision", 1, "reason", "Second fixture",
            "definition", Map.of("name", name, "department", deptId, "parameters", List.of(), "specimens", List.of()));
    }

    private UUID seedMember(UUID org, UUID user, String login, String name, UUID branch,
                            List<String> perms, boolean privileged) {
        UUID member = admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name)
            values(?,?,?,?) returning id
            """, UUID.class, org, user, login, name);
        grantBranch(org, branch, member, perms, privileged);
        return member;
    }

    private void grantBranch(UUID org, UUID branch, UUID member, List<String> perms) {
        grantBranch(org, branch, member, perms, true);
    }

    private void grantBranch(UUID org, UUID branch, UUID member, List<String> perms, boolean privileged) {
        UUID bm = admin.queryForObject("""
            insert into branch_memberships(organization_id,branch_id,membership_id)
            values(?,?,?) returning id
            """, UUID.class, org, branch, member);
        UUID role = admin.queryForObject("""
            insert into roles(organization_id,name,privileged) values(?,?,?) returning id
            """, UUID.class, org, "Role-" + UUID.randomUUID().toString().substring(0, 8), privileged);
        for (String code : perms) {
            admin.update("insert into role_permissions select ?,?,id from permissions where code=?", org, role, code);
        }
        admin.update("insert into role_grants values(?,?,?,?)", org, branch, bm, role);
    }

    private void grantOrg(UUID org, UUID member, List<String> perms, boolean privileged) {
        UUID role = admin.queryForObject("""
            insert into roles(organization_id,name,privileged) values(?,?,?) returning id
            """, UUID.class, org, "OrgRole-" + UUID.randomUUID().toString().substring(0, 8), privileged);
        for (String code : perms) {
            admin.update("insert into role_permissions select ?,?,id from permissions where code=?", org, role, code);
        }
        admin.update("insert into organization_role_grants(organization_id,membership_id,role_id) values(?,?,?)",
            org, member, role);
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
            // Note: context selection clears totp_verified_at; re-verify TOTP so fresh-MFA flows pass!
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

        HttpResponse<String> get(String path, UUID key) throws Exception {
            return send("GET", "/api/v1/" + path, null, revision, key);
        }

        HttpResponse<String> post(String path, UUID key, Object body) throws Exception {
            return send("POST", "/api/v1/" + path, body, revision, key);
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
                JsonNode csrfJson = JSON.readTree(csrfResp.body());
                assertTrue(csrfJson.isObject() && csrfJson.has("token"), "CSRF JSON missing token");
                String csrf = csrfJson.get("token").asText();
                builder.header("X-CSRF-TOKEN", csrf).header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
            } else {
                builder.GET();
            }
            return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        }
    }
}
