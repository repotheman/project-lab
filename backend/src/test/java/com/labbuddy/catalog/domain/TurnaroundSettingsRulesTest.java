package com.labbuddy.catalog.domain;

import static org.junit.jupiter.api.Assertions.*;

import com.labbuddy.catalog.domain.TurnaroundSettingsRules.RevisionView;
import com.labbuddy.catalog.domain.TurnaroundSettingsRules.Source;
import com.labbuddy.catalog.domain.TurnaroundSettingsRules.Target;
import org.junit.jupiter.api.Test;

class TurnaroundSettingsRulesTest {
    @Test
    void rejectsIdenticalEventsOrAmbiguousDuration() {
        assertThrows(IllegalArgumentException.class,
            () -> new Target("SPECIMEN_RECEIVED", "SPECIMEN_RECEIVED", 30, null, null));
        assertThrows(IllegalArgumentException.class,
            () -> new Target("SPECIMEN_RECEIVED", "REPORT_RELEASED", 30, 1, null));
        assertThrows(IllegalArgumentException.class,
            () -> new Target("SPECIMEN_RECEIVED", "REPORT_RELEASED", null, null, null));
        assertThrows(IllegalArgumentException.class,
            () -> new Target("SPECIMEN_RECEIVED", "REPORT_RELEASED", 0, null, null));
        assertThrows(IllegalArgumentException.class,
            () -> new Target("UNKNOWN_EVENT", "REPORT_RELEASED", 60, null, null));
    }

    @Test
    void resolvesDeterministicHierarchy() {
        var orgDefault = new Target("SPECIMEN_RECEIVED", "REPORT_RELEASED", null, 24, "Org target");
        var branchOverride = new Target("SPECIMEN_RECEIVED", "REPORT_RELEASED", null, 12, "Branch target");

        var unresolved = TurnaroundSettingsRules.resolveForTest(null, false, null, null, null, null, null, null);
        assertEquals(Source.UNRESOLVED, unresolved.source());

        var fromOrg = TurnaroundSettingsRules.resolveForTest(orgDefault, false, branchOverride, null, null, null, null, null);
        assertEquals(Source.ORGANIZATION_DEFAULT, fromOrg.source());
        assertEquals(24, fromOrg.hours());

        var fromBranch = TurnaroundSettingsRules.resolveForTest(orgDefault, true, branchOverride, null, null, null, null, null);
        assertEquals(Source.BRANCH_OVERRIDE, fromBranch.source());
        assertEquals(12, fromBranch.hours());

        var fromTest = TurnaroundSettingsRules.resolveForTest(
            orgDefault, true, branchOverride, "SPECIMEN_COLLECTED", "REPORT_AUTHORIZED", "90", null, "Test draft");
        assertEquals(Source.TEST_DRAFT, fromTest.source());
        assertEquals(90, fromTest.minutes());
    }

    @Test
    void comparesRevisionsAccurately() {
        var a = new RevisionView(false, true, "SPECIMEN_RECEIVED", "REPORT_RELEASED", null, 24, "v1");
        var b = new RevisionView(false, false, "SPECIMEN_RECEIVED", "REPORT_AUTHORIZED", 180, null, "v2");
        var diffs = TurnaroundSettingsRules.compare(a, b);
        assertEquals(5, diffs.size());
    }
}
