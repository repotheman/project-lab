package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.request.AccessManagementRequest.*;
import com.labbuddy.organization.dto.response.AccessManagementResponse.*;
import com.labbuddy.organization.exception.AccessException;
import com.labbuddy.organization.service.AccessManagementService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/access")
record AccessManagementController(AccessManagementService service) {
    @GetMapping("/permissions")
    AccessOverview permissions(@AuthenticationPrincipal SessionAccess actor,
                               @RequestHeader("X-Context-Revision") UUID revision) {
        return service.overview(actor, revision);
    }

    @GetMapping("/assignment-scopes")
    List<AssignmentScope> assignmentScopes(@AuthenticationPrincipal SessionAccess actor,
                                           @RequestHeader("X-Context-Revision") UUID revision,
                                           @RequestParam(required = false) UUID administratorId) {
        return service.assignmentScopes(actor, revision, administratorId);
    }

    @GetMapping("/roles")
    List<RoleSummary> roles(@AuthenticationPrincipal SessionAccess actor,
                            @RequestHeader("X-Context-Revision") UUID revision) {
        return service.roles(actor, revision);
    }

    @GetMapping("/roles/{roleId}/impact")
    List<RoleImpact> roleImpact(@AuthenticationPrincipal SessionAccess actor,
                                @RequestHeader("X-Context-Revision") UUID revision,
                                @PathVariable UUID roleId) {
        return service.roleImpact(actor, revision, roleId);
    }

    @PostMapping("/roles")
    @ResponseStatus(HttpStatus.CREATED)
    ActionReceipt createRole(@AuthenticationPrincipal SessionAccess actor,
                             @RequestHeader("X-Context-Revision") UUID revision,
                             @RequestHeader("Idempotency-Key") UUID key,
                             @Valid @RequestBody CreateRole input) {
        return service.createRole(actor, revision, key, input);
    }

    @PutMapping("/roles/{roleId}")
    ActionReceipt updateRole(@AuthenticationPrincipal SessionAccess actor,
                             @RequestHeader("X-Context-Revision") UUID revision,
                             @RequestHeader("Idempotency-Key") UUID key,
                             @PathVariable UUID roleId,
                             @Valid @RequestBody UpdateRole input) {
        return service.updateRole(actor, revision, key, roleId, input);
    }

    @PostMapping("/roles/copy")
    @ResponseStatus(HttpStatus.CREATED)
    ActionReceipt copyRole(@AuthenticationPrincipal SessionAccess actor,
                           @RequestHeader("X-Context-Revision") UUID revision,
                           @RequestHeader("Idempotency-Key") UUID key,
                           @Valid @RequestBody CopyRole input) {
        return service.copyRole(actor, revision, key, input);
    }

    @PatchMapping("/roles/{roleId}/active")
    ActionReceipt setRoleActive(@AuthenticationPrincipal SessionAccess actor,
                                @RequestHeader("X-Context-Revision") UUID revision,
                                @RequestHeader("Idempotency-Key") UUID key,
                                @PathVariable UUID roleId,
                                @Valid @RequestBody SetRoleActive input) {
        return service.setRoleActive(actor, revision, key, roleId, input);
    }

    @GetMapping("/employees/{employeeId}/effective")
    EffectiveAccessDetail inspectEmployee(@AuthenticationPrincipal SessionAccess actor,
                                          @RequestHeader("X-Context-Revision") UUID revision,
                                          @PathVariable UUID employeeId,
                                          @RequestParam(required = false) UUID branchId) {
        return service.inspectEmployee(actor, revision, employeeId, branchId);
    }

    @PostMapping("/employees/{employeeId}/branches")
    ActionReceipt setBranchAccess(@AuthenticationPrincipal SessionAccess actor,
                                  @RequestHeader("X-Context-Revision") UUID revision,
                                  @RequestHeader("Idempotency-Key") UUID key,
                                  @PathVariable UUID employeeId,
                                  @Valid @RequestBody SetBranchAccess input) {
        return service.setBranchAccess(actor, revision, key, employeeId, input);
    }

    @PutMapping("/employees/{employeeId}/branch-roles")
    ActionReceipt replaceBranchRoles(@AuthenticationPrincipal SessionAccess actor,
                                     @RequestHeader("X-Context-Revision") UUID revision,
                                     @RequestHeader("Idempotency-Key") UUID key,
                                     @PathVariable UUID employeeId,
                                     @Valid @RequestBody ReplaceRoleBindings input) {
        return service.replaceBranchRoles(actor, revision, key, employeeId, input);
    }

    @PutMapping("/employees/{employeeId}/org-roles")
    ActionReceipt replaceOrgRoles(@AuthenticationPrincipal SessionAccess actor,
                                  @RequestHeader("X-Context-Revision") UUID revision,
                                  @RequestHeader("Idempotency-Key") UUID key,
                                  @PathVariable UUID employeeId,
                                  @Valid @RequestBody ReplaceRoleBindings input) {
        return service.replaceOrgRoles(actor, revision, key, employeeId, input);
    }

    @PostMapping("/employees/{employeeId}/grants")
    @ResponseStatus(HttpStatus.CREATED)
    ActionReceipt grantPermission(@AuthenticationPrincipal SessionAccess actor,
                                  @RequestHeader("X-Context-Revision") UUID revision,
                                  @RequestHeader("Idempotency-Key") UUID key,
                                  @PathVariable UUID employeeId,
                                  @Valid @RequestBody GrantPermission input) {
        return service.grantPermission(actor, revision, key, employeeId, input);
    }

    @PostMapping("/grants/{grantId}/revoke")
    ActionReceipt revokePermission(@AuthenticationPrincipal SessionAccess actor,
                                   @RequestHeader("X-Context-Revision") UUID revision,
                                   @RequestHeader("Idempotency-Key") UUID key,
                                   @PathVariable UUID grantId,
                                   @Valid @RequestBody RevokePermission input) {
        return service.revokePermission(actor, revision, key, grantId, input);
    }

    @PostMapping("/employees/{employeeId}/restrictions")
    @ResponseStatus(HttpStatus.CREATED)
    ActionReceipt addRestriction(@AuthenticationPrincipal SessionAccess actor,
                                 @RequestHeader("X-Context-Revision") UUID revision,
                                 @RequestHeader("Idempotency-Key") UUID key,
                                 @PathVariable UUID employeeId,
                                 @Valid @RequestBody AddRestriction input) {
        return service.addRestriction(actor, revision, key, employeeId, input);
    }

    @PostMapping("/restrictions/{restrictionId}/remove")
    ActionReceipt removeRestriction(@AuthenticationPrincipal SessionAccess actor,
                                    @RequestHeader("X-Context-Revision") UUID revision,
                                    @RequestHeader("Idempotency-Key") UUID key,
                                    @PathVariable UUID restrictionId,
                                    @Valid @RequestBody RemoveRestriction input) {
        return service.removeRestriction(actor, revision, key, restrictionId, input);
    }

    @GetMapping("/history")
    List<AuditEventItem> history(@AuthenticationPrincipal SessionAccess actor,
                                 @RequestHeader("X-Context-Revision") UUID revision,
                                 @RequestParam(required = false) UUID membershipId,
                                 @RequestParam(required = false) UUID roleId,
                                 @RequestParam(defaultValue = "50") int limit) {
        return service.history(actor, revision, membershipId, roleId, limit);
    }

    @ExceptionHandler(AccessException.class)
    ProblemDetail handleAccess(AccessException failure) {
        var problem = ProblemDetail.forStatus(failure.status());
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
