package com.labbuddy.organization.repository;

import com.labbuddy.organization.dto.response.AccessManagementResponse.*;
import com.labbuddy.organization.exception.AccessException;
import java.sql.SQLException;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class AccessManagementRepository {
    private static final Logger log = LoggerFactory.getLogger(AccessManagementRepository.class);
    private static final Set<String> KNOWN_CODES = Set.of(
        "FRESH_MFA_REQUIRED",
        "MFA_REQUIRED",
        "SELF_TARGET_FORBIDDEN",
        "VERIFIED_PERSON_REQUIRED",
        "ASSIGNMENT_SCOPE_REQUIRED",
        "PROTECTED_WORKFLOW_REQUIRED",
        "PERMISSION_NOT_ASSIGNABLE",
        "INVALID_PERMISSION_SCOPE",
        "TEMPLATE_IMMUTABLE",
        "INVALID_ROLE",
        "BOUNDED_ASSIGNMENT_NOT_ENABLED",
        "LAST_EFFECTIVE_ADMIN",
        "REASON_REQUIRED",
        "EMPTY_PERMISSIONS",
        "UNSUPPORTED_ACCESS_COMMAND"
    );

    private final JdbcTemplate db;
    private final JsonMapper json;

    AccessManagementRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public boolean boundedAssignmentActive(UUID org) {
        return Boolean.TRUE.equals(db.queryForObject("select bounded_assignment_active(?)", Boolean.class, org));
    }

    public List<PermissionCatalogEntry> catalog(UUID branchId, List<AssignmentScope> actorScopes) {
        Map<String, Set<String>> orgActions = new HashMap<>();
        Map<String, Set<String>> branchActions = new HashMap<>();
        for (AssignmentScope s : actorScopes) {
            if (!s.enabled()) continue;
            if (s.branchId() == null) {
                orgActions.computeIfAbsent(s.code(), k -> new TreeSet<>()).add(s.action());
            } else if (s.branchId().equals(branchId)) {
                branchActions.computeIfAbsent(s.code(), k -> new TreeSet<>()).add(s.action());
            }
        }
        return db.query("""
            select code, module, display_name, description, classification, scope, assignable, requires_mfa
              from access_permission_catalog
             order by module, code
            """, (rs, i) -> {
            String code = rs.getString(1);
            return new PermissionCatalogEntry(
                code,
                rs.getString(2),
                rs.getString(3),
                rs.getString(4),
                rs.getString(5),
                rs.getString(6),
                rs.getBoolean(7),
                rs.getBoolean(8),
                List.copyOf(orgActions.getOrDefault(code, Set.of())),
                List.copyOf(branchActions.getOrDefault(code, Set.of()))
            );
        });
    }

    public List<AssignmentScope> assignmentScopes(UUID administratorId) {
        try {
            String raw = db.queryForObject("select list_assignment_scopes(?)::text", String.class, administratorId);
            if (raw == null || raw.isBlank()) return List.of();
            return json.readValue(raw, new TypeReference<List<AssignmentScope>>() {});
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public List<RoleSummary> roles(UUID org) {
        return db.query("""
            select access_role_view(?, id)::text from roles where organization_id=? order by is_template desc, name, id
            """, (rs, i) -> json.readValue(rs.getString(1), RoleSummary.class), org, org);
    }

    public List<RoleImpact> roleImpact(UUID roleId) {
        try {
            String raw = db.queryForObject("select access_role_impact(?)::text", String.class, roleId);
            if (raw == null || raw.isBlank()) return List.of();
            return json.readValue(raw, new TypeReference<List<RoleImpact>>() {});
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public EffectiveAccessDetail inspectEmployee(UUID employeeId, UUID branchId) {
        try {
            String raw = db.queryForObject("select inspect_employee_access(?,?)::text", String.class, employeeId, branchId);
            if (raw == null) throw new AccessException(HttpStatus.NOT_FOUND, "EMPLOYEE_NOT_FOUND");
            return json.readValue(raw, EffectiveAccessDetail.class);
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public List<AuditEventItem> history(UUID membershipId, UUID roleId, int limit) {
        try {
            return db.query("""
                select id, branch_id, actor_kind, actor_id, target_scope, action, entity_type, entity_id, changes_text, created_at
                  from access_change_history(?,?,?)
                """, (rs, i) -> new AuditEventItem(
                rs.getObject(1, UUID.class),
                rs.getObject(2, UUID.class),
                rs.getString(3),
                rs.getObject(4, UUID.class),
                rs.getString(5),
                rs.getString(6),
                rs.getString(7),
                rs.getObject(8, UUID.class),
                rs.getString(9),
                rs.getTimestamp(10).toInstant()
            ), membershipId, roleId, limit);
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public void verifyReplayScope(String cmd, String bodyJson) {
        try {
            db.execute((java.sql.Connection c) -> {
                try (var ps = c.prepareStatement("select check_access_replay_scope(?,?::jsonb)")) {
                    ps.setString(1, cmd);
                    ps.setString(2, bodyJson);
                    ps.execute();
                }
                return null;
            });
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public UUID executeChange(String cmd, String bodyJson, UUID correlation) {
        try {
            return db.queryForObject("select change_access(?,?::jsonb,?)", UUID.class, cmd, bodyJson, correlation);
        } catch (DataAccessException ex) {
            throw translate(ex);
        }
    }

    public UUID receiptEntityId(UUID receiptId, String cmd) {
        String raw = db.queryForObject(
            "select result::text from admin_receipts where id=? and operation=?", String.class, receiptId, cmd);
        var node = json.readTree(raw);
        if (node.has("id") && !node.get("id").isNull()) {
            return UUID.fromString(node.get("id").asText());
        }
        return receiptId;
    }

    private AccessException translate(DataAccessException ex) {
        if (ex.getMostSpecificCause() instanceof SQLException sql && sql.getSQLState() != null) {
            String msg = sql.getMessage() == null ? "" : sql.getMessage();
            String code = KNOWN_CODES.stream().filter(msg::contains).findFirst().orElse(null);
            return switch (sql.getSQLState()) {
                case "42501" -> new AccessException(HttpStatus.FORBIDDEN, code != null ? code : "FORBIDDEN");
                case "P0002" -> new AccessException(HttpStatus.NOT_FOUND, code != null ? code : "NOT_FOUND");
                case "23505" -> new AccessException(HttpStatus.CONFLICT, "DUPLICATE_ACCESS_ENTRY");
                case "40001", "40P01" -> new AccessException(HttpStatus.CONFLICT, code != null ? code : "CONFLICT");
                case "23514", "22023" -> new AccessException(HttpStatus.UNPROCESSABLE_CONTENT, code != null ? code : "INVALID_REQUEST");
                default -> {
                    log.warn("Unexpected SQLState {} in access management repository", sql.getSQLState());
                    yield new AccessException(HttpStatus.INTERNAL_SERVER_ERROR, "ACCESS_ERROR");
                }
            };
        }
        log.warn("Unexpected non-SQL exception in access management repository: {}", ex.getClass().getSimpleName());
        return new AccessException(HttpStatus.INTERNAL_SERVER_ERROR, "ACCESS_ERROR");
    }
}
