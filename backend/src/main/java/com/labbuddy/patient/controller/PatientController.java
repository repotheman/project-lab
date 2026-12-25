package com.labbuddy.patient.controller;

import com.labbuddy.patient.dto.request.*;
import com.labbuddy.patient.dto.response.PatientResponse;
import com.labbuddy.patient.dto.response.PatientResponse.*;
import com.labbuddy.patient.service.PatientService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import com.labbuddy.patient.exception.DuplicateReview;
import org.slf4j.MDC;

@RestController
@RequestMapping("/api/v1/patients")
record PatientController(PatientService service) {
    @PostMapping("/search")
    Page<Summary> search(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @Valid @RequestBody SearchRequest input) {
        return service.search(user,rev,input);
    }

    @GetMapping("/{id}")
    PatientResponse profile(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @PathVariable UUID id,
            @RequestParam(defaultValue="false") boolean receptionSelection) {
        return service.profile(user,rev,id,receptionSelection);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    PatientResponse create(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody PatientRequest input) {
        return service.save(user,rev,key,null,input);
    }

    @PatchMapping("/{id}")
    PatientResponse edit(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody PatientRequest input) {
        return service.save(user,rev,key,id,input);
    }

    @ExceptionHandler(DuplicateReview.class)
    ProblemDetail duplicate(DuplicateReview failure) {
        var problem=ProblemDetail.forStatus(HttpStatus.CONFLICT);
        problem.setProperty("code","POSSIBLE_DUPLICATE");
        problem.setProperty("correlationId",MDC.get("correlationId"));
        if (failure.review!=null) problem.setProperty("review",failure.review);
        return problem;
    }
}
