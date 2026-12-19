package com.labbuddy.organization.service;

import com.labbuddy.organization.dto.request.RoleRequest;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.dto.response.PermissionResponse;
import com.labbuddy.organization.dto.response.RoleResponse;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import static com.labbuddy.organization.service.AdministrationService.Action.*;

@Service
public class RoleService {
    private final AdministrationService commands;

    RoleService(AdministrationService commands) {
        this.commands = commands;
    }

    public Page<RoleResponse> roles(SessionAccess actor, UUID revision, Map<String,String> query) {
        return commands.list(actor,revision,RoleResponse.class,query);
    }

    public Page<PermissionResponse> permissions(SessionAccess actor, UUID revision, Map<String,String> query) {
        return commands.list(actor,revision,PermissionResponse.class,query);
    }

    public RoleResponse addRole(SessionAccess actor, UUID revision, UUID key,
            RoleRequest input) {
        return commands.change(actor,revision,key,ADD_ROLE,null,input,RoleResponse.class);
    }

    public RoleResponse editRole(SessionAccess actor, UUID revision, UUID key,
            UUID id, RoleRequest input) {
        return commands.change(actor,revision,key,EDIT_ROLE,id,input,RoleResponse.class);
    }
}
