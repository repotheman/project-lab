package com.labbuddy.catalog.domain;

import java.util.*;

/**
 * Pure validation and revision-diff helpers for Package and Profile draft masters.
 * Delegates structural overlap inspection to {@link DraftComposition}.
 * Never resolves prices, allocations, taxes, or clinical compatibility.
 */
public final class PackageMasterRules {
    public static final int MAX_NAME = 160;
    public static final int MAX_DESCRIPTION = 500;
    public static final int MAX_REASON = 500;
    public static final int MAX_COMPONENTS = 200;

    private PackageMasterRules() {}

    public enum ComponentChange { ADDED, REMOVED, REVISION_CHANGED, REORDERED, UNCHANGED }

    public record MemberSnapshot(UUID testId, UUID definitionRevision, int ordinal) {
        public MemberSnapshot {
            Objects.requireNonNull(testId);
            Objects.requireNonNull(definitionRevision);
            if (ordinal < 0) throw new IllegalArgumentException("Ordinal must be nonnegative");
        }
    }

    public record MemberDiff(UUID testId, UUID previousRevision, UUID nextRevision,
                             Integer previousOrdinal, Integer nextOrdinal, ComponentChange change) {
        public MemberDiff {
            Objects.requireNonNull(testId);
            Objects.requireNonNull(change);
        }
    }

    public static String normalizeCode(String raw) {
        return CatalogRules.normalizeCode(raw);
    }

    public static boolean validCode(String normalized) {
        return CatalogRules.validCode(normalized);
    }

    public static String normalizeRequiredText(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Required text is blank");
        String trimmed = raw.trim();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static String normalizeOptionalText(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static void validateMemberList(List<UUID> definitionRevisions) {
        if (definitionRevisions == null || definitionRevisions.isEmpty())
            throw new IllegalArgumentException("At least one test revision is required");
        if (definitionRevisions.size() > MAX_COMPONENTS)
            throw new IllegalArgumentException("Component list exceeds max size " + MAX_COMPONENTS);
        var seen = new HashSet<UUID>();
        for (UUID id : definitionRevisions) {
            if (id == null) throw new IllegalArgumentException("Null component revision");
            if (!seen.add(id)) throw new IllegalArgumentException("Duplicate component revision: " + id);
        }
    }

    /** Computes an ordered test-identity diff between two revisions of the same package or profile. */
    public static List<MemberDiff> diffMembers(List<MemberSnapshot> previous, List<MemberSnapshot> next) {
        var prevByTest = new LinkedHashMap<UUID, MemberSnapshot>();
        for (var m : previous) prevByTest.put(m.testId(), m);
        var nextByTest = new LinkedHashMap<UUID, MemberSnapshot>();
        for (var m : next) nextByTest.put(m.testId(), m);

        var orderedTests = new LinkedHashSet<UUID>();
        next.stream().sorted(Comparator.comparingInt(MemberSnapshot::ordinal)).forEach(m -> orderedTests.add(m.testId()));
        previous.stream().sorted(Comparator.comparingInt(MemberSnapshot::ordinal)).forEach(m -> orderedTests.add(m.testId()));

        var diffs = new ArrayList<MemberDiff>(orderedTests.size());
        for (UUID testId : orderedTests) {
            var before = prevByTest.get(testId);
            var after = nextByTest.get(testId);
            if (before == null) {
                diffs.add(new MemberDiff(testId, null, after.definitionRevision(), null, after.ordinal(),
                    ComponentChange.ADDED));
            } else if (after == null) {
                diffs.add(new MemberDiff(testId, before.definitionRevision(), null, before.ordinal(), null,
                    ComponentChange.REMOVED));
            } else if (!before.definitionRevision().equals(after.definitionRevision())) {
                diffs.add(new MemberDiff(testId, before.definitionRevision(), after.definitionRevision(),
                    before.ordinal(), after.ordinal(), ComponentChange.REVISION_CHANGED));
            } else if (before.ordinal() != after.ordinal()) {
                diffs.add(new MemberDiff(testId, before.definitionRevision(), after.definitionRevision(),
                    before.ordinal(), after.ordinal(), ComponentChange.REORDERED));
            } else {
                diffs.add(new MemberDiff(testId, before.definitionRevision(), after.definitionRevision(),
                    before.ordinal(), after.ordinal(), ComponentChange.UNCHANGED));
            }
        }
        return List.copyOf(diffs);
    }
}
