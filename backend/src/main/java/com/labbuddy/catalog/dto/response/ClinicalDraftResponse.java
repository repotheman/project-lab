package com.labbuddy.catalog.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.labbuddy.catalog.dto.DraftData.Definition;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record ClinicalDraftResponse(
    UUID id,
    UUID testId,
    long revision,
    String reason,
    Definition definition,
    Instant createdAt,
    @JsonInclude(JsonInclude.Include.NON_NULL) PinSummary pinSummary
) {
    public ClinicalDraftResponse(UUID id, UUID testId, long revision, String reason,
                                 Definition definition, Instant createdAt) {
        this(id, testId, revision, reason, definition, createdAt, null);
    }

    public record PinInfo(String key, UUID sourceId, String code, UUID pinnedRevisionId, long pinnedRevision,
                          UUID latestRevisionId, long latestRevision, boolean hasNewerRevision) {}

    public record PinSummary(List<PinInfo> parameters, List<PinInfo> references,
                             List<PinInfo> specimens, List<PinInfo> containers) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record ParameterDiff(String code, String change, List<FieldChange> fieldChanges) {}

    public record SpecimenDiff(String material, String change, List<FieldChange> fieldChanges) {}

    public record Comparison(UUID testId, long fromRevision, long toRevision,
                             List<FieldChange> headerChanges,
                             List<ParameterDiff> parameters,
                             List<SpecimenDiff> specimens) {}
}
