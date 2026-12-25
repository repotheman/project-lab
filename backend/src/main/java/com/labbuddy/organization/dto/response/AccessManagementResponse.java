package com.labbuddy.organization.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class AccessManagementResponse {
    private AccessManagementResponse() {}

    public record ActionReceipt(UUID id, String command) {}

    public record PermissionCatalogEntry(
        String code,
        String module,
        String displayName,
        String description,
        String classification,
        String scope,
        boolean assignable,
        boolean requiresMfa,
        List<String> actorOrgActions,
        List<String> actorBranchActions
    ) {}

    public record AssignmentScope(
        UUID id,
        UUID administratorId,
        UUID branchId,
        String branchName,
        String code,
        String displayName,
        String classification,
        String action,
        boolean enabled,
        String reason,
        String createdAt
    ) {}

    public record RoleSummary(
        UUID id,
        String name,
        String description,
        boolean active,
        boolean isTemplate,
        boolean privileged,
        long version,
        long assignmentCount,
        List<String> permissionCodes
    ) {}

    public record RoleImpact(
        UUID membershipId,
        String displayName,
        String login,
        boolean memberActive,
        String scope,
        UUID branchId,
        String branchName,
        boolean branchActive
    ) {}

    public record BranchMembershipItem(UUID id, String name, boolean active, boolean member) {}

    public record IndividualGrantItem(
        UUID id,
        UUID branchId,
        String branchName,
        String code,
        boolean active,
        long version,
        String reason,
        String createdAt,
        String revokedAt,
        String revokeReason
    ) {}

    public record RestrictionItem(
        UUID id,
        UUID branchId,
        String branchName,
        String code,
        boolean active,
        long version,
        String reason,
        String createdAt,
        String removedAt,
        String removeReason
    ) {}

    public record EffectivePermissionItem(
        String code,
        String module,
        String displayName,
        String description,
        String classification,
        String scope,
        boolean assignable,
        boolean requiresMfa,
        boolean effectiveAllowed,
        boolean effectiveDenied,
        List<String> sources,
        List<String> deniedBy,
        String explanation,
        List<String> actorAssignableActions
    ) {}

    public record EffectiveAccessDetail(
        UUID membershipId,
        String login,
        String displayName,
        boolean membershipActive,
        long membershipVersion,
        UUID branchId,
        String branchName,
        boolean branchActive,
        boolean branchMember,
        long authorizationVersion,
        boolean boundedAssignment,
        boolean isSelf,
        List<BranchMembershipItem> assignedBranches,
        List<RoleSummary> organizationRoles,
        List<RoleSummary> branchRoles,
        List<IndividualGrantItem> individualGrants,
        List<RestrictionItem> restrictions,
        List<EffectivePermissionItem> permissions,
        List<AssignmentScope> targetAssignmentScopes
    ) {}

    public record AuditEventItem(
        UUID id,
        UUID branchId,
        String actorKind,
        UUID actorId,
        String targetScope,
        String action,
        String entityType,
        UUID entityId,
        String changesJson,
        Instant createdAt
    ) {}

    public record AccessOverview(
        boolean boundedAssignment,
        List<PermissionCatalogEntry> permissions
    ) {}
}
