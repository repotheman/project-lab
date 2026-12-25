package com.labbuddy.catalog.dto.response;

import com.labbuddy.catalog.dto.DraftData;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record ContainerDraftResponse(
    UUID id,
    UUID containerId,
    String code,
    long revision,
    String reason,
    DraftData.ContainerDefinition definition,
    Instant createdAt
) {
    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID containerId, String code, long fromRevision, long toRevision,
                             List<FieldChange> changes) {}

    public record SpecimenUsage(UUID specimenId, UUID specimenRevisionId, String code, String material,
                                long specimenRevision, long pinnedContainerRevision,
                                long latestContainerRevision, boolean needsAdoption) {}

    public record TestUsage(UUID testId, UUID testRevisionId, String code, String name,
                            long testRevision, long pinnedContainerRevision,
                            long latestContainerRevision, boolean needsAdoption) {}

    public record Usage(UUID containerId, String code, long latestRevision, UUID latestRevisionId,
                        List<SpecimenUsage> specimens, List<TestUsage> tests) {}
}
