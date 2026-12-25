package com.labbuddy.catalog.dto.request;

import com.labbuddy.catalog.dto.DraftData;
import jakarta.validation.constraints.*;

public record SpecimenDraftRequest(@NotNull @PositiveOrZero Long expectedRevision,
    @NotBlank @Size(max=24) String code, @NotBlank @Size(max=500) String reason,
    @NotNull DraftData.Specimen definition) {}
