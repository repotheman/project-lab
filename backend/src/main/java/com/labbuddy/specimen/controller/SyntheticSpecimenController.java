package com.labbuddy.specimen.controller;

import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Booking;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelBatch;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Event;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelRequest;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.LabelEvent;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.RejectionReason;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Scan;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.Specimen;
import com.labbuddy.specimen.dto.SyntheticSpecimenModels.State;
import com.labbuddy.specimen.service.SyntheticSpecimenService;
import jakarta.validation.Valid;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name={"labbuddy.booking.synthetic-enabled","labbuddy.billing.synthetic-enabled",
    "labbuddy.reception.synthetic-enabled"},havingValue="true")
@RequestMapping("/api/v1/reception/synthetic/specimens")
record SyntheticSpecimenController(SyntheticSpecimenService service) {
    private static final String REVISION="X-Context-Revision";

    @GetMapping
    List<Specimen> list(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                        @RequestParam(required=false) State state,@RequestParam(required=false) String sampleNumber,
                        @RequestParam(required=false) UUID order,@RequestParam(required=false) UUID patient,
                        @RequestParam(required=false) Boolean urgent,@RequestParam(required=false) Instant from,
                        @RequestParam(required=false) Instant before,@RequestParam(defaultValue="0") int page) {
        return service.list(user,revision,state,sampleNumber,order,patient,urgent,from,before,page);
    }

    @GetMapping("/bookings")
    ResponseEntity<List<Booking>> bookings(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader(REVISION) UUID revision, @RequestParam(required=false) UUID order,
            @RequestParam(required=false) UUID patient, @RequestParam(defaultValue="") String q,
            @RequestParam(required=false) Boolean urgent, @RequestParam(required=false) State state,
            @RequestParam(defaultValue="0") int page) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(service.bookings(user,revision,order,patient,q,urgent,state,page));
    }

    @PostMapping("/labels")
    ResponseEntity<byte[]> labels(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
            @RequestHeader("Idempotency-Key") UUID key,@RequestBody @Valid LabelBatch input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=specimen-labels.pdf")
            .body(service.labels(user,revision,key,input));
    }

    @GetMapping("/{id}")
    Specimen detail(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                    @PathVariable UUID id) {
        return service.detail(user,revision,id);
    }

    @GetMapping("/{id}/events")
    List<Event> history(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                        @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return service.history(user,revision,id,page);
    }

    @PostMapping("/{id}/events/{state}")
    @ResponseStatus(HttpStatus.CREATED)
    Event transition(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                     @RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@PathVariable State state,
                     @RequestBody @Valid Scan input) {
        return service.transition(user,revision,id,key,state,input);
    }

    @PostMapping("/{id}/recollect")
    @ResponseStatus(HttpStatus.CREATED)
    Specimen recollect(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                       @RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,@RequestBody @Valid Scan input) {
        return service.recollect(user,revision,id,key,input);
    }

    @GetMapping("/rejection-reasons")
    List<RejectionReason> reasons(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision) {
        return service.reasons(user,revision);
    }

    @GetMapping("/scan")
    Specimen scan(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                  @RequestParam String barcode) {
        return service.scan(user,revision,barcode);
    }

    @PostMapping("/{id}/label")
    ResponseEntity<byte[]> label(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                                 @RequestHeader("Idempotency-Key") UUID key,@PathVariable UUID id,
                                 @RequestBody @Valid LabelRequest input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename("Specimen-"+id+".pdf").build().toString())
            .body(service.label(user,revision,id,key,input));
    }

    @GetMapping("/{id}/label-history")
    List<LabelEvent> labelHistory(@AuthenticationPrincipal SessionAccess user,@RequestHeader(REVISION) UUID revision,
                                 @PathVariable UUID id,@RequestParam(defaultValue="0") int page) {
        return service.labelHistory(user,revision,id,page);
    }
}
