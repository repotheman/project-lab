package com.labbuddy.identity.dto.request;

import java.util.UUID;
import jakarta.validation.constraints.*;

public record ContextRequest(@NotNull UUID membershipId, @NotNull UUID branchId) {}
