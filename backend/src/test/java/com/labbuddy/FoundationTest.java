package com.labbuddy;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import static org.junit.jupiter.api.Assertions.*;

class FoundationTest extends com.labbuddy.identity.operator.AuthScenarios {
    @Override protected org.springframework.context.ApplicationContext app() { return server; }
    @Override protected String endpoint() { return "http://127.0.0.1:" + server.getWebServer().getPort(); }
    @Override protected org.springframework.jdbc.datasource.DriverManagerDataSource admin() {
        return new org.springframework.jdbc.datasource.DriverManagerDataSource(url,"lab_migrator",migrationPassword);
    }
    private static PostgreSQLContainer database;
    private static ServletWebServerApplicationContext server;
    private static String url;
    private static String runtimePassword;
    private static String identityPassword;
    private static String migrationPassword;

    @BeforeAll
    static void start() {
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
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/identity.sql"),
                    "/docker-entrypoint-initdb.d/02-identity.sql")
                .withEnv("MIGRATION_DB_PASSWORD", migrationPassword)
                .withCopyFileToContainer(MountableFile.forHostPath("../infrastructure/docker/init.sql"),
                    "/docker-entrypoint-initdb.d/01-roles.sql");
            database.start();
            url = database.getJdbcUrl();
        }
        var flyway = Flyway.configure().dataSource(url, "lab_migrator", migrationPassword).load();
        flyway.migrate();
        flyway.validate();
        assertEquals(0, flyway.migrate().migrationsExecuted);

        server = (ServletWebServerApplicationContext) new SpringApplicationBuilder(LabBuddyApplication.class)
            .initializers(context -> context.getEnvironment().getPropertySources().addFirst(
                new org.springframework.core.env.MapPropertySource("disposableDatabase", java.util.Map.of(
                    "IDENTITY_DB_PASSWORD",identityPassword, "AUTH_KEY",testKey(), "COOKIE_SECURE","false",
                    "LOGO_DIRECTORY","target/test-logos",
                    "spring.datasource.url", url, "spring.datasource.username", "lab_runtime",
                    "spring.datasource.password", runtimePassword))))
            .run("--server.port=0", "--server.address=127.0.0.1", "--springdoc.api-docs.enabled=true",
                 "--spring.datasource.hikari.maximum-pool-size=1");
    }

    // Isolate keyed source throttles across reruns on the disposable native cluster.
    private static String testKey() {
        byte[] key = new byte[32];
        new java.security.SecureRandom().nextBytes(key);
        return java.util.HexFormat.of().formatHex(key);
    }

    @AfterAll
    static void stop() {
        if (server != null) server.close();
        if (database != null) database.stop();
    }

    private HttpResponse<String> request(String method, String path) throws Exception {
        var uri = URI.create("http://127.0.0.1:" + server.getWebServer().getPort() + path);
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(uri)
            .header("X-Correlation-ID", "untrusted")
            .method(method, HttpRequest.BodyPublishers.noBody()).build(),
            HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void exposesOnlyMinimalHealthAndDocumentsIt() throws Exception {
        for (String path : new String[]{"/internal/live", "/api/v1/health"}) {
            var response = request("GET", path);
            assertEquals(200, response.statusCode());
            assertEquals("{\"status\":\"UP\"}", response.body());
            UUID.fromString(response.headers().firstValue("X-Correlation-ID").orElseThrow());
        }
        var spec = request("GET", "/internal/openapi");
        assertEquals(200, spec.statusCode());
        assertTrue(spec.body().contains("/api/v1/health"));
        var paths = tools.jackson.databind.json.JsonMapper.builder().build()
            .readTree(spec.body()).get("paths");
        for (String endpoint : java.util.List.of("organization", "branches", "branches/{id}",
                "employees", "employees/{id}", "employees/{id}/roles", "roles", "roles/{id}",
                "permissions", "files", "files/{id}")) {
            assertTrue(paths.has("/api/v1/" + endpoint), endpoint);
        }
        for (String blocked : java.util.List.of("catalog/prices", "catalog/discounts", "catalog/packages")) {
            assertFalse(paths.has("/api/v1/" + blocked), blocked + " operational route must stay closed");
            assertEquals(401, request("GET", "/api/v1/" + blocked).statusCode(), blocked + " GET must deny");
            assertEquals(403, request("POST", "/api/v1/" + blocked).statusCode(), blocked + " POST must deny");
        }
        for (String draftRoute : java.util.List.of("catalog/price-drafts/schedules", "catalog/price-drafts/categories",
                "catalog/package-drafts", "billing/discount-drafts", "billing/discount-drafts/restrictions")) {
            assertTrue(paths.has("/api/v1/" + draftRoute), draftRoute + " must be documented");
            assertEquals(401, request("GET", "/api/v1/" + draftRoute).statusCode(), draftRoute + " GET requires auth");
        }
        for (String draftPost : java.util.List.of("catalog/price-drafts/schedules", "catalog/package-drafts",
                "billing/discount-drafts")) {
            assertEquals(403, request("POST", "/api/v1/" + draftPost).statusCode(), draftPost + " POST requires CSRF");
        }
        assertFalse(spec.body().contains("storageKey"));
    }

    @Test
    void deniesUnconfiguredRoutesAndMissingCsrf() throws Exception {
        var response = request("GET", "/api/v1/patients");
        assertEquals(401, response.statusCode());
        assertTrue(response.headers().firstValue("Content-Type").orElseThrow().contains("application/problem+json"));
        assertTrue(response.body().contains(response.headers().firstValue("X-Correlation-ID").orElseThrow()));
        assertFalse(response.body().contains("untrusted"));
        assertEquals(403, request("POST", "/api/v1/health").statusCode());
    }

    @Test
    void runtimeHasNoOwnershipOrMigrationAccess() throws Exception {
        try (var connection = DriverManager.getConnection(url, "lab_runtime", runtimePassword);
             var statement = connection.createStatement()) {
            try (var result = statement.executeQuery("""
                    SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole
                        OR has_database_privilege(current_database(), 'CREATE')
                        OR has_schema_privilege('public', 'CREATE')
                        OR pg_has_role('lab_migrator','MEMBER')
                    FROM pg_roles WHERE rolname=current_user
                    """)) {
                assertTrue(result.next());
                assertFalse(result.getBoolean(1));
            }
            assertEquals("42501", assertThrows(SQLException.class,
                () -> statement.executeQuery("SELECT * FROM flyway_schema_history")).getSQLState());
        }
    }
}
