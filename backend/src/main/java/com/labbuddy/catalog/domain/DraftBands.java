package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.util.*;

/** Structural review of numeric intervals within ONE explicitly supplied applicability group.
 * No inference from the display text, no clinical matching, no assumed coverage at either end.
 */
public final class DraftBands {
    private DraftBands() {}

    public record Group(UUID organization, UUID definitionRevision, UUID parameterRevision,
                        UUID criteriaRevision, String unit) {
        public Group {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(definitionRevision);
            Objects.requireNonNull(parameterRevision);
            Objects.requireNonNull(criteriaRevision);
            if (unit == null || unit.isBlank()) throw new IllegalArgumentException();
        }
    }
    public record Band(Group group, UUID id, CatalogDraft.Range interval) {
        public Band {
            Objects.requireNonNull(group);
            Objects.requireNonNull(id);
            Objects.requireNonNull(interval);
            if (interval.lower() == null && interval.upper() == null)
                throw new IllegalArgumentException("A text-only proposal is not a numeric interval");
        }
    }
    public enum Issue { OVERLAP, GAP }
    public record Finding(Issue issue, UUID left, UUID right) {}

    /** Return witnesses for coverage conflicts. An empty finding list cannot certify a clinical range. */
    public static List<Finding> inspect(Group group, List<Band> bands) {
        Objects.requireNonNull(group);
        if (bands.isEmpty()) throw new IllegalArgumentException("Missing bands");
        var seen = new HashSet<UUID>();
        for (var band : bands) {
            if (!group.equals(band.group) || !seen.add(band.id))
                throw new IllegalArgumentException("Mixed applicability groups or duplicate bands");
        }
        var sorted = bands.stream().sorted(Comparator
            .comparing((Band b) -> b.interval.lower(), Comparator.nullsFirst(BigDecimal::compareTo))
            .thenComparing(b -> !Boolean.TRUE.equals(b.interval.includeLower()))
            .thenComparing(Band::id)).toList();
        var findings = new ArrayList<Finding>();
        Band frontier = sorted.getFirst();
        for (int i = 1; i < sorted.size(); i++) {
            Band next = sorted.get(i);
            var a = frontier.interval;
            var b = next.interval;
            int cmp = a.upper() == null || b.lower() == null ? 1 : a.upper().compareTo(b.lower());
            if (cmp > 0 || (cmp == 0 && a.includeUpper() && b.includeLower()))
                findings.add(new Finding(Issue.OVERLAP, frontier.id, next.id));
            else if (cmp < 0 || (cmp == 0 && !a.includeUpper() && !b.includeLower()))
                findings.add(new Finding(Issue.GAP, frontier.id, next.id));
            if (a.upper() != null && (b.upper() == null || a.upper().compareTo(b.upper()) < 0
                    || (a.upper().compareTo(b.upper()) == 0 && b.includeUpper() && !a.includeUpper())))
                frontier = next;
        }
        return List.copyOf(findings);
    }
}
