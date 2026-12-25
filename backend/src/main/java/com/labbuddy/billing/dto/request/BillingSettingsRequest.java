package com.labbuddy.billing.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public final class BillingSettingsRequest {
    private BillingSettingsRequest() {}

    public record PaymentMethod(@NotBlank @Size(max = 24) String code,
                                @NotBlank @Size(max = 80) String label,
                                boolean enabled,
                                boolean requiresReference) {}

    public record PaymentWorkflow(boolean allowSplitPaymentDraft,
                                  boolean requireReferenceForNonCash,
                                  boolean allowPartialPaymentDraft) {}

    public record TaxCategory(@NotBlank @Size(max = 24) String code,
                              @NotBlank @Size(max = 80) String label,
                              boolean active,
                              @Size(max = 240) String description) {}

    public record EstimateMetadata(@Size(max = 80) String label,
                                   @Min(1) @Max(999999) Integer validityDuration,
                                   @Pattern(regexp="HOURS|DAYS") String validityUnit,
                                   @Size(max = 24) String prefix,
                                   @Size(max = 160) String numberingNote,
                                   boolean optionalContact,
                                   @Size(max = 1000) String terms,
                                   @Size(max = 500) String footer,
                                   @Size(max = 500) String printNote) {}

    public record BillingWorkflow(@Size(max = 500) String estimateNote,
                                  @Size(max = 24) String receiptPrefixLabel,
                                  boolean allowDraftDiscountReference,
                                  @Valid EstimateMetadata estimateMetadata) {
        public BillingWorkflow(String estimateNote, String receiptPrefixLabel, boolean allowDraftDiscountReference) {
            this(estimateNote,receiptPrefixLabel,allowDraftDiscountReference,null);
        }
    }

    public record SettingsPayload(@NotBlank @Size(max = 16) String currencyCode,
                                  @Size(max = 64) String currencyDisplayLabel,
                                  @NotNull @Size(max = 30) List<@NotNull @Valid PaymentMethod> paymentMethods,
                                  @NotNull @Valid PaymentWorkflow paymentWorkflow,
                                  @NotNull @Size(max = 30) List<@NotNull @Valid TaxCategory> taxCategories,
                                  @NotNull @Valid BillingWorkflow billingWorkflow,
                                  @NotNull @Size(max = 50) List<@NotNull UUID> linkedRateCategoryIds,
                                  @NotNull @Size(max = 50) List<@NotNull UUID> linkedDiscountDefinitionIds) {}

    public record SaveOrganization(@Min(0) long expectedRevision,
                                   boolean branchOverrideAllowed,
                                   @NotNull @Valid SettingsPayload settings,
                                   @NotBlank @Size(max = 500) String reason) {}

    public record SaveBranchOverride(@NotNull UUID branchId,
                                     @Min(0) long expectedRevision,
                                     @NotNull UUID parentRevisionId,
                                     @NotNull @Valid SettingsPayload settings,
                                     @NotBlank @Size(max = 500) String reason) {}

    public record RestoreInheritance(@NotNull UUID branchId,
                                     @Min(0) long expectedRevision,
                                     @NotBlank @Size(max = 500) String reason) {}

    public record Simulate(@Size(max = 24) String paymentMethodCode,
                           @Size(max = 24) String taxCategoryCode,
                           @Size(max = 32) String sampleAmount) {}
}
