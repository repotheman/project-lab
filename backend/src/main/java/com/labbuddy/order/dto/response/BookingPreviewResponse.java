package com.labbuddy.order.dto.response;

import java.util.List;
import java.util.UUID;

public record BookingPreviewResponse(UUID visitId, UUID orderId, boolean urgent, List<Item> items) {
    public record Item(UUID itemId, UUID configurationRevision, String code, String name, String state) {}
}
