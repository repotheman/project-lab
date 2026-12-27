package com.labbuddy.billing.dto;

import com.fasterxml.jackson.annotation.JsonFormat;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

public final class FinancialModels {
    private FinancialModels() {}

    public record Selection(@NotEmpty @Size(max=50) List<@NotNull UUID> selections,
                            @Valid Discount discount) {}
    public record Discount(@NotNull UUID definition, @NotNull UUID organizationRevision,
                           UUID branchRevision, @Pattern(regexp="PERCENT|FIXED") @NotBlank String kind,
                           @NotBlank @Size(max=26) String amount, @NotBlank @Size(max=500) String reason) {}
    public record Issue(@Min(1) long expectedRevision, @NotBlank @Pattern(regexp="[0-9a-f]{64}") String digest,
                        @Valid Discount discount) {}
    public record InvoiceIssue(@NotNull UUID syntheticOrder, @NotBlank @Pattern(regexp="[0-9a-f]{64}") String digest,
                               @NotNull @Valid Selection selection) {}
    public record Tender(@NotNull UUID tenderId, @NotBlank @Size(max=32) String method,
                         @NotBlank @Size(max=26) String amount, @Size(max=100) String reference) {}
    public record Settlement(@Min(1) long expectedVersion, @NotEmpty @Size(max=20) List<@NotNull @Valid Tender> tenders) {}
    public record Correction(@Min(1) long expectedVersion, @NotBlank @Size(max=26) String amount,
                             @NotBlank @Size(max=500) String reason, @NotNull UUID approval) {}
    public record Adjustment(@Min(1) long expectedVersion, @Min(1) @Max(50) int line,
                             @NotBlank @Size(max=26) String amount, @NotBlank @Size(max=500) String reason,
                             @NotNull UUID approval) {}
    public record Cancellation(@Min(1) long expectedVersion, @NotBlank @Size(max=500) String reason,
                               @NotNull UUID approval) {}
    public record Line(UUID configuration, UUID priceRevision, String kind, String code, String label, List<UUID> components,
                       String gross, String discount, String tax, String total) {}
    public record Quote(UUID policy, UUID settingsRevision, String currency, List<Line> lines,
                        Discount discount, List<UUID> discountRestrictions, String total, String digest) {}
    public record Document(UUID id, String kind, String number, String currency,
                           @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal amount, Instant postedAt,
                           LocalDate businessDate, String zone, UUID actor, UUID policy, JsonNode snapshot) {}
    public record Event(UUID id, String kind, @JsonFormat(shape=JsonFormat.Shape.STRING) BigDecimal amount,
                        UUID payment, String method, String reference, Integer line, String reason, UUID approval) {}
    public record Balance(String original, String adjustment, String billed, String paid, String refunded,
                          String net, String due, String state) {}
    public record Invoice(Document document, long version, boolean cancelled, Balance balance) {}
    public record SyntheticOrder(UUID id, String label) {}
    public record IssuedEstimate(Document document, UUID estimate, long draftRevision, Instant expiresAt, String state) {}
    public record CollectionRow(String currency, String originalBilled, String discounts, String adjustments,
                                String collected, String refunded, String net, String opening, String outstanding,
                                long cancellations, java.util.Map<String,String> netByMethod,
                                String balanceScope) {}
}
