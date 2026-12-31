package com.labbuddy.reporting.controller;

import com.labbuddy.reporting.service.ReportService;
import com.labbuddy.reporting.dto.Reports.*;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/reports")
@ConditionalOnProperty(name={"labbuddy.reporting.synthetic-enabled","labbuddy.clinical.synthetic-enabled"},havingValue="true")
public record ReportController(ReportService service){
    @GetMapping
    List<JsonNode> history(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestParam(defaultValue="") @Size(max=160) String q,@RequestParam(required=false) UUID order,
        @RequestParam(required=false) UUID patient,@RequestParam(defaultValue="0") @Min(0) @Max(100000) int page){
        return service.history(a,c,q.strip().toLowerCase(Locale.ROOT),order,patient,page);
    }
    @GetMapping("/ready")
    List<JsonNode> queue(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestParam(defaultValue="") @Size(max=160) String q,@RequestParam(defaultValue="0") @Min(0) @Max(100000) int page){
        return service.queue(a,c,q.strip().toLowerCase(Locale.ROOT),page);
    }
    @GetMapping("/settings")
    List<JsonNode> settings(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c){
        return service.settings(a,c);
    }
    @PostMapping("/settings/preview")
    Preview sample(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
            @RequestBody @Valid Template input){return service.sample(a,c,input);}
    @PostMapping("/settings")
    Map<String,UUID> settings(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestHeader("Idempotency-Key") UUID key,@RequestBody @Valid Template input){
        return Map.of("id",service.save(a,c,input,key));
    }
    @PostMapping("/preview")
    ClinicalPreview preview(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
            @RequestBody @Valid Request input){return service.preview(a,c,input);}
    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,UUID> request(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @RequestHeader("Idempotency-Key") UUID key,@RequestBody @Valid Request input){
        return Map.of("id",service.request(a,c,input,key));
    }
    @PostMapping("/{id}/generate")
    Map<String,String> process(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
        @PathVariable UUID id){return Map.of("state",service.process(a,c,id));}
    @GetMapping("/{id}/file")
    ResponseEntity<byte[]> file(@AuthenticationPrincipal SessionAccess a,@RequestHeader("X-Context-Revision") UUID c,
            @PathVariable UUID id,@RequestParam(defaultValue="false") boolean print){
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
            .header(HttpHeaders.CONTENT_DISPOSITION,(print?"inline":"attachment")+"; filename=report-"+id+".pdf")
            .body(service.file(a,c,id,print));
    }
}
