package com.labbuddy.identity.dto.response;

import java.util.*;

public record ScopeResponse(UUID organizationId, String organizationName, UUID membershipId,
                 UUID branchId, String branchName, String displayName,
                 long authorizationVersion, boolean privileged, List<String> permissions,
                 List<String> organizationPermissions) {}
