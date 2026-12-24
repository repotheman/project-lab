package com.labbuddy.catalog.domain;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.catalog.domain.PackageMasterRules.*;

class PackageMasterRulesTest {
    @Test void validatesCodeAndRejectsEmptyOrDuplicateRevisions() {
        assertEquals("PKG_01", normalizeCode(" pkg_01 "));
        assertTrue(validCode("PKG_01"));
        assertFalse(validCode("BAD CODE!"));
        assertThrows(IllegalArgumentException.class, () -> validateMemberList(List.of()));
        UUID rev = UUID.randomUUID();
        assertThrows(IllegalArgumentException.class, () -> validateMemberList(List.of(rev, rev)));
    }

    @Test void computesOrderedMemberDiffAcrossRevisions() {
        UUID t1 = UUID.randomUUID(), t2 = UUID.randomUUID(), t3 = UUID.randomUUID();
        UUID r1a = UUID.randomUUID(), r1b = UUID.randomUUID(), r2 = UUID.randomUUID(), r3 = UUID.randomUUID();
        var previous = List.of(new MemberSnapshot(t1, r1a, 0), new MemberSnapshot(t2, r2, 1));
        var next = List.of(new MemberSnapshot(t1, r1b, 0), new MemberSnapshot(t3, r3, 1));
        var changes = new LinkedHashMap<UUID, ComponentChange>();
        diffMembers(previous, next).forEach(d -> changes.put(d.testId(), d.change()));
        assertEquals(ComponentChange.REVISION_CHANGED, changes.get(t1));
        assertEquals(ComponentChange.ADDED, changes.get(t3));
        assertEquals(ComponentChange.REMOVED, changes.get(t2));
    }
}
