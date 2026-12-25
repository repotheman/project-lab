package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.response.TurnaroundSettingsResponse.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class TurnaroundSettingsRepository {
    private final JdbcTemplate db;

    TurnaroundSettingsRepository(JdbcTemplate db) {
        this.db = db;
    }

    public void lockDomain(UUID org) {
        db.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, org + ":turnaround-settings");
    }

    public List<BranchOption> activeBranches() {
        return db.query("select id, code, name from turnaround_active_branches()",
            (rs, n) -> new BranchOption(rs.getObject("id", UUID.class), rs.getString("code"), rs.getString("name")));
    }

    public long latestRevision(UUID org, UUID branchId) {
        return db.queryForObject("""
            select coalesce(max(revision), 0) from turnaround_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid
            """, Long.class, org, branchId);
    }

    public List<Revision> history(UUID org, UUID branchId, int limit) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   start_event, end_event, minutes, hours, note, reason, created_by, created_at
              from turnaround_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid
             order by revision desc limit ?
            """, this::readRevision, org, branchId, limit);
    }

    public Optional<Revision> findByRevision(UUID org, UUID branchId, long revision) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   start_event, end_event, minutes, hours, note, reason, created_by, created_at
              from turnaround_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid and revision = ?
            """, this::readRevision, org, branchId, revision).stream().findFirst();
    }

    public Optional<Revision> find(UUID org, UUID id) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   start_event, end_event, minutes, hours, note, reason, created_by, created_at
              from turnaround_settings_config
             where organization_id = ? and id = ?
            """, this::readRevision, org, id).stream().findFirst();
    }

    public UUID insertOrganization(UUID org, UUID actor, long revision, boolean overrideAllowed,
                                   String startEvent, String endEvent, Integer minutes, Integer hours,
                                   String note, String reason) {
        return db.queryForObject("""
            insert into turnaround_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                start_event, end_event, minutes, hours, note, reason, created_by)
            values(?, null, ?, false, ?, null, ?, ?, ?, ?, ?, ?, ?) returning id
            """, UUID.class, org, revision, overrideAllowed, startEvent, endEvent, minutes, hours, note, reason, actor);
    }

    public UUID insertBranchOverride(UUID org, UUID actor, UUID branchId, long revision, UUID parentRevisionId,
                                     String startEvent, String endEvent, Integer minutes, Integer hours,
                                     String note, String reason) {
        return db.queryForObject("""
            insert into turnaround_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                start_event, end_event, minutes, hours, note, reason, created_by)
            values(?, ?, ?, false, null, ?, ?, ?, ?, ?, ?, ?, ?) returning id
            """, UUID.class, org, branchId, revision, parentRevisionId, startEvent, endEvent, minutes, hours, note, reason, actor);
    }

    public UUID insertRestoreInheritance(UUID org, UUID actor, UUID branchId, long revision, String reason) {
        return db.queryForObject("""
            insert into turnaround_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                start_event, end_event, minutes, hours, note, reason, created_by)
            values(?, ?, ?, true, null, null, null, null, null, null, null, ?, ?) returning id
            """, UUID.class, org, branchId, revision, reason, actor);
    }

    public record RawTestTarget(UUID testId, String testCode, String testName, String departmentName,
                                UUID draftRevisionId, long draftRevision,
                                String startEvent, String endEvent, String minutes, String hours, String note) {}

    public List<RawTestTarget> testTargets() {
        return db.query("select * from turnaround_test_targets()", (rs, n) -> new RawTestTarget(
            rs.getObject("test_id", UUID.class), rs.getString("test_code"),
            rs.getString("test_name"), rs.getString("department_name"),
            rs.getObject("draft_revision_id", UUID.class), rs.getLong("draft_revision"),
            rs.getString("start_event"), rs.getString("end_event"),
            rs.getString("minutes"), rs.getString("hours"), rs.getString("turnaround_note")));
    }

    public List<AuditEntry> auditHistory(UUID branchId, int limit) {
        return db.query("select * from turnaround_settings_audit(?, ?)",
            (rs, n) -> new AuditEntry(
                rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
                rs.getString("actor_kind"), rs.getObject("actor_id", UUID.class),
                rs.getString("target_scope"), rs.getString("action"), rs.getString("entity_type"),
                rs.getObject("entity_id", UUID.class), rs.getString("changes_text"),
                rs.getTimestamp("created_at").toInstant()),
            branchId, limit);
    }

    private Revision readRevision(ResultSet rs, int n) throws SQLException {
        return new Revision(
            rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
            rs.getLong("revision"), rs.getBoolean("inherited"),
            (Boolean) rs.getObject("branch_override_allowed"),
            rs.getObject("parent_revision", UUID.class),
            rs.getString("start_event"), rs.getString("end_event"),
            rs.getObject("minutes", Integer.class), rs.getObject("hours", Integer.class),
            rs.getString("note"), rs.getString("reason"),
            rs.getObject("created_by", UUID.class), rs.getTimestamp("created_at").toInstant());
    }
}
