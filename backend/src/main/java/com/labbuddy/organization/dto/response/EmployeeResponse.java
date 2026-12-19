package com.labbuddy.organization.dto.response;

import java.util.List;
import java.util.UUID;

public record EmployeeResponse(UUID id, String login, String displayName, boolean active, long version, List<UUID> roleIds) {}
