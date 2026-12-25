package com.labbuddy;

import static org.junit.jupiter.api.Assertions.*;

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

/**
 * Real Spring Boot + PostgreSQL HTTP integration suite for V41 Final Phase 5 Masters & Settings:
 * - Decisions A & B (billing.settings.read/manage + MFA, turnaround.read/manage, default-deny)
 * - Standalone Reference Range Master + impact preview + explicit adoption
 * - Standalone Container Master + specimen backward-compatibility + usage
 * - Test Master pinSummary exact revision numbers & two-revision diff comparison
 * - Clinical Profile Master (independent reusable params, presentation sections, no recursive nesting)
 * - Turnaround hierarchy, branch isolation, restore inheritance, audit projection
 * - Generic Billing Settings, fresh TOTP, non-operational simulation, Q08/Q09 open gates
 * - Cross-tenant isolation and concurrency conflicts.
 */
class Phase5MastersApiTest {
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
    private static JdbcTemplate runtime;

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
        runtime = new JdbcTemplate(new DriverManagerDataSource(url, "lab_runtime", runtimePassword));

        server = (ServletWebServerApplicationContext) new SpringApplicationBuilder(LabBuddyApplication.class)
            .initializers(ctx -> ctx.getEnvironment().getPropertySources().addFirst(
                new org.springframework.core.env.MapPropertySource("phase5ApiTest", Map.of(
                    "IDENTITY_DB_PASSWORD", identityPassword,
                    "AUTH_KEY", authKey,
                    "COOKIE_SECURE", "false",
                    "LOGO_DIRECTORY", "target/test-logos-phase5",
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
    void decisionsAAndBSeededDefaultDenyWithoutAutoGrantsOrAuditSelect() {
        for (String code : List.of("billing.settings.read", "billing.settings.manage",
                "turnaround.read", "turnaround.manage")) {
            assertEquals(1, admin.queryForObject("select count(*) from permissions where code=?", Integer.class, code));
            assertEquals(1, admin.queryForObject("select count(*) from mvp_permissions where code=? and not enabled", Integer.class, code));
            assertEquals(1, admin.queryForObject("select count(*) from access_permission_catalog where code=? and assignable", Integer.class, code));
        }
        assertEquals("PROTECTED", admin.queryForObject("select classification from access_permission_catalog where code='billing.settings.manage'", String.class));
        assertTrue(Boolean.TRUE.equals(admin.queryForObject("select requires_mfa from access_permission_catalog where code='billing.settings.manage'", Boolean.class)));
        assertEquals("ORDINARY", admin.queryForObject("select classification from access_permission_catalog where code='billing.settings.read'", String.class));
        assertEquals("ORDINARY", admin.queryForObject("select classification from access_permission_catalog where code='turnaround.read'", String.class));
        assertEquals("ORDINARY", admin.queryForObject("select classification from access_permission_catalog where code='turnaround.manage'", String.class));
        assertFalse(Boolean.TRUE.equals(admin.queryForObject("select has_table_privilege('lab_runtime','audit_events','SELECT')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(admin.queryForObject("select has_table_privilege('lab_runtime','access_people','SELECT')", Boolean.class)));
    }

    @Test
    void endToEndV41MastersSettingsProfilesAndIsolation() throws Exception {
        var factors = new Factors(authKey);
        var enc = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
        String hash = enc.encode(PASSWORD);
        String salt = randomHex().substring(0, 12);

        String hostA = "p5a-" + salt + ".test";
        String hostB = "p5b-" + salt + ".test";
        UUID orgA = createOrg(hostA, "Synthetic Phase 5 Org A " + salt);
        UUID brA1 = createBranch(orgA, "BR1", "Synthetic Branch A1");
        UUID brA2 = createBranch(orgA, "BR2", "Synthetic Branch A2");
        UUID orgB = createOrg(hostB, "Synthetic Phase 5 Org B " + salt);
        UUID brB1 = createBranch(orgB, "BRB", "Synthetic Branch B1");

        // User with catalog.read + catalog.manage + package.read/manage + turnaround + billing.settings (NO price/discount!)
        UUID adminUserA = createUser(factors, hash, true);
        UUID adminMemA = createMembership(orgA, adminUserA, "p5-owner-" + salt, "Owner A");
        grantBranch(orgA, brA1, adminMemA, List.of("workspace.read", "catalog.read", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);
        grantBranch(orgA, brA2, adminMemA, List.of("workspace.read", "catalog.read", "turnaround.read", "turnaround.manage"), false);
        grantOrg(orgA, adminMemA, List.of("catalog.read", "catalog.manage", "package.read", "package.manage", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);

        // User holding ONLY price.manage + discount.manage + catalog.manage (MUST be denied billing.settings & turnaround!)
        UUID otherUserA = createUser(factors, hash, true);
        UUID otherMemA = createMembership(orgA, otherUserA, "p5-other-" + salt, "Other A");
        grantBranch(orgA, brA1, otherMemA, List.of("workspace.read", "price.read", "price.manage", "discount.read", "discount.manage"), true);
        grantOrg(orgA, otherMemA, List.of("catalog.read", "catalog.manage", "price.read", "price.manage", "discount.read", "discount.manage"), true);

        // Profile-only user (package.read + package.manage, NO catalog.manage!)
        UUID profileUserA = createUser(factors, hash, false);
        UUID profileMemA = createMembership(orgA, profileUserA, "p5-prof-" + salt, "Profile A");
        grantBranch(orgA, brA1, profileMemA, List.of("workspace.read", "package.read"), false);
        grantOrg(orgA, profileMemA, List.of("package.read", "package.manage"), false);

        // Cross-tenant admin in Org B
        UUID userB = createUser(factors, hash, true);
        UUID memB = createMembership(orgB, userB, "p5-b-" + salt, "Owner B");
        grantBranch(orgB, brB1, memB, List.of("workspace.read", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);
        grantOrg(orgB, memB, List.of("catalog.read", "catalog.manage", "package.read", "package.manage", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);

        // 1. Verify price/discount/catalog authority does NOT grant Billing Settings or Turnaround Settings.
        var other = login(hostA, "p5-other-" + salt, true, brA1);
        assertEquals(403, other.get("billing/settings", null).statusCode());
        assertEquals(403, other.get("catalog/turnaround-settings", null).statusCode());

        // 2. Authenticate Owner A on brA1 WITH fresh TOTP.
        var sA = login(hostA, "p5-owner-" + salt, true, brA1);
        var sB = login(hostB, "p5-b-" + salt, true, brB1);

        // 3. Create Department + Inactive Test.
        var depResp = sA.post("catalog/departments", UUID.randomUUID(), Map.of("code", "BIO", "name", "Synthetic Biochemistry"));
        assertEquals(201, depResp.statusCode(), depResp.body());
        String depId = JSON.readTree(depResp.body()).get("id").asText();

        var testResp = sA.post("catalog/tests", UUID.randomUUID(),
            Map.of("code", "T_SYNC", "name", "Synthetic Panel", "departmentId", depId));
        assertEquals(201, testResp.statusCode(), testResp.body());
        String testId = JSON.readTree(testResp.body()).get("id").asText();

        // 4. Standalone Reference Range Master: create rev #1, reject overlapping interval, pin into Parameter & Test.
        var refBad = sA.post("catalog/references", UUID.randomUUID(), Map.of(
            "code", "REF_BAD", "expectedRevision", 0, "reason", "Overlap check",
            "definition", Map.of("name", "Overlap Ref", "parameterKind", "NUMERIC",
                "unit", Map.of("code", "u", "label", "Synthetic Unit"),
                "options", List.of(),
                "ranges", List.of(
                    Map.of("criteria", "Adult", "display", "1-10", "lower", "1", "includeLower", true, "upper", "10", "includeUpper", true,
                        "purpose", "REFERENCE", "applicability", Map.of("sex", "ALL", "ageUnit", "YEARS", "minAge", "18", "maxAge", "65")),
                    Map.of("criteria", "Adult 2", "display", "5-15", "lower", "5", "includeLower", true, "upper", "15", "includeUpper", true,
                        "purpose", "REFERENCE", "applicability", Map.of("sex", "ALL", "ageUnit", "YEARS", "minAge", "18", "maxAge", "65"))
                ))));
        assertEquals(400, refBad.statusCode(), "Expected overlap rejection: " + refBad.body());

        var ref1Resp = sA.post("catalog/references", UUID.randomUUID(), Map.of(
            "code", "REF_SYN", "expectedRevision", 0, "reason", "Initial synthetic ref",
            "definition", Map.of("name", "Synthetic Ref", "description", "Draft only", "parameterKind", "NUMERIC",
                "unit", Map.of("code", "u", "label", "Synthetic Unit"),
                "options", List.of(),
                "ranges", List.of(
                    Map.of("criteria", "Synthetic adult", "display", "10.0 to 20.0", "lower", "10.0", "includeLower", true,
                        "upper", "20.0", "includeUpper", true, "purpose", "REFERENCE",
                        "applicability", Map.of("sex", "ALL", "ageUnit", "YEARS", "minAge", "18", "maxAge", "99"))
                ))));
        assertEquals(201, ref1Resp.statusCode(), ref1Resp.body());
        JsonNode ref1 = JSON.readTree(ref1Resp.body());
        String refId = ref1.get("referenceId").asText();
        String refRev1Id = ref1.get("id").asText();

        // Cross-tenant isolation on Reference Range.
        assertEquals(404, sB.get("catalog/references/" + refId + "/impact", null).statusCode());

        // Create Parameter pinning REF_SYN rev #1.
        var paramResp = sA.post("catalog/parameters", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "reason", "Initial reusable parameter",
            "definition", Map.of("code", "P_SYN", "label", "Synthetic Analyte", "kind", "NUMERIC",
                "unit", Map.of("code", "u", "label", "Synthetic Unit"),
                "options", List.of(), "ranges", List.of(),
                "referenceSourceRevision", refRev1Id)));
        assertEquals(201, paramResp.statusCode(), paramResp.body());
        JsonNode param1 = JSON.readTree(paramResp.body());
        String paramId = param1.get("parameterId").asText();
        String paramRev1Id = param1.get("id").asText();
        assertEquals(1, param1.get("referencePin").get("pinnedRevision").asInt());

        // 5. Standalone Container Master: create rev #1, pin into Specimen #1, also verify free-text Specimen compatibility.
        var cnt1Resp = sA.post("catalog/containers", UUID.randomUUID(), Map.of(
            "code", "CNT_SYN", "expectedRevision", 0, "reason", "Initial container",
            "definition", Map.of("name", "Synthetic Tube V1", "material", "Plastic",
                "nominalCapacity", "4.0", "capacityUnit", "mL", "closureLabel", "Cap A")));
        assertEquals(201, cnt1Resp.statusCode(), cnt1Resp.body());
        JsonNode cnt1 = JSON.readTree(cnt1Resp.body());
        String cntId = cnt1.get("containerId").asText();
        String cntRev1Id = cnt1.get("id").asText();

        var sp1Resp = sA.post("catalog/specimens", UUID.randomUUID(), Map.of(
            "code", "SP_SYN", "expectedRevision", 0, "reason", "Pinned container specimen",
            "definition", Map.of("material", "Synthetic Matrix", "instructions", "Handle generically",
                "containerSourceRevision", cntRev1Id)));
        assertEquals(201, sp1Resp.statusCode(), sp1Resp.body());
        JsonNode sp1 = JSON.readTree(sp1Resp.body());
        String spRev1Id = sp1.get("id").asText();
        assertEquals("Synthetic Tube V1", sp1.get("definition").get("container").asText());
        assertEquals(1, sp1.get("containerPin").get("pinnedRevision").asInt());

        // Free-text backward-compatible specimen (no containerSourceRevision).
        var spFree = sA.post("catalog/specimens", UUID.randomUUID(), Map.of(
            "code", "SP_FREE", "expectedRevision", 0, "reason", "Legacy free text",
            "definition", Map.of("material", "Legacy Fluid", "container", "Plain Cup", "instructions", "None")));
        assertEquals(201, spFree.statusCode(), spFree.body());
        JsonNode spFreeNode = JSON.readTree(spFree.body());
        assertTrue(!spFreeNode.has("containerPin") || spFreeNode.get("containerPin").isNull());

        // 6. Save Test draft #1 pinning P_SYN #1 and SP_SYN #1.
        var td1Resp = sA.post("catalog/tests/" + testId + "/drafts", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "reason", "Initial test draft",
            "definition", Map.of("name", "Synthetic Panel", "department", depId,
                "parameters", List.of(Map.of("code", "P_SYN", "label", "Ignored", "kind", "NUMERIC",
                    "options", List.of(), "ranges", List.of(), "sourceRevision", paramRev1Id)),
                "specimens", List.of(Map.of("material", "Ignored", "instructions", "Ignored", "sourceRevision", spRev1Id)),
                "timing", Map.of("startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", "8"),
                "turnaroundReviewNote", "Draft test TAT")));
        assertEquals(201, td1Resp.statusCode(), td1Resp.body());
        JsonNode td1 = JSON.readTree(td1Resp.body());
        String td1Id = td1.get("id").asText();
        assertEquals(1, td1.get("pinSummary").get("parameters").get(0).get("pinnedRevision").asInt());
        assertEquals(1, td1.get("pinSummary").get("references").get(0).get("pinnedRevision").asInt());
        assertEquals(1, td1.get("pinSummary").get("specimens").get(0).get("pinnedRevision").asInt());
        assertEquals(1, td1.get("pinSummary").get("containers").get(0).get("pinnedRevision").asInt());

        // 7. Revise Reference Range (#2) & Container (#2) -> verify impact/usage & historical preservation!
        var ref2Resp = sA.post("catalog/references/" + refId + "/revisions", UUID.randomUUID(), Map.of(
            "code", "REF_SYN", "expectedRevision", 1, "reason", "Updated upper bound",
            "definition", Map.of("name", "Synthetic Ref", "description", "Draft v2", "parameterKind", "NUMERIC",
                "unit", Map.of("code", "u", "label", "Synthetic Unit"),
                "options", List.of(),
                "ranges", List.of(
                    Map.of("criteria", "Synthetic adult", "display", "10.0 to 25.0", "lower", "10.0", "includeLower", true,
                        "upper", "25.0", "includeUpper", true, "purpose", "REFERENCE",
                        "applicability", Map.of("sex", "ALL", "ageUnit", "YEARS", "minAge", "18", "maxAge", "99"))
                ))));
        assertEquals(201, ref2Resp.statusCode(), ref2Resp.body());

        var refImpactResp = sA.get("catalog/references/" + refId + "/impact", null);
        assertEquals(200, refImpactResp.statusCode(), refImpactResp.body());
        JsonNode impact = JSON.readTree(refImpactResp.body());
        assertEquals(2, impact.get("latestRevision").asInt());
        assertTrue(impact.get("parameters").get(0).get("needsAdoption").asBoolean());
        assertTrue(impact.get("tests").get(0).get("needsAdoption").asBoolean());

        var refCmpResp = sA.get("catalog/references/" + refId + "/compare?from=1&to=2", null);
        assertEquals(200, refCmpResp.statusCode(), refCmpResp.body());
        assertTrue(JSON.readTree(refCmpResp.body()).get("changes").size() >= 1);

        var cnt2Resp = sA.post("catalog/containers/" + cntId + "/revisions", UUID.randomUUID(), Map.of(
            "code", "CNT_SYN", "expectedRevision", 1, "reason", "Updated capacity",
            "definition", Map.of("name", "Synthetic Tube V2", "material", "Plastic",
                "nominalCapacity", "5.0", "capacityUnit", "mL", "closureLabel", "Cap B")));
        assertEquals(201, cnt2Resp.statusCode(), cnt2Resp.body());
        var cntUsageResp = sA.get("catalog/containers/" + cntId + "/usage", null);
        assertEquals(200, cntUsageResp.statusCode(), cntUsageResp.body());
        assertTrue(JSON.readTree(cntUsageResp.body()).get("specimens").get(0).get("needsAdoption").asBoolean());
        assertTrue(JSON.readTree(cntUsageResp.body()).get("tests").get(0).get("needsAdoption").asBoolean());

        // Historical test rev #1 STILL shows pinned rev #1 (with hasNewerRevision = true!).
        var histResp = sA.get("catalog/tests/" + testId + "/drafts?page=0&size=10", null);
        assertEquals(200, histResp.statusCode());
        JsonNode histItem = JSON.readTree(histResp.body()).get("items").get(0);
        assertEquals("10.0 to 20.0", histItem.get("definition").get("parameters").get(0).get("ranges").get(0).get("display").asText());
        assertTrue(histItem.get("pinSummary").get("references").get(0).get("hasNewerRevision").asBoolean());
        assertTrue(histItem.get("pinSummary").get("containers").get(0).get("hasNewerRevision").asBoolean());

        // 8. Profile-only user (NO catalog.manage!) reads available parameters, builds PROFILE with independent param + test + sections.
        var prof = login(hostA, "p5-prof-" + salt, false, brA1);
        var availParamsResp = prof.get("catalog/package-drafts/available-parameters", null);
        assertEquals(200, availParamsResp.statusCode(), availParamsResp.body());
        assertEquals(1, JSON.readTree(availParamsResp.body()).size());

        // Reject independent parameter on commercial PACKAGE.
        var pkgWithParam = prof.post("catalog/package-drafts", UUID.randomUUID(), Map.of(
            "kind", "PACKAGE", "code", "PKG_BAD", "name", "Bad Pkg", "reason", "Should fail",
            "definitionRevisions", List.of(td1Id),
            "parameterRevisions", List.of(paramRev1Id)));
        assertEquals(422, pkgWithParam.statusCode(), pkgWithParam.body());

        // Create valid PROFILE with test + independent reusable parameter + presentation sections.
        var profCreate = prof.post("catalog/package-drafts", UUID.randomUUID(), Map.of(
            "kind", "PROFILE", "code", "PRF_SYN", "name", "Synthetic Profile", "reason", "Initial profile",
            "definitionRevisions", List.of(td1Id),
            "parameterRevisions", List.of(paramRev1Id),
            "presentation", Map.of("heading", "Main Section", "reportingTitle", "Synthetic Profile Report",
                "reportNote", "Draft layout",
                "sections", List.of(Map.of("title", "Core",
                    "entries", List.of(
                        Map.of("kind", "TEST", "revisionId", td1Id),
                        Map.of("kind", "PARAMETER", "revisionId", paramRev1Id)))))));
        assertEquals(201, profCreate.statusCode(), profCreate.body());
        String profGroupId = JSON.readTree(profCreate.body()).get("groupId").asText();
        var profHist = prof.get("catalog/package-drafts/" + profGroupId + "/history", null);
        assertEquals(200, profHist.statusCode(), profHist.body());
        assertEquals(1, JSON.readTree(profHist.body()).get("items").get(0).get("independentParameters").size());

        // Verify profile appears in Reference Range impact preview!
        var impactWithProfile = sA.get("catalog/references/" + refId + "/impact", null);
        assertEquals(200, impactWithProfile.statusCode());
        assertTrue(JSON.readTree(impactWithProfile.body()).get("profiles").size() >= 1);

        // 9. Turnaround Settings: org default locked -> branch override fails (422); org default unlocked -> branch override succeeds, restore inheritance succeeds.
        var tatLock = sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", false,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 24,
            "reason", "Initial locked org default"));
        assertEquals(201, tatLock.statusCode(), tatLock.body());
        String tatOrg1Id = JSON.readTree(tatLock.body()).get("id").asText();

        var tatDenied = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 0, "parentRevisionId", tatOrg1Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 12,
            "reason", "Should be rejected when locked"));
        assertEquals(422, tatDenied.statusCode(), tatDenied.body());

        var tatUnlock = sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 1, "branchOverrideAllowed", true,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 24,
            "reason", "Allow branch overrides"));
        assertEquals(201, tatUnlock.statusCode(), tatUnlock.body());
        String tatOrg2Id = JSON.readTree(tatUnlock.body()).get("id").asText();

        var tatBr = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 0, "parentRevisionId", tatOrg2Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 10,
            "reason", "Branch A1 override"));
        assertEquals(201, tatBr.statusCode(), tatBr.body());

        // Branch A1 sees BRANCH_OVERRIDE; Branch A2 sees ORGANIZATION_DEFAULT.
        var wsA1 = sA.get("catalog/turnaround-settings?branchId=" + brA1, null);
        assertEquals("BRANCH_OVERRIDE", JSON.readTree(wsA1.body()).get("effective").get("source").asText());
        var wsA2 = sA.get("catalog/turnaround-settings?branchId=" + brA2, null);
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(wsA2.body()).get("effective").get("source").asText());
        assertTrue(JSON.readTree(wsA1.body()).get("auditHistory").size() >= 3);

        // Restore inheritance for Branch A1.
        var tatRestore = sA.post("catalog/turnaround-settings/branch/restore", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "reason", "Restore org default"));
        assertEquals(201, tatRestore.statusCode(), tatRestore.body());
        var wsA1After = sA.get("catalog/turnaround-settings?branchId=" + brA1, null);
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(wsA1After.body()).get("effective").get("source").asText());

        // Compare org rev 1 vs 2.
        var tatCmp = sA.get("catalog/turnaround-settings/compare?from=1&to=2", null);
        assertEquals(200, tatCmp.statusCode());
        assertEquals(1, JSON.readTree(tatCmp.body()).get("changes").size());

        // 10. Generic Billing Settings: requires fresh TOTP, org metadata + branch override + non-operational simulation.
        var billOrgResp = sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", true,
            "reason", "Initial generic billing metadata",
            "settings", Map.of(
                "currencyCode", "INR",
                "currencyDisplayLabel", "Synthetic INR",
                "paymentMethods", List.of(
                    Map.of("code", "CASH", "label", "Cash", "enabled", true, "requiresReference", false),
                    Map.of("code", "UPI", "label", "UPI", "enabled", true, "requiresReference", true)),
                "paymentWorkflow", Map.of("allowSplitPaymentDraft", true, "requireReferenceForNonCash", true, "allowPartialPaymentDraft", false),
                "taxCategories", List.of(Map.of("code", "EXEMPT", "label", "Exempt Label", "active", true, "description", "Metadata only")),
                "billingWorkflow", Map.of("estimateNote", "Synthetic draft note", "receiptPrefixLabel", "SYN-", "allowDraftDiscountReference", true),
                "linkedRateCategoryIds", List.of(),
                "linkedDiscountDefinitionIds", List.of())));
        assertEquals(201, billOrgResp.statusCode(), billOrgResp.body());
        String billOrgId = JSON.readTree(billOrgResp.body()).get("id").asText();

        var billStale = sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", false,
            "reason", "Stale write should 409",
            "settings", Map.of(
                "currencyCode", "INR", "paymentMethods", List.of(),
                "paymentWorkflow", Map.of("allowSplitPaymentDraft", false, "requireReferenceForNonCash", false, "allowPartialPaymentDraft", false),
                "taxCategories", List.of(),
                "billingWorkflow", Map.of("allowDraftDiscountReference", false),
                "linkedRateCategoryIds", List.of(), "linkedDiscountDefinitionIds", List.of())));
        assertEquals(409, billStale.statusCode(), billStale.body());

        var billSim = sA.post("billing/settings/simulate?branchId=" + brA1, UUID.randomUUID(), Map.of(
            "paymentMethodCode", "UPI", "taxCategoryCode", "EXEMPT", "sampleAmount", "199.9500"));
        assertEquals(200, billSim.statusCode(), billSim.body());
        JsonNode sim = JSON.readTree(billSim.body());
        assertFalse(sim.get("operational").asBoolean());
        assertEquals("199.9500", sim.get("echoedSampleAmount").asText());
        assertTrue(sim.get("referenceRequired").asBoolean());
        assertTrue(sim.get("unresolvedGates").size() >= 4);

        // Cross-tenant isolation on Billing Settings & Turnaround Settings: Org B sees empty defaults, never Org A's!
        var wsB = sB.get("billing/settings?branchId=" + brB1, null);
        assertEquals(200, wsB.statusCode());
        assertEquals("UNRESOLVED", JSON.readTree(wsB.body()).get("effective").get("source").asText());
        assertEquals(0, JSON.readTree(wsB.body()).get("auditHistory").size());

        // Verify Billing Settings audit projection works without giving lab_runtime SELECT on audit_events.
        var billWsA = sA.get("billing/settings?branchId=" + brA1, null);
        assertEquals(200, billWsA.statusCode());
        assertTrue(JSON.readTree(billWsA.body()).get("auditHistory").size() >= 1);
        assertNotNull(billOrgId);

        // Permitted branch override on Billing Settings, other branch stays inherited, restore inheritance, and compare.
        var billBrResp = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 0, "parentRevisionId", billOrgId,
            "reason", "Branch A1 override metadata",
            "settings", Map.of(
                "currencyCode", "INR",
                "currencyDisplayLabel", "Synthetic Branch A1 INR",
                "paymentMethods", List.of(
                    Map.of("code", "CASH", "label", "Cash", "enabled", true, "requiresReference", false)),
                "paymentWorkflow", Map.of("allowSplitPaymentDraft", false, "requireReferenceForNonCash", true, "allowPartialPaymentDraft", false),
                "taxCategories", List.of(Map.of("code", "EXEMPT", "label", "Exempt Label", "active", true, "description", "Metadata only")),
                "billingWorkflow", Map.of("estimateNote", "Branch A1 draft", "receiptPrefixLabel", "A1-", "allowDraftDiscountReference", true),
                "linkedRateCategoryIds", List.of(), "linkedDiscountDefinitionIds", List.of())));
        assertEquals(201, billBrResp.statusCode(), billBrResp.body());
        assertEquals("BRANCH_OVERRIDE", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body()).get("effective").get("source").asText());
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("billing/settings?branchId=" + brA2, null).body()).get("effective").get("source").asText());
        var billRestore = sA.post("billing/settings/branch/restore", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "reason", "Restore org billing default"));
        assertEquals(201, billRestore.statusCode(), billRestore.body());
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body()).get("effective").get("source").asText());
        var billCmp = sA.get("billing/settings/compare?branchId=" + brA1 + "&from=1&to=2", null);
        assertEquals(200, billCmp.statusCode(), billCmp.body());
        assertTrue(JSON.readTree(billCmp.body()).get("changes").size() >= 1);
    }

    @Test
    void sr06EnforcesCurrentOrgRevisionForSettingsOverridesAndConcurrency() throws Exception {
        var factors = new Factors(authKey);
        var enc = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
        String hash = enc.encode(PASSWORD);
        String salt = randomHex().substring(0, 12);
        String hostA = "sr06a-" + salt + ".test";
        String hostB = "sr06b-" + salt + ".test";
        UUID orgA = createOrg(hostA, "SR06 Org A " + salt);
        UUID brA1 = createBranch(orgA, "BA1", "SR06 Branch A1");
        UUID orgB = createOrg(hostB, "SR06 Org B " + salt);
        UUID brB1 = createBranch(orgB, "BB1", "SR06 Branch B1");

        UUID userA = createUser(factors, hash, true);
        UUID memA = createMembership(orgA, userA, "sr06-a-" + salt, "SR06 Admin A");
        grantBranch(orgA, brA1, memA, List.of("workspace.read", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);
        grantOrg(orgA, memA, List.of("turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);

        UUID userA2 = createUser(factors, hash, true);
        UUID memA2 = createMembership(orgA, userA2, "sr06-a2-" + salt, "SR06 Admin A2");
        grantBranch(orgA, brA1, memA2, List.of("workspace.read", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);
        grantOrg(orgA, memA2, List.of("turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);

        UUID userB = createUser(factors, hash, true);
        UUID memB = createMembership(orgB, userB, "sr06-b-" + salt, "SR06 Admin B");
        grantBranch(orgB, brB1, memB, List.of("workspace.read", "turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);
        grantOrg(orgB, memB, List.of("turnaround.read", "turnaround.manage", "billing.settings.read", "billing.settings.manage"), true);

        var sA = login(hostA, "sr06-a-" + salt, true, brA1);
        var sA2 = login(hostA, "sr06-a2-" + salt, true, brA1);
        var sB = login(hostB, "sr06-b-" + salt, true, brB1);

        // ---------- TURNAROUND SETTINGS (SR-06) ----------
        var tatBOrg1 = sB.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", true,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 20, "reason", "Org B rev 1"));
        assertEquals(201, tatBOrg1.statusCode(), tatBOrg1.body());
        String tatForeignOrgId = JSON.readTree(tatBOrg1.body()).get("id").asText();

        var tatOrg1 = sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", true,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 24, "reason", "Org rev 1 allow"));
        assertEquals(201, tatOrg1.statusCode(), tatOrg1.body());
        String tatOrg1Id = JSON.readTree(tatOrg1.body()).get("id").asText();

        var tatBr1 = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 0, "parentRevisionId", tatOrg1Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 12, "reason", "Branch rev 1"));
        assertEquals(201, tatBr1.statusCode(), tatBr1.body());
        String tatBr1Id = JSON.readTree(tatBr1.body()).get("id").asText();
        assertEquals("BRANCH_OVERRIDE", JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body())
            .get("effective").get("source").asText());

        // Cross-tenant parent & branch-scoped parent rejected cleanly.
        var tatForeign = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", tatForeignOrgId,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 10, "reason", "Foreign parent"));
        assertEquals(404, tatForeign.statusCode(), tatForeign.body());
        assertEquals("TURNAROUND_PARENT_NOT_FOUND", JSON.readTree(tatForeign.body()).get("code").asText());

        var tatBrParent = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", tatBr1Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 10, "reason", "Branch parent"));
        assertEquals(422, tatBrParent.statusCode(), tatBrParent.body());
        assertEquals("TURNAROUND_PARENT_INVALID", JSON.readTree(tatBrParent.body()).get("code").asText());

        // Org rev 2 disables overrides: effective falls back to ORGANIZATION_DEFAULT, history retains branch rev 1, new override referencing rev 1 rejected.
        var tatOrg2 = sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 1, "branchOverrideAllowed", false,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 18, "reason", "Org rev 2 disable"));
        assertEquals(201, tatOrg2.statusCode(), tatOrg2.body());
        var tatWs2 = JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body());
        assertEquals("ORGANIZATION_DEFAULT", tatWs2.get("effective").get("source").asText());
        assertEquals(1, tatWs2.get("branchHistory").size());
        int tatAuditBefore = tatWs2.get("auditHistory").size();

        var tatRefDisabled = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", tatOrg1Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 9, "reason", "Ref rev 1 when rev 2 locks"));
        assertEquals(422, tatRefDisabled.statusCode(), tatRefDisabled.body());
        assertEquals("TURNAROUND_OVERRIDE_NOT_ALLOWED", JSON.readTree(tatRefDisabled.body()).get("code").asText());
        assertEquals(tatAuditBefore, JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body()).get("auditHistory").size());

        // Org rev 3 re-enables overrides: existing branch rev 1 resurfaces (documented current behavior); stale rev 1 parent rejected with 409 TURNAROUND_PARENT_STALE.
        var tatOrg3 = sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 2, "branchOverrideAllowed", true,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 16, "reason", "Org rev 3 re-enable"));
        assertEquals(201, tatOrg3.statusCode(), tatOrg3.body());
        String tatOrg3Id = JSON.readTree(tatOrg3.body()).get("id").asText();
        assertEquals("BRANCH_OVERRIDE", JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body())
            .get("effective").get("source").asText());

        var tatStaleParent = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", tatOrg1Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 8, "reason", "Stale rev 1 parent"));
        assertEquals(409, tatStaleParent.statusCode(), tatStaleParent.body());
        assertEquals("TURNAROUND_PARENT_STALE", JSON.readTree(tatStaleParent.body()).get("code").asText());

        // Valid write against current Org rev 3 succeeds.
        var tatBr2 = sA.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", tatOrg3Id,
            "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 8, "reason", "Valid against rev 3"));
        assertEquals(201, tatBr2.statusCode(), tatBr2.body());

        // Concurrent org disable (rev 4) vs branch override referencing rev 3: serialized cleanly.
        var latch = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var fOrg = pool.submit(() -> {
                latch.await();
                return sA.post("catalog/turnaround-settings/organization", UUID.randomUUID(), Map.of(
                    "expectedRevision", 3, "branchOverrideAllowed", false,
                    "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 14, "reason", "Race disable"));
            });
            var fBr = pool.submit(() -> {
                latch.await();
                return sA2.post("catalog/turnaround-settings/branch", UUID.randomUUID(), Map.of(
                    "branchId", brA1.toString(), "expectedRevision", 2, "parentRevisionId", tatOrg3Id,
                    "startEvent", "SPECIMEN_RECEIVED", "endEvent", "REPORT_RELEASED", "hours", 6, "reason", "Race branch"));
            });
            latch.countDown();
            var rOrg = fOrg.get();
            var rBr = fBr.get();
            assertEquals(201, rOrg.statusCode(), rOrg.body());
            assertTrue(rBr.statusCode() == 201 || rBr.statusCode() == 422 || rBr.statusCode() == 409,
                "Unexpected concurrent branch status: " + rBr.statusCode() + " " + rBr.body());
            // Regardless of ordering, after org disable committed, effective source MUST be ORGANIZATION_DEFAULT.
            assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body())
                .get("effective").get("source").asText());
        }
        // Restoring inheritance succeeds even while overrides are disabled!
        long tatBrLatest = JSON.readTree(sA.get("catalog/turnaround-settings?branchId=" + brA1, null).body())
            .get("effective").get("branchHead").get("revision").asLong();
        var tatRestore = sA.post("catalog/turnaround-settings/branch/restore", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", tatBrLatest, "reason", "Restore while locked"));
        assertEquals(201, tatRestore.statusCode(), tatRestore.body());

        // ---------- BILLING SETTINGS (SR-06) ----------
        Map<String, Object> baseSettings = Map.of(
            "currencyCode", "INR", "paymentMethods", List.of(),
            "paymentWorkflow", Map.of("allowSplitPaymentDraft", false, "requireReferenceForNonCash", true, "allowPartialPaymentDraft", false),
            "taxCategories", List.of(),
            "billingWorkflow", Map.of("allowDraftDiscountReference", false),
            "linkedRateCategoryIds", List.of(), "linkedDiscountDefinitionIds", List.of());

        var billBOrg1 = sB.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", true, "settings", baseSettings, "reason", "Org B billing rev 1"));
        assertEquals(201, billBOrg1.statusCode(), billBOrg1.body());
        String billForeignOrgId = JSON.readTree(billBOrg1.body()).get("id").asText();

        var billOrg1 = sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 0, "branchOverrideAllowed", true, "settings", baseSettings, "reason", "Org rev 1 allow"));
        assertEquals(201, billOrg1.statusCode(), billOrg1.body());
        String billOrg1Id = JSON.readTree(billOrg1.body()).get("id").asText();

        var billBr1 = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 0, "parentRevisionId", billOrg1Id,
            "settings", baseSettings, "reason", "Branch billing rev 1"));
        assertEquals(201, billBr1.statusCode(), billBr1.body());
        String billBr1Id = JSON.readTree(billBr1.body()).get("id").asText();

        // Cross-tenant & branch-scoped parent rejected cleanly.
        var billForeign = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", billForeignOrgId,
            "settings", baseSettings, "reason", "Foreign parent"));
        assertEquals(404, billForeign.statusCode(), billForeign.body());
        assertEquals("BILLING_SETTINGS_PARENT_NOT_FOUND", JSON.readTree(billForeign.body()).get("code").asText());

        var billBrParent = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", billBr1Id,
            "settings", baseSettings, "reason", "Branch parent"));
        assertEquals(422, billBrParent.statusCode(), billBrParent.body());
        assertEquals("BILLING_SETTINGS_PARENT_INVALID", JSON.readTree(billBrParent.body()).get("code").asText());

        // Org rev 2 disables overrides -> workspace & simulate fall back to ORGANIZATION_DEFAULT; rev 1 rejected.
        var billOrg2 = sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 1, "branchOverrideAllowed", false, "settings", baseSettings, "reason", "Org rev 2 disable"));
        assertEquals(201, billOrg2.statusCode(), billOrg2.body());
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body())
            .get("effective").get("source").asText());
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.post("billing/settings/simulate?branchId=" + brA1, UUID.randomUUID(), Map.of())
            .body()).get("source").asText());
        int billAuditBefore = JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body()).get("auditHistory").size();

        var billRefDisabled = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", billOrg1Id,
            "settings", baseSettings, "reason", "Ref rev 1 when rev 2 locks"));
        assertEquals(422, billRefDisabled.statusCode(), billRefDisabled.body());
        assertEquals("BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED", JSON.readTree(billRefDisabled.body()).get("code").asText());
        assertEquals(billAuditBefore, JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body()).get("auditHistory").size());

        // Org rev 3 re-enables overrides -> stale rev 1 rejected with 409 BILLING_SETTINGS_PARENT_STALE; rev 3 succeeds.
        var billOrg3 = sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
            "expectedRevision", 2, "branchOverrideAllowed", true, "settings", baseSettings, "reason", "Org rev 3 re-enable"));
        assertEquals(201, billOrg3.statusCode(), billOrg3.body());
        String billOrg3Id = JSON.readTree(billOrg3.body()).get("id").asText();
        assertEquals("BRANCH_OVERRIDE", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body())
            .get("effective").get("source").asText());

        var billStaleParent = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", billOrg1Id,
            "settings", baseSettings, "reason", "Stale rev 1 parent"));
        assertEquals(409, billStaleParent.statusCode(), billStaleParent.body());
        assertEquals("BILLING_SETTINGS_PARENT_STALE", JSON.readTree(billStaleParent.body()).get("code").asText());

        var billBr2 = sA.post("billing/settings/branch", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", 1, "parentRevisionId", billOrg3Id,
            "settings", baseSettings, "reason", "Valid against rev 3"));
        assertEquals(201, billBr2.statusCode(), billBr2.body());

        // Concurrent org disable (rev 4) vs branch override referencing rev 3.
        var billLatch = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var fOrg = pool.submit(() -> {
                billLatch.await();
                return sA.post("billing/settings/organization", UUID.randomUUID(), Map.of(
                    "expectedRevision", 3, "branchOverrideAllowed", false, "settings", baseSettings, "reason", "Race disable"));
            });
            var fBr = pool.submit(() -> {
                billLatch.await();
                return sA2.post("billing/settings/branch", UUID.randomUUID(), Map.of(
                    "branchId", brA1.toString(), "expectedRevision", 2, "parentRevisionId", billOrg3Id,
                    "settings", baseSettings, "reason", "Race branch"));
            });
            billLatch.countDown();
            var rOrg = fOrg.get();
            var rBr = fBr.get();
            assertEquals(201, rOrg.statusCode(), rOrg.body());
            assertTrue(rBr.statusCode() == 201 || rBr.statusCode() == 422 || rBr.statusCode() == 409,
                "Unexpected concurrent billing status: " + rBr.statusCode() + " " + rBr.body());
            assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body())
                .get("effective").get("source").asText());
        }
        // Restoring inheritance succeeds even while overrides are disabled.
        long billBrLatest = JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body())
            .get("effective").get("branchHead").get("revision").asLong();
        var billRestore = sA.post("billing/settings/branch/restore", UUID.randomUUID(), Map.of(
            "branchId", brA1.toString(), "expectedRevision", billBrLatest, "reason", "Restore while locked"));
        assertEquals(201, billRestore.statusCode(), billRestore.body());
        assertEquals("ORGANIZATION_DEFAULT", JSON.readTree(sA.get("billing/settings?branchId=" + brA1, null).body())
            .get("effective").get("source").asText());
    }

    private UUID createOrg(String host, String name) {
        return admin.queryForObject("""
            insert into organizations(name,hostname,active) values(?,?,true) returning id
            """, UUID.class, name, host);
    }

    private UUID createBranch(UUID org, String code, String name) {
        return admin.queryForObject("""
            insert into branches(organization_id,code,name,active) values(?,?,?,true) returning id
            """, UUID.class, org, code, name);
    }

    private UUID createUser(Factors factors, String passwordHash, boolean enrollMfa) {
        UUID userId = UUID.randomUUID();
        admin.update("""
            insert into users(id,password_hash,active,mfa_secret) values(?,?,true,?)
            """, userId, passwordHash, enrollMfa ? factors.seal(userId, TOTP_SECRET) : null);
        return userId;
    }

    private UUID createMembership(UUID org, UUID user, String login, String displayName) {
        return admin.queryForObject("""
            insert into memberships(organization_id,user_id,login,display_name,active)
            values(?,?,?,?,true) returning id
            """, UUID.class, org, user, login, displayName);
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
