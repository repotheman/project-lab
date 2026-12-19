package com.labbuddy.organization.dto.request;

import java.util.UUID;
import jakarta.validation.constraints.*;

public record EnrollmentRequest(@NotBlank @Pattern(regexp="[a-z0-9._-]{1,64}") String login,
                             @NotBlank @Size(max=120) String displayName, @NotNull UUID identityProofRef) {}
