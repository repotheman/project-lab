package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.CatalogDraft.Definition;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.PinInfo;
import com.labbuddy.catalog.dto.response.ClinicalDraftResponse.PinSummary;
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
        return findRevision(org,test,revisionId).orElseThrow();
    }

    public Optional<ClinicalDraftResponse> findRevision(UUID org, UUID test, UUID revisionId) {
        return db.query("""
            select id,revision,reason,definition,created_at from clinical_draft_revisions
            where organization_id=? and test_id=? and id=?
            """,(rs,n)->enrich(org,readRow(rs,test)),org,test,revisionId).stream().findFirst();
    }

    public Optional<ClinicalDraftResponse> findByRevisionNumber(UUID org, UUID test, long revision) {
        return db.query("""
            select id,revision,reason,definition,created_at from clinical_draft_revisions
            where organization_id=? and test_id=? and revision=?
            """,(rs,n)->enrich(org,readRow(rs,test)),org,test,revision).stream().findFirst();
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
                return Optional.of(new CatalogPageResponse<>(
                    items.stream().map(r->enrich(org,r)).toList(),page,size,total));
            },size,(long)page*size,org,test);
    }

    private ClinicalDraftResponse enrich(UUID org, ClinicalDraftResponse row) {
        var def = row.definition();
        var paramIds = new LinkedHashSet<UUID>();
        var refIds = new LinkedHashSet<UUID>();
        for (var p : def.parameters()) {
            if (p.sourceRevision() != null) paramIds.add(p.sourceRevision());
            if (p.referenceSourceRevision() != null) refIds.add(p.referenceSourceRevision());
        }
        var specIds = new LinkedHashSet<UUID>();
        var contIds = new LinkedHashSet<UUID>();
        for (var sp : def.specimens()) {
            if (sp.sourceRevision() != null) specIds.add(sp.sourceRevision());
            if (sp.containerSourceRevision() != null) contIds.add(sp.containerSourceRevision());
        }
        var pMap = loadParamPins(org, paramIds);
        var rMap = loadRefPins(org, refIds);
        var sMap = loadSpecimenPins(org, specIds);
        var cMap = loadContainerPins(org, contIds);

        var pPins = new ArrayList<PinInfo>();
        var rPins = new ArrayList<PinInfo>();
        for (var p : def.parameters()) {
            if (p.sourceRevision() != null && pMap.containsKey(p.sourceRevision()))
                pPins.add(withKey(pMap.get(p.sourceRevision()), p.code()));
            if (p.referenceSourceRevision() != null && rMap.containsKey(p.referenceSourceRevision()))
                rPins.add(withKey(rMap.get(p.referenceSourceRevision()), p.code()));
        }
        var sPins = new ArrayList<PinInfo>();
        var cPins = new ArrayList<PinInfo>();
        for (int i = 0; i < def.specimens().size(); i++) {
            var sp = def.specimens().get(i);
            String key = String.valueOf(i);
            if (sp.sourceRevision() != null && sMap.containsKey(sp.sourceRevision()))
                sPins.add(withKey(sMap.get(sp.sourceRevision()), key));
            if (sp.containerSourceRevision() != null && cMap.containsKey(sp.containerSourceRevision()))
                cPins.add(withKey(cMap.get(sp.containerSourceRevision()), key));
        }
        return new ClinicalDraftResponse(row.id(), row.testId(), row.revision(), row.reason(),
            row.definition(), row.createdAt(), new PinSummary(pPins, rPins, sPins, cPins));
    }

    private Map<UUID, PinInfo> loadParamPins(UUID org, Set<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        var map = new HashMap<UUID, PinInfo>();
        db.query("""
            select r.id, r.parameter_id, d.code, r.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from parameter_draft_revisions r
              join parameter_drafts d on (d.organization_id, d.id) = (r.organization_id, r.parameter_id)
              join lateral (
                  select id, revision from parameter_draft_revisions x
                   where x.organization_id = r.organization_id and x.parameter_id = r.parameter_id
                   order by x.revision desc limit 1
              ) head on true
             where r.organization_id = ? and r.id = any(?::uuid[])
            """, rs -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                UUID id = rs.getObject("id", UUID.class);
                map.put(id, new PinInfo("", rs.getObject("parameter_id", UUID.class), rs.getString("code"),
                    id, pinned, rs.getObject("latest_id", UUID.class), latest, pinned < latest));
            }, org, ids.toArray(UUID[]::new));
        return map;
    }

    private Map<UUID, PinInfo> loadRefPins(UUID org, Set<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        var map = new HashMap<UUID, PinInfo>();
        db.query("""
            select r.id, r.reference_id, d.code, r.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from reference_range_draft_revisions r
              join reference_range_drafts d on (d.organization_id, d.id) = (r.organization_id, r.reference_id)
              join lateral (
                  select id, revision from reference_range_draft_revisions x
                   where x.organization_id = r.organization_id and x.reference_id = r.reference_id
                   order by x.revision desc limit 1
              ) head on true
             where r.organization_id = ? and r.id = any(?::uuid[])
            """, rs -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                UUID id = rs.getObject("id", UUID.class);
                map.put(id, new PinInfo("", rs.getObject("reference_id", UUID.class), rs.getString("code"),
                    id, pinned, rs.getObject("latest_id", UUID.class), latest, pinned < latest));
            }, org, ids.toArray(UUID[]::new));
        return map;
    }

    private Map<UUID, PinInfo> loadSpecimenPins(UUID org, Set<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        var map = new HashMap<UUID, PinInfo>();
        db.query("""
            select r.id, r.specimen_id, d.code, r.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from specimen_draft_revisions r
              join specimen_drafts d on (d.organization_id, d.id) = (r.organization_id, r.specimen_id)
              join lateral (
                  select id, revision from specimen_draft_revisions x
                   where x.organization_id = r.organization_id and x.specimen_id = r.specimen_id
                   order by x.revision desc limit 1
              ) head on true
             where r.organization_id = ? and r.id = any(?::uuid[])
            """, rs -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                UUID id = rs.getObject("id", UUID.class);
                map.put(id, new PinInfo("", rs.getObject("specimen_id", UUID.class), rs.getString("code"),
                    id, pinned, rs.getObject("latest_id", UUID.class), latest, pinned < latest));
            }, org, ids.toArray(UUID[]::new));
        return map;
    }

    private Map<UUID, PinInfo> loadContainerPins(UUID org, Set<UUID> ids) {
        if (ids.isEmpty()) return Map.of();
        var map = new HashMap<UUID, PinInfo>();
        db.query("""
            select r.id, r.container_id, d.code, r.revision as pinned_rev,
                   head.id as latest_id, head.revision as latest_rev
              from container_draft_revisions r
              join container_drafts d on (d.organization_id, d.id) = (r.organization_id, r.container_id)
              join lateral (
                  select id, revision from container_draft_revisions x
                   where x.organization_id = r.organization_id and x.container_id = r.container_id
                   order by x.revision desc limit 1
              ) head on true
             where r.organization_id = ? and r.id = any(?::uuid[])
            """, rs -> {
                long pinned = rs.getLong("pinned_rev");
                long latest = rs.getLong("latest_rev");
                UUID id = rs.getObject("id", UUID.class);
                map.put(id, new PinInfo("", rs.getObject("container_id", UUID.class), rs.getString("code"),
                    id, pinned, rs.getObject("latest_id", UUID.class), latest, pinned < latest));
            }, org, ids.toArray(UUID[]::new));
        return map;
    }

    private static PinInfo withKey(PinInfo src, String key) {
        return new PinInfo(key, src.sourceId(), src.code(), src.pinnedRevisionId(), src.pinnedRevision(),
            src.latestRevisionId(), src.latestRevision(), src.hasNewerRevision());
    }

    private ClinicalDraftResponse readRow(ResultSet rs, UUID test) throws SQLException {
        return new ClinicalDraftResponse(rs.getObject("id",UUID.class),test,rs.getLong("revision"),
            rs.getString("reason"),json.readValue(rs.getString("definition"),DraftData.Definition.class),
            rs.getTimestamp("created_at").toInstant());
    }
}
