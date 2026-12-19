package com.labbuddy.identity.dto.request;

import jakarta.validation.constraints.*;

public record PasswordResetRequest(@NotBlank @Size(max=128) String code, @NotBlank @Size(max=256) String newPassword) {}
