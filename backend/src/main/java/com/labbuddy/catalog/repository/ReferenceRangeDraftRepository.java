package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ReferenceRangeDraftRepository {
    private static final String COLUMNS = """
        r.id, r.reference_id,
        (select d.code from reference_range_drafts d where (d.organization_id, d.id) = (r.organization_id, r.reference_id)) as code,
        r.revision, r.reason, r.definition, r.created_at
        """;

    private final JdbcTemplate db;
    private final JsonMapper json;

    ReferenceRangeDraftRepository(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public List<ReferenceRangeDraftResponse> list(UUID org, String search, String kind, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from reference_range_drafts p join lateral (
                select * from reference_range_draft_revisions
                 where organization_id = p.organization_id and reference_id = p.id
                 order by revision desc limit 1
            ) r on true
            where p.organization_id = ?
              and (strpos(lower(p.code), ?) > 0
                   or strpos(lower(coalesce(r.definition->>'name', '')), ?) > 0)
              and (? = '' or r.definition->>'parameterKind' = ?)
            order by p.code limit ? offset ?
            """, this::read, org, search, search, kind, kind, size, offset);
    }

    public List<ReferenceRangeDraftResponse> history(UUID org, UUID referenceId, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from reference_range_draft_revisions r
             where organization_id = ? and reference_id = ?
             order by revision desc limit ? offset ?
            """, this::read, org, referenceId, size, offset);
    }

    public Optional<ReferenceRangeDraftResponse> find(UUID org, UUID revisionId) {
        return db.query("select " + COLUMNS + """
            from reference_range_draft_revisions r
             where organization_id = ? and id = ?
            """, this::read, org, revisionId).stream().findFirst();
    }

    public Optional<ReferenceRangeDraftResponse> findByRevision(UUID org, UUID referenceId, long revision) {
        return db.query("select " + COLUMNS + """
            from reference_range_draft_revisions r
             where organization_id = ? and reference_id = ? and revision = ?
            """, this::read, org, referenceId, revision).stream().findFirst();
    }

    public Optional<ReferenceRangeDraftResponse> latest(UUID org, UUID referenceId) {
        return db.query("select " + COLUMNS + """
            from reference_range_draft_revisions r
             where organization_id = ? and reference_id = ?
             order by revision desc limit 1
            """, this::read, org, referenceId).stream().findFirst();
    }

    public UUID create(UUID org, String code) {
        return db.queryForObject(
            "insert into reference_range_drafts(organization_id, code) values(?, ?) returning id",
            UUID.class, org, code);
    }

    public void serialize(UUID org, UUID referenceId) {
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?, 411))", org + "/ref/" + referenceId);
    }

    public UUID append(UUID org, UUID actor, UUID referenceId, long version, String reason,
                       DraftData.ReferenceDefinition definition) {
        return db.queryForObject("""
            insert into reference_range_draft_revisions(organization_id, reference_id, revision, definition, reason, created_by)
            values(?, ?, ?, ?::jsonb, ?, ?) returning id
            """, UUID.class, org, referenceId, version, json.writeValueAsString(definition), reason, actor);
    }

    public Impact impact(UUID org, ReferenceRangeDraftResponse latest) {
        var params = db.query("""
            select pr.parameter_id, pr.id as param_rev_id, pd.code, pr.definition->>'label' as label,
                   pr.revision as param_rev, rr.revision as pinned_rev
              from reference_range_draft_revisions rr
              join parameter_draft_reference_pins pin
                on (pin.organization_id, pin.reference_revision) = (rr.organization_id, rr.id)
              join parameter_draft_revisions pr
                on (pr.organization_id, pr.id) = (pin.organization_id, pin.parameter_revision)
              join parameter_drafts pd
                on (pd.organization_id, pd.id) = (pr.organization_id, pr.parameter_id)
             where rr.organization_id = ? and rr.reference_id = ?
             order by pd.code, pr.revision desc
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                return new AffectedParameter(
                    rs.getObject("parameter_id", UUID.class),
                    rs.getObject("param_rev_id", UUID.class),
                    rs.getString("code"),
                    rs.getString("label"),
                    rs.getLong("param_rev"),
                    pinned,
                    latest.revision(),
                    pinned < latest.revision());
            }, org, latest.referenceId());

        var tests = db.query("""
            select d.test_id, d.id as test_rev_id, t.code, t.name, d.revision as test_rev, rr.revision as pinned_rev
              from reference_range_draft_revisions rr
              join test_draft_reference_pins pin
                on (pin.organization_id, pin.reference_revision) = (rr.organization_id, rr.id)
              join clinical_draft_revisions d
                on (d.organization_id, d.id) = (pin.organization_id, pin.test_revision)
              join tests t
                on (t.organization_id, t.id) = (d.organization_id, d.test_id)
             where rr.organization_id = ? and rr.reference_id = ?
             order by t.code, d.revision desc
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                return new AffectedTest(
                    rs.getObject("test_id", UUID.class),
                    rs.getObject("test_rev_id", UUID.class),
                    rs.getString("code"),
                    rs.getString("name"),
                    rs.getLong("test_rev"),
                    pinned,
                    latest.revision(),
                    pinned < latest.revision());
            }, org, latest.referenceId());

        List<AffectedProfile> profiles = db.query("""
            select distinct i.group_id, i.code, g.name, g.revision, 'TEST' as via_kind, t.code as via_code
              from reference_range_draft_revisions rr
              join test_draft_reference_pins pin
                on (pin.organization_id, pin.reference_revision) = (rr.organization_id, rr.id)
              join composition_draft_members m
                on (m.organization_id, m.definition_revision) = (pin.organization_id, pin.test_revision)
              join composition_draft_revisions g
                on (g.organization_id, g.id) = (m.organization_id, m.group_revision)
              join composition_draft_identities i
                on (i.organization_id, i.group_id) = (g.organization_id, g.group_id)
              join clinical_draft_revisions d
                on (d.organization_id, d.id) = (pin.organization_id, pin.test_revision)
              join tests t
                on (t.organization_id, t.id) = (d.organization_id, d.test_id)
             where rr.organization_id = ? and rr.reference_id = ? and i.kind = 'PROFILE'
            union
            select distinct i.group_id, i.code, g.name, g.revision, 'PARAMETER' as via_kind, pd.code as via_code
              from reference_range_draft_revisions rr
              join parameter_draft_reference_pins pin
                on (pin.organization_id, pin.reference_revision) = (rr.organization_id, rr.id)
              join profile_draft_parameter_pins pm
                on (pm.organization_id, pm.parameter_revision) = (pin.organization_id, pin.parameter_revision)
              join composition_draft_revisions g
                on (g.organization_id, g.id) = (pm.organization_id, pm.group_revision)
              join composition_draft_identities i
                on (i.organization_id, i.group_id) = (g.organization_id, g.group_id)
              join parameter_draft_revisions pr
                on (pr.organization_id, pr.id) = (pin.organization_id, pin.parameter_revision)
              join parameter_drafts pd
                on (pd.organization_id, pd.id) = (pr.organization_id, pr.parameter_id)
             where rr.organization_id = ? and rr.reference_id = ? and i.kind = 'PROFILE'
             order by 2, 4 desc
            """, (rs, n) -> new AffectedProfile(
                rs.getObject("group_id", UUID.class),
                rs.getString("code"),
                rs.getString("name"),
                rs.getLong("revision"),
                rs.getString("via_kind"),
                rs.getString("via_code")),
            org, latest.referenceId(), org, latest.referenceId());

        return new Impact(latest.referenceId(), latest.code(), latest.revision(), latest.id(),
            params, tests, profiles);
    }

    private ReferenceRangeDraftResponse read(ResultSet row, int index) throws SQLException {
        return new ReferenceRangeDraftResponse(
            row.getObject("id", UUID.class),
            row.getObject("reference_id", UUID.class),
            row.getString("code"),
            row.getLong("revision"),
            row.getString("reason"),
            json.readValue(row.getString("definition"), DraftData.ReferenceDefinition.class),
            row.getTimestamp("created_at").toInstant());
    }
}
