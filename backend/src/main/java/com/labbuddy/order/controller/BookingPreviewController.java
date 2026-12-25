package com.labbuddy.order.controller;

import com.labbuddy.order.dto.request.BookingPreviewRequest;
import com.labbuddy.order.dto.response.BookingPreviewResponse;
import com.labbuddy.order.service.BookingPreviewService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name="labbuddy.reception.synthetic-enabled",havingValue="true")
@RequestMapping("/api/v1/reception/booking-preview")
record BookingPreviewController(BookingPreviewService service) {
    @PostMapping
    BookingPreviewResponse preview(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision, @Valid @RequestBody BookingPreviewRequest request) {
        return service.preview(user,revision,request);
    }
}
