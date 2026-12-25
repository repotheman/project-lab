package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.ReferenceRangeDraftRequest;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse;
import com.labbuddy.catalog.service.ReferenceRangeDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/references")
record ReferenceRangeDraftController(ReferenceRangeDraftService service) {
    @GetMapping
    List<ReferenceRangeDraftResponse> list(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "") String kind,
        @RequestParam(defaultValue = "0") int page) {
        return service.list(user, revision, q, kind, page);
    }

    @GetMapping("/{id}/revisions")
    List<ReferenceRangeDraftResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id,
        @RequestParam(defaultValue = "0") int page) {
        return service.history(user, revision, id, page);
    }

    @GetMapping("/{id}/impact")
    ReferenceRangeDraftResponse.Impact impact(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id) {
        return service.impact(user, revision, id);
    }

    @GetMapping("/{id}/compare")
    ReferenceRangeDraftResponse.Comparison compare(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id,
        @RequestParam long from,
        @RequestParam long to) {
        return service.compare(user, revision, id, from, to);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ReferenceRangeDraftResponse create(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key,
        @Valid @RequestBody ReferenceRangeDraftRequest input) {
        return service.save(user, revision, null, key, input);
    }

    @PostMapping("/{id}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    ReferenceRangeDraftResponse append(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id,
        @Valid @RequestBody ReferenceRangeDraftRequest input) {
        return service.save(user, revision, id, key, input);
    }
}
