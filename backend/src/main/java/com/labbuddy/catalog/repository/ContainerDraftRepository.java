package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ContainerDraftRepository {
    private static final String COLUMNS = """
        r.id, r.container_id,
        (select c.code from container_drafts c where (c.organization_id, c.id) = (r.organization_id, r.container_id)) as code,
        r.revision, r.reason, r.definition, r.created_at
        """;

    private final JdbcTemplate db;
    private final JsonMapper json;

    ContainerDraftRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public List<ContainerDraftResponse> list(UUID org, String search, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from container_drafts c join lateral (
                select * from container_draft_revisions
                 where organization_id = c.organization_id and container_id = c.id
                 order by revision desc limit 1
            ) r on true
            where c.organization_id = ?
              and (strpos(lower(c.code), ?) > 0
                   or strpos(lower(coalesce(r.definition->>'name', '')), ?) > 0)
            order by c.code limit ? offset ?
            """, this::read, org, search, search, size, offset);
    }

    public List<ContainerDraftResponse> history(UUID org, UUID containerId, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from container_draft_revisions r
             where organization_id = ? and container_id = ?
             order by revision desc limit ? offset ?
            """, this::read, org, containerId, size, offset);
    }

    public Optional<ContainerDraftResponse> find(UUID org, UUID revisionId) {
        return db.query("select " + COLUMNS + """
            from container_draft_revisions r
             where organization_id = ? and id = ?
            """, this::read, org, revisionId).stream().findFirst();
    }

    public Optional<ContainerDraftResponse> findByRevision(UUID org, UUID containerId, long revision) {
        return db.query("select " + COLUMNS + """
            from container_draft_revisions r
             where organization_id = ? and container_id = ? and revision = ?
            """, this::read, org, containerId, revision).stream().findFirst();
    }

    public Optional<ContainerDraftResponse> latest(UUID org, UUID containerId) {
        return db.query("select " + COLUMNS + """
            from container_draft_revisions r
             where organization_id = ? and container_id = ?
             order by revision desc limit 1
            """, this::read, org, containerId).stream().findFirst();
    }

    public UUID create(UUID org, String code) {
        return db.queryForObject(
            "insert into container_drafts(organization_id, code) values(?, ?) returning id",
            UUID.class, org, code);
    }

    public void serialize(UUID org, UUID containerId) {
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?, 412))", org + "/cnt/" + containerId);
    }

    public UUID append(UUID org, UUID actor, UUID containerId, long version, String reason,
                       DraftData.ContainerDefinition definition) {
        return db.queryForObject("""
            insert into container_draft_revisions(organization_id, container_id, revision, definition, reason, created_by)
            values(?, ?, ?, ?::jsonb, ?, ?) returning id
            """, UUID.class, org, containerId, version, json.writeValueAsString(definition), reason, actor);
    }

    public Usage usage(UUID org, ContainerDraftResponse latest) {
        var specimens = db.query("""
            select sr.specimen_id, sr.id as spec_rev_id, sd.code, sr.definition->>'material' as material,
                   sr.revision as spec_rev, cr.revision as pinned_rev
              from container_draft_revisions cr
              join specimen_draft_container_pins pin
                on (pin.organization_id, pin.container_revision) = (cr.organization_id, cr.id)
              join specimen_draft_revisions sr
                on (sr.organization_id, sr.id) = (pin.organization_id, pin.specimen_revision)
              join specimen_drafts sd
                on (sd.organization_id, sd.id) = (sr.organization_id, sr.specimen_id)
             where cr.organization_id = ? and cr.container_id = ?
             order by sd.code, sr.revision desc
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                return new SpecimenUsage(
                    rs.getObject("specimen_id", UUID.class),
                    rs.getObject("spec_rev_id", UUID.class),
                    rs.getString("code"),
                    rs.getString("material"),
                    rs.getLong("spec_rev"),
                    pinned,
                    latest.revision(),
                    pinned < latest.revision());
            }, org, latest.containerId());

        var tests = db.query("""
            select d.test_id, d.id as test_rev_id, t.code, t.name, d.revision as test_rev, cr.revision as pinned_rev
              from container_draft_revisions cr
              join test_draft_container_pins pin
                on (pin.organization_id, pin.container_revision) = (cr.organization_id, cr.id)
              join clinical_draft_revisions d
                on (d.organization_id, d.id) = (pin.organization_id, pin.test_revision)
              join tests t
                on (t.organization_id, t.id) = (d.organization_id, d.test_id)
             where cr.organization_id = ? and cr.container_id = ?
             order by t.code, d.revision desc
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                return new TestUsage(
                    rs.getObject("test_id", UUID.class),
                    rs.getObject("test_rev_id", UUID.class),
                    rs.getString("code"),
                    rs.getString("name"),
                    rs.getLong("test_rev"),
                    pinned,
                    latest.revision(),
                    pinned < latest.revision());
            }, org, latest.containerId());

        return new Usage(latest.containerId(), latest.code(), latest.revision(), latest.id(), specimens, tests);
    }

    private ContainerDraftResponse read(ResultSet row, int index) throws SQLException {
        return new ContainerDraftResponse(
            row.getObject("id", UUID.class),
            row.getObject("container_id", UUID.class),
            row.getString("code"),
            row.getLong("revision"),
            row.getString("reason"),
            json.readValue(row.getString("definition"), DraftData.ContainerDefinition.class),
            row.getTimestamp("created_at").toInstant());
    }
}
