package com.labbuddy.reception.dto.response;

import java.util.List;
import java.util.UUID;

public record EstimateChanges(long revision, List<Selection> selections) {
    public record Selection(UUID original, ReceptionSelection current, String configuration,
                            String pricing, ReceptionSelection.Price originalPrice, List<ComponentChange> components) {}
    public record ComponentChange(String code, UUID before, UUID after, String change) {}
}
