package com.labbuddy.billing.dto.response;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** HTTP response DTOs for draft-only Discount Master endpoints. */
public final class DiscountDraftResponse {
    private DiscountDraftResponse() {}

    public record BranchOption(UUID id, String code, String name) {}

    public record Summary(UUID definitionId, String code, String kind, String latestName,
                          boolean active, long latestOrgRevision, UUID latestOrgRevisionId,
                          BigDecimal orgMaxValue, BigDecimal maxOverrideValue,
                          String unit, String overrideMode,
                          Instant effectiveFrom, Instant effectiveUntil,
                          Set<UUID> eligibleBranches, Instant createdAt) {}

    public record Revision(UUID id, UUID definitionId, String code, String kind,
                           UUID branchId, long revision, String name, boolean active,
                           UUID parentRevision, BigDecimal maxValue, BigDecimal maxOverrideValue,
                           String unit, String overrideMode, boolean requiresReason,
                           boolean requiresApprovalRef, boolean allowManualEntry,
                           Instant effectiveFrom, Instant effectiveUntil,
                           Set<UUID> eligibleBranches, String reason,
                           UUID createdBy, Instant createdAt) {}

    public record Restriction(UUID id, UUID membershipId, String employeeName,
                              UUID branchId, UUID definitionId, String definitionCode,
                              String operationCode, String fieldName, String kind,
                              BigDecimal ceiling, String unit, Set<String> items,
                              Instant validFrom, Instant validUntil, UUID approvedChangeRef,
                              String reason, boolean revoked, Instant revokedAt,
                              UUID createdBy, Instant createdAt) {}

    public record AppliedSource(UUID restrictionId, UUID changeRef, UUID branchId, String fieldName) {}

    public record EffectivePreview(UUID definitionId, String code, String kind, UUID branchId,
                                   UUID membershipId, String operationCode,
                                   Instant eventTime, Instant evaluatedAt,
                                   UUID parentRevisionId, UUID branchOverrideRevisionId,
                                   String inheritanceStatus, String overrideMode,
                                   BigDecimal maxValue, BigDecimal maxOverrideValue, String unit,
                                   Set<String> entryModes, Set<String> requiredChecks,
                                   List<AppliedSource> appliedRestrictions,
                                   Instant nextRestrictionChange) {}

    public record AuditEntry(UUID id, UUID branchId, String actorKind, UUID actorId,
                             String targetScope, String action, String entityType, UUID entityId,
                             String changesJson, Instant createdAt) {}

    public record Page<T>(List<T> items, int page, int size, long total) {}

    public record Saved(UUID id, UUID definitionId, long revision) {}
}
