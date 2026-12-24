package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.CatalogDraft.Definition;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class ClinicalDraftRepository {
    private final JdbcTemplate db;
    private final JsonMapper json;

    ClinicalDraftRepository(JdbcTemplate db, JsonMapper json) {
        this.db=db;
        this.json=json;
    }

    public boolean lockTarget(UUID org, UUID test, UUID department) {
        return !db.queryForList("""
            select t.id from tests t join departments d on d.organization_id=t.organization_id
            where t.organization_id=? and t.id=? and not t.active and d.id=? and d.active
            for update of t for share of d
            """,org,test,department).isEmpty();
    }

    public long latest(UUID org, UUID test) {
        return db.queryForObject("""
            select coalesce(max(revision),0) from clinical_draft_revisions where organization_id=? and test_id=?
            """,Long.class,org,test);
    }

    public UUID append(UUID org, UUID test, UUID actor, long revision, String reason, Definition definition) {
        return db.queryForObject("""
            insert into clinical_draft_revisions(organization_id,test_id,revision,department_id,definition,reason,created_by)
            values(?,?,?,?,?::jsonb,?,?) returning id
            """,UUID.class,org,test,revision,definition.department(),json.writeValueAsString(definition),reason,actor);
    }

    public ClinicalDraftResponse readRevision(UUID org, UUID test, UUID revisionId) {
        return db.query("""
            select id,revision,reason,definition,created_at from clinical_draft_revisions
            where organization_id=? and test_id=? and id=?
            """,(rs,n)->readRow(rs,test),org,test,revisionId).getFirst();
    }

    public Optional<CatalogPageResponse<ClinicalDraftResponse>> history(UUID org, UUID test, int page, int size) {
        // The page and its optimistic-concurrency baseline must come from one snapshot.
        return db.query("""
            select draft.*,head.revision as latest_revision
            from tests t
            cross join lateral (
                select coalesce(max(revision),0) as revision from clinical_draft_revisions
                where organization_id=t.organization_id and test_id=t.id
            ) head
            left join lateral (
                select id,revision,reason,definition,created_at from clinical_draft_revisions
                where organization_id=t.organization_id and test_id=t.id
                order by revision desc limit ? offset ?
            ) draft on true
            where t.organization_id=? and t.id=?
            order by draft.revision desc
            """,rs->{
                if (!rs.next()) return Optional.empty();
                long total=rs.getLong("latest_revision");
                var items=new ArrayList<ClinicalDraftResponse>();
                do {
                    if (rs.getObject("id")!=null) items.add(readRow(rs,test));
                } while (rs.next());
                return Optional.of(new CatalogPageResponse<>(items,page,size,total));
            },size,(long)page*size,org,test);
    }

    private ClinicalDraftResponse readRow(ResultSet rs, UUID test) throws SQLException {
        return new ClinicalDraftResponse(rs.getObject("id",UUID.class),test,rs.getLong("revision"),
            rs.getString("reason"),json.readValue(rs.getString("definition"),com.labbuddy.catalog.dto.DraftData.Definition.class),
            rs.getTimestamp("created_at").toInstant());
    }
}
