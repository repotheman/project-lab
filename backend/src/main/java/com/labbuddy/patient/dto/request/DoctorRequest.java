package com.labbuddy.patient.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record DoctorRequest(@NotBlank @Size(max=160) String name, @Valid Details contact) {
    public record Details(@Pattern(regexp="[+0-9() .-]{5,40}") String phone, @Email @Size(max=254) String email) {}
}
