package com.labbuddy.organization.dto;

import jakarta.validation.constraints.*;

public record Numbering(@NotBlank @Pattern(regexp="[A-Z_]{2,32}") String kind,
                            @NotBlank @Pattern(regexp="[A-Z0-9-]{1,16}") String prefix,
                            @NotNull PeriodRule period) {}
