package com.labbuddy.catalog.domain;

import java.time.Instant;
import java.util.*;

/**
 * Structural check of one proposed rate timeline, never an operational price resolver.
 * The caller supplies one exact category and item, plus the override eligibility projection.
 */
public final class RateTimeline {
    private RateTimeline() {}

    public enum Category { CUSTOMER, CORPORATE }
    public enum Item { TEST, PACKAGE }
    public record Key(UUID organization, Category category, UUID categoryId,
                      Item item, UUID itemRevision, String currency) {
        public Key {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(category);
            Objects.requireNonNull(categoryId);
            Objects.requireNonNull(item);
            Objects.requireNonNull(itemRevision);
            if (currency == null || currency.isBlank()) throw new IllegalArgumentException();
        }
    }

    /** A revision identifies a schedule entry within this exact key. */
    public record Window(Key key, UUID revision, UUID branch, UUID parent, Instant from, Instant until) {
        public Window {
            Objects.requireNonNull(key);
            Objects.requireNonNull(revision);
            Objects.requireNonNull(from);
            if ((branch == null) != (parent == null) || (until != null && !from.isBefore(until)))
                throw new IllegalArgumentException("Invalid rate scope or period");
        }
        public boolean includes(Instant instant) {
            return !instant.isBefore(from) && (until == null || instant.isBefore(until));
        }
        private boolean contains(Window child) {
            return includes(child.from) && (until == null || (child.until != null && !child.until.isAfter(until)));
        }
    }

    public enum Issue { WRONG_KEY, DUPLICATE_REVISION, OVERLAP, INELIGIBLE_BRANCH, INVALID_PARENT, MISSING_BASE }

    /** Eligibility is per parent revision. Empty eligibility means no overrides. */
    public static Set<Issue> inspect(Key expected, List<Window> windows,
                                     Map<UUID, Set<UUID>> eligibleBranches, Instant event) {
        Objects.requireNonNull(expected);
        Objects.requireNonNull(event);
        var issues = EnumSet.noneOf(Issue.class);
        var ids = new HashSet<UUID>();
        var bases = new HashMap<UUID, Window>();
        var priorByBranch = new HashMap<UUID, Window>();
        for (Window w : windows.stream().sorted(Comparator.comparing(Window::from)).toList()) {
            if (!expected.equals(w.key)) {
                issues.add(Issue.WRONG_KEY);
                continue;
            }
            if (!ids.add(w.revision)) issues.add(Issue.DUPLICATE_REVISION);
            Window previous = priorByBranch.put(w.branch, w);
            if (previous != null && previous.includes(w.from)) issues.add(Issue.OVERLAP);
            if (w.branch == null) bases.put(w.revision, w);
        }
        for (Window w : windows) {
            if (!expected.equals(w.key) || w.branch == null) continue;
            Window base = bases.get(w.parent);
            if (base == null || !base.contains(w)) issues.add(Issue.INVALID_PARENT);
            if (!eligibleBranches.getOrDefault(w.parent, Set.of()).contains(w.branch))
                issues.add(Issue.INELIGIBLE_BRANCH);
        }
        if (bases.values().stream().noneMatch(base -> base.includes(event))) issues.add(Issue.MISSING_BASE);
        return Set.copyOf(issues);
    }
}
