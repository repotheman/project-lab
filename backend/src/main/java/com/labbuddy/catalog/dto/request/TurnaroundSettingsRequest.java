package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.*;
import java.util.UUID;

public final class TurnaroundSettingsRequest {
    private TurnaroundSettingsRequest() {}

    public record SaveOrganization(
        @Min(0) long expectedRevision,
        boolean branchOverrideAllowed,
        @NotBlank @Size(max = 120) String startEvent,
        @NotBlank @Size(max = 120) String endEvent,
        @Min(1) @Max(999_999_999) Integer minutes,
        @Min(1) @Max(999_999_999) Integer hours,
        @Size(max = 500) String note,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record SaveBranchOverride(
        @NotNull UUID branchId,
        @Min(0) long expectedRevision,
        @NotNull UUID parentRevisionId,
        @NotBlank @Size(max = 120) String startEvent,
        @NotBlank @Size(max = 120) String endEvent,
        @Min(1) @Max(999_999_999) Integer minutes,
        @Min(1) @Max(999_999_999) Integer hours,
        @Size(max = 500) String note,
        @NotBlank @Size(max = 500) String reason
    ) {}

    public record RestoreInheritance(
        @NotNull UUID branchId,
        @Min(0) long expectedRevision,
        @NotBlank @Size(max = 500) String reason
    ) {}
}
