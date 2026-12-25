package com.labbuddy.billing.controller;

import com.labbuddy.billing.dto.request.BillingSettingsRequest.*;
import com.labbuddy.billing.dto.response.BillingSettingsResponse.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.service.BillingSettingsService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/billing/settings")
record BillingSettingsController(BillingSettingsService service) {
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

    @PostMapping("/simulate")
    SimulationResult simulate(@AuthenticationPrincipal SessionAccess user,
                              @RequestHeader("X-Context-Revision") UUID rev,
                              @RequestParam(required = false) UUID branchId,
                              @Valid @RequestBody Simulate input) {
        return service.simulate(user, rev, branchId, input);
    }

    @ExceptionHandler(BillingConflict.class)
    ProblemDetail conflict(BillingConflict failure) {
        var status = switch (failure.code()) {
            case "BILLING_SETTINGS_PARENT_NOT_FOUND", "BILLING_SETTINGS_RATE_CATEGORY_NOT_FOUND",
                 "BILLING_SETTINGS_DISCOUNT_NOT_FOUND" -> HttpStatus.NOT_FOUND;
            case "BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED", "BILLING_SETTINGS_PARENT_INVALID",
                 "BILLING_SETTINGS_BRANCH_INACTIVE" -> HttpStatus.UNPROCESSABLE_CONTENT;
            default -> HttpStatus.CONFLICT;
        };
        var detail = switch (failure.code()) {
            case "BILLING_SETTINGS_PARENT_STALE" -> "The organization billing settings changed. Reload and review the latest revision before saving a branch override.";
            case "BILLING_SETTINGS_STALE" -> "A newer billing settings revision exists. Reload and review before retrying.";
            case "BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED" -> "Organization billing settings currently disable branch overrides. Reload to view the latest policy.";
            case "BILLING_SETTINGS_PARENT_INVALID" -> "Branch override parent must reference an organization-level billing settings revision.";
            case "BILLING_SETTINGS_PARENT_NOT_FOUND" -> "Referenced organization billing settings revision was not found.";
            case "BILLING_SETTINGS_BRANCH_INACTIVE" -> "Branch billing settings overrides require an active branch.";
            default -> "Billing settings conflict.";
        };
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
