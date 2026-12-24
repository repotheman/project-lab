package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.DraftData.*;
import com.labbuddy.catalog.mapper.DraftMapper;
import com.labbuddy.catalog.domain.RateTimeline;
import java.time.Instant;
import java.math.BigDecimal;
import com.labbuddy.catalog.dto.request.CreatePriceDraftRequest;
import com.labbuddy.catalog.dto.response.PriceDraftResponse;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.sql.Timestamp;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Disposable private staging only. Deliberately neither a bean nor accessible via the runtime role. */
public final class PriceDraftRepository {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;

    public PriceDraftRepository(DataSource staging) {
        db=new JdbcTemplate(staging);
        tx=new TransactionTemplate(new DataSourceTransactionManager(staging));
    }

    public UUID append(UUID org, UUID branch, UUID actor, UUID list, CreatePriceDraftRequest request) {
        return tx.execute(status->{
            if (db.queryForList("select id from organizations where id=? for update",org).isEmpty())
                throw new CatalogConflict("PRICE_DRAFT_SCOPE");
            if (request.expectedRevision()==0)
                db.update("""
                    insert into price_draft_lists(organization_id,id,branch_id) values(?,?,?)
                    on conflict do nothing
                    """,org,list,branch);
            // All list writers serialize before deriving the next revision, including first insert.
            if (db.queryForList("""
                select id from price_draft_lists where organization_id=? and id=?
                  and branch_id is not distinct from ?::uuid
                """,org,list,branch).isEmpty()) throw new CatalogConflict("PRICE_DRAFT_SCOPE");
            long latest=db.queryForObject("""
                select coalesce(max(revision),0) from price_draft_revisions where organization_id=? and list_id=?
                """,Long.class,org,list);
            if (latest!=request.expectedRevision()) throw new CatalogConflict("PRICE_DRAFT_STALE");
            var p=DraftMapper.prices(request.proposal());
            var scope=request.proposal().scope();
            UUID id=db.queryForObject("""
                insert into price_draft_revisions(organization_id,list_id,revision,currency,effective_from,
                    effective_until,reason,created_by,category_kind,category_id,parent_revision)
                    values(?,?,?,?,?,?,?,?,?,?,?) returning id
                """,UUID.class,org,list,latest+1,p.currency(),Timestamp.from(p.effectiveFrom()),
                p.effectiveUntil()==null?null:Timestamp.from(p.effectiveUntil()),request.reason(),actor,
                scope==null?null:RateTimeline.Category.valueOf(scope.category()).name(),scope==null?null:scope.categoryId(),
                scope==null?null:scope.parentRevision());
            if (scope!=null) for (var site:scope.eligibleBranches())
                db.update("insert into price_draft_eligible_branches values(?,?,?)",org,id,site);
            for (var rate:request.proposal().packages())
                db.update("insert into price_draft_packages values(?,?,?,?)",org,id,rate.packageRevision(),rate.amount());
            for (var item:p.entries()) {
                db.update("""
                    insert into price_draft_entries(organization_id,revision_id,definition_revision,amount)
                    values(?,?,?,?)
                    """,org,id,item.definitionRevision(),item.amount());
            }
            db.update("""
                insert into audit_events(organization_id,branch_id,actor_kind,target_scope,system_principal,
                  subject_user_id,action,entity_type,entity_id,correlation_id)
                values(?,?,'SYSTEM',?,'price-draft-staging',?,'PRICE_DRAFT_STAGED','price_draft',?,?)
                """,org,branch,branch==null?"ORGANIZATION":"BRANCH",actor,id,UUID.randomUUID());
            return id;
        });
    }

    /** Private comparison of explicitly selected revisions. No current-price lookup or billing output. */
    public record Comparison(UUID baseRevision, BigDecimal baseAmount, UUID branchRevision,
                             BigDecimal branchAmount, boolean insideOverrideWindow) {}

