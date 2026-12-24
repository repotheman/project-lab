package com.labbuddy.catalog.dto.response;

import java.time.Instant;
import java.util.UUID;

public record TestResponse(UUID id, String code, String name, UUID departmentId,
                           boolean active, long version, Instant createdAt) {}
