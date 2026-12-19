package com.labbuddy.patient.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.*;

public record PatientRequest(@NotBlank @Size(max=160) String fullName, LocalDate birthDate,
        @Valid Age age, @Size(max=40) String sex, @NotNull @Size(max=20) List<@NotNull @Valid Contact> contacts,
        UUID doctorId, @Size(max=4000) String restrictedNotes, Long expectedVersion,
        @Size(max=400) String duplicateReason, UUID review) {
    public enum Unit { YEARS, MONTHS, DAYS }
    public record Age(@NotNull @PositiveOrZero Integer value, @NotNull Unit unit, @NotNull LocalDate observedOn) {}
    public enum Kind { MOBILE, EMAIL, ADDRESS }
    public record Contact(@NotNull Kind kind, @NotBlank @Size(max=320) String value) {}
}
