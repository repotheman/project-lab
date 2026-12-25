package com.labbuddy.reception.dto.response;

import java.util.List;
import java.util.UUID;

public record ReceptionSelection(UUID configurationRevision, String code, String name, String kind,
                                 List<Component> components, Price price) {
    public record Component(UUID revision, String code, String name) {}
    public record Pin(UUID revision, UUID compositionRevision, UUID fixturePriceId) {}
    public record Price(UUID revision, String amount, String currency, String source, String rate) {}
}
