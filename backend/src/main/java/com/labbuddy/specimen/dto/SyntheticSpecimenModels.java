package com.labbuddy.specimen.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class SyntheticSpecimenModels {
    private SyntheticSpecimenModels() {}

    public enum State {
        PENDING_COLLECTION, COLLECTED, RECEIVED, PROCESSING, PROCESSED, REJECTED;

        public boolean accepts(State previous) {
            return switch (this) {
                case PENDING_COLLECTION -> false;
                case COLLECTED -> previous==PENDING_COLLECTION;
                case RECEIVED -> previous==COLLECTED;
                case PROCESSING -> previous==RECEIVED;
                case PROCESSED -> previous==PROCESSING;
                case REJECTED -> previous==COLLECTED || previous==RECEIVED || previous==PROCESSING;
            };
        }
    }

    public record Specimen(UUID id, String sampleNumber, UUID order, UUID visit, UUID patient, boolean urgent,
                           UUID specimenRevision, UUID containerRevision, State state, int version, Instant plannedAt,
                           UUID replaces, String replacementReason, UUID replacement, boolean cancelled) {}
    public record LabelBatch(@NotNull UUID order, @NotNull @Size(min=1,max=25) List<@NotNull UUID> specimens) {}
    public record Booking(UUID order, UUID patient, String patientNumber, String patientName,
                          Instant bookedAt, boolean urgent, int collected, int total, List<Sample> specimens) {}
    public record Sample(UUID id, String sampleNumber, State state, int version, String material, String container,
                         List<String> tests, Boolean labelIssued, Instant collectedAt, Instant receivedAt,
                         Instant processedAt) {}

    public record Scan(@NotNull UUID patient, @NotNull UUID order,
                       @NotNull @Pattern(regexp="[A-Z0-9-]{3,60}") String sampleNumber,
                       @Min(1) int expectedVersion, @Size(max=500) String reason,
                       @Pattern(regexp="[A-Z0-9_]{2,32}") String rejectionCode) {}
    public record Event(UUID specimen, int version, State state, UUID actor, Instant recordedAt, String reason,
                        String rejectionCode) {}
    public record RejectionReason(String code, String description) {}
    public record LabelRequest(@Size(max=500) String reason) {}
    public record LabelEvent(UUID id, String kind, String reason, UUID actor, Instant recordedAt) {}
}
