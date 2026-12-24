package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record UpdateTestRequest(
    @NotNull @PositiveOrZero Long expectedVersion,
    @Size(max = 160) String name,
    UUID departmentId,
    Boolean active
) {}
