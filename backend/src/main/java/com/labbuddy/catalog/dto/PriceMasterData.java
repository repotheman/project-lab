package com.labbuddy.catalog.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Private staging transport records for Price Master workflows. No entity or domain types. */
public final class PriceMasterData {
    private PriceMasterData() {}

    public record CategoryInput(String kind, String code, String name) {}
    public record CategoryUpdateInput(long expectedVersion, String name, Boolean active) {}
    public record CategoryRecord(UUID id, String kind, String code, String name, boolean active,
                                 long version, Instant createdAt, Instant updatedAt) {}

    public record ScheduleInput(UUID listId, String code, String name, String description,
                                UUID branchId, String categoryKind, UUID categoryId, String currency) {}
    public record ScheduleUpdateInput(long expectedVersion, String name, String description, Boolean active) {}
    public record ScheduleSummary(UUID listId, String code, String name, String description,
                                  UUID branchId, String categoryKind, UUID categoryId, String categoryCode,
                                  String categoryName, String currency, boolean active, long version,
                                  long latestRevision, Instant latestEffectiveFrom, Instant latestEffectiveUntil,
                                  Instant createdAt, Instant updatedAt) {}

    public record TestAmount(UUID definitionRevision, String amount) {}
    public record PackageAmount(UUID packageRevision, String amount) {}
    public record BulkRevisionInput(long expectedRevision, String currency, Instant effectiveFrom,
                                    Instant effectiveUntil, String reason, String categoryKind,
                                    UUID categoryId, UUID parentRevision, Set<UUID> eligibleBranches,
                                    List<TestAmount> testEntries, List<PackageAmount> packageEntries) {}

    public record BulkDiffRow(String itemKind, UUID itemRevision, String itemCode, String itemName,
                              BigDecimal previousAmount, BigDecimal proposedAmount, String action) {}
    public record BulkPreview(UUID listId, long baseRevision, long nextRevision,
                              boolean overlapDetected, List<UUID> overlappingListIds,
                              List<BulkDiffRow> rows) {}

    public record InheritedEntryRow(String itemKind, UUID itemId, String itemCode, String itemName,
                                    String departmentName, UUID itemRevision, String currency,
                                    UUID parentRevision, BigDecimal organizationAmount,
                                    UUID branchRevision, BigDecimal branchAmount,
                                    Instant orgEffectiveFrom, Instant orgEffectiveUntil,
                                    Instant branchEffectiveFrom, Instant branchEffectiveUntil,
                                    String inheritanceStatus) {}

    public record SchedulePage<T>(List<T> items, int page, int size, long total) {}
}
