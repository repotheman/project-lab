package com.labbuddy.organization.dto.request;

import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public final class AccessManagementRequest {
    private AccessManagementRequest() {}

    public record CreateRole(
        @NotBlank @Size(max = 80) String name,
        @Size(max = 320) String description,
        @NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 64) String> permissionCodes,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record UpdateRole(
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotBlank @Size(max = 80) String name,
        @Size(max = 320) String description,
        @NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 64) String> permissionCodes,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record CopyRole(
        @NotNull UUID sourceRoleId,
        @NotBlank @Size(max = 80) String name,
        @Size(max = 320) String description,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record SetRoleActive(
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotNull Boolean active,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record SetBranchAccess(
        @NotNull UUID branchId,
        @NotNull Boolean enabled,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record ReplaceRoleBindings(
        @NotNull @PositiveOrZero Long expectedVersion,
        UUID branchId,
        @NotNull @Size(max = 50) List<@NotNull UUID> roleIds,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record GrantPermission(
        UUID branchId,
        @NotBlank @Size(max = 64) String code,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record RevokePermission(
        @NotNull @PositiveOrZero Long expectedVersion,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record AddRestriction(
        UUID branchId,
        @NotBlank @Size(max = 64) String code,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record RemoveRestriction(
        @NotNull @PositiveOrZero Long expectedVersion,
        Boolean protectedMode,
        @NotBlank @Size(max = 500) String reason
    ) {}
}
