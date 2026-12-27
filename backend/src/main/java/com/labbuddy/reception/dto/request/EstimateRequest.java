package com.labbuddy.reception.dto.request;

import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public record EstimateRequest(
    @Min(0) long expectedRevision,
    @NotNull @Size(min=1,max=50) List<@NotNull UUID> selections,
    @Size(max=500) String note
) {
    public record Cancellation(@Min(1) long expectedRevision, @NotBlank @Size(max=500) String reason) {}
    public record Adoption(@Min(1) long expectedRevision, @NotNull UUID originalSelection,
                           @NotNull UUID currentSelection, UUID proposedPriceRevision) {}
}
