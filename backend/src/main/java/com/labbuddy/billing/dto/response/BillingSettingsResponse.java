package com.labbuddy.billing.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class BillingSettingsResponse {
    private BillingSettingsResponse() {}

    public record BranchOption(UUID id, String code, String name) {}

    public record ReferenceOption(String kind, UUID id, String code, String name, boolean active) {}

    public record PaymentMethod(String code, String label, boolean enabled, boolean requiresReference) {}

    public record PaymentWorkflow(boolean allowSplitPaymentDraft, boolean requireReferenceForNonCash,
                                  boolean allowPartialPaymentDraft) {}

    public record TaxCategory(String code, String label, boolean active, String description) {}

    public record EstimateMetadata(String label, Integer validityDuration, String validityUnit, String prefix,
                                   String numberingNote, boolean optionalContact, String terms,
                                   String footer, String printNote) {}

    public record BillingWorkflow(String estimateNote, String receiptPrefixLabel, boolean allowDraftDiscountReference,
                                  EstimateMetadata estimateMetadata) {
        public BillingWorkflow(String estimateNote, String receiptPrefixLabel, boolean allowDraftDiscountReference) {
            this(estimateNote,receiptPrefixLabel,allowDraftDiscountReference,null);
        }
    }

    public record SettingsPayload(String currencyCode, String currencyDisplayLabel,
                                  List<PaymentMethod> paymentMethods, PaymentWorkflow paymentWorkflow,
                                  List<TaxCategory> taxCategories, BillingWorkflow billingWorkflow,
                                  List<UUID> linkedRateCategoryIds, List<UUID> linkedDiscountDefinitionIds) {}

    public record Revision(UUID id, UUID branchId, long revision, boolean inherited,
                           Boolean branchOverrideAllowed, UUID parentRevisionId,
                           SettingsPayload settings, String reason, UUID createdBy, Instant createdAt) {}

    public record Effective(String source, UUID branchId, boolean overrideAllowed,
                            SettingsPayload settings, Revision organizationHead, Revision branchHead) {}

    public record AuditEntry(UUID id, UUID branchId, String actorKind, UUID actorId,
                             String targetScope, String action, String entityType,
                             UUID entityId, String changesJson, Instant createdAt) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID branchId, long fromRevision, long toRevision, List<FieldChange> changes) {}

    public record SimulationResult(boolean operational, String source, String currencyCode,
                                   String echoedSampleAmount, boolean paymentMethodFound,
                                   boolean paymentMethodEnabled, boolean referenceRequired,
                                   boolean taxCategoryFound, boolean taxCategoryActive,
                                   List<String> unresolvedGates, List<String> notes) {}

    public record Workspace(List<BranchOption> branches, List<ReferenceOption> referenceOptions,
                            Effective effective, List<Revision> organizationHistory,
                            List<Revision> branchHistory, List<AuditEntry> auditHistory,
                            List<String> unresolvedGates) {}
}
