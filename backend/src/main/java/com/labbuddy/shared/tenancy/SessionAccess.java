package com.labbuddy.shared.tenancy;

import java.util.UUID;

public record SessionAccess(UUID ticket, UUID userId, UUID membershipId, UUID branchId,
                            UUID revision, boolean locked, long epoch) {}
