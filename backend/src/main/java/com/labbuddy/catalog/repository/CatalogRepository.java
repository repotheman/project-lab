package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.DepartmentResponse;
import com.labbuddy.catalog.dto.response.TestResponse;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Specialized scoped queries and explicit row locking on the same transaction as JPA. */
@Repository
public class CatalogRepository {
    private final JdbcTemplate db;

    public CatalogRepository(JdbcTemplate db) {
        this.db = db;
    }

    private static String escapePrefix(String raw) {
        return raw.trim().toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_") + "%";
    }

    private static String orderClause(String sort) {
        return switch (sort) {
            case "createdAt" -> "created_at asc, id asc";
            case "name" -> "lower(name) asc, id asc";
            case "-name" -> "lower(name) desc, id asc";
            default -> "created_at desc, id asc";
        };
    }

    public boolean lockDepartmentForUpdate(UUID org, UUID departmentId) {
        return !db.queryForList(
            "select id from departments where organization_id=? and id=? for update",
            UUID.class, org, departmentId).isEmpty();
    }

    public Optional<Boolean> lockDepartmentForShare(UUID org, UUID departmentId) {
        var rows = db.queryForList(
            "select active from departments where organization_id=? and id=? for share",
            Boolean.class, org, departmentId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.getFirst());
    }

    public Optional<UUID> lockTestForUpdate(UUID org, UUID testId) {
        var rows = db.queryForList(
            "select department_id from tests where organization_id=? and id=? for update",
            UUID.class, org, testId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.getFirst());
    }

    public boolean hasActiveTests(UUID org, UUID departmentId) {
        return Boolean.TRUE.equals(db.queryForObject(
            "select exists(select 1 from tests where organization_id=? and department_id=? and active)",
            Boolean.class, org, departmentId));
    }

    public CatalogPageResponse<DepartmentResponse> searchDepartments(UUID org, String q, Boolean active,
                                                                     int page, int size, String sort) {
        List<Object> params = new ArrayList<>();
        StringBuilder where = new StringBuilder(" where organization_id=?");
        params.add(org);
        if (q != null && !q.isBlank()) {
            String prefix = escapePrefix(q);
            where.append(" and (lower(code) like ? escape '\\' or lower(name) like ? escape '\\')");
            params.add(prefix);
            params.add(prefix);
        }
        if (active != null) {
            where.append(" and active=?");
            params.add(active);
        }
        long total = Objects.requireNonNullElse(
            db.queryForObject("select count(*) from departments" + where, Long.class, params.toArray()), 0L);
        params.add(size);
        params.add((long) page * size);
        String sql = "select id,code,name,active,version,created_at from departments" + where
            + " order by " + orderClause(sort) + " limit ? offset ?";
        List<DepartmentResponse> items = db.query(sql, (rs, i) -> new DepartmentResponse(
            rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
            rs.getBoolean(4), rs.getLong(5), rs.getTimestamp(6).toInstant()), params.toArray());
        return new CatalogPageResponse<>(items, page, size, total);
    }

    public CatalogPageResponse<TestResponse> searchTests(UUID org, String q, UUID departmentId, Boolean active,
                                                         int page, int size, String sort) {
        List<Object> params = new ArrayList<>();
        StringBuilder where = new StringBuilder(" where organization_id=?");
        params.add(org);
        if (q != null && !q.isBlank()) {
            String prefix = escapePrefix(q);
            where.append(" and (lower(code) like ? escape '\\' or lower(name) like ? escape '\\')");
            params.add(prefix);
            params.add(prefix);
        }
        if (departmentId != null) {
            where.append(" and department_id=?");
            params.add(departmentId);
        }
        if (active != null) {
            where.append(" and active=?");
            params.add(active);
        }
        long total = Objects.requireNonNullElse(
            db.queryForObject("select count(*) from tests" + where, Long.class, params.toArray()), 0L);
        params.add(size);
        params.add((long) page * size);
        String sql = "select id,code,name,department_id,active,version,created_at from tests" + where
            + " order by " + orderClause(sort) + " limit ? offset ?";
        List<TestResponse> items = db.query(sql, (rs, i) -> new TestResponse(
            rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
            rs.getObject(4, UUID.class), rs.getBoolean(5), rs.getLong(6),
            rs.getTimestamp(7).toInstant()), params.toArray());
        return new CatalogPageResponse<>(items, page, size, total);
    }

    public Optional<UUID> findTestDepartment(UUID org, UUID testId) {
        var rows = db.queryForList(
            "select department_id from tests where organization_id=? and id=?",
            UUID.class, org, testId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.getFirst());
    }
}
