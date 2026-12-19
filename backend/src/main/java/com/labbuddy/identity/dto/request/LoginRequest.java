package com.labbuddy.identity.dto.request;

import jakarta.validation.constraints.*;

public record LoginRequest(@NotBlank @Size(max=64) String login, @NotBlank @Size(max=256) String password,
                 @Size(max=6) String otp) {}
