package com.labbuddy.catalog.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record CreateTestRequest(
    @NotBlank @Size(max = 64) String code,
    @NotBlank @Size(max = 160) String name,
    @NotNull UUID departmentId
) {}
