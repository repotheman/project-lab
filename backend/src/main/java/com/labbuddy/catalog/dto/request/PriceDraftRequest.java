package com.labbuddy.catalog.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** HTTP request DTOs for draft-only Price Master endpoints. */
public final class PriceDraftRequest {
    private PriceDraftRequest() {}

    public record CreateCategory(@NotBlank @Pattern(regexp = "^(CUSTOMER|CORPORATE)$") String kind,
                                 @NotBlank @Size(max = 24) String code,
                                 @NotBlank @Size(max = 120) String name) {}

    public record UpdateCategory(@Min(0) long expectedVersion,
                                 @Size(max = 120) String name,
                                 Boolean active) {}

    public record CreateSchedule(@NotBlank @Size(max = 24) String code,
                                 @NotBlank @Size(max = 160) String name,
                                 @Size(max = 500) String description,
                                 UUID branchId,
                                 @NotBlank @Pattern(regexp = "^(CUSTOMER|CORPORATE)$") String categoryKind,
                                 @NotNull UUID categoryId,
                                 @NotBlank @Size(max = 16) String currency) {}

    public record UpdateSchedule(@Min(0) long expectedVersion,
                                 @Size(max = 160) String name,
                                 @Size(max = 500) String description,
                                 Boolean active) {}

    public record TestAmount(@NotNull UUID definitionRevision,
                             @NotBlank @Size(max = 64) String amount) {}

    public record PackageAmount(@NotNull UUID packageRevision,
                                @NotBlank @Size(max = 64) String amount) {}

    public record BulkRevision(@Min(0) long expectedRevision,
                               @NotBlank @Size(max = 16) String currency,
                               @NotNull Instant effectiveFrom,
                               Instant effectiveUntil,
                               @NotBlank @Size(max = 500) String reason,
                               @NotBlank @Pattern(regexp = "^(CUSTOMER|CORPORATE)$") String categoryKind,
                               @NotNull UUID categoryId,
                               UUID parentRevision,
                               Set<@NotNull UUID> eligibleBranches,
                               @Valid List<TestAmount> testEntries,
                               @Valid List<PackageAmount> packageEntries) {}
}
