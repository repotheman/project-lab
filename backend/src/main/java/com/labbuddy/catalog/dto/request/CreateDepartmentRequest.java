package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateDepartmentRequest(
    @NotBlank @Size(max = 64) String code,
    @NotBlank @Size(max = 120) String name
) {}
