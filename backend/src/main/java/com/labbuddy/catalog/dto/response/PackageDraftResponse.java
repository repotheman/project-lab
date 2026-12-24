package com.labbuddy.catalog.dto.response;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** HTTP response DTOs for draft-only Package and Profile Master endpoints. */
public final class PackageDraftResponse {
    private PackageDraftResponse() {}

    public record AvailableTest(UUID testId, String testCode, String testName,
                                UUID departmentId, String departmentName,
                                UUID definitionRevision, long clinicalRevision,
                                int parameterCount, int specimenCount) {}

    public record Summary(UUID groupId, String kind, String code, String name, String description,
                          boolean active, long version, long latestRevision, int componentCount,
                          UUID latestRevisionId, Instant updatedAt) {}

    public record Component(int ordinal, UUID testId, String testCode, String testName,
                            UUID departmentId, String departmentName, UUID definitionRevision,
                            long clinicalRevision, int parameterCount, int specimenCount) {}

    public record ProposedPrice(UUID priceRevisionId, UUID listId, String listCode, String listName,
                                UUID branchId, String categoryKind, UUID categoryId,
                                String currency, BigDecimal amount,
                                Instant effectiveFrom, Instant effectiveUntil, boolean isDraftOnly) {}

    public record Overlap(UUID testId, String testCode, Set<String> issues) {}

    public record RevisionDetail(UUID revisionId, UUID groupId, String kind, String code,
                                 String name, String description, boolean active, long revision,
                                 String reason, UUID createdBy, Instant createdAt,
                                 List<Component> components,
                                 boolean pricesVisible,
                                 List<ProposedPrice> proposedPrices,
                                 List<Overlap> overlapFindings) {}

    public record ComponentDiff(UUID testId, String testCode, String testName,
                                UUID previousRevision, UUID nextRevision,
                                Integer previousOrdinal, Integer nextOrdinal, String change) {}

    public record Saved(UUID id, UUID groupId, long revision) {}
}
