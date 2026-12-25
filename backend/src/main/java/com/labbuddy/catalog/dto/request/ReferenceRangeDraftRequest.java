package com.labbuddy.catalog.dto.request;

import com.labbuddy.catalog.dto.DraftData;
import jakarta.validation.constraints.*;

public record ReferenceRangeDraftRequest(
    @NotBlank @Size(max = 24) String code,
    @Min(0) long expectedRevision,
    @NotBlank @Size(max = 500) String reason,
    @NotNull DraftData.ReferenceDefinition definition
) {}
