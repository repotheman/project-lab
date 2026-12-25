package com.labbuddy.catalog.dto.response;

import com.labbuddy.catalog.dto.DraftData;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record ReferenceRangeDraftResponse(
    UUID id,
    UUID referenceId,
    String code,
    long revision,
    String reason,
    DraftData.ReferenceDefinition definition,
    Instant createdAt
) {
    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID referenceId, String code, long fromRevision, long toRevision,
                             List<FieldChange> changes) {}

    public record AffectedParameter(UUID parameterId, UUID parameterRevisionId, String code, String label,
                                    long parameterRevision, long pinnedReferenceRevision,
                                    long latestReferenceRevision, boolean needsAdoption) {}

    public record AffectedTest(UUID testId, UUID testRevisionId, String code, String name,
                               long testRevision, long pinnedReferenceRevision,
                               long latestReferenceRevision, boolean needsAdoption) {}

    public record AffectedProfile(UUID groupId, String code, String name, long profileRevision,
                                  String viaKind, String viaCode) {}

    public record Impact(UUID referenceId, String code, long latestRevision, UUID latestRevisionId,
                         List<AffectedParameter> parameters,
                         List<AffectedTest> tests,
                         List<AffectedProfile> profiles) {}
}
