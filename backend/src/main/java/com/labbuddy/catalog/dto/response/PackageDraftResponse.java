package com.labbuddy.catalog.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** HTTP response DTOs for draft-only Package and Profile Master endpoints. Monetary fields serialize as plain strings. */
public final class PackageDraftResponse {
    private PackageDraftResponse() {}

    public record AvailableTest(UUID testId, String testCode, String testName,
                                UUID departmentId, String departmentName,
                                UUID definitionRevision, long clinicalRevision,
                                int parameterCount, int specimenCount) {}

    public record AvailableParameter(UUID parameterId, String code, String label, String kind,
                                     String unitCode, UUID parameterRevision, long revision) {}

    public record SectionEntry(String kind, UUID revisionId) {}

    public record ProfileSection(String title, List<SectionEntry> entries) {}

    public record Presentation(String heading, String reportingTitle, String reportNote,
                               List<ProfileSection> sections) {}

    public record Summary(UUID groupId, String kind, String code, String name, String description,
                          boolean active, long version, long latestRevision, int componentCount,
                          UUID latestRevisionId, Instant updatedAt) {}

    public record Component(int ordinal, UUID testId, String testCode, String testName,
                            UUID departmentId, String departmentName, UUID definitionRevision,
                            long clinicalRevision, int parameterCount, int specimenCount,
                            @JsonInclude(JsonInclude.Include.NON_NULL) UUID latestDefinitionRevision,
                            @JsonInclude(JsonInclude.Include.NON_NULL) Long latestClinicalRevision,
                            boolean hasNewerRevision) {
        public Component(int ordinal, UUID testId, String testCode, String testName,
                         UUID departmentId, String departmentName, UUID definitionRevision,
                         long clinicalRevision, int parameterCount, int specimenCount) {
            this(ordinal, testId, testCode, testName, departmentId, departmentName,
                definitionRevision, clinicalRevision, parameterCount, specimenCount, null, null, false);
        }
    }

    public record ProfileParameter(int ordinal, UUID parameterId, String code, String label,
                                   String kind, String unitCode, UUID parameterRevision, long revision,
                                   UUID latestParameterRevision, long latestRevision, boolean hasNewerRevision) {}

    public record ProposedPrice(UUID priceRevisionId, UUID listId, String listCode, String listName,
                                UUID branchId, String categoryKind, UUID categoryId,
                                String currency, String amount,
                                Instant effectiveFrom, Instant effectiveUntil, boolean isDraftOnly) {}

    public record Overlap(UUID testId, String testCode, Set<String> issues) {}

    public record RevisionDetail(UUID revisionId, UUID groupId, String kind, String code,
                                 String name, String description, boolean active, long revision,
                                 String reason, UUID createdBy, Instant createdAt,
                                 List<Component> components,
                                 boolean pricesVisible,
                                 List<ProposedPrice> proposedPrices,
                                 List<Overlap> overlapFindings,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) List<ProfileParameter> independentParameters,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) Presentation presentation) {
        public RevisionDetail(UUID revisionId, UUID groupId, String kind, String code,
                              String name, String description, boolean active, long revision,
                              String reason, UUID createdBy, Instant createdAt,
                              List<Component> components, boolean pricesVisible,
                              List<ProposedPrice> proposedPrices, List<Overlap> overlapFindings) {
            this(revisionId, groupId, kind, code, name, description, active, revision, reason,
                createdBy, createdAt, components, pricesVisible, proposedPrices, overlapFindings, null, null);
        }
    }

    public record ComponentDiff(UUID testId, String testCode, String testName,
                                UUID previousRevision, UUID nextRevision,
                                Integer previousOrdinal, Integer nextOrdinal, String change) {}

    public record ParameterDiff(UUID parameterId, String code, String label,
                                UUID previousRevision, UUID nextRevision,
                                Integer previousOrdinal, Integer nextOrdinal, String change) {}

    public record ProfileDiff(List<ComponentDiff> tests, List<ParameterDiff> parameters,
                              boolean presentationChanged) {}

    public record Saved(UUID id, UUID groupId, long revision) {}
}
