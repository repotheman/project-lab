package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.SpecimenDraftRequest;
import com.labbuddy.catalog.dto.response.SpecimenDraftResponse;
import com.labbuddy.catalog.service.SpecimenDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/specimens")
record SpecimenDraftController(SpecimenDraftService service) {
    @GetMapping
    List<SpecimenDraftResponse> list(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestParam(defaultValue="") String q,
        @RequestParam(defaultValue="0") int page) {
        return service.list(user,revision,q,page);
    }

    @GetMapping("/{id}/revisions")
    List<SpecimenDraftResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam(defaultValue="0") int page) {
        return service.history(user,revision,id,page);
    }

    @GetMapping("/{id}/usage")
    List<SpecimenDraftResponse.Usage> usage(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id) {
        return service.usage(user,revision,id);
    }

    @GetMapping("/{id}/compare")
    SpecimenDraftResponse.Comparison compare(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam long from, @RequestParam long to) {
        return service.compare(user,revision,id,from,to);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    SpecimenDraftResponse create(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestHeader("Idempotency-Key") UUID key,
        @Valid @RequestBody SpecimenDraftRequest input) {
        return service.save(user,revision,null,key,input);
    }

    @PostMapping("/{id}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    SpecimenDraftResponse append(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id, @Valid @RequestBody SpecimenDraftRequest input) {
        return service.save(user,revision,id,key,input);
    }
}
