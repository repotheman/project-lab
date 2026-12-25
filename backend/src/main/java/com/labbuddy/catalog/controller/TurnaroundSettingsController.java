package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.TurnaroundSettingsRequest.*;
import com.labbuddy.catalog.dto.response.TurnaroundSettingsResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.service.TurnaroundSettingsService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/turnaround-settings")
record TurnaroundSettingsController(TurnaroundSettingsService service) {
    @GetMapping
    Workspace workspace(@AuthenticationPrincipal SessionAccess user,
                        @RequestHeader("X-Context-Revision") UUID rev,
                        @RequestParam(required = false) UUID branchId) {
        return service.workspace(user, rev, branchId);
    }

    @PostMapping("/organization")
    @ResponseStatus(HttpStatus.CREATED)
    Revision saveOrganization(@AuthenticationPrincipal SessionAccess user,
                              @RequestHeader("X-Context-Revision") UUID rev,
                              @RequestHeader("Idempotency-Key") UUID key,
                              @Valid @RequestBody SaveOrganization input) {
        return service.saveOrganization(user, rev, key, input);
    }

    @PostMapping("/branch")
    @ResponseStatus(HttpStatus.CREATED)
    Revision saveBranchOverride(@AuthenticationPrincipal SessionAccess user,
                                @RequestHeader("X-Context-Revision") UUID rev,
                                @RequestHeader("Idempotency-Key") UUID key,
                                @Valid @RequestBody SaveBranchOverride input) {
        return service.saveBranchOverride(user, rev, key, input);
    }

    @PostMapping("/branch/restore")
    @ResponseStatus(HttpStatus.CREATED)
    Revision restoreInheritance(@AuthenticationPrincipal SessionAccess user,
                                @RequestHeader("X-Context-Revision") UUID rev,
                                @RequestHeader("Idempotency-Key") UUID key,
                                @Valid @RequestBody RestoreInheritance input) {
        return service.restoreInheritance(user, rev, key, input);
    }

    @GetMapping("/compare")
    Comparison compare(@AuthenticationPrincipal SessionAccess user,
                       @RequestHeader("X-Context-Revision") UUID rev,
                       @RequestParam(required = false) UUID branchId,
                       @RequestParam long from,
                       @RequestParam long to) {
        return service.compare(user, rev, branchId, from, to);
    }

    @ExceptionHandler(CatalogConflict.class)
    ProblemDetail conflict(CatalogConflict failure) {
        var status = switch (failure.code()) {
            case "TURNAROUND_PARENT_NOT_FOUND" -> HttpStatus.NOT_FOUND;
            case "TURNAROUND_OVERRIDE_NOT_ALLOWED", "TURNAROUND_PARENT_INVALID",
                 "TURNAROUND_BRANCH_INACTIVE" -> HttpStatus.UNPROCESSABLE_CONTENT;
            default -> HttpStatus.CONFLICT;
        };
        var detail = switch (failure.code()) {
            case "TURNAROUND_PARENT_STALE" -> "The organization turnaround configuration changed. Reload and review the latest revision before saving a branch override.";
            case "TURNAROUND_STALE" -> "A newer turnaround revision exists. Reload and review before retrying.";
            case "TURNAROUND_OVERRIDE_NOT_ALLOWED" -> "Organization turnaround settings currently disable branch overrides. Reload to view the latest policy.";
            case "TURNAROUND_PARENT_INVALID" -> "Branch override parent must reference an organization-level turnaround revision.";
            case "TURNAROUND_PARENT_NOT_FOUND" -> "Referenced organization turnaround revision was not found.";
            case "TURNAROUND_BRANCH_INACTIVE" -> "Branch turnaround overrides require an active branch.";
            default -> "Turnaround settings conflict.";
        };
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
