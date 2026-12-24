package com.labbuddy.organization.dto.response;

import java.util.List;
import java.util.UUID;

/** Current role grants only. No inference of account assurance or clinical eligibility. */
public record EmployeeAccessResponse(UUID membershipId, UUID branchId, boolean membershipActive,
                                     List<String> organizationGrants, List<RoleSource> branchRoles) {
    public record RoleSource(UUID id, String name, List<String> permissionCodes) {}
}
