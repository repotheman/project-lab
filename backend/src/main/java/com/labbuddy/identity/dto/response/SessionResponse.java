package com.labbuddy.identity.dto.response;

import java.util.*;

public record SessionResponse(UUID userId, UUID contextRevision, UUID membershipId, UUID branchId,
                              List<ScopeResponse> scopes, int lockSeconds, int idleSeconds) {}
