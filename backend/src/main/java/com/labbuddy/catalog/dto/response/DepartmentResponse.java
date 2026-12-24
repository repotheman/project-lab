package com.labbuddy.catalog.dto.response;

import java.time.Instant;
import java.util.UUID;

public record DepartmentResponse(UUID id, String code, String name, boolean active,
                                 long version, Instant createdAt) {}
