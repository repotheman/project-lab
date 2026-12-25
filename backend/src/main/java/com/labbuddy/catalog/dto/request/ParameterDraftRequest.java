package com.labbuddy.catalog.dto.request;

import com.labbuddy.catalog.dto.DraftData;
import jakarta.validation.constraints.*;

public record ParameterDraftRequest(@NotNull @PositiveOrZero Long expectedRevision,
    @NotBlank @Size(max=500) String reason, @NotNull DraftData.Parameter definition) {}
