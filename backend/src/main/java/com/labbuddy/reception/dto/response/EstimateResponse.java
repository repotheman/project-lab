package com.labbuddy.reception.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record EstimateResponse(UUID estimateId, UUID id, long revision, String state, String note,
                               UUID employee, Instant recordedAt, UUID createdBy, Instant createdAt, List<Item> items) {
    public record Item(UUID configurationRevision, String code, String name, UUID compositionRevision,
                       String compositionCode, String compositionName, ReceptionSelection.Price price,
                       boolean proposedPriceChanged, boolean configurationChanged) {}
}
