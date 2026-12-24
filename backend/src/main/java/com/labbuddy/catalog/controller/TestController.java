package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.CreateTestRequest;
import com.labbuddy.catalog.dto.request.DuplicateTestRequest;
import com.labbuddy.catalog.dto.request.UpdateTestRequest;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.TestResponse;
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
@RequestMapping("/api/v1/catalog/tests")
record TestController(CatalogService service) {
    @GetMapping
    CatalogPageResponse<TestResponse> list(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) UUID departmentId,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size,
            @RequestParam(required = false) String sort) {
        return service.listTests(user, rev, q, departmentId, active, page, size, sort);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    TestResponse create(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody CreateTestRequest input) {
        return service.createTest(user, rev, key, input);
    }

    @PostMapping("/{id}/duplicate")
    @ResponseStatus(HttpStatus.CREATED)
    TestResponse duplicate(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody DuplicateTestRequest input) {
        return service.duplicateTest(user,rev,key,id,input);
    }

    @PatchMapping("/{id}")
    TestResponse update(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id,
            @Valid @RequestBody UpdateTestRequest input) {
        return service.updateTest(user, rev, key, id, input);
    }

    @ExceptionHandler(CatalogConflict.class)
    ProblemDetail conflict(CatalogConflict failure) {
        var problem = ProblemDetail.forStatus(HttpStatus.CONFLICT);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
