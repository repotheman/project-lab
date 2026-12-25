package com.labbuddy.catalog.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.labbuddy.catalog.dto.DraftData;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record ParameterDraftResponse(
    UUID id,
    UUID parameterId,
    long revision,
    String reason,
    DraftData.Parameter definition,
    Instant createdAt,
    @JsonInclude(JsonInclude.Include.NON_NULL) ReferencePin referencePin
) {
    public ParameterDraftResponse(UUID id, UUID parameterId, long revision, String reason,
                                  DraftData.Parameter definition, Instant createdAt) {
        this(id, parameterId, revision, reason, definition, createdAt, null);
    }

    public record ReferencePin(UUID referenceId, String code, UUID pinnedRevisionId, long pinnedRevision,
                               UUID latestRevisionId, long latestRevision, boolean hasNewerRevision) {}

    public record Usage(UUID testId, String testCode, String testName, long testRevision,
                        long parameterRevision, String profileCode, Long profileRevision) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID parameterId, String code, long fromRevision, long toRevision,
                             List<FieldChange> changes) {}
}
