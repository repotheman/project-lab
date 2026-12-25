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

    /** Check drafts only within identical explicitly supplied criteria. Gaps remain review material. */
    public static void verifyStructuredReferences(UUID organization, UUID revision, CatalogDraft.Parameter parameter) {
        if (parameter.unit()==null) return;
        var groups=new LinkedHashMap<CatalogDraft.Applicability,List<CatalogDraft.Range>>();
        for (var range : parameter.ranges()) {
            if ("REFERENCE".equals(range.purpose()) && range.applicability()!=null
                && (range.lower()!=null || range.upper()!=null)) {
                groups.computeIfAbsent(range.applicability(),ignored->new ArrayList<>()).add(range);
            }
        }
        int groupIndex=0;
        for (var intervals : groups.values()) {
            if (intervals.size()<2) continue;
            var group=new Group(organization,revision,revision,new UUID(0,++groupIndex),parameter.unit().code());
            var bands=new ArrayList<Band>();
            for (int i=0;i<intervals.size();i++) bands.add(new Band(group,new UUID(0,i),intervals.get(i)));
            if (inspect(group,bands).stream().anyMatch(finding->finding.issue()==Issue.OVERLAP))
                throw new IllegalArgumentException("Overlapping reference intervals in the same criteria");
        }
    }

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
