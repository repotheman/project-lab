package com.labbuddy.billing.dto.request;

import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;

/** HTTP request DTOs for draft-only Discount Master endpoints. */
public final class DiscountDraftRequest {
    private DiscountDraftRequest() {}

    public record CreateDiscount(@NotBlank @Size(max = 24) String code,
                                 @NotBlank @Pattern(regexp = "^(PERCENTAGE|FIXED_AMOUNT)$") String kind,
                                 @NotBlank @Size(max = 160) String name,
                                 boolean active,
                                 @NotBlank @Size(max = 64) String maxValue,
                                 @Size(max = 64) String maxOverrideValue,
                                 @NotBlank @Size(max = 16) String unit,
                                 @NotBlank @Pattern(regexp = "^(LOCKED|TIGHTEN_ONLY|BOUNDED_REPLACEMENT)$") String overrideMode,
                                 boolean requiresReason,
                                 boolean requiresApprovalRef,
                                 boolean allowManualEntry,
                                 @NotNull Instant effectiveFrom,
                                 Instant effectiveUntil,
                                 Set<@NotNull UUID> eligibleBranches,
                                 @NotBlank @Size(max = 500) String reason) {}

    public record ReviseDiscount(@Min(0) long expectedRevision,
                                 UUID branchId,
                                 UUID parentRevision,
                                 @NotBlank @Size(max = 160) String name,
                                 boolean active,
                                 @NotBlank @Size(max = 64) String maxValue,
                                 @Size(max = 64) String maxOverrideValue,
                                 @NotBlank @Size(max = 16) String unit,
                                 @NotBlank @Pattern(regexp = "^(LOCKED|TIGHTEN_ONLY|BOUNDED_REPLACEMENT)$") String overrideMode,
                                 boolean requiresReason,
                                 boolean requiresApprovalRef,
                                 boolean allowManualEntry,
                                 @NotNull Instant effectiveFrom,
                                 Instant effectiveUntil,
                                 Set<@NotNull UUID> eligibleBranches,
                                 @NotBlank @Size(max = 500) String reason) {}

    public record PreviewEffective(@NotNull UUID branchId,
                                   @NotNull UUID orgRevisionId,
                                   UUID branchOverrideRevisionId,
                                   UUID membershipId,
                                   @Size(max = 64) String operationCode,
                                   @NotNull Instant eventTime) {}

    public record AddRestriction(@NotNull UUID membershipId,
                                 UUID branchId,
                                 @NotBlank @Size(max = 64) String operationCode,
                                 @NotBlank @Pattern(regexp = "^(maxValue|entryModes|requiredChecks)$") String fieldName,
                                 @NotBlank @Pattern(regexp = "^(CEILING|SUBSET|ADD_CHECKS)$") String kind,
                                 @Size(max = 64) String ceiling,
                                 @Size(max = 16) String unit,
                                 Set<@NotBlank @Size(max = 64) String> items,
                                 @NotNull Instant validFrom,
                                 Instant validUntil,
                                 @NotNull UUID approvedChangeRef,
                                 @NotBlank @Size(max = 500) String reason) {}

    public record RevokeRestriction(@NotNull UUID approvedChangeRef,
                                    @NotBlank @Size(max = 500) String reason) {}
}
