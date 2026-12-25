package com.labbuddy.catalog.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class TurnaroundSettingsResponse {
    private TurnaroundSettingsResponse() {}

    public record BranchOption(UUID id, String code, String name) {}

    public record Revision(UUID id, UUID branchId, long revision, boolean inherited,
                           Boolean branchOverrideAllowed, UUID parentRevisionId,
                           String startEvent, String endEvent, Integer minutes, Integer hours,
                           String note, String reason, UUID createdBy, Instant createdAt) {}

    public record Effective(String source, UUID branchId, boolean overrideAllowed,
                            String startEvent, String endEvent, Integer minutes, Integer hours,
                            String note, Revision organizationHead, Revision branchHead) {}

    public record TestTarget(UUID testId, String testCode, String testName, String departmentName,
                             UUID draftRevisionId, long draftRevision,
                             String resolvedSource, String startEvent, String endEvent,
                             Integer minutes, Integer hours, String note) {}

    public record AuditEntry(UUID id, UUID branchId, String actorKind, UUID actorId,
                             String targetScope, String action, String entityType,
                             UUID entityId, String changesJson, Instant createdAt) {}

    public record FieldChange(String field, String previousValue, String nextValue, String change) {}

    public record Comparison(UUID branchId, long fromRevision, long toRevision, List<FieldChange> changes) {}

    public record Workspace(List<String> supportedEvents, List<BranchOption> branches,
                            Effective effective, List<Revision> organizationHistory,
                            List<Revision> branchHistory, List<TestTarget> testTargets,
                            List<AuditEntry> auditHistory) {}
}
