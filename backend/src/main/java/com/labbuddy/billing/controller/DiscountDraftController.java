package com.labbuddy.billing.controller;

import com.labbuddy.billing.dto.request.DiscountDraftRequest.*;
import com.labbuddy.billing.dto.response.DiscountDraftResponse.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.service.DiscountDraftMasterService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/billing/discount-drafts")
record DiscountDraftController(DiscountDraftMasterService service) {
    @GetMapping("/branches")
    List<BranchOption> branches(@AuthenticationPrincipal SessionAccess user,
                                @RequestHeader("X-Context-Revision") UUID rev) {
        return service.branches(user, rev);
    }

    @GetMapping
    Page<Summary> list(@AuthenticationPrincipal SessionAccess user,
                       @RequestHeader("X-Context-Revision") UUID rev,
                       @RequestParam(required = false) String q,
                       @RequestParam(required = false) String kind,
                       @RequestParam(required = false) Boolean active,
                       @RequestParam(defaultValue = "0") int page,
                       @RequestParam(defaultValue = "25") int size,
                       @RequestParam(required = false) String sort) {
        return service.list(user, rev, q, kind, active, page, size, sort);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Saved create(@AuthenticationPrincipal SessionAccess user,
                 @RequestHeader("X-Context-Revision") UUID rev,
                 @RequestHeader("Idempotency-Key") UUID key,
                 @Valid @RequestBody CreateDiscount input) {
        return service.create(user, rev, key, input);
    }

    @PostMapping("/{definitionId}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    Saved revise(@AuthenticationPrincipal SessionAccess user,
                 @RequestHeader("X-Context-Revision") UUID rev,
                 @RequestHeader("Idempotency-Key") UUID key,
                 @PathVariable UUID definitionId,
                 @Valid @RequestBody ReviseDiscount input) {
        return service.revise(user, rev, key, definitionId, input);
    }

    @GetMapping("/{definitionId}/history")
    Page<Revision> history(@AuthenticationPrincipal SessionAccess user,
                           @RequestHeader("X-Context-Revision") UUID rev,
                           @PathVariable UUID definitionId,
                           @RequestParam(required = false) UUID branchId,
                           @RequestParam(defaultValue = "0") int page,
                           @RequestParam(defaultValue = "10") int size) {
        return service.history(user, rev, definitionId, branchId, page, size);
    }

    @GetMapping("/{definitionId}/audit")
    List<AuditEntry> audit(@AuthenticationPrincipal SessionAccess user,
                           @RequestHeader("X-Context-Revision") UUID rev,
                           @PathVariable UUID definitionId,
                           @RequestParam(defaultValue = "50") int limit) {
        return service.auditHistory(user, rev, definitionId, limit);
    }

    @PostMapping("/{definitionId}/preview")
    EffectivePreview preview(@AuthenticationPrincipal SessionAccess user,
                             @RequestHeader("X-Context-Revision") UUID rev,
                             @PathVariable UUID definitionId,
                             @Valid @RequestBody PreviewEffective input) {
        return service.preview(user, rev, definitionId, input);
    }

    @GetMapping("/restrictions")
    List<Restriction> restrictions(@AuthenticationPrincipal SessionAccess user,
                                   @RequestHeader("X-Context-Revision") UUID rev,
                                   @RequestParam(required = false) UUID definitionId,
                                   @RequestParam(required = false) UUID membershipId) {
        return service.listRestrictions(user, rev, definitionId, membershipId);
    }

    @PostMapping("/{definitionId}/restrictions")
    @ResponseStatus(HttpStatus.CREATED)
    Saved addRestriction(@AuthenticationPrincipal SessionAccess user,
                         @RequestHeader("X-Context-Revision") UUID rev,
                         @RequestHeader("Idempotency-Key") UUID key,
                         @PathVariable UUID definitionId,
                         @Valid @RequestBody AddRestriction input) {
        return service.addRestriction(user, rev, key, definitionId, input);
    }

    @PostMapping("/restrictions/{restrictionId}/revoke")
    Saved revokeRestriction(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @RequestHeader("Idempotency-Key") UUID key,
                            @PathVariable UUID restrictionId,
                            @Valid @RequestBody RevokeRestriction input) {
        return service.revokeRestriction(user, rev, key, restrictionId, input);
    }

    @ExceptionHandler(BillingConflict.class)
    ProblemDetail conflict(BillingConflict failure) {
        var status = failure.code().endsWith("_NOT_FOUND") ? HttpStatus.NOT_FOUND
            : failure.code().startsWith("DISCOUNT_OVERRIDE_") || "DISCOUNT_INELIGIBLE_BRANCH".equals(failure.code())
                ? HttpStatus.UNPROCESSABLE_CONTENT : HttpStatus.CONFLICT;
        var problem = ProblemDetail.forStatus(status);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
