package com.labbuddy.catalog.dto.request;

import com.labbuddy.catalog.dto.DraftData.Definition;
import jakarta.validation.constraints.*;

public record CreateClinicalDraftRequest(@NotNull @PositiveOrZero Long expectedRevision,
    @NotBlank @Size(max=500) String reason, @NotNull Definition definition) {}
