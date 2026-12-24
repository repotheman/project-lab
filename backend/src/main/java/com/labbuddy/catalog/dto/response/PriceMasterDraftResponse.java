package com.labbuddy.catalog.dto.response;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** HTTP response DTOs for draft-only Price Master endpoints (distinct from V21 PriceDraftResponse). */
public final class PriceMasterDraftResponse {
    private PriceMasterDraftResponse() {}

    public record BranchOption(UUID id, String code, String name) {}

    public record Category(UUID id, String kind, String code, String name, boolean active,
                           long version, Instant createdAt, Instant updatedAt) {}

    public record Schedule(UUID listId, String code, String name, String description,
                           UUID branchId, String categoryKind, UUID categoryId, String categoryCode,
                           String categoryName, String currency, boolean active, long version,
                           long latestRevision, UUID latestRevisionId,
                           Instant latestEffectiveFrom, Instant latestEffectiveUntil,
                           Instant createdAt, Instant updatedAt) {}

    public record Revision(UUID id, UUID listId, long revision, String currency,
                           Instant effectiveFrom, Instant effectiveUntil, String reason,
                           String categoryKind, UUID categoryId, UUID parentRevision,
                           Set<UUID> eligibleBranches, int testEntryCount, int packageEntryCount,
                           UUID createdBy, Instant createdAt) {}

    public record PriceableItem(String itemKind, UUID itemId, UUID itemRevision, String code,
                                String name, String groupLabel, long sourceRevision) {}

    public record DiffRow(String itemKind, UUID itemRevision, String itemCode, String itemName,
                          BigDecimal previousAmount, BigDecimal proposedAmount, String action) {}

    public record BulkPreview(UUID listId, long baseRevision, long nextRevision,
                              boolean overlapDetected, List<UUID> overlappingListIds,
                              List<DiffRow> rows) {}

    public record InheritedEntry(String itemKind, UUID itemId, String itemCode, String itemName,
                                 String departmentName, UUID itemRevision, String currency,
                                 UUID parentRevision, BigDecimal organizationAmount,
                                 UUID branchRevision, BigDecimal branchAmount,
                                 Instant orgEffectiveFrom, Instant orgEffectiveUntil,
                                 Instant branchEffectiveFrom, Instant branchEffectiveUntil,
                                 String inheritanceStatus) {}

    public record Saved(UUID id, UUID listId, long revision) {}
}
