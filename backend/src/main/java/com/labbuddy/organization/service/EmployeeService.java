package com.labbuddy.organization.service;

import com.labbuddy.organization.dto.request.AssignmentRequest;
import com.labbuddy.organization.dto.request.EmployeeRequest;
import com.labbuddy.organization.dto.request.EnrollmentRequest;
import com.labbuddy.organization.dto.response.EmployeeResponse;
import com.labbuddy.organization.dto.response.EmployeeAccessResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import static com.labbuddy.organization.service.AdministrationService.Action.*;

@Service
public class EmployeeService {
    private final AdministrationService commands;

    EmployeeService(AdministrationService commands) {
        this.commands = commands;
    }

    public EmployeeAccessResponse access(SessionAccess actor,UUID revision,UUID employee) {
        return commands.access(actor,revision,employee);
    }

    public Page<EmployeeResponse> employees(SessionAccess actor, UUID revision, Map<String,String> query) {
        return commands.list(actor,revision,EmployeeResponse.class,query);
    }

    public EmployeeResponse enroll(SessionAccess actor, UUID revision, UUID key,
            EnrollmentRequest input) {
        return commands.change(actor,revision,key,ENROLL,null,input,EmployeeResponse.class);
    }

    public EmployeeResponse editEmployee(SessionAccess actor, UUID revision, UUID key,
            UUID id, EmployeeRequest input) {
        return commands.change(actor,revision,key,EDIT_EMPLOYEE,id,input,EmployeeResponse.class);
    }

    public EmployeeResponse assign(SessionAccess actor, UUID revision, UUID key,
            UUID id, AssignmentRequest input) {
        return commands.change(actor,revision,key,ASSIGN,id,input,EmployeeResponse.class);
    }
}
