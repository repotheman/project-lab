package com.labbuddy.laboratory.dto;

import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

public final class ManualResults {
    private ManualResults() {}

    public record Department(UUID id, String name) {}

    public record Task(UUID item, UUID order, UUID patient, String patientNumber, String patientName,
                       UUID testRevision, String testCode, String testName, UUID department,
                       String departmentName, boolean urgent, Instant bookedAt, Instant dueAt, String state,
                       List<String> samples, boolean entryAllowed, boolean submitAllowed, boolean cancelled,
                       JsonNode requirements, String clinicalState) {}

    public record Specimen(UUID requirement, UUID specimen, String state, String sampleNumber,
                           boolean entryAllowed, boolean submitAllowed) {}

    public record Revision(UUID id, int revision, String state, UUID actor, Instant recordedAt, JsonNode evidence) {}

    public record Correction(UUID id, String action, String reason) {}

    public record View(Task task, List<Specimen> specimens, List<Parameter> parameters, Revision current,
                       Correction correction) {}

    public record Parameter(String code, String label, String kind, String unit, Integer decimalPlaces,
                            List<String> options, boolean required, List<String> references) {}

    public record Draft(@Min(0) int expectedRevision, @NotNull @Size(max=256) Map<String,@NotBlank @Size(max=4000) String> values,
                        @Size(max=4000) String observations, @NotNull @Size(max=256) List<@NotNull UUID> specimens) {}

    public record Submit(@Min(1) int expectedRevision, @NotNull @Size(max=256) List<@NotNull UUID> specimens) {}
}
