package com.labbuddy.patient.dto.request;

import jakarta.validation.constraints.*;

public record SearchRequest(@Size(max=160) String name, @Size(max=40) String mobile,
        @Size(max=80) String patientNo, @Min(0) Integer page, @Min(1) @Max(100) Integer size,
        @Pattern(regexp="-?createdAt|name") String sort) {}
