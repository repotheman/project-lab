package com.labbuddy.laboratory.controller;

import com.labbuddy.laboratory.domain.ResultValidation;
import com.labbuddy.laboratory.dto.ManualResults.*;
import com.labbuddy.laboratory.service.ManualResultService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
@ConditionalOnProperty(name={"labbuddy.results.synthetic-enabled","labbuddy.booking.synthetic-enabled"},havingValue="true")
record ManualResultController(ManualResultService service) {
    @GetMapping("/worklist")
    List<Task> worklist(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
        @RequestParam(defaultValue="") String q,@RequestParam(required=false) UUID departmentId,
        @RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate through,
        @RequestParam(required=false) Boolean urgent,@RequestParam(required=false) Bucket bucket,@RequestParam(defaultValue="0") int page) {
        return service.worklist(actor,context,q,departmentId,from,through,urgent,page,bucket);
    }

    @GetMapping("/worklist/departments")
    List<Department> departments(@AuthenticationPrincipal SessionAccess actor,
                                 @RequestHeader("X-Context-Revision") UUID context) {
        return service.departments(actor,context);
    }

    @GetMapping("/order-items/{id}/result-draft")
    View open(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
              @PathVariable UUID id) {
        return service.open(actor,context,id);
    }

    @GetMapping("/order-items/{id}/results")
    List<Revision> history(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                           @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return service.history(actor,context,id,page);
    }

    @PostMapping("/order-items/{id}/result-preview")
    ResultValidation.Evaluation preview(@AuthenticationPrincipal SessionAccess actor,
        @RequestHeader("X-Context-Revision") UUID context,@PathVariable UUID id,@Valid @RequestBody Draft input,
        @RequestParam(defaultValue="false") boolean submission) {
        return service.preview(actor,context,id,input,submission);
    }

    @PutMapping("/order-items/{id}/result-draft")
    View save(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
              @PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Draft input) {
        return service.save(actor,context,id,key,input);
    }

    @PostMapping("/order-items/{id}/submit")
    View submit(@AuthenticationPrincipal SessionAccess actor,@RequestHeader("X-Context-Revision") UUID context,
                @PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Submit input) {
        return service.submit(actor,context,id,key,input);
    }
}
