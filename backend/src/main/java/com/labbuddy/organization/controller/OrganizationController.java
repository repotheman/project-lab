package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.request.ProfileRequest;
import com.labbuddy.organization.dto.response.OrganizationResponse;
import com.labbuddy.organization.service.OrganizationService;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
record OrganizationController(OrganizationService service) {
    @GetMapping("/organization")
    OrganizationResponse organization(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision) {
        return service.profile(actor,revision);
    }

    @PatchMapping("/organization")
    OrganizationResponse profile(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody ProfileRequest input) {
        return service.updateProfile(actor,revision,key,input);
    }
}
