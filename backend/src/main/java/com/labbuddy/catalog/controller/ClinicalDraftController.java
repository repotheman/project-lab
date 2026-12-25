package com.labbuddy.catalog.controller;

import com.labbuddy.catalog.dto.request.CreateClinicalDraftRequest;
import com.labbuddy.catalog.dto.response.*;
import com.labbuddy.catalog.domain.FormulaPlan;
import com.labbuddy.catalog.service.ClinicalDraftService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import java.util.Map;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/catalog/tests/{testId}/drafts")
record ClinicalDraftController(ClinicalDraftService service) {
    record SyntheticInputs(@NotNull @Size(max=256) Map<@Size(max=24) String,@Size(max=66) String> values) {}

    @GetMapping("/{draftId}/formula-preview")
    FormulaPlan.Preview formulaDependencies(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID testId, @PathVariable UUID draftId) {
        return service.previewFormula(user,revision,testId,draftId,null);
    }

    @PostMapping("/{draftId}/formula-preview")
    FormulaPlan.Preview previewFormula(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @PathVariable UUID testId, @PathVariable UUID draftId,
        @Valid @RequestBody SyntheticInputs input) {
        return service.previewFormula(user,revision,testId,draftId,input.values());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ClinicalDraftResponse append(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID testId, @Valid @RequestBody CreateClinicalDraftRequest input) {
        return service.append(user,revision,testId,key,input);
    }

    @GetMapping
    CatalogPageResponse<ClinicalDraftResponse> history(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,@PathVariable UUID testId,
        @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="10") int size) {
        return service.history(user,revision,testId,page,size);
    }

    @GetMapping("/compare")
    ClinicalDraftResponse.Comparison compare(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,@PathVariable UUID testId,
        @RequestParam long from,@RequestParam long to) {
        return service.compare(user,revision,testId,from,to);
    }
}
