package com.labbuddy.catalog.dto.response;

import com.labbuddy.catalog.dto.DraftData.PriceList;
import java.time.Instant;
import java.util.UUID;

public record PriceDraftResponse(UUID id, UUID listId, UUID branchId, long revision, String reason,
                                 PriceList proposal, Instant createdAt) {}
