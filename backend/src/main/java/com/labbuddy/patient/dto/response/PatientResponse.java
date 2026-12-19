package com.labbuddy.patient.dto.response;

import com.labbuddy.patient.dto.request.PatientRequest.*;
import com.labbuddy.patient.dto.request.DoctorRequest.Details;
import java.util.*;
import java.time.LocalDate;

public record PatientResponse(UUID id, String patientNo, long version, String fullName, LocalDate birthDate,
        Age age, String sex, List<Contact> contacts, UUID doctorId, String restrictedNotes) {
    public record Summary(UUID id, String patientNo, String fullName, String ageDisplay,
                          String maskedMobile, boolean possibleDuplicate) {}
    public record Page<T>(List<T> items, int page, int size, long total) {}
    public record Doctor(UUID id, String name, Details contact) {}
}
