package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.request.BranchRequest;
import com.labbuddy.organization.dto.response.BranchResponse;
import com.labbuddy.organization.dto.response.Page;
import com.labbuddy.organization.service.BranchService;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
record BranchController(BranchService service) {
    @GetMapping("/branches")
    Page<BranchResponse> branches(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision, @RequestParam Map<String,String> query) {
        return service.branches(actor,revision,query);
    }

    @PostMapping("/branches")
    @ResponseStatus(HttpStatus.CREATED)
    BranchResponse addBranch(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody BranchRequest input) {
        return service.addBranch(actor,revision,key,input);
    }

    @PatchMapping("/branches/{id}")
    BranchResponse editBranch(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @PathVariable UUID id, @Valid @RequestBody BranchRequest input) {
        return service.editBranch(actor,revision,key,id,input);
    }
}
