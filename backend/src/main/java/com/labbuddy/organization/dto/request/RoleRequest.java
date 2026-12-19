package com.labbuddy.organization.dto.request;

import java.util.List;
import jakarta.validation.constraints.*;

public record RoleRequest(@PositiveOrZero Long expectedVersion, @NotBlank @Size(max=80) String name,
                       @NotEmpty @Size(max=100) List<@NotBlank @Size(max=64) String> permissionCodes) {}
