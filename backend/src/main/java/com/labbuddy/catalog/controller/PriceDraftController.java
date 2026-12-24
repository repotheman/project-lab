package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.PriceDraftRequest.*;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PriceMasterDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.service.PriceDraftMasterService;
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
@RequestMapping("/api/v1/catalog/price-drafts")
record PriceDraftController(PriceDraftMasterService service) {
    @GetMapping("/branches")
    List<BranchOption> branches(@AuthenticationPrincipal SessionAccess user,
                                @RequestHeader("X-Context-Revision") UUID rev) {
        return service.branches(user, rev);
    }

    @GetMapping("/items")
    List<PriceableItem> items(@AuthenticationPrincipal SessionAccess user,
                              @RequestHeader("X-Context-Revision") UUID rev) {
        return service.items(user, rev);
    }

    @GetMapping("/categories")
    CatalogPageResponse<Category> categories(@AuthenticationPrincipal SessionAccess user,
                                             @RequestHeader("X-Context-Revision") UUID rev,
                                             @RequestParam(required = false) String kind,
                                             @RequestParam(required = false) String q,
                                             @RequestParam(required = false) Boolean active,
                                             @RequestParam(defaultValue = "0") int page,
                                             @RequestParam(defaultValue = "50") int size) {
        return service.listCategories(user, rev, kind, q, active, page, size);
    }

    @PostMapping("/categories")
    @ResponseStatus(HttpStatus.CREATED)
    Category createCategory(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @RequestHeader("Idempotency-Key") UUID key,
                            @Valid @RequestBody CreateCategory input) {
        return service.createCategory(user, rev, key, input);
    }

    @PatchMapping("/categories/{id}")
    Category updateCategory(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @RequestHeader("Idempotency-Key") UUID key,
                            @PathVariable UUID id,
                            @Valid @RequestBody UpdateCategory input) {
        return service.updateCategory(user, rev, key, id, input);
    }

    @GetMapping("/schedules")
    CatalogPageResponse<Schedule> schedules(@AuthenticationPrincipal SessionAccess user,
                                            @RequestHeader("X-Context-Revision") UUID rev,
                                            @RequestParam(required = false) UUID branchId,
                                            @RequestParam(defaultValue = "false") boolean orgOnly,
                                            @RequestParam(required = false) String categoryKind,
                                            @RequestParam(required = false) UUID categoryId,
                                            @RequestParam(required = false) String currency,
                                            @RequestParam(required = false) Boolean active,
                                            @RequestParam(required = false) String q,
                                            @RequestParam(defaultValue = "0") int page,
                                            @RequestParam(defaultValue = "25") int size,
                                            @RequestParam(required = false) String sort) {
        return service.listSchedules(user, rev, branchId, orgOnly, categoryKind, categoryId, currency, active, q, page, size, sort);
    }

    @PostMapping("/schedules")
    @ResponseStatus(HttpStatus.CREATED)
    Schedule createSchedule(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @RequestHeader("Idempotency-Key") UUID key,
                            @Valid @RequestBody CreateSchedule input) {
        return service.createSchedule(user, rev, key, input);
    }

    @PatchMapping("/schedules/{listId}")
    Schedule updateSchedule(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @RequestHeader("Idempotency-Key") UUID key,
                            @PathVariable UUID listId,
                            @Valid @RequestBody UpdateSchedule input) {
        return service.updateSchedule(user, rev, key, listId, input);
    }

    @PostMapping("/schedules/{listId}/preview")
    BulkPreview preview(@AuthenticationPrincipal SessionAccess user,
                        @RequestHeader("X-Context-Revision") UUID rev,
                        @PathVariable UUID listId,
                        @Valid @RequestBody BulkRevision input) {
        return service.previewBulk(user, rev, listId, input);
    }

    @PostMapping("/schedules/{listId}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    Saved appendRevision(@AuthenticationPrincipal SessionAccess user,
                         @RequestHeader("X-Context-Revision") UUID rev,
                         @RequestHeader("Idempotency-Key") UUID key,
                         @PathVariable UUID listId,
                         @Valid @RequestBody BulkRevision input) {
        return service.appendBulkRevision(user, rev, key, listId, input);
    }

    @GetMapping("/schedules/{listId}/history")
    CatalogPageResponse<Revision> history(@AuthenticationPrincipal SessionAccess user,
                                          @RequestHeader("X-Context-Revision") UUID rev,
                                          @PathVariable UUID listId,
                                          @RequestParam(defaultValue = "0") int page,
                                          @RequestParam(defaultValue = "10") int size) {
        return service.history(user, rev, listId, page, size);
    }

    @GetMapping("/compare")
    List<InheritedEntry> compare(@AuthenticationPrincipal SessionAccess user,
                                 @RequestHeader("X-Context-Revision") UUID rev,
                                 @RequestParam UUID branchId,
                                 @RequestParam UUID orgRevisionId,
                                 @RequestParam(required = false) UUID branchRevisionId,
                                 @RequestParam(required = false) String q,
                                 @RequestParam(required = false) UUID departmentId) {
        return service.compare(user, rev, branchId, orgRevisionId, branchRevisionId, q, departmentId);
    }

    @ExceptionHandler(CatalogConflict.class)
    ProblemDetail conflict(CatalogConflict failure) {
        var status = failure.code().endsWith("_NOT_FOUND") ? HttpStatus.NOT_FOUND : HttpStatus.CONFLICT;
        var problem = ProblemDetail.forStatus(status);
        problem.setProperty("code", failure.code());
        problem.setProperty("correlationId", MDC.get("correlationId"));
        return problem;
    }
}
