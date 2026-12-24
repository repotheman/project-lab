package com.labbuddy.catalog.domain;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class CatalogRulesTest {
    @Test
    void normalizesAndValidatesCodesLocaleIndependently() {
        assertEquals("HEM_01", CatalogRules.normalizeCode("  hem_01 "));
        assertEquals("CBC-2", CatalogRules.normalizeCode("\tcbc-2\n"));
        assertTrue(CatalogRules.validCode(CatalogRules.normalizeCode("hem")));
        assertTrue(CatalogRules.validCode("A".repeat(24)));
        assertFalse(CatalogRules.validCode("A".repeat(25)));
        assertFalse(CatalogRules.validCode(""));
        assertFalse(CatalogRules.validCode("HEM 1"));
        assertFalse(CatalogRules.validCode("HEM.1"));
        assertFalse(CatalogRules.validCode("HEM/1"));
    }

    @Test
    void validatesNamesSortsAndPaging() {
        assertEquals("Hematology", CatalogRules.normalizeName("  Hematology "));
        assertTrue(CatalogRules.validDepartmentName("Hematology"));
        assertFalse(CatalogRules.validDepartmentName(""));
        assertFalse(CatalogRules.validDepartmentName("X".repeat(121)));
        assertTrue(CatalogRules.validTestName("Complete Blood Count"));
        assertFalse(CatalogRules.validTestName("X".repeat(161)));

        assertEquals("-createdAt", CatalogRules.validateSort(null));
        assertEquals("-createdAt", CatalogRules.validateSort(""));
        assertEquals("name", CatalogRules.validateSort("name"));
        assertEquals("-name", CatalogRules.validateSort("-name"));
        assertEquals("createdAt", CatalogRules.validateSort("createdAt"));
        assertNull(CatalogRules.validateSort("code"));
        assertNull(CatalogRules.validateSort("name;drop table departments"));

        assertTrue(CatalogRules.validPage(0, 25));
        assertTrue(CatalogRules.validPage(2, 100));
        assertFalse(CatalogRules.validPage(-1, 25));
        assertFalse(CatalogRules.validPage(0, 0));
        assertFalse(CatalogRules.validPage(0, 101));
    }
}
