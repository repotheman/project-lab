package com.labbuddy.organization.dto.request;

import jakarta.validation.constraints.*;

public record EmployeeRequest(@NotNull @PositiveOrZero Long expectedVersion, Boolean active,
                           @Size(min=1,max=120) String displayName) {}
