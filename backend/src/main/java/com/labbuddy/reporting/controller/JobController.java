package com.labbuddy.reporting.controller;

import com.labbuddy.reporting.service.ReportService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled"},havingValue="true")
public record JobController(ReportService service){
    public record Retry(@NotBlank @Size(max=250) String reason){}
    @PostMapping("/api/v1/admin/jobs/{id}/retry")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,UUID> retry(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Retry input){
        return Map.of("id",service.retry(a,c,id,input.reason().strip(),key));
    }
}
