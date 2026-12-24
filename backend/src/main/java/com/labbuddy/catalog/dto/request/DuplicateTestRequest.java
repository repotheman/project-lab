package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.*;
import java.util.UUID;

public record DuplicateTestRequest(@NotBlank @Size(max=64) String code,
                                   @NotBlank @Size(max=160) String name,
                                   @NotNull UUID departmentId,
                                   @NotNull @PositiveOrZero Long expectedRevision) {}
