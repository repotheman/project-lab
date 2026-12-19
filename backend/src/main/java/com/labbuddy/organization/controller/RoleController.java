package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.request.RoleRequest;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.dto.response.PermissionResponse;
import com.labbuddy.organization.dto.response.RoleResponse;
import com.labbuddy.organization.service.RoleService;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
record RoleController(RoleService service) {
    @GetMapping("/roles")
    Page<RoleResponse> roles(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision, @RequestParam Map<String,String> query) {
        return service.roles(actor,revision,query);
    }

    @GetMapping("/permissions")
    Page<PermissionResponse> permissions(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision, @RequestParam Map<String,String> query) {
        return service.permissions(actor,revision,query);
    }

    @PostMapping("/roles")
    @ResponseStatus(HttpStatus.CREATED)
    RoleResponse addRole(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody RoleRequest input) {
        return service.addRole(actor,revision,key,input);
    }

    @PutMapping("/roles/{id}")
    RoleResponse editRole(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody RoleRequest input) {
        return service.editRole(actor,revision,key,id,input);
    }
}
