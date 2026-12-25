package com.labbuddy.organization.service;

import com.labbuddy.organization.dto.request.AccessManagementRequest.*;
import com.labbuddy.organization.dto.response.AccessManagementResponse.*;
import com.labbuddy.organization.exception.AccessException;
import com.labbuddy.organization.repository.AccessManagementRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

@Service
public class AccessManagementService {
    private final TenantTransactions tx;
    private final AccessManagementRepository repo;
    private final IdempotencyService replay;
    private final JsonMapper json;

    AccessManagementService(TenantTransactions tx, AccessManagementRepository repo,
                            IdempotencyService replay, JsonMapper json) {
        this.tx = tx;
        this.repo = repo;
        this.replay = replay;
        this.json = json;
    }

    public AccessOverview overview(SessionAccess actor, UUID revision) {
        return tx.executeReadOrOrganizationAny(actor, revision,
            List.of("role.manage", "employee.manage", "workspace.read"), scope -> {
                List<AssignmentScope> own = repo.assignmentScopes(null);
                return new AccessOverview(
                    repo.boundedAssignmentActive(scope.organization()),
                    repo.catalog(scope.branch(), own)
                );
            });
    }

    public List<AssignmentScope> assignmentScopes(SessionAccess actor, UUID revision, UUID administratorId) {
        return tx.executeReadOrOrganizationAny(actor, revision,
            List.of("role.manage", "employee.manage", "workspace.read"),
            scope -> repo.assignmentScopes(administratorId));
    }

    public List<RoleSummary> roles(SessionAccess actor, UUID revision) {
        return tx.executeReadOrOrganizationAny(actor, revision,
            List.of("role.manage", "employee.manage"),
            scope -> repo.roles(scope.organization()));
    }

    public List<RoleImpact> roleImpact(SessionAccess actor, UUID revision, UUID roleId) {
        return tx.execute(actor, revision, "role.manage", false,
            scope -> repo.roleImpact(roleId));
    }

    public EffectiveAccessDetail inspectEmployee(SessionAccess actor, UUID revision, UUID employeeId, UUID branchId) {
        return tx.executeReadOrOrganizationAny(actor, revision,
            List.of("employee.manage", "role.manage", "workspace.read"),
            scope -> repo.inspectEmployee(employeeId, branchId == null ? scope.branch() : branchId));
    }

    public List<AuditEventItem> history(SessionAccess actor, UUID revision, UUID membershipId, UUID roleId, int limit) {
        if (limit < 1 || limit > 100) {
            throw new AccessException(HttpStatus.BAD_REQUEST, "INVALID_LIMIT");
        }
        return tx.executeReadOrOrganizationAny(actor, revision,
            List.of("role.manage", "employee.manage"),
            scope -> repo.history(membershipId, roleId, limit));
    }

    public ActionReceipt createRole(SessionAccess actor, UUID revision, UUID key, CreateRole input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("name", input.name().strip());
        payload.put("description", input.description() == null ? "" : input.description().strip());
        payload.put("permissionCodes", sortedUnique(input.permissionCodes()));
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "role.manage", "CREATE_ROLE", payload);
    }

    public ActionReceipt updateRole(SessionAccess actor, UUID revision, UUID key, UUID roleId, UpdateRole input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("roleId", roleId.toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("name", input.name().strip());
        payload.put("description", input.description() == null ? "" : input.description().strip());
        payload.put("permissionCodes", sortedUnique(input.permissionCodes()));
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "role.manage", "UPDATE_ROLE", payload);
    }

    public ActionReceipt copyRole(SessionAccess actor, UUID revision, UUID key, CopyRole input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("sourceRoleId", input.sourceRoleId().toString());
        payload.put("name", input.name().strip());
        payload.put("description", input.description() == null ? "" : input.description().strip());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "role.manage", "COPY_ROLE", payload);
    }

    public ActionReceipt setRoleActive(SessionAccess actor, UUID revision, UUID key, UUID roleId, SetRoleActive input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("roleId", roleId.toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("active", input.active());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "role.manage", "SET_ROLE_ACTIVE", payload);
    }

    public ActionReceipt setBranchAccess(SessionAccess actor, UUID revision, UUID key, UUID employeeId, SetBranchAccess input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("employeeId", employeeId.toString());
        payload.put("branchId", input.branchId().toString());
        payload.put("enabled", input.enabled());
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "SET_BRANCH_ACCESS", payload);
    }

    public ActionReceipt replaceBranchRoles(SessionAccess actor, UUID revision, UUID key, UUID employeeId, ReplaceRoleBindings input) {
        if (input.branchId() == null) throw new AccessException(HttpStatus.UNPROCESSABLE_CONTENT, "BRANCH_REQUIRED");
        var payload = new LinkedHashMap<String, Object>();
        payload.put("employeeId", employeeId.toString());
        payload.put("branchId", input.branchId().toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("roleIds", input.roleIds().stream().distinct().map(UUID::toString).sorted().toList());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "REPLACE_BRANCH_ROLES", payload);
    }

    public ActionReceipt replaceOrgRoles(SessionAccess actor, UUID revision, UUID key, UUID employeeId, ReplaceRoleBindings input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("employeeId", employeeId.toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("roleIds", input.roleIds().stream().distinct().map(UUID::toString).sorted().toList());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "REPLACE_ORG_ROLES", payload);
    }

    public ActionReceipt grantPermission(SessionAccess actor, UUID revision, UUID key, UUID employeeId, GrantPermission input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("employeeId", employeeId.toString());
        if (input.branchId() != null) payload.put("branchId", input.branchId().toString());
        payload.put("code", input.code().strip());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "GRANT_EMPLOYEE_PERMISSION", payload);
    }

    public ActionReceipt revokePermission(SessionAccess actor, UUID revision, UUID key, UUID grantId, RevokePermission input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("grantId", grantId.toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "REVOKE_EMPLOYEE_PERMISSION", payload);
    }

    public ActionReceipt addRestriction(SessionAccess actor, UUID revision, UUID key, UUID employeeId, AddRestriction input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("employeeId", employeeId.toString());
        if (input.branchId() != null) payload.put("branchId", input.branchId().toString());
        payload.put("code", input.code().strip());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "ADD_RESTRICTION", payload);
    }

    public ActionReceipt removeRestriction(SessionAccess actor, UUID revision, UUID key, UUID restrictionId, RemoveRestriction input) {
        var payload = new LinkedHashMap<String, Object>();
        payload.put("restrictionId", restrictionId.toString());
        payload.put("expectedVersion", input.expectedVersion());
        payload.put("protectedMode", Boolean.TRUE.equals(input.protectedMode()));
        payload.put("reason", input.reason().strip());
        return mutate(actor, revision, key, "employee.manage", "REMOVE_RESTRICTION", payload);
    }

    private ActionReceipt mutate(SessionAccess actor, UUID revision, UUID key, String entryPermission,
                                 String cmd, Map<String, Object> payload) {
        String body = json.writeValueAsString(payload);
        byte[] canonical = json.writeValueAsBytes(payload);
        return tx.executeFreshTotp(actor, revision, entryPermission, false, scope -> {
            repo.verifyReplayScope(cmd, body);
            UUID receipt = replay.onceOrganization(scope, "ACCESS/" + cmd, key, canonical, () ->
                repo.executeChange(cmd, body, UUID.fromString(MDC.get("correlationId"))));
            return new ActionReceipt(repo.receiptEntityId(receipt, cmd), cmd);
        });
    }

    private static List<String> sortedUnique(List<String> codes) {
        return codes.stream().map(String::strip).distinct().sorted().toList();
    }
}
