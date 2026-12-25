package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.PackageDraftRequest.*;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PackageDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.service.PackageDraftMasterService;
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
@RequestMapping("/api/v1/catalog/package-drafts")
record PackageDraftController(PackageDraftMasterService service) {
    @GetMapping("/available-tests")
    List<AvailableTest> availableTests(@AuthenticationPrincipal SessionAccess user,
                                       @RequestHeader("X-Context-Revision") UUID rev) {
        return service.availableTests(user, rev);
    }

    @GetMapping("/available-parameters")
    List<AvailableParameter> availableParameters(@AuthenticationPrincipal SessionAccess user,
                                                 @RequestHeader("X-Context-Revision") UUID rev) {
        return service.availableParameters(user, rev);
    }

    @GetMapping
    CatalogPageResponse<Summary> list(@AuthenticationPrincipal SessionAccess user,
                                      @RequestHeader("X-Context-Revision") UUID rev,
                                      @RequestParam(required = false) String kind,
                                      @RequestParam(required = false) Boolean active,
                                      @RequestParam(required = false) String q,
                                      @RequestParam(defaultValue = "0") int page,
                                      @RequestParam(defaultValue = "25") int size,
                                      @RequestParam(required = false) String sort) {
        return service.list(user, rev, kind, active, q, page, size, sort);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Saved create(@AuthenticationPrincipal SessionAccess user,
                 @RequestHeader("X-Context-Revision") UUID rev,
                 @RequestHeader("Idempotency-Key") UUID key,
                 @Valid @RequestBody CreatePackage input) {
        return service.create(user, rev, key, input);
    }

    @PostMapping("/{groupId}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    Saved revise(@AuthenticationPrincipal SessionAccess user,
                 @RequestHeader("X-Context-Revision") UUID rev,
                 @RequestHeader("Idempotency-Key") UUID key,
                 @PathVariable UUID groupId,
                 @Valid @RequestBody RevisePackage input) {
        return service.revise(user, rev, key, groupId, input);
    }

    @PatchMapping("/{groupId}")
    Summary updateIdentity(@AuthenticationPrincipal SessionAccess user,
                           @RequestHeader("X-Context-Revision") UUID rev,
                           @RequestHeader("Idempotency-Key") UUID key,
                           @PathVariable UUID groupId,
                           @Valid @RequestBody UpdateIdentity input) {
        return service.updateIdentity(user, rev, key, groupId, input);
    }

    @GetMapping("/{groupId}/history")
    CatalogPageResponse<RevisionDetail> history(@AuthenticationPrincipal SessionAccess user,
                                                @RequestHeader("X-Context-Revision") UUID rev,
                                                @PathVariable UUID groupId,
                                                @RequestParam(defaultValue = "0") int page,
                                                @RequestParam(defaultValue = "10") int size) {
        return service.history(user, rev, groupId, page, size);
    }

    @GetMapping("/revisions/{revisionId}/preview")
    RevisionDetail preview(@AuthenticationPrincipal SessionAccess user,
                           @RequestHeader("X-Context-Revision") UUID rev,
                           @PathVariable UUID revisionId,
                           @RequestParam(required = false) List<UUID> standalone) {
        return service.preview(user, rev, revisionId, standalone);
    }

    @GetMapping("/{groupId}/diff")
    List<ComponentDiff> diff(@AuthenticationPrincipal SessionAccess user,
                             @RequestHeader("X-Context-Revision") UUID rev,
                             @PathVariable UUID groupId,
                             @RequestParam long from,
                             @RequestParam long to) {
        return service.diff(user, rev, groupId, from, to);
    }

    @GetMapping("/{groupId}/profile-diff")
    ProfileDiff profileDiff(@AuthenticationPrincipal SessionAccess user,
                            @RequestHeader("X-Context-Revision") UUID rev,
                            @PathVariable UUID groupId,
                            @RequestParam long from,
                            @RequestParam long to) {
        return service.profileDiff(user, rev, groupId, from, to);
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
