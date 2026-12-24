package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.DraftComposition;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Isolated staging only. Neither a Spring bean nor accessible to the runtime role. */
public final class CompositionDraftRepository {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;

    public CompositionDraftRepository(DataSource staging) {
        db=new JdbcTemplate(staging);
        tx=new TransactionTemplate(new DataSourceTransactionManager(staging));
    }

    public record Proposal(UUID group,long expectedRevision,DraftComposition.Kind kind,String name,
                           String reason,List<DraftComposition.Component> components) {
        public Proposal {
            Objects.requireNonNull(group);
            Objects.requireNonNull(kind);
            components=List.copyOf(components);
            if (expectedRevision<0 || name.isBlank() || reason.isBlank())
                throw new IllegalArgumentException("Invalid composition");
        }
    }
    public record Snapshot(long revision,String name,String reason,DraftComposition.Group group) {}

    public UUID append(UUID org,UUID actor,Proposal proposal) {
        return tx.execute(status->{
            if (db.queryForList("select id from organizations where id=? for update",org).isEmpty())
                throw new CatalogConflict("COMPOSITION_SCOPE");
            var latest=db.queryForList("""
                select revision,kind from composition_draft_revisions
                where organization_id=? and group_id=? order by revision desc limit 1
                """,org,proposal.group());
            if (latest.isEmpty() ? proposal.expectedRevision()!=0 :
                !Objects.equals(latest.getFirst().get("revision"),proposal.expectedRevision()) ||
                !proposal.kind().name().equals(latest.getFirst().get("kind")))
                throw new CatalogConflict("COMPOSITION_STALE");
            var revision=UUID.randomUUID();
            var group=new DraftComposition.Group(org,proposal.kind(),revision,proposal.components());
            if (!inspectComposition(org,List.of(group),List.of()).isEmpty())
                throw new CatalogConflict("COMPOSITION_CONFLICT");
            db.update("""
                insert into composition_draft_revisions(organization_id,id,group_id,revision,kind,name,reason,created_by)
                values(?,?,?,?,?,?,?,?)
                """,org,revision,proposal.group(),proposal.expectedRevision()+1,proposal.kind().name(),
                proposal.name().strip(),proposal.reason().strip(),actor);
            int ordinal=0;
            for (var item:group.components())
                db.update("insert into composition_draft_members values(?,?,?,?)",org,revision,ordinal++,item.revision());
            db.update("""
                insert into audit_events(organization_id,actor_kind,target_scope,system_principal,
                    subject_user_id,action,entity_type,entity_id,correlation_id)
                values(?,'SYSTEM','ORGANIZATION','composition-draft-staging',?,
                    'COMPOSITION_DRAFT_STAGED','composition_draft',?,?)
                """,org,actor,revision,UUID.randomUUID());
            return revision;
        });
    }

    public List<Snapshot> history(UUID org,UUID group,int page,int size) {
        if (page<0 || size<1 || size>25) throw new IllegalArgumentException();
        return tx.execute(status->db.query("""
            select id,revision,kind,name,reason from composition_draft_revisions
            where organization_id=? and group_id=? order by revision desc limit ? offset ?
            """,(rs,n)->{
                var id=rs.getObject("id",UUID.class);
                var members=db.query("""
                    select d.test_id,d.id from composition_draft_members m join clinical_draft_revisions d
                    on (d.organization_id,d.id)=(m.organization_id,m.definition_revision)
                    where m.organization_id=? and m.group_revision=? order by m.ordinal
                    """,(row,i)->new DraftComposition.Component(org,row.getObject(1,UUID.class),
                        row.getObject(2,UUID.class)),org,id);
                return new Snapshot(rs.getLong("revision"),rs.getString("name"),rs.getString("reason"),
                    new DraftComposition.Group(org,DraftComposition.Kind.valueOf(rs.getString("kind")),id,members));
            },org,group,size,(long)page*size));
    }

    /** Check selected identities against one organization's immutable clinical archive. */
    public Map<UUID,Set<DraftComposition.Issue>> inspectComposition(UUID org,
            List<DraftComposition.Group> groups,List<DraftComposition.Component> standalone) {
        var requested=new HashSet<UUID>();
        for (var group:groups)
            for (var item:group.components()) requested.add(item.revision());
        for (var item:standalone) requested.add(item.revision());
        if (requested.isEmpty()) throw new IllegalArgumentException("Empty selection");
        var archive=db.query("""
            select test_id,id from clinical_draft_revisions
            where organization_id=? and id=any(?::uuid[])
            """,(rs,n)->new DraftComposition.Component(org,rs.getObject(1,UUID.class),
                rs.getObject(2,UUID.class)),org,requested.toArray(UUID[]::new));
        if (archive.size()!=requested.size()) throw new CatalogConflict("COMPOSITION_SCOPE");
        return DraftComposition.inspect(org,Set.copyOf(archive),groups,standalone);
    }
}
