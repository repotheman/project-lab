package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.CreateDepartmentRequest;
import com.labbuddy.catalog.dto.request.UpdateDepartmentRequest;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.DepartmentResponse;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.service.CatalogService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/departments")
record DepartmentController(CatalogService service) {
    @GetMapping
    CatalogPageResponse<DepartmentResponse> list(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size,
            @RequestParam(required = false) String sort) {
        return service.listDepartments(user, rev, q, active, page, size, sort);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    DepartmentResponse create(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody CreateDepartmentRequest input) {
        return service.createDepartment(user, rev, key, input);
    }

    @PatchMapping("/{id}")
    DepartmentResponse update(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id,
            @Valid @RequestBody UpdateDepartmentRequest input) {
        return service.updateDepartment(user, rev, key, id, input);
    }

    @ExceptionHandler(CatalogConflict.class)
    ProblemDetail conflict(CatalogConflict failure) {
        var problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
