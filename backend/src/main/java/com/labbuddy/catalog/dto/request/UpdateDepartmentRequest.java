package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public record UpdateDepartmentRequest(
    @NotNull @PositiveOrZero Long expectedVersion,
    @Size(max = 120) String name,
    Boolean active
) {}
