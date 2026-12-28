package com.labbuddy.order.dto;

import com.labbuddy.billing.dto.FinancialModels.Selection;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class BookingModels {
    private BookingModels() {}

    public record Request(@NotNull UUID patient, UUID doctor, boolean urgent, @NotNull @Valid Selection selection,
                          @Valid Estimate estimate) {}
    public record Estimate(@NotNull UUID id, @Min(1) long revision) {}
    public record EstimateSuccessor(@Min(1) long expectedRevision, @NotNull @Size(min=1,max=50) List<@NotNull UUID> selections) {}
    public record Confirmation(@NotNull @Valid Request booking,
                               @NotNull @Pattern(regexp="[0-9a-f]{64}") String digest,
                               boolean agreement, boolean acceptedExpiry, boolean acceptedChangedTerms) {}
    public record Requirement(UUID id, UUID test, UUID specimen, UUID container, UUID group,
                              String quantity, String unit) {}
    public record Quote(String digest, com.labbuddy.billing.dto.FinancialModels.Quote financial,
                        List<Requirement> requirements, EstimateTerms estimate) {}
    public record EstimateTerms(UUID document, String number, String state, boolean changed,
                                tools.jackson.databind.JsonNode original, String rootNumber,
                                tools.jackson.databind.JsonNode rootTerms) {}
    public record Receipt(UUID visit, UUID order, UUID invoice) {}
    public record Order(UUID id, UUID visit, UUID patient, UUID doctor, boolean urgent, Instant createdAt,
                        boolean cancelled, UUID cancelledItem) {}
    public record Item(UUID id, UUID configuration, UUID group, String name) {}
    public record OrderDetail(Order order, List<Item> items, UUID invoice) {}
    public record Cancellation(UUID item, @Min(1) long expectedInvoiceVersion, @NotNull UUID approval,
                               @NotBlank @Size(max=500) String reason) {}
    public record CancellationApproval(UUID item, @Min(1) long expectedInvoiceVersion,
                                       @NotBlank @Size(max=30) String reviewedAmount,
                                       @NotBlank @Size(max=120) String submitterLogin) {}
    public record Evidence(UUID requirement, UUID specimen, String state, boolean blocked) {}
    public record Readiness(UUID patient, UUID visit, UUID order, UUID item, UUID configuration,
                            List<UUID> parameterRevisions, List<UUID> referenceRevisions,
                            List<Evidence> specimens, boolean ready) {}
}
