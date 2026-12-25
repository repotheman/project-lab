package com.labbuddy.order.dto.request;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public record BookingPreviewRequest(@NotNull UUID patientId, UUID doctorId, boolean urgent,
                                    @NotNull @Size(min=1,max=50) List<@NotNull UUID> selections) {}
