package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.request.AssignmentRequest;
import com.labbuddy.organization.dto.request.EmployeeRequest;
import com.labbuddy.organization.dto.request.EnrollmentRequest;
import com.labbuddy.organization.dto.response.EmployeeResponse;
import com.labbuddy.organization.dto.response.EmployeeAccessResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.service.EmployeeService;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
record EmployeeController(EmployeeService service) {
    @GetMapping("/employees")
    Page<EmployeeResponse> employees(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision, @RequestParam Map<String,String> query) {
        return service.employees(actor,revision,query);
    }

    @GetMapping("/employees/{id}/access")
    EmployeeAccessResponse access(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@PathVariable UUID id) {
        return service.access(actor,revision,id);
    }

    @PostMapping("/employees")
    @ResponseStatus(HttpStatus.CREATED)
    EmployeeResponse enroll(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody EnrollmentRequest input) {
        return service.enroll(actor,revision,key,input);
    }

    @PatchMapping("/employees/{id}")
    EmployeeResponse editEmployee(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody EmployeeRequest input) {
        return service.editEmployee(actor,revision,key,id,input);
    }

    @PutMapping("/employees/{id}/roles")
    EmployeeResponse assign(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody AssignmentRequest input) {
        return service.assign(actor,revision,key,id,input);
    }
}
