package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Pure validation, bulk diff, and inheritance classification rules for draft Price Master lists.
 * Never rounds amounts, never applies tax or discount math, and never resolves a billable price.
 */
public final class PriceMasterRules {
    public static final int MAX_LIST_NAME = 160;
    public static final int MAX_CATEGORY_NAME = 120;
    public static final int MAX_DESCRIPTION = 500;
    public static final int MAX_REASON = 500;
    public static final int MAX_CURRENCY_LENGTH = 16;
    public static final int MAX_BULK_ITEMS = 500;
    private static final Pattern PLAIN_DECIMAL = Pattern.compile("^(?:0|[1-9]\\d*)(?:\\.\\d+)?$");

    private PriceMasterRules() {}

    public enum BulkAction { ADDED, CHANGED, UNCHANGED, REMOVED }
    public enum InheritanceStatus { INHERITED, OVERRIDDEN, NOT_IN_PARENT, MISSING_BASE, INELIGIBLE_BRANCH, OVERLAP }

    public record DiffRow(String itemKind, UUID itemRevision, BigDecimal previousAmount,
                          BigDecimal proposedAmount, BulkAction action) {
        public DiffRow {
            Objects.requireNonNull(itemKind);
            Objects.requireNonNull(itemRevision);
            Objects.requireNonNull(action);
        }
    }

    public static String normalizeCode(String raw) {
        return CatalogRules.normalizeCode(raw);
    }

    public static boolean validCode(String normalized) {
        return CatalogRules.validCode(normalized);
    }

    public static String normalizeText(String raw) {
        return raw == null ? "" : raw.trim();
    }

    public static String normalizeOptionalText(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static String normalizeCurrency(String raw) {
        String trimmed = normalizeText(raw);
        if (trimmed.isEmpty() || trimmed.length() > MAX_CURRENCY_LENGTH)
            throw new IllegalArgumentException("Currency must be 1-" + MAX_CURRENCY_LENGTH + " characters");
        return trimmed;
    }

    public static BigDecimal parseNonNegativeDecimal(String raw) {
        if (raw == null || !PLAIN_DECIMAL.matcher(raw.trim()).matches())
            throw new IllegalArgumentException("Amount must be a nonnegative plain decimal string");
        return new BigDecimal(raw.trim());
    }

    public static void validatePeriod(Instant effectiveFrom, Instant effectiveUntil) {
        if (effectiveFrom == null) throw new IllegalArgumentException("effectiveFrom is required");
        if (effectiveUntil != null && !effectiveFrom.isBefore(effectiveUntil))
            throw new IllegalArgumentException("effectiveUntil must be strictly after effectiveFrom");
    }

    public static boolean windowContains(Instant parentFrom, Instant parentUntil,
                                         Instant childFrom, Instant childUntil) {
        if (childFrom.isBefore(parentFrom)) return false;
        if (parentUntil == null) return true;
        return childUntil != null && !childUntil.isAfter(parentUntil);
    }

    public static boolean windowsOverlap(Instant fromA, Instant untilA, Instant fromB, Instant untilB) {
        boolean aBeforeBEnd = untilB == null || fromA.isBefore(untilB);
        boolean bBeforeAEnd = untilA == null || fromB.isBefore(untilA);
        return aBeforeBEnd && bBeforeAEnd;
    }

    /**
     * Exact item-by-item comparison between two revisions of the same draft schedule (test or package entries).
     * Exact numeric equality via compareTo is used to classify UNCHANGED vs CHANGED while preserving verbatim scales.
     */
    public static List<DiffRow> computeDiff(String itemKind,
                                            Map<UUID, BigDecimal> previous,
                                            Map<UUID, BigDecimal> proposed) {
        if (!Set.of("TEST", "PACKAGE").contains(itemKind))
            throw new IllegalArgumentException("Unsupported item kind: " + itemKind);
        var keys = new TreeSet<UUID>();
        keys.addAll(previous.keySet());
        keys.addAll(proposed.keySet());
        var rows = new ArrayList<DiffRow>(keys.size());
        for (UUID id : keys) {
            BigDecimal oldAmt = previous.get(id);
            BigDecimal newAmt = proposed.get(id);
            BulkAction action;
            if (oldAmt == null) {
                action = BulkAction.ADDED;
            } else if (newAmt == null) {
                action = BulkAction.REMOVED;
            } else if (oldAmt.compareTo(newAmt) == 0 && oldAmt.scale() == newAmt.scale()) {
                action = BulkAction.UNCHANGED;
            } else if (oldAmt.compareTo(newAmt) == 0) {
                action = BulkAction.CHANGED;
            } else {
                action = BulkAction.CHANGED;
            }
            rows.add(new DiffRow(itemKind, id, oldAmt, newAmt, action));
        }
        return List.copyOf(rows);
    }

    /** Classifies one item entry's inheritance status for display inside the draft Price Master. */
    public static InheritanceStatus classifyEntry(boolean hasBase, boolean branchEligible, boolean hasOverride,
                                                  boolean overlapDetected) {
        if (overlapDetected) return InheritanceStatus.OVERLAP;
        if (!hasBase && hasOverride) return InheritanceStatus.NOT_IN_PARENT;
        if (!hasBase) return InheritanceStatus.MISSING_BASE;
        if (hasOverride && !branchEligible) return InheritanceStatus.INELIGIBLE_BRANCH;
        if (hasOverride) return InheritanceStatus.OVERRIDDEN;
        return InheritanceStatus.INHERITED;
    }

    /** Validates bulk amount map size, non-null IDs, and finite nonnegative amounts without rounding. */
    public static void validateEntries(Map<UUID, BigDecimal> entries) {
        if (entries.size() > MAX_BULK_ITEMS)
            throw new IllegalArgumentException("Bulk update exceeds max items: " + MAX_BULK_ITEMS);
        for (var entry : entries.entrySet()) {
            if (entry.getKey() == null || entry.getValue() == null || entry.getValue().signum() < 0)
                throw new IllegalArgumentException("Entry requires non-null ID and nonnegative amount");
        }
    }
}
