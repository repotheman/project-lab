package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.dto.DraftData.*;
import com.labbuddy.catalog.domain.RateTimeline;
import com.labbuddy.catalog.domain.DraftComposition;
import com.labbuddy.catalog.dto.request.CreatePriceDraftRequest;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import static org.junit.jupiter.api.Assertions.*;

public final class PriceDraftScenarios {
    private PriceDraftScenarios() {}
    public static void verify(JdbcTemplate db,UUID org,UUID branch,UUID definition) {
        var repo=new PriceDraftRepository(db.getDataSource());
        var test=db.queryForObject("select test_id from clinical_draft_revisions where organization_id=? and id=?",
            UUID.class,org,definition);
        var item=new DraftComposition.Component(org,test,definition);
        var bundle=new DraftComposition.Group(org,DraftComposition.Kind.PACKAGE,UUID.randomUUID(),List.of(item));
        var groups=new CompositionDraftRepository(db.getDataSource());
        assertTrue(groups.inspectComposition(org,List.of(bundle),List.of()).isEmpty());
        assertEquals(Set.of(DraftComposition.Issue.STANDALONE_OVERLAP),
            groups.inspectComposition(org,List.of(bundle),List.of(item)).get(test));
        assertThrows(CatalogConflict.class,()->groups.inspectComposition(UUID.randomUUID(),List.of(bundle),List.of()));
        assertThrows(IllegalArgumentException.class,()->groups.inspectComposition(org,List.of(),
            List.of(new DraftComposition.Component(org,UUID.randomUUID(),definition))));
        var actor=db.queryForObject("select created_by from clinical_draft_revisions where id=?",UUID.class,definition);
        for (var kind:DraftComposition.Kind.values()) {
            var group=UUID.randomUUID();
            var create=new CompositionDraftRepository.Proposal(group,0,kind,"Synthetic","First",List.of(item));
            var id=groups.append(org,actor,create);
            var category=UUID.randomUUID();
            var baseRates=new PriceList("fixture",Instant.EPOCH,Instant.EPOCH.plusSeconds(90),List.of(),
                new RateScope("CORPORATE",category,null,Set.of(branch)),
                List.of(new PackageRate(id,new BigDecimal("10.00500"))));
            var rates=new CreatePriceDraftRequest(0,"fixture",baseRates);
            if (kind==DraftComposition.Kind.PROFILE) {
                assertThrows(DataIntegrityViolationException.class,()->repo.append(org,null,actor,UUID.randomUUID(),rates));
            } else {
                var rateList=UUID.randomUUID();
                var baseId=repo.append(org,null,actor,rateList,rates);
                assertEquals(baseRates,repo.history(org,null,rateList,0,1).getFirst().proposal());
                var branchRates=new PriceList("fixture",Instant.EPOCH,Instant.EPOCH.plusSeconds(60),List.of(),
                    new RateScope("CORPORATE",category,baseId,Set.of()),
                    List.of(new PackageRate(id,new BigDecimal("9.9900"))));
                var child=repo.append(org,branch,actor,UUID.randomUUID(),new CreatePriceDraftRequest(0,"fixture",branchRates));
                var packageKey=new RateTimeline.Key(org,RateTimeline.Category.CORPORATE,category,
                    RateTimeline.Item.PACKAGE,id,"fixture");
                assertEquals(new BigDecimal("9.9900"),repo.compareStored(packageKey,branch,baseId,child,Instant.EPOCH).branchAmount());
                assertThrows(CatalogConflict.class,()->repo.compare(packageKey,branch,baseId,child,
                    Map.of(baseId,Set.of(branch)),Instant.EPOCH));
                assertThrows(CatalogConflict.class,()->repo.compareStored(new RateTimeline.Key(org,
                    RateTimeline.Category.CUSTOMER,category,RateTimeline.Item.PACKAGE,id,"fixture"),
                    branch,baseId,child,Instant.EPOCH));
                assertThrows(DataIntegrityViolationException.class,()->repo.append(org,branch,actor,UUID.randomUUID(),
                    new CreatePriceDraftRequest(0,"outside parent",new PriceList("fixture",Instant.EPOCH,null,
                        List.of(),branchRates.scope(),branchRates.packages()))));
                assertThrows(DataIntegrityViolationException.class,()->db.update(
                    "insert into price_draft_eligible_branches values(?,?,?)",org,baseId,UUID.randomUUID()));
            }
            assertThrows(CatalogConflict.class,()->groups.append(org,actor,create));
            assertThrows(CatalogConflict.class,()->groups.append(org,actor,
                new CompositionDraftRepository.Proposal(group,1,kind,"Synthetic","Duplicate",List.of(item,item))));
            groups.append(org,actor,new CompositionDraftRepository.Proposal(group,1,kind,"Changed","Second",List.of(item)));
            var history=groups.history(org,group,0,10);
            assertEquals(2,history.size());
            assertEquals("Changed",history.getFirst().name());
            assertEquals("Synthetic",history.getLast().name());
            assertEquals(id,history.getLast().group().revision());
            assertEquals(List.of(item),history.getLast().group().components());
            assertTrue(groups.history(UUID.randomUUID(),group,0,10).isEmpty());
            assertThrows(DataIntegrityViolationException.class,()->db.update(
                "insert into composition_draft_members values(?,?,?,?)",org,id,1,UUID.randomUUID()));
            assertEquals(1,db.queryForObject("select count(*) from audit_events where entity_id=? and action='COMPOSITION_DRAFT_STAGED'",
                Integer.class,id));
        }
        var proposal=new PriceList("fixture",Instant.EPOCH,null,
            List.of(new Entry(definition,new BigDecimal("1.23004500"))));
        var first=new CreatePriceDraftRequest(0,"fixture",proposal);
        UUID shared=UUID.randomUUID(), local=UUID.randomUUID();
        var revision=repo.append(org,null,actor,shared,first);
        var end=Instant.EPOCH.plusSeconds(60);
        var localRevision=repo.append(org,branch,actor,local,new CreatePriceDraftRequest(0,"local",
            new PriceList("fixture",Instant.EPOCH,end,List.of(new Entry(definition,new BigDecimal("2.1000"))))));
        repo.append(org,branch,actor,local,new CreatePriceDraftRequest(1,"second",proposal));
        assertThrows(CatalogConflict.class,()->repo.append(org,branch,actor,local,first));
        assertThrows(CatalogConflict.class,()->repo.append(org,null,actor,local,first));
        assertEquals(2,repo.history(org,branch,local,0,10).getFirst().revision());
        var key=new RateTimeline.Key(org,RateTimeline.Category.CUSTOMER,UUID.randomUUID(),
            RateTimeline.Item.TEST,definition,"fixture");
        var allowed=Map.of(revision,Set.of(branch));
        var comparison=repo.compare(key,branch,revision,localRevision,allowed,Instant.EPOCH);
        assertTrue(comparison.insideOverrideWindow());
        assertEquals(0,new BigDecimal("2.1").compareTo(comparison.branchAmount()));
        assertEquals(0,new BigDecimal("1.230045").compareTo(comparison.baseAmount()));
        assertFalse(repo.compare(key,branch,revision,localRevision,allowed,end).insideOverrideWindow());
        assertThrows(CatalogConflict.class,()->repo.compare(key,branch,revision,localRevision,Map.of(),end));
        assertThrows(CatalogConflict.class,()->repo.compare(key,UUID.randomUUID(),revision,localRevision,allowed,end));
        var foreign=new RateTimeline.Key(UUID.randomUUID(),key.category(),key.categoryId(),key.item(),definition,"fixture");
        assertThrows(CatalogConflict.class,()->repo.compare(foreign,branch,revision,localRevision,allowed,end));
        assertEquals(proposal,repo.history(org,null,shared,0,10).getFirst().proposal());
        assertTrue(repo.history(org,branch,shared,0,10).isEmpty());
        assertTrue(repo.history(UUID.randomUUID(),branch,local,0,10).isEmpty());
        assertThrows(DataIntegrityViolationException.class,()->db.update(
            "insert into price_draft_entries values(?,?,?,?)",org,revision,UUID.randomUUID(),BigDecimal.ONE));
        assertThrows(DataIntegrityViolationException.class,()->repo.append(org,branch,actor,local,
            new CreatePriceDraftRequest(2,"fixture",new PriceList("fixture",Instant.EPOCH,null,
                List.of(new Entry(UUID.randomUUID(),BigDecimal.ONE))))));
        assertEquals(2,repo.history(org,branch,local,0,10).size());
        assertEquals(0,db.update("delete from price_draft_entries where revision_id=?",revision));
        assertEquals(1,db.queryForObject("select count(*) from audit_events where entity_id=? and action='PRICE_DRAFT_STAGED'",
            Integer.class,revision));
        for (var table:List.of("price_draft_lists","price_draft_revisions","price_draft_entries",
                "composition_draft_revisions","composition_draft_members","price_draft_packages","price_draft_eligible_branches")) {
            for (var privilege:List.of("UPDATE","DELETE"))
                assertFalse(db.queryForObject("select has_table_privilege('lab_runtime',?,?)",Boolean.class,table,privilege));
            for (var role:List.of("lab_identity","lab_resolver"))
                for (var privilege:List.of("SELECT","INSERT","UPDATE","DELETE"))
                    assertFalse(db.queryForObject("select has_table_privilege(?,?,?)",Boolean.class,role,table,privilege));
        }
    }
}
