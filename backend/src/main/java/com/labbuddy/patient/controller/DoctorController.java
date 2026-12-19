package com.labbuddy.patient.controller;

import com.labbuddy.patient.dto.request.*;
import com.labbuddy.patient.dto.response.PatientResponse.*;
import com.labbuddy.patient.service.PatientService;
import com.labbuddy.shared.tenancy.SessionAccess;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/doctors")
record DoctorController(PatientService service) {
    @GetMapping
    Page<Doctor> doctors(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev,
            @RequestParam(required=false) String name, @RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="25") int size) {
        return service.doctors(user,rev,name,page,size);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Doctor create(@AuthenticationPrincipal SessionAccess user,
            @RequestHeader("X-Context-Revision") UUID rev, @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody DoctorRequest input) {
        return service.registerDoctor(user,rev,key,input);
    }
}
