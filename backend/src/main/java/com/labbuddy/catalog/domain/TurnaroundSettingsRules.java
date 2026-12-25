package com.labbuddy.catalog.domain;

import java.util.*;

/**
 * Pure domain rules for organization defaults, permitted branch overrides, and test-level
 * turnaround target resolution. Strictly configuration metadata only: no working-day calendars,
 * holidays, clinical urgency policies, or operational SLA math.
 */
public final class TurnaroundSettingsRules {
    public static final int MAX_EVENT = 120;
    public static final int MAX_NOTE = 500;
    public static final int MAX_REASON = 500;
    public static final int MAX_DURATION = 999_999_999;

    public static final List<String> SUPPORTED_EVENTS = List.of(
        "ORDER_REGISTERED",
        "SPECIMEN_COLLECTED",
        "SPECIMEN_RECEIVED",
        "ANALYSIS_STARTED",
        "RESULT_ENTERED",
        "REPORT_AUTHORIZED",
        "REPORT_RELEASED"
    );

    private TurnaroundSettingsRules() {}

    public enum Source { TEST_DRAFT, BRANCH_OVERRIDE, ORGANIZATION_DEFAULT, UNRESOLVED }

    public record Target(String startEvent, String endEvent, Integer minutes, Integer hours, String note) {
        public Target {
            startEvent = normalizeEvent(startEvent);
            endEvent = normalizeEvent(endEvent);
            if (startEvent.equalsIgnoreCase(endEvent)) {
                throw new IllegalArgumentException("Start and completion events must differ");
            }
            if ((minutes == null) == (hours == null)) {
                throw new IllegalArgumentException("Specify either minutes or hours, not both");
            }
            int value = minutes != null ? minutes : hours;
            if (value < 1 || value > MAX_DURATION) {
                throw new IllegalArgumentException("Duration must be a positive integer");
            }
            note = normalizeOptional(note, MAX_NOTE);
        }

        public String displayDuration() {
            return minutes != null ? minutes + " min" : hours + " hr";
        }
    }

    public record ResolvedTarget(Source source, String startEvent, String endEvent,
                                 Integer minutes, Integer hours, String note, boolean overrideAllowed) {}

    public record RevisionView(boolean inherited, Boolean branchOverrideAllowed,
                               String startEvent, String endEvent, Integer minutes, Integer hours, String note) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public static String normalizeEvent(String raw) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Event is required");
        String trimmed = raw.strip().toUpperCase(Locale.ROOT);
        if (trimmed.length() > MAX_EVENT || !SUPPORTED_EVENTS.contains(trimmed)) {
            throw new IllegalArgumentException("Unsupported turnaround event: " + trimmed);
        }
        return trimmed;
    }

    public static String normalizeRequired(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Required text");
        String trimmed = raw.strip();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static String normalizeOptional(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.strip();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    /** Deterministic draft hierarchy: TEST_DRAFT -> BRANCH_OVERRIDE -> ORGANIZATION_DEFAULT -> UNRESOLVED. */
    public static ResolvedTarget resolveForTest(Target orgDefault, boolean overrideAllowed,
                                                Target activeBranchOverride,
                                                String testStart, String testEnd,
                                                String testMinutes, String testHours, String testNote) {
        boolean hasTestTiming = testStart != null && testEnd != null
            && ((testMinutes != null) != (testHours != null));
        if (hasTestTiming) {
            Integer m = testMinutes == null ? null : Integer.parseInt(testMinutes);
            Integer h = testHours == null ? null : Integer.parseInt(testHours);
            return new ResolvedTarget(Source.TEST_DRAFT, testStart, testEnd, m, h, testNote, overrideAllowed);
        }
        if (activeBranchOverride != null && overrideAllowed) {
            return new ResolvedTarget(Source.BRANCH_OVERRIDE,
                activeBranchOverride.startEvent(), activeBranchOverride.endEvent(),
                activeBranchOverride.minutes(), activeBranchOverride.hours(),
                activeBranchOverride.note(), true);
        }
        if (orgDefault != null) {
            return new ResolvedTarget(Source.ORGANIZATION_DEFAULT,
                orgDefault.startEvent(), orgDefault.endEvent(),
                orgDefault.minutes(), orgDefault.hours(), orgDefault.note(), overrideAllowed);
        }
        return new ResolvedTarget(Source.UNRESOLVED, null, null, null, null, testNote, overrideAllowed);
    }

    public static List<FieldChange> compare(RevisionView prev, RevisionView next) {
        var out = new ArrayList<FieldChange>();
        cmp(out, "inherited", String.valueOf(prev.inherited()), String.valueOf(next.inherited()));
        cmp(out, "branchOverrideAllowed",
            prev.branchOverrideAllowed() == null ? null : prev.branchOverrideAllowed().toString(),
            next.branchOverrideAllowed() == null ? null : next.branchOverrideAllowed().toString());
        cmp(out, "startEvent", prev.startEvent(), next.startEvent());
        cmp(out, "endEvent", prev.endEvent(), next.endEvent());
        cmp(out, "minutes", prev.minutes() == null ? null : prev.minutes().toString(),
            next.minutes() == null ? null : next.minutes().toString());
        cmp(out, "hours", prev.hours() == null ? null : prev.hours().toString(),
            next.hours() == null ? null : next.hours().toString());
        cmp(out, "note", prev.note(), next.note());
        return List.copyOf(out);
    }

    private static void cmp(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before, after)) {
            out.add(new FieldChange(field, before, after,
                before == null ? "ADDED" : after == null ? "REMOVED" : "CHANGED"));
        }
    }
}
