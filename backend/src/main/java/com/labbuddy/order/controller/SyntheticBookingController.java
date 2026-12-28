package com.labbuddy.order.controller;

import com.labbuddy.billing.service.FinancialService.BookingCorrection;
import com.labbuddy.order.dto.BookingModels.Confirmation;
import com.labbuddy.order.dto.BookingModels.Cancellation;
import com.labbuddy.order.dto.BookingModels.CancellationApproval;
import com.labbuddy.order.dto.BookingModels.EstimateSuccessor;
import com.labbuddy.order.dto.BookingModels.Order;
import com.labbuddy.order.dto.BookingModels.OrderDetail;
import com.labbuddy.order.dto.BookingModels.Quote;
import com.labbuddy.order.dto.BookingModels.Receipt;
import com.labbuddy.order.dto.BookingModels.Readiness;
import com.labbuddy.order.dto.BookingModels.Request;
import com.labbuddy.order.service.SyntheticBookingService;
import com.labbuddy.reception.dto.response.EstimateResponse;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name={"labbuddy.booking.synthetic-enabled","labbuddy.billing.synthetic-enabled",
    "labbuddy.reception.synthetic-enabled"},havingValue="true")
@RequestMapping("/api/v1/reception/synthetic")
record SyntheticBookingController(SyntheticBookingService service) {
    record ApprovalReference(UUID approval) {}
    @GetMapping("/bookings/availability")
    java.util.Map<String,Boolean> availability(@AuthenticationPrincipal SessionAccess user,
                                                @RequestHeader("X-Context-Revision") UUID revision) {
        return java.util.Map.of("available",service.available(user,revision));
    }

    @PostMapping("/bookings/quote")
    Quote quote(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                @RequestBody @Valid Request input) {
        return service.quote(user,revision,input);
    }

    @PostMapping("/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    Receipt confirm(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                    @RequestHeader("Idempotency-Key") UUID key,@RequestBody @Valid Confirmation input) {
        return service.confirm(user,revision,key,input);
    }

    @PostMapping("/estimates/{id}/successors")
    @ResponseStatus(HttpStatus.CREATED)
    EstimateResponse createSuccessor(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id,@RequestBody @Valid EstimateSuccessor input) {
        return service.createSuccessor(user,revision,id,key,input);
    }

    @GetMapping("/orders")
    List<Order> orders(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                       @RequestParam(required=false) Boolean urgent,@RequestParam(defaultValue="0") int page) {
        return service.orders(user,revision,urgent,page);
    }

    @GetMapping("/orders/{id}")
    OrderDetail order(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                      @PathVariable UUID id) {
        return service.order(user,revision,id);
    }

    @GetMapping("/patients/{id}/visits")
    List<Order> visits(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                       @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return service.visits(user,revision,id,page);
    }

    @PostMapping("/orders/{id}/cancel")
    Order cancel(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                 @RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody @Valid Cancellation input) {
        return service.cancel(user,revision,id,key,input);
    }

    @GetMapping("/orders/{id}/cancel")
    BookingCorrection reviewCancellation(@AuthenticationPrincipal SessionAccess user,
                                        @RequestHeader("X-Context-Revision") UUID revision,
                                        @PathVariable UUID id, @RequestParam(required=false) UUID item) {
        return service.reviewCancellation(user,revision,id,item);
    }

    @PostMapping("/orders/{id}/cancel/approval")
    @ResponseStatus(HttpStatus.CREATED)
    java.util.Map<String,UUID> approveCancellation(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,@RequestHeader("Idempotency-Key") UUID key,
        @PathVariable UUID id,@RequestBody @Valid CancellationApproval input) {
        return java.util.Map.of("approval",service.issueCancellationApproval(user,revision,id,key,input));
    }

    @GetMapping("/orders/{id}/cancel/approval")
    ApprovalReference pendingApproval(@AuthenticationPrincipal SessionAccess user,
        @RequestHeader("X-Context-Revision") UUID revision,@PathVariable UUID id,
        @RequestParam(required=false) UUID item) {
        return new ApprovalReference(service.pendingCancellationApproval(user,revision,id,item));
    }

    @GetMapping("/orders/{id}/items/{item}/readiness")
    Readiness readiness(@AuthenticationPrincipal SessionAccess user,@RequestHeader("X-Context-Revision") UUID revision,
                        @PathVariable UUID id,@PathVariable UUID item) {
        return service.readiness(user,revision,id,item);
    }
}
