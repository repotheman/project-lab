package com.labbuddy.catalog.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.labbuddy.catalog.dto.DraftData;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record SpecimenDraftResponse(
    UUID id,
    UUID specimenId,
    String code,
    long revision,
    String reason,
    DraftData.Specimen definition,
    Instant createdAt,
    @JsonInclude(JsonInclude.Include.NON_NULL) ContainerPin containerPin
) {
    public SpecimenDraftResponse(UUID id, UUID specimenId, String code, long revision, String reason,
                                 DraftData.Specimen definition, Instant createdAt) {
        this(id, specimenId, code, revision, reason, definition, createdAt, null);
    }

    public record ContainerPin(UUID containerId, String code, UUID pinnedRevisionId, long pinnedRevision,
                               UUID latestRevisionId, long latestRevision, boolean hasNewerRevision) {}

    public record Usage(UUID testId, String testCode, String testName, long testRevision,
                        long specimenRevision, long latestSpecimenRevision, boolean needsAdoption) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID specimenId, String code, long fromRevision, long toRevision,
                             List<FieldChange> changes) {}
}
