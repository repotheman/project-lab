package com.labbuddy.organization.dto;

import jakarta.validation.constraints.*;

public record Contact(@NotBlank @Size(max=40) String phone, @NotBlank @Size(max=320) String address,
                          @Email @Size(max=160) String email) {}
