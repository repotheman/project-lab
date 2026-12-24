package com.labbuddy.billing.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Private staging transport records for Discount Master workflows. No entity or domain types. */
public final class DiscountMasterData {
    private DiscountMasterData() {}

    public record CreateDiscountInput(UUID definitionId, String code, String kind, String name,
                                      boolean active, String maxValue, String unit, String overrideMode,
                                      boolean requiresReason, boolean requiresApprovalRef,
                                      boolean allowManualEntry, Instant effectiveFrom, Instant effectiveUntil,
                                      Set<UUID> eligibleBranches, String reason) {}

    public record ReviseDiscountInput(long expectedRevision, UUID branchId, UUID parentRevision,
                                      String name, boolean active, String maxValue, String unit,
                                      String overrideMode, boolean requiresReason, boolean requiresApprovalRef,
                                      boolean allowManualEntry, Instant effectiveFrom, Instant effectiveUntil,
                                      Set<UUID> eligibleBranches, String reason) {}

    public record AddRestrictionInput(UUID membershipId, UUID branchId, String operationCode,
                                      String fieldName, String kind, String ceiling, String unit,
                                      Set<String> items, Instant validFrom, Instant validUntil,
                                      UUID approvedChangeRef, String reason) {}

    public record RevokeRestrictionInput(UUID restrictionId, UUID approvedChangeRef, String reason) {}

    public record DiscountSummary(UUID definitionId, String code, String kind, String latestName,
                                  boolean active, long latestOrgRevision, BigDecimal orgMaxValue,
                                  String unit, String overrideMode, Instant effectiveFrom,
                                  Instant effectiveUntil, Instant createdAt) {}

    public record DiscountRevisionRecord(UUID id, UUID definitionId, String code, String kind,
                                         UUID branchId, long revision, String name, boolean active,
                                         UUID parentRevision, BigDecimal maxValue, String unit,
                                         String overrideMode, boolean requiresReason,
                                         boolean requiresApprovalRef, boolean allowManualEntry,
                                         Instant effectiveFrom, Instant effectiveUntil,
                                         Set<UUID> eligibleBranches, String reason,
                                         UUID createdBy, Instant createdAt) {}

    public record RestrictionRecord(UUID id, UUID membershipId, UUID branchId, UUID definitionId,
                                    String operationCode, String fieldName, String kind,
                                    BigDecimal ceiling, String unit, Set<String> items,
                                    Instant validFrom, Instant validUntil, UUID approvedChangeRef,
                                    String reason, boolean revoked, Instant revokedAt,
                                    UUID createdBy, Instant createdAt) {}

    public record AppliedRestrictionSource(UUID restrictionId, UUID changeRef, UUID branchId, String fieldName) {}

    public record EffectiveDiscountPreview(UUID definitionId, String code, String kind, UUID branchId,
                                           UUID membershipId, String operationCode,
                                           Instant eventTime, Instant evaluatedAt,
                                           UUID parentRevisionId, UUID branchOverrideRevisionId,
                                           String inheritanceStatus, String overrideMode,
                                           BigDecimal maxValue, String unit,
                                           Set<String> entryModes, Set<String> requiredChecks,
                                           List<AppliedRestrictionSource> appliedRestrictions,
                                           Instant nextRestrictionChange) {}

    public record DiscountAuditEntry(UUID id, UUID branchId, String actorKind, UUID subjectUserId,
                                     String action, String entityType, UUID entityId,
                                     String changesJson, Instant createdAt) {}

    public record DiscountPage<T>(List<T> items, int page, int size, long total) {}
}
