package com.labbuddy.billing.controller;

import com.labbuddy.billing.dto.FinancialModels.*;
import com.labbuddy.billing.service.FinancialPdf;
import com.labbuddy.billing.service.FinancialService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name="labbuddy.billing.synthetic-enabled",havingValue="true")
@RequestMapping("/api/v1/billing/synthetic")
record FinancialController(FinancialService finance) {
    private static final String REV = "X-Context-Revision";
    private static final String KEY = "Idempotency-Key";

    record Availability(boolean available) {}

    @GetMapping("/availability")
    Availability availability(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision) {
        return new Availability(finance.estimateIssuanceAvailable(user,revision));
    }

    @PostMapping("/quote")
    Quote quote(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                @Valid @RequestBody Selection request) {
        return finance.quote(user,revision,request);
    }

    record EstimateQuoteRequest(@Valid Discount discount) {}

    @PostMapping("/estimates/{id}/quote")
    Quote estimateQuote(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                        @PathVariable UUID id,@Valid @RequestBody EstimateQuoteRequest request) {
        return finance.estimateQuote(user,revision,id,request.discount());
    }

    @PostMapping("/estimates/{id}/issue")
    @ResponseStatus(HttpStatus.CREATED)
    IssuedEstimate issue(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                         @RequestHeader(KEY) UUID key,@PathVariable UUID id,@Valid @RequestBody Issue request) {
        return finance.issueEstimate(user,revision,id,key,request);
    }

    @GetMapping("/estimates/{id}")
    IssuedEstimate estimate(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                            @PathVariable UUID id) {
        return finance.issued(user,revision,id);
    }

    @PostMapping("/invoices")
    @ResponseStatus(HttpStatus.CREATED)
    Invoice issueInvoice(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                         @RequestHeader(KEY) UUID key,@Valid @RequestBody InvoiceIssue request) {
        return finance.issueInvoice(user,revision,key,request);
    }

    @GetMapping("/invoices")
    List<Document> invoices(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                            @RequestParam(defaultValue="") String number,@RequestParam(defaultValue="0") int page) {
        return finance.invoices(user,revision,number,page);
    }

    @GetMapping("/orders")
    List<SyntheticOrder> orders(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision) {
        return finance.availableOrders(user,revision);
    }

    @GetMapping("/methods")
    List<String> methods(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision) {
        return finance.paymentMethods(user,revision);
    }

    @GetMapping("/invoices/{id}")
    Invoice invoice(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,@PathVariable UUID id) {
        return finance.invoice(user,revision,id);
    }

    @GetMapping("/invoices/{id}/events")
    List<Event> events(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                       @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return finance.events(user,revision,id,page);
    }

    @PostMapping("/invoices/{id}/payments")
    @ResponseStatus(HttpStatus.CREATED)
    List<Event> collect(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,@RequestHeader(KEY) UUID key,
                        @PathVariable UUID id,@Valid @RequestBody Settlement input) {
        return finance.collect(user,revision,id,key,input);
    }

    @PostMapping("/invoices/{id}/payments/{payment}/refunds")
    @ResponseStatus(HttpStatus.CREATED)
    Event refund(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,@RequestHeader(KEY) UUID key,
                 @PathVariable UUID id,@PathVariable UUID payment,@Valid @RequestBody Correction input) {
        return finance.refund(user,revision,id,payment,key,input);
    }

    @PostMapping("/invoices/{id}/adjustments")
    @ResponseStatus(HttpStatus.CREATED)
    Event adjust(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,@RequestHeader(KEY) UUID key,
                 @PathVariable UUID id,@Valid @RequestBody Adjustment input) {
        return finance.adjust(user,revision,id,key,input);
    }

    @PostMapping("/invoices/{id}/cancel")
    @ResponseStatus(HttpStatus.CREATED)
    Event cancel(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,@RequestHeader(KEY) UUID key,
                 @PathVariable UUID id,@Valid @RequestBody Cancellation input) {
        return finance.cancel(user,revision,id,key,input);
    }

    @GetMapping("/collections")
    List<CollectionRow> collections(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
        @RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate through,
        @RequestParam(required=false) UUID employee,@RequestParam(defaultValue="") String method,
        @RequestParam(defaultValue="") String currency) {
        return finance.collections(user,revision,from,through,employee,method,currency);
    }

    @GetMapping("/files/{id}")
    ResponseEntity<byte[]> file(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REV) UUID revision,
                               @PathVariable UUID id,@RequestParam(defaultValue="false") boolean estimate) {
        var document=finance.printable(user,revision,id,estimate);
        var rendered=finance.archived(user,revision,id,estimate).isPresent() ? null : FinancialPdf.render(document);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
            .headers(headers->headers.setContentDisposition(ContentDisposition.attachment()
                .filename(document.number()+".pdf").build()))
            .body(finance.deliver(user,revision,id,estimate,rendered));
    }
}