    public Comparison compare(RateTimeline.Key key, UUID branch, UUID base, UUID override,
                              Map<UUID,Set<UUID>> eligible, Instant event) {
        if (branch==null || base==null || override==null || base.equals(override))
            throw new IllegalArgumentException("Expected two distinct rate revisions and a branch");
        record Candidate(RateTimeline.Window window, BigDecimal amount) {}
        // One snapshot. Category and eligibility belong to the synthetic scenario, never a stored entitlement.
        var rows=db.query("""
            select r.id,l.branch_id,r.effective_from,r.effective_until,e.amount
              from price_draft_revisions r
              join price_draft_lists l on (l.organization_id,l.id)=(r.organization_id,r.list_id)
              join (select organization_id,revision_id,definition_revision,amount,'TEST' kind from price_draft_entries
                    union all select organization_id,revision_id,package_revision,amount,'PACKAGE' from price_draft_packages
              ) e on (e.organization_id,e.revision_id)=(r.organization_id,r.id)
             where r.organization_id=? and e.definition_revision=? and r.currency=?
               and e.kind=? and ((r.category_id is null and ?)
                 or (r.category_id=? and r.category_kind=? and not ?
                   and (l.branch_id is null or (r.parent_revision=? and exists (
                     select from price_draft_eligible_branches b where b.organization_id=r.organization_id
                       and b.revision_id=r.parent_revision and b.branch_id=l.branch_id)))))
               and ((r.id=? and l.branch_id is null) or (r.id=? and l.branch_id=?))
             order by l.branch_id nulls first
            """,(rs,n)->{
                var scope=rs.getObject("branch_id",UUID.class);
                var until=rs.getTimestamp("effective_until");
                return new Candidate(new RateTimeline.Window(key,rs.getObject("id",UUID.class),scope,
                    scope==null?null:base,rs.getTimestamp("effective_from").toInstant(),
                    until==null?null:until.toInstant()),rs.getBigDecimal("amount"));
            },key.organization(),key.itemRevision(),key.currency(),key.item().name(),eligible!=null,
                key.categoryId(),key.category().name(),eligible!=null,base,base,override,branch);
        if (rows.size()!=2) throw new CatalogConflict("PRICE_DRAFT_SCOPE");
        var windows=rows.stream().map(Candidate::window).toList();
        // V31 enforces exact parent eligibility at insert and seals both revisions.
        if (!RateTimeline.inspect(key,windows,eligible==null?Map.of(base,Set.of(branch)):eligible,event).isEmpty())
            throw new CatalogConflict("PRICE_DRAFT_TIMELINE");
        return new Comparison(base,rows.getFirst().amount(),override,rows.getLast().amount(),
            windows.getLast().includes(event));
    }

    public Comparison compareStored(RateTimeline.Key key, UUID branch, UUID base, UUID override, Instant event) {
        return compare(key,branch,base,override,null,event);
    }

    public List<PriceDraftResponse> history(UUID org, UUID branch, UUID list, int page, int size) {
        if (page<0 || size<1 || size>25) throw new IllegalArgumentException();
        return tx.execute(status->db.query("""
            select r.* from price_draft_revisions r join price_draft_lists l
              on (l.organization_id,l.id)=(r.organization_id,r.list_id)
            where r.organization_id=? and r.list_id=? and l.branch_id is not distinct from ?::uuid
            order by r.revision desc limit ? offset ?
            """,(rs,n)->{
                var id=rs.getObject("id",UUID.class);
                var entries=db.query("""
                    select definition_revision,amount from price_draft_entries
                    where organization_id=? and revision_id=? order by definition_revision
                    """,(row,i)->new Entry(row.getObject(1,UUID.class),row.getBigDecimal(2)),org,id);
                var until=rs.getTimestamp("effective_until");
                var category=rs.getString("category_kind");
                var scope=category==null?null:new RateScope(category,
                    rs.getObject("category_id",UUID.class),rs.getObject("parent_revision",UUID.class),
                    Set.copyOf(db.queryForList("""
                        select branch_id from price_draft_eligible_branches where organization_id=? and revision_id=?
                        """,UUID.class,org,id)));
                var packages=db.query("""
                    select package_revision,amount from price_draft_packages
                    where organization_id=? and revision_id=? order by package_revision
                    """,(row,i)->new PackageRate(row.getObject(1,UUID.class),row.getBigDecimal(2)),org,id);
                var proposal=new PriceList(rs.getString("currency"),rs.getTimestamp("effective_from").toInstant(),
                    until==null?null:until.toInstant(),entries,scope,packages);
                return new PriceDraftResponse(id,list,branch,rs.getLong("revision"),rs.getString("reason"),
                    proposal,rs.getTimestamp("created_at").toInstant());
            },org,list,branch,size,(long)page*size));
    }
}
