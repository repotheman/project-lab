package com.labbuddy.reception.controller;

import com.labbuddy.reception.dto.request.EstimateRequest;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.reception.dto.response.EstimateChanges;
import com.labbuddy.reception.dto.response.ReceptionSelection;
import com.labbuddy.reception.service.EstimateDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name="labbuddy.reception.synthetic-enabled",havingValue="true")
@RequestMapping("/api/v1/reception")
record EstimateDraftController(EstimateDraftService service) {
    @GetMapping("/catalog")
    List<ReceptionSelection> catalog(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
                       @RequestParam(defaultValue="") String q, @RequestParam(defaultValue="") String department,
                       @RequestParam(defaultValue="0") int page) {
        return service.catalog(user,revision,q,department,page);
    }

    @GetMapping("/estimates")
    List<EstimateResponse> estimates(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestParam(required=false) UUID id,
        @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate createdFrom,
        @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate createdThrough,
        @RequestParam(required=false) UUID employee, @RequestParam(defaultValue="false") boolean mine,
        @RequestParam(defaultValue="") String state, @RequestParam(defaultValue="0") int page) {
        return service.list(user,revision,id,state,createdFrom,createdThrough,employee,mine,page);
    }

    @GetMapping("/estimates/{id}/revisions")
    List<EstimateResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID id,
        @RequestParam(defaultValue="0") int page) {
        return service.history(user,revision,id,page);
    }

    @PostMapping("/estimates")
    @ResponseStatus(HttpStatus.CREATED)
    EstimateResponse create(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key, @Valid @RequestBody EstimateRequest input) {
        return service.save(user,revision,null,key,input);
    }

    @PostMapping("/estimates/{id}/revisions")
    @ResponseStatus(HttpStatus.CREATED)
    EstimateResponse edit(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id, @Valid @RequestBody EstimateRequest input) {
        return service.save(user,revision,id,key,input);
    }

    @PostMapping("/estimates/{id}/cancel")
    EstimateResponse cancel(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id, @Valid @RequestBody EstimateRequest.Cancellation input) {
        return service.cancel(user,revision,id,key,input);
    }

    @GetMapping("/estimates/{id}/changes")
    EstimateChanges changes(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
        @PathVariable UUID id, @RequestParam long expectedRevision) {
        return service.changes(user,revision,id,expectedRevision);
    }

    @PostMapping("/estimates/{id}/adopt")
    @ResponseStatus(HttpStatus.CREATED)
    EstimateResponse adopt(@AuthenticationPrincipal SessionAccess user, @RequestHeader("X-Context-Revision") UUID revision,
        @RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
        @Valid @RequestBody EstimateRequest.Adoption input) {
        return service.adopt(user,revision,id,key,input);
    }
}
