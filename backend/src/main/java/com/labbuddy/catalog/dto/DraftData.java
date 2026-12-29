package com.labbuddy.catalog.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Data contract only. Domain validation runs before persistence. */
public final class DraftData {
    private DraftData() {}
    public record Definition(String name, UUID department, List<Parameter> parameters,
                             List<Specimen> specimens, String turnaroundReviewNote,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Timing timing,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String shortName,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String reportLabel) {}
    public record Timing(String startEvent, String endEvent,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String minutes,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String hours) {}
    public record Applicability(String sex, String ageUnit, String minAge, String maxAge) {}
    public record Unit(String code, String label) {}
    public record Range(String criteria, String display, BigDecimal lower, Boolean includeLower,
                        BigDecimal upper, Boolean includeUpper, String criticalReviewNote,
                        @JsonInclude(JsonInclude.Include.NON_NULL) String purpose,
                        @JsonInclude(JsonInclude.Include.NON_NULL) Applicability applicability,
                        @JsonInclude(JsonInclude.Include.NON_NULL) String qualitativeValue) {}
    public record Parameter(String code, String label, String kind, Unit unit, List<String> options,
                            List<Range> ranges, @JsonInclude(JsonInclude.Include.NON_NULL) String formula,
                            @JsonInclude(JsonInclude.Include.NON_NULL) UUID sourceRevision,
                            @JsonInclude(JsonInclude.Include.NON_NULL) String shortName,
                            @JsonInclude(JsonInclude.Include.NON_NULL) String reportLabel,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Integer decimalPlaces,
                            @JsonInclude(JsonInclude.Include.NON_NULL) UUID referenceSourceRevision,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean required) {
        public Parameter(String code, String label, String kind, Unit unit, List<String> options,
                         List<Range> ranges, String formula, UUID sourceRevision,
                         String shortName, String reportLabel, Integer decimalPlaces) {
            this(code, label, kind, unit, options, ranges, formula, sourceRevision, shortName, reportLabel,
                decimalPlaces, null, null);
        }
    }
    public record Specimen(String material, String instructions,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String container,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String quantity,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String quantityUnit,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String handling,
                           @JsonInclude(JsonInclude.Include.NON_NULL) UUID sourceRevision,
                           @JsonInclude(JsonInclude.Include.NON_NULL) UUID containerSourceRevision) {
        public Specimen(String material, String instructions, String container, String quantity,
                        String quantityUnit, String handling, UUID sourceRevision) {
            this(material, instructions, container, quantity, quantityUnit, handling, sourceRevision, null);
        }
    }
    public record ReferenceDefinition(String name, @JsonInclude(JsonInclude.Include.NON_NULL) String description,
                                      String parameterKind, @JsonInclude(JsonInclude.Include.NON_NULL) Unit unit,
                                      List<String> options, List<Range> ranges) {}
    public record ContainerDefinition(String name, @JsonInclude(JsonInclude.Include.NON_NULL) String description,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String material,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String nominalCapacity,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String capacityUnit,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String closureLabel,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String storageLabel,
                                      @JsonInclude(JsonInclude.Include.NON_NULL) String handlingNote) {}
    public record RateScope(String category,UUID categoryId,
                            UUID parentRevision,java.util.Set<UUID> eligibleBranches) {
        public RateScope {
            java.util.Objects.requireNonNull(category);
            java.util.Objects.requireNonNull(categoryId);
            eligibleBranches=java.util.Set.copyOf(eligibleBranches);
            if (parentRevision!=null && !eligibleBranches.isEmpty()) throw new IllegalArgumentException();
        }
    }
    public record PackageRate(UUID packageRevision,BigDecimal amount) {
        public PackageRate {
            java.util.Objects.requireNonNull(packageRevision);
            if (amount.signum()<0) throw new IllegalArgumentException();
        }
    }
    public record PriceList(String currency, Instant effectiveFrom, Instant effectiveUntil,List<Entry> entries,
                            RateScope scope,List<PackageRate> packages) {
        public PriceList(String currency,Instant from,Instant until,List<Entry> entries) {
            this(currency,from,until,entries,null,List.of());
        }
        public PriceList {
            entries=List.copyOf(entries);
            packages=List.copyOf(packages);
            if (scope==null && !packages.isEmpty() || scope!=null && entries.isEmpty() && packages.isEmpty()
                || packages.stream().map(PackageRate::packageRevision).distinct().count()!=packages.size())
                throw new IllegalArgumentException("Invalid rate draft");
        }
    }
    public record Entry(UUID definitionRevision, BigDecimal amount) {}
}
