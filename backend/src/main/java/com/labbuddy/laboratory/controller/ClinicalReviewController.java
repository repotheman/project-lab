package com.labbuddy.laboratory.controller;

import com.labbuddy.laboratory.dto.ClinicalReview.*;
import com.labbuddy.laboratory.dto.ManualResults;
import com.labbuddy.laboratory.service.ClinicalReviewService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1")
@ConditionalOnProperty(name={"labbuddy.clinical.synthetic-enabled","labbuddy.results.synthetic-enabled",
    "labbuddy.booking.synthetic-enabled"},havingValue="true")
record ClinicalReviewController(ClinicalReviewService service) {
    @GetMapping("/clinical-review/availability")
    Map<String,Boolean> availability(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context) {
        return service.availability(actor,context);
    }

    @GetMapping("/clinical-review/departments")
    List<ManualResults.Department> departments(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context) {
        return service.departments(actor,context);
    }
    @GetMapping("/clinical-review/queue")
    List<JsonNode> queue(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
        @RequestParam(defaultValue="") String q,@RequestParam(required=false) UUID departmentId,
        @RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate through,
        @RequestParam(required=false) Boolean urgent,@RequestParam(required=false) Stage stage,
        @RequestParam(defaultValue="0") int page) {
        return service.queue(actor,context,q,departmentId,from,through,urgent,stage,page);
    }

    @GetMapping("/order-items/{id}/clinical-review")
    Workspace open(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                   @PathVariable UUID id) {
        return service.open(actor,context,id);
    }

    @GetMapping("/order-items/{id}/clinical-decisions")
    List<JsonNode> history(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                           @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return service.history(actor,context,id,page);
    }

    @PostMapping("/order-items/{id}/clinical-decisions")
    Outcome decide(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                   @PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Decision decision) {
        return service.decide(actor,context,id,key,decision);
    }

    @GetMapping("/order-items/{id}/synthetic-report-eligibility")
    JsonNode eligibility(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                         @PathVariable UUID id,@RequestParam UUID resultId) {
        return service.eligibility(actor,context,id,resultId);
    }

    @GetMapping("/clinical-review/settings")
    JsonNode settings(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context) {
        return service.settings(actor,context);
    }

    @PutMapping("/clinical-review/settings")
    JsonNode configure(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                       @Valid @RequestBody Settings input) {
        return service.configure(actor,context,input);
    }
}
