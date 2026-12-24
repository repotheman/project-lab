package com.labbuddy.catalog.domain;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.catalog.domain.DraftComposition.*;
import static com.labbuddy.catalog.domain.DraftComposition.Issue.*;

class DraftCompositionTest {
    private final UUID lab=UUID.randomUUID(), test=UUID.randomUUID();
    private final Component first=new Component(lab,test,UUID.randomUUID());
    private final Component newer=new Component(lab,test,UUID.randomUUID());

    private Group bundle(Component... components) {
        return new Group(lab,Kind.PACKAGE,UUID.randomUUID(),List.of(components));
    }

    @Test void presentationNeverCreatesCommercialOverlap() {
        var profile=new Group(lab,Kind.PROFILE,UUID.randomUUID(),List.of(first));
        assertTrue(inspect(lab,Set.of(first),List.of(profile,bundle(first)),List.of()).isEmpty());
        assertTrue(inspect(lab,Set.of(first),List.of(profile),List.of(first)).isEmpty());
    }

    @Test void reportsEveryConflictWithoutChoosingARevisionOrCharge() {
        var issues=inspect(lab,Set.of(first,newer),List.of(bundle(first,first),bundle(newer)),List.of(first));
        assertEquals(Set.of(DUPLICATE_COMPONENT,REVISION_CONFLICT,PACKAGE_OVERLAP,STANDALONE_OVERLAP),issues.get(test));
        assertThrows(UnsupportedOperationException.class,()->issues.get(test).clear());
    }

    @Test void historyKeepsExactComponentsAfterRevision() {
        var source=new ArrayList<>(List.of(first));
        var original=new Group(lab,Kind.PACKAGE,UUID.randomUUID(),source);
        source.set(0,newer);
        assertEquals(List.of(first),original.components());
        assertTrue(inspect(lab,Set.of(first,newer),List.of(original),List.of()).isEmpty());
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(newer),List.of(original),List.of()));
    }

    @Test void collidingIdentifiersCannotCrossTenantsOrRebindTests() {
        var other=UUID.randomUUID();
        var collision=new Component(other,test,first.revision());
        var forged=new Component(lab,UUID.randomUUID(),first.revision());
        assertTrue(inspect(other,Set.of(collision),List.of(),List.of(collision)).isEmpty());
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(collision),List.of(),List.of()));
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(first),List.of(bundle(collision)),List.of()));
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(first),List.of(),List.of(forged)));
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(first,forged),List.of(),List.of()));
    }

    @Test void emptyRepeatedAndForeignGroupsFailClosed() {
        var group=bundle(first);
        assertThrows(IllegalArgumentException.class,()->bundle());
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(first),List.of(group,group),List.of()));
        var other=new Group(UUID.randomUUID(),Kind.PROFILE,UUID.randomUUID(),List.of(first));
        assertThrows(IllegalArgumentException.class,()->inspect(lab,Set.of(first),List.of(other),List.of()));
    }
}
