package com.labbuddy.catalog.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Private staging transport records for Package and Profile Master workflows. No entity or domain types. */
public final class PackageMasterData {
    private PackageMasterData() {}

    public record CreatePackageInput(UUID groupId, String kind, String code, String name, String description,
                                     String reason, List<UUID> definitionRevisions) {}
    public record RevisePackageInput(long expectedRevision, String name, String reason,
                                     List<UUID> definitionRevisions) {}
    public record UpdateIdentityInput(long expectedVersion, String description, Boolean active) {}

    public record PackageSummary(UUID groupId, String kind, String code, String name, String description,
                                 boolean active, long version, long latestRevision, int componentCount,
                                 UUID latestRevisionId, Instant updatedAt) {}

    public record ComponentDetail(int ordinal, UUID testId, String testCode, String testName,
                                  UUID departmentId, String departmentName, UUID definitionRevision,
                                  long clinicalRevision, int parameterCount, int specimenCount) {}

    public record ProposedDraftPrice(UUID priceRevisionId, UUID listId, String listCode, String listName,
                                     UUID branchId, String categoryKind, UUID categoryId,
                                     String currency, BigDecimal amount,
                                     Instant effectiveFrom, Instant effectiveUntil, boolean isDraftOnly) {}

    public record PackageRevisionDetail(UUID revisionId, UUID groupId, String kind, String code,
                                        String name, String description, boolean active, long revision,
                                        String reason, UUID createdBy, Instant createdAt,
                                        List<ComponentDetail> components,
                                        List<ProposedDraftPrice> proposedPrices,
                                        List<OverlapFinding> overlapFindings) {}

    public record OverlapFinding(UUID testId, String testCode, Set<String> issues) {}

    public record ComponentDiffRow(UUID testId, String testCode, String testName,
                                   UUID previousRevision, UUID nextRevision,
                                   Integer previousOrdinal, Integer nextOrdinal, String change) {}

    public record PackagePage<T>(List<T> items, int page, int size, long total) {}
}
