package com.labbuddy.organization.dto.request;

import java.util.UUID;
import java.util.List;
import jakarta.validation.constraints.*;

public record AssignmentRequest(@NotNull @PositiveOrZero Long expectedVersion,
                             @NotNull @Size(max=32) List<@NotNull UUID> roleIds) {}
