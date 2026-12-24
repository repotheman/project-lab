package com.labbuddy.catalog.dto.request;

import com.labbuddy.catalog.dto.DraftData.PriceList;
import java.util.Objects;

/** Private persistence input only. Scope and author are separate server facts. */
public record CreatePriceDraftRequest(long expectedRevision, String reason, PriceList proposal) {
    public CreatePriceDraftRequest {
        if (expectedRevision<0 || reason==null || reason.isBlank() || reason.length()>500)
            throw new IllegalArgumentException();
        Objects.requireNonNull(proposal);
    }
}
