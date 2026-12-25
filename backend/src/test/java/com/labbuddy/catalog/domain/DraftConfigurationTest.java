package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static com.labbuddy.catalog.domain.RateTimeline.*;
import static org.junit.jupiter.api.Assertions.*;

class DraftConfigurationTest {
    private final UUID org = UUID.randomUUID(), branch = UUID.randomUUID(), revision = UUID.randomUUID();
    private final UUID category = UUID.randomUUID(), subject = UUID.randomUUID();
    private final Instant start = Instant.EPOCH, end = start.plusSeconds(20);
    private final Key key = new Key(org, Category.CORPORATE, category, Item.PACKAGE, subject, "fixture");
    private final Window base = new Window(key, revision, null, null, start, end);
    private final Map<UUID, Set<UUID>> eligibility = Map.of(revision, Set.of(branch));

    private Window site(UUID parent, Instant from, Instant until) {
        return new Window(key, UUID.randomUUID(), branch, parent, from, until);
    }

    @Test void exactParentEligibleScopeAndExclusiveEnd() {
        var local = site(revision, start, end);
        var next = new Window(key, UUID.randomUUID(), null, null, end, null);
        assertEquals(Set.of(), inspect(key, List.of(next, local, base), eligibility, end));
        assertEquals(Set.of(Issue.MISSING_BASE), inspect(key,List.of(local,base),eligibility,end));
        assertEquals(Set.of(Issue.INELIGIBLE_BRANCH), inspect(key,List.of(local,base),Map.of(),start));
        assertEquals(Set.of(Issue.INVALID_PARENT), inspect(key,List.of(base,next,site(revision,start,null)),eligibility,start));
        assertTrue(inspect(key,List.of(base,site(UUID.randomUUID(),start,end)),eligibility,start)
            .contains(Issue.INVALID_PARENT));
        assertThrows(IllegalArgumentException.class,()->site(revision,end,end));
    }

    @Test void rejectsAmbiguousFuturePeriodsAndDuplicateRevision() {
        var local = site(revision,start.plusSeconds(2),end);
        assertEquals(Set.of(Issue.OVERLAP),inspect(key,List.of(base,local,site(revision,start.plusSeconds(3),end)),
            eligibility,start));
        assertTrue(inspect(key,List.of(base,base),eligibility,start).contains(Issue.DUPLICATE_REVISION));
        assertTrue(inspect(key,List.of(base,new Window(key,UUID.randomUUID(),null,null,start,null)),eligibility,start)
            .contains(Issue.OVERLAP));
    }

    @Test void noCrossTenantCategoryOrItemFallback() {
        for (var other : List.of(
            new Key(UUID.randomUUID(),key.category(),category,key.item(),subject,key.currency()),
            new Key(org,Category.CUSTOMER,category,key.item(),subject,key.currency()),
            new Key(org,key.category(),UUID.randomUUID(),key.item(),subject,key.currency()),
            new Key(org,key.category(),category,Item.TEST,subject,key.currency()),
            new Key(org,key.category(),category,key.item(),UUID.randomUUID(),key.currency()),
            new Key(org,key.category(),category,key.item(),subject,"other"))) {
            assertEquals(Set.of(Issue.WRONG_KEY,Issue.MISSING_BASE),inspect(other,List.of(base),eligibility,start));
        }
    }

    private final DraftBands.Group group = new DraftBands.Group(org,revision,subject,category,"fixture");

    @Test void structuredReferenceConflictsRequireIdenticalCriteria() {
        var criteria=new CatalogDraft.Applicability(null,"YEARS","1","9");
        var other=new CatalogDraft.Applicability(null,"MONTHS","1","9");
        var first=new CatalogDraft.Range("Synthetic","First",BigDecimal.ONE,true,
            BigDecimal.TEN,true,null,"REFERENCE",criteria);
        var overlap=new CatalogDraft.Range("Synthetic","Second",BigDecimal.TEN,true,
            null,null,null,"REFERENCE",criteria);
        var separate=new CatalogDraft.Range("Synthetic","Other",BigDecimal.TEN,true,
            null,null,null,"REFERENCE",other);
        var unit=new CatalogDraft.Unit("fixture","Synthetic unit");
        var conflicting=new CatalogDraft.Parameter("SYN","Synthetic",CatalogDraft.Kind.NUMERIC,unit,List.of(),List.of(first,overlap));
        var differentGroups=new CatalogDraft.Parameter("SYN","Synthetic",CatalogDraft.Kind.NUMERIC,unit,List.of(),List.of(first,separate));
        assertThrows(IllegalArgumentException.class,()->DraftBands.verifyStructuredReferences(org,revision,conflicting));
        assertDoesNotThrow(()->DraftBands.verifyStructuredReferences(org,revision,differentGroups));
    }

    private DraftBands.Band band(String low, Boolean includeLow, String high, Boolean includeHigh) {
        return new DraftBands.Band(group,UUID.randomUUID(),new CatalogDraft.Range("synthetic","example",
            low==null?null:new BigDecimal(low),includeLow,high==null?null:new BigDecimal(high),includeHigh,null));
    }

    @ParameterizedTest @EnumSource(DraftBands.Issue.class)
    void equalityAtBoundaryHasNoImplicitInclusion(DraftBands.Issue issue) {
        boolean inclusive = issue == DraftBands.Issue.OVERLAP;
        var left = band(null,null,"1.00",inclusive);
        var right = band("1",inclusive,null,null);
        assertEquals(List.of(new DraftBands.Finding(issue,left.id(),right.id())),
            DraftBands.inspect(group,List.of(right,left)));
        assertTrue(DraftBands.inspect(group,List.of(left,band("1",!inclusive,null,null))).isEmpty());
    }

    @Test void nestingDoesNotCreateFalseGapsAndOrderDoesNotMatter() {
        var rows = List.of(band("0",true,"10",false),band("1",true,"2",true),band("3",true,"4",true),
            band("10",true,null,null));
        var findings = DraftBands.inspect(group,rows);
        assertEquals(2,findings.size());
        assertTrue(findings.stream().allMatch(f->f.issue()==DraftBands.Issue.OVERLAP));
        assertEquals(findings,DraftBands.inspect(group,rows.reversed()));
    }

    @Test void noInferenceFromUnscopedOrDescriptiveRanges() {
        var single = band("1",true,"1",true);
        assertThrows(IllegalArgumentException.class,()->DraftBands.inspect(group,List.of(single,single)));
        assertThrows(IllegalArgumentException.class,()->DraftBands.inspect(group,List.of()));
        assertThrows(IllegalArgumentException.class,()->band(null,null,null,null));
        assertThrows(IllegalArgumentException.class,()->DraftBands.inspect(
            new DraftBands.Group(org,revision,subject,UUID.randomUUID(),"fixture"),List.of(single)));
    }
}
