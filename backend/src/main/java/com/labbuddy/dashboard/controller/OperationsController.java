package com.labbuddy.dashboard.controller;

import com.labbuddy.dashboard.service.OperationsService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1")
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled",
    "labbuddy.billing.synthetic-enabled","labbuddy.booking.synthetic-enabled","labbuddy.results.synthetic-enabled"},havingValue="true")
public record OperationsController(OperationsService service){
    @GetMapping("/dashboard")
    Map<String,List<JsonNode>> day(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestParam(required=false) LocalDate date,@RequestParam(required=false) List<UUID> branchIds){
        return Map.of("branches",List.of(service.day(a,c,date,branchIds)));
    }
    @GetMapping("/audit-events")
    List<JsonNode> audit(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestParam Instant from,@RequestParam Instant to,@RequestParam(required=false) UUID actorId,
        @RequestParam(required=false) @Size(max=120) String action,@RequestParam(required=false) UUID entityId,
        @RequestParam(required=false) List<UUID> branchIds,@RequestParam(defaultValue="0") @Min(0) @Max(100000) int page){
        return service.audit(a,c,from,to,actorId,action,entityId,branchIds,page);
    }
    @GetMapping("/admin/jobs")
    List<JsonNode> jobs(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestParam(required=false) @Pattern(regexp="PENDING|FAILED|RELEASED") String state,
        @RequestParam(defaultValue="0") @Min(0) @Max(100000) int page){
        return service.jobs(a,c,state,page);
    }
    @GetMapping("/admin/backups")
    Object backup(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c){
        return service.backup(a,c);
    }
}
