package com.labbuddy.billing.repository;

import com.labbuddy.billing.dto.response.BillingSettingsResponse.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class BillingSettingsRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;

    BillingSettingsRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public void lockDomain(UUID org) {
        db.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, org + ":billing-settings");
    }

    public List<BranchOption> activeBranches() {
        return db.query("select id, code, name from billing_settings_active_branches()",
            (rs, n) -> new BranchOption(rs.getObject("id", UUID.class), rs.getString("code"), rs.getString("name")));
    }

    public List<ReferenceOption> referenceOptions() {
        return db.query("select kind, id, code, name, active from billing_settings_reference_options()",
            (rs, n) -> new ReferenceOption(rs.getString("kind"), rs.getObject("id", UUID.class),
                rs.getString("code"), rs.getString("name"), rs.getBoolean("active")));
    }

    public long latestRevision(UUID org, UUID branchId) {
        return db.queryForObject("""
            select coalesce(max(revision), 0) from billing_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid
            """, Long.class, org, branchId);
    }

    public List<Revision> history(UUID org, UUID branchId, int limit) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   settings, reason, created_by, created_at
              from billing_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid
             order by revision desc limit ?
            """, this::readRevision, org, branchId, limit);
    }

    public Optional<Revision> findByRevision(UUID org, UUID branchId, long revision) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   settings, reason, created_by, created_at
              from billing_settings_config
             where organization_id = ? and branch_id is not distinct from ?::uuid and revision = ?
            """, this::readRevision, org, branchId, revision).stream().findFirst();
    }

    public Optional<Revision> find(UUID org, UUID id) {
        return db.query("""
            select id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                   settings, reason, created_by, created_at
              from billing_settings_config
             where organization_id = ? and id = ?
            """, this::readRevision, org, id).stream().findFirst();
    }

    public UUID insertOrganization(UUID org, UUID actor, long revision, boolean overrideAllowed,
                                   SettingsPayload settings, String reason) {
        return db.queryForObject("""
            insert into billing_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                settings, reason, created_by)
            values(?, null, ?, false, ?, null, ?::jsonb, ?, ?) returning id
            """, UUID.class, org, revision, overrideAllowed, json.writeValueAsString(settings), reason, actor);
    }

    public UUID insertBranchOverride(UUID org, UUID actor, UUID branchId, long revision, UUID parentRevisionId,
                                     SettingsPayload settings, String reason) {
        return db.queryForObject("""
            insert into billing_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                settings, reason, created_by)
            values(?, ?, ?, false, null, ?, ?::jsonb, ?, ?) returning id
            """, UUID.class, org, branchId, revision, parentRevisionId, json.writeValueAsString(settings), reason, actor);
    }

    public UUID insertRestoreInheritance(UUID org, UUID actor, UUID branchId, long revision, String reason) {
        return db.queryForObject("""
            insert into billing_settings_config(
                organization_id, branch_id, revision, inherited, branch_override_allowed, parent_revision,
                settings, reason, created_by)
            values(?, ?, ?, true, null, null, null, ?, ?) returning id
            """, UUID.class, org, branchId, revision, reason, actor);
    }

    public List<AuditEntry> auditHistory(UUID branchId, int limit) {
        return db.query("select * from billing_settings_audit(?, ?)",
            (rs, n) -> new AuditEntry(
                rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
                rs.getString("actor_kind"), rs.getObject("actor_id", UUID.class),
                rs.getString("target_scope"), rs.getString("action"), rs.getString("entity_type"),
                rs.getObject("entity_id", UUID.class), rs.getString("changes_text"),
                rs.getTimestamp("created_at").toInstant()),
            branchId, limit);
    }

    private Revision readRevision(ResultSet rs, int n) throws SQLException {
        String raw = rs.getString("settings");
        SettingsPayload payload = raw == null ? null : json.readValue(raw, SettingsPayload.class);
        return new Revision(
            rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
            rs.getLong("revision"), rs.getBoolean("inherited"),
            (Boolean) rs.getObject("branch_override_allowed"),
            rs.getObject("parent_revision", UUID.class),
            payload, rs.getString("reason"),
            rs.getObject("created_by", UUID.class), rs.getTimestamp("created_at").toInstant());
    }
}
