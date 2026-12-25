package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.ContainerDraftRequest;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse;
import com.labbuddy.catalog.service.ContainerDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/containers")
record ContainerDraftController(ContainerDraftService service) {
    @GetMapping
    List<ContainerDraftResponse> list(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page) {
        return service.list(user, revision, q, page);
    }

    @GetMapping("/{id}/revisions")
    List<ContainerDraftResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id,
        @RequestParam(defaultValue = "0") int page) {
        return service.history(user, revision, id, page);
    }

    @GetMapping("/{id}/usage")
    ContainerDraftResponse.Usage usage(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id) {
        return service.usage(user, revision, id);
    }

    @GetMapping("/{id}/compare")
    ContainerDraftResponse.Comparison compare(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id,
        @RequestParam long from,
        @RequestParam long to) {
        return service.compare(user, revision, id, from, to);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ContainerDraftResponse create(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key,
        @Valid @RequestBody ContainerDraftRequest input) {
        return service.save(user, revision, null, key, input);
    }

    @PostMapping("/{id}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    ContainerDraftResponse append(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id,
        @Valid @RequestBody ContainerDraftRequest input) {
        return service.save(user, revision, id, key, input);
    }
}
