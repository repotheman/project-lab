package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.catalog.domain.PriceMasterRules.*;

class PriceMasterRulesTest {
    @Test void parsesExactNonNegativePlainDecimalsAndRejectsInvalidForms() {
        assertEquals("12345678901234567890.0050",
            parseNonNegativeDecimal("12345678901234567890.0050").toPlainString());
        assertEquals(0, parseNonNegativeDecimal("0").signum());
        for (String bad : List.of("", "-1", "1e2", "NaN", ".5", "12.", "1,000.00")) {
            assertThrows(IllegalArgumentException.class, () -> parseNonNegativeDecimal(bad), bad);
        }
    }

    @Test void validatesPeriodsContainmentAndHalfOpenOverlap() {
        Instant t0 = Instant.parse("2027-01-01T00:00:00Z");
        Instant t1 = Instant.parse("2027-02-01T00:00:00Z");
        Instant t2 = Instant.parse("2027-03-01T00:00:00Z");
        assertThrows(IllegalArgumentException.class, () -> validatePeriod(t1, t1));
        assertThrows(IllegalArgumentException.class, () -> validatePeriod(t2, t1));
        assertTrue(windowContains(t0, t2, t0, t1));
        assertFalse(windowContains(t0, t1, t0, null));
        assertFalse(windowsOverlap(t0, t1, t1, t2)); // half-open boundary touches, no overlap
        assertTrue(windowsOverlap(t0, t2, t1, null));
    }

    @Test void computesBulkDiffAndClassifiesInheritanceStatuses() {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID(), d = UUID.randomUUID();
        var prev = Map.of(a, new BigDecimal("10.00"), b, new BigDecimal("20.00"), d, new BigDecimal("5.00"));
        var next = Map.of(a, new BigDecimal("10.00"), b, new BigDecimal("22.50"), c, new BigDecimal("99.99"));
        var diff = new HashMap<UUID, BulkAction>();
        computeDiff("TEST", prev, next).forEach(r -> diff.put(r.itemRevision(), r.action()));
        assertEquals(BulkAction.UNCHANGED, diff.get(a));
        assertEquals(BulkAction.CHANGED, diff.get(b));
        assertEquals(BulkAction.ADDED, diff.get(c));
        assertEquals(BulkAction.REMOVED, diff.get(d));

        assertEquals(InheritanceStatus.INHERITED, classifyEntry(true, true, false, false));
        assertEquals(InheritanceStatus.OVERRIDDEN, classifyEntry(true, true, true, false));
        assertEquals(InheritanceStatus.INELIGIBLE_BRANCH, classifyEntry(true, false, true, false));
        assertEquals(InheritanceStatus.NOT_IN_PARENT, classifyEntry(false, true, true, false));
        assertEquals(InheritanceStatus.MISSING_BASE, classifyEntry(false, true, false, false));
        assertEquals(InheritanceStatus.OVERLAP, classifyEntry(true, true, true, true));
    }
}
