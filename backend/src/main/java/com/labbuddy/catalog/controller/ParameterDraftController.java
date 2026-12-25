package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.ParameterDraftRequest;
import com.labbuddy.catalog.dto.response.ParameterDraftResponse;
import com.labbuddy.catalog.service.ParameterDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/parameters")
record ParameterDraftController(ParameterDraftService service) {
    @GetMapping
    List<ParameterDraftResponse> list(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestParam(defaultValue="") String q,
        @RequestParam(defaultValue="") String kind, @RequestParam(defaultValue="0") int page) {
        return service.list(user,revision,q,kind,page);
    }

    @GetMapping("/{id}/revisions")
    List<ParameterDraftResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam(defaultValue="0") int page) {
        return service.history(user,revision,id,page);
    }

    @GetMapping("/{id}/usage")
    List<ParameterDraftResponse.Usage> usage(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam(defaultValue="0") int page) {
        return service.usage(user,revision,id,page);
    }

    @GetMapping("/{id}/compare")
    ParameterDraftResponse.Comparison compare(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam long from, @RequestParam long to) {
        return service.compare(user,revision,id,from,to);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ParameterDraftResponse create(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestHeader("Idempotency-Key") UUID key,
        @Valid @RequestBody ParameterDraftRequest input) {
        return service.save(user,revision,null,key,input);
    }

    @PostMapping("/{id}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    ParameterDraftResponse append(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id, @Valid @RequestBody ParameterDraftRequest input) {
        return service.save(user,revision,id,key,input);
    }
}
