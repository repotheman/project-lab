package com.labbuddy.organization.dto.response;

import java.util.List;
import java.util.UUID;

public record RoleResponse(UUID id, String name, long version, List<String> permissionCodes) {}
