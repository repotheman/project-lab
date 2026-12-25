package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.response.SpecimenDraftResponse;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class SpecimenDraftRepository {
    private static final String COLUMNS = "r.id,r.specimen_id,(select code from specimen_drafts p where (p.organization_id,p.id)=(r.organization_id,r.specimen_id)) as code,r.revision,r.reason,r.definition,r.created_at ";
    private final JdbcTemplate db;
    private final JsonMapper json;

    SpecimenDraftRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }

    public List<SpecimenDraftResponse> list(UUID org, String search, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from specimen_drafts p join lateral (
                select * from specimen_draft_revisions
                where organization_id=p.organization_id and specimen_id=p.id
                order by revision desc limit 1
            ) r on true
            where p.organization_id=? and (strpos(lower(p.code),?)>0 or strpos(lower(r.definition->>'material'),?)>0)
            order by p.code limit ? offset ?
            """, this::read, org, search, search, size, offset);
    }

    public List<SpecimenDraftResponse> history(UUID org, UUID specimen, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from specimen_draft_revisions r where organization_id=? and specimen_id=?
            order by revision desc limit ? offset ?
            """, this::read, org, specimen, size, offset);
    }

    public Optional<SpecimenDraftResponse> find(UUID org, UUID id) {
        return db.query("select "+COLUMNS+" from specimen_draft_revisions r where organization_id=? and id=?",
            this::read,org,id).stream().findFirst();
    }

    public Optional<SpecimenDraftResponse> findByRevision(UUID org, UUID specimen, long revision) {
        return db.query("select "+COLUMNS+" from specimen_draft_revisions r where organization_id=? and specimen_id=? and revision=?",
            this::read,org,specimen,revision).stream().findFirst();
    }

    public List<SpecimenDraftResponse.Usage> usage(UUID org, UUID specimen) {
        long latest = db.queryForObject("""
            select coalesce(max(revision), 0) from specimen_draft_revisions
             where organization_id = ? and specimen_id = ?
            """, Long.class, org, specimen);
        return db.query("""
            select t.id, t.code, t.name, d.revision as test_revision, r.revision as specimen_revision
              from specimen_draft_revisions r
              join test_draft_specimen_pins p on (p.organization_id, p.specimen_revision) = (r.organization_id, r.id)
              join clinical_draft_revisions d on (d.organization_id, d.id) = (p.organization_id, p.test_revision)
              join tests t on (t.organization_id, t.id) = (d.organization_id, d.test_id)
             where r.organization_id = ? and r.specimen_id = ?
             order by t.code, d.revision desc
            """, (rs, n) -> {
                long pinned = rs.getLong("specimen_revision");
                return new SpecimenDraftResponse.Usage(
                    rs.getObject("id", UUID.class), rs.getString("code"), rs.getString("name"),
                    rs.getLong("test_revision"), pinned, latest, pinned < latest);
            }, org, specimen);
    }

    public SpecimenDraftResponse enrich(UUID org, SpecimenDraftResponse row) {
        if (row.definition().containerSourceRevision() == null) return row;
        var pin = db.query("""
            select cr.container_id, cd.code, cr.id as pinned_id, cr.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from container_draft_revisions cr
              join container_drafts cd on (cd.organization_id, cd.id) = (cr.organization_id, cr.container_id)
              join lateral (
                  select id, revision from container_draft_revisions x
                   where x.organization_id = cr.organization_id and x.container_id = cr.container_id
                   order by x.revision desc limit 1
              ) head on true
             where cr.organization_id = ? and cr.id = ?
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                return new SpecimenDraftResponse.ContainerPin(
                    rs.getObject("container_id", UUID.class), rs.getString("code"),
                    rs.getObject("pinned_id", UUID.class), pinned,
                    rs.getObject("latest_id", UUID.class), latest, pinned < latest);
            }, org, row.definition().containerSourceRevision()).stream().findFirst().orElse(null);
        return new SpecimenDraftResponse(row.id(), row.specimenId(), row.code(), row.revision(), row.reason(),
            row.definition(), row.createdAt(), pin);
    }

    public UUID create(UUID org, String code) {
        return db.queryForObject("insert into specimen_drafts(organization_id,code) values(?,?) returning id",
            UUID.class,org,code);
    }

    public void serialize(UUID org, UUID specimen) {
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,391))",org+"/"+specimen);
    }

    public UUID append(UUID org, UUID actor, UUID specimen, long version, String reason, CatalogDraft.Specimen definition) {
        return db.queryForObject("""
            insert into specimen_draft_revisions(organization_id,specimen_id,revision,definition,reason,created_by)
            values(?,?,?,?::jsonb,?,?) returning id
            """,UUID.class,
            org,specimen,version,json.writeValueAsString(definition),reason,actor);
    }

    private SpecimenDraftResponse read(ResultSet row, int index) throws SQLException {
        return new SpecimenDraftResponse(row.getObject("id",UUID.class),row.getObject("specimen_id",UUID.class),
            row.getString("code"),row.getLong("revision"),row.getString("reason"),json.readValue(row.getString("definition"),DraftData.Specimen.class),
            row.getTimestamp("created_at").toInstant());
    }
}
