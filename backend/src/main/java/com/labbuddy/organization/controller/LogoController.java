package com.labbuddy.organization.controller;

import com.labbuddy.organization.dto.response.FileResponse;
import com.labbuddy.organization.service.LogoService;
import com.labbuddy.shared.tenancy.SessionAccess;
import java.util.*;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
record LogoController(LogoService logos) {
    @PostMapping(value="/files",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    FileResponse upload(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
            @RequestParam String purpose,@RequestParam String scope,@RequestPart MultipartFile file) {
        if (!"LOGO".equals(purpose) || !Set.of("BRANCH","ORGANIZATION").contains(scope))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        return logos.upload(actor,revision,key,file,"ORGANIZATION".equals(scope));
    }

    @GetMapping(value="/files/{id}",produces=MediaType.IMAGE_PNG_VALUE)
    ResponseEntity<byte[]> preview(@AuthenticationPrincipal SessionAccess actor,
            @RequestHeader("X-Context-Revision") UUID revision,@PathVariable UUID id) {
        var content=logos.preview(actor,revision,id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
            .header("Content-Disposition","inline; filename=logo.png").body(content);
    }
}
