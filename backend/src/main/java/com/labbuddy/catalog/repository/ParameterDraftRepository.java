package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse.Usage;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ParameterDraftRepository {
    private static final String COLUMNS = "r.id,r.parameter_id,r.revision,r.reason,r.definition,r.created_at ";
    private final JdbcTemplate db;
    private final JsonMapper json;

    ParameterDraftRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }

    public List<ParameterDraftResponse> list(UUID org, String search, String kind, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from parameter_drafts p join lateral (
                select * from parameter_draft_revisions
                where organization_id=p.organization_id and parameter_id=p.id
                order by revision desc limit 1
            ) r on true
            where p.organization_id=? and (strpos(lower(p.code),?)>0 or strpos(lower(r.definition->>'label'),?)>0)
              and (?='' or r.definition->>'kind'=?)
            order by p.code limit ? offset ?
            """, this::read, org, search, search, kind, kind, size, offset);
    }

    public List<ParameterDraftResponse> history(UUID org, UUID parameter, int offset, int size) {
        return db.query("select " + COLUMNS + """
            from parameter_draft_revisions r where organization_id=? and parameter_id=?
            order by revision desc limit ? offset ?
            """, this::read, org, parameter, size, offset);
    }

    public List<Usage> usage(UUID org, UUID parameter, int offset, int size) {
        return db.query("""
            select t.id,t.code,t.name,d.revision as test_revision,r.revision as parameter_revision,
                   profile.code as profile_code,profile.revision as profile_revision
            from parameter_draft_revisions r
            join test_draft_parameter_pins p on (p.organization_id,p.parameter_revision)=(r.organization_id,r.id)
            join clinical_draft_revisions d on (d.organization_id,d.id)=(p.organization_id,p.test_revision)
            join tests t on (t.organization_id,t.id)=(d.organization_id,d.test_id)
            left join lateral (
                select i.code,g.revision
                from composition_draft_members m
                join composition_draft_revisions g on (g.organization_id,g.id)=(m.organization_id,m.group_revision)
                join composition_draft_identities i on (i.organization_id,i.group_id)=(g.organization_id,g.group_id)
                where (m.organization_id,m.definition_revision)=(d.organization_id,d.id) and i.kind='PROFILE'
            ) profile on true
            where r.organization_id=? and r.parameter_id=?
            order by t.code,d.revision desc,profile.code,profile.revision
            limit ? offset ?
            """, (rs,n)->new Usage(rs.getObject("id",UUID.class),rs.getString("code"),rs.getString("name"),
                rs.getLong("test_revision"),rs.getLong("parameter_revision"),rs.getString("profile_code"),
                rs.getObject("profile_revision",Long.class)), org, parameter, size, offset);
    }

    public Optional<ParameterDraftResponse> find(UUID org, UUID id) {
        return db.query("select "+COLUMNS+" from parameter_draft_revisions r where organization_id=? and id=?",
            this::read,org,id).stream().findFirst();
    }

    public Optional<ParameterDraftResponse> findByRevision(UUID org, UUID parameter, long revision) {
        return db.query("select "+COLUMNS+" from parameter_draft_revisions r where organization_id=? and parameter_id=? and revision=?",
            this::read,org,parameter,revision).stream().findFirst();
    }

    public ParameterDraftResponse enrich(UUID org, ParameterDraftResponse row) {
        if (row.definition().referenceSourceRevision() == null) return row;
        var pin = db.query("""
            select rr.reference_id, rd.code, rr.id as pinned_id, rr.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from reference_range_draft_revisions rr
              join reference_range_drafts rd on (rd.organization_id, rd.id) = (rr.organization_id, rr.reference_id)
              join lateral (
                  select id, revision from reference_range_draft_revisions x
                   where x.organization_id = rr.organization_id and x.reference_id = rr.reference_id
                   order by x.revision desc limit 1
              ) head on true
             where rr.organization_id = ? and rr.id = ?
            """, (rs, n) -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                return new ParameterDraftResponse.ReferencePin(
                    rs.getObject("reference_id", UUID.class), rs.getString("code"),
                    rs.getObject("pinned_id", UUID.class), pinned,
                    rs.getObject("latest_id", UUID.class), latest, pinned < latest);
            }, org, row.definition().referenceSourceRevision()).stream().findFirst().orElse(null);
        return new ParameterDraftResponse(row.id(), row.parameterId(), row.revision(), row.reason(),
            row.definition(), row.createdAt(), pin);
    }

    public UUID create(UUID org, String code) {
        return db.queryForObject("insert into parameter_drafts(organization_id,code) values(?,?) returning id",
            UUID.class,org,code);
    }

    public void serialize(UUID org, UUID parameter) {
        db.queryForMap("select pg_advisory_xact_lock(hashtextextended(?,391))",org+"/"+parameter);
    }

    public UUID append(UUID org, UUID actor, UUID parameter, long version, String reason, CatalogDraft.Parameter definition) {
        return db.queryForObject("""
            insert into parameter_draft_revisions(organization_id,parameter_id,revision,definition,reason,created_by)
            values(?,?,?,?::jsonb,?,?) returning id
            """,UUID.class,
            org,parameter,version,json.writeValueAsString(definition),reason,actor);
    }

    private ParameterDraftResponse read(ResultSet row, int index) throws SQLException {
        return new ParameterDraftResponse(row.getObject("id",UUID.class),row.getObject("parameter_id",UUID.class),
            row.getLong("revision"),row.getString("reason"),json.readValue(row.getString("definition"),DraftData.Parameter.class),
            row.getTimestamp("created_at").toInstant());
    }
}
