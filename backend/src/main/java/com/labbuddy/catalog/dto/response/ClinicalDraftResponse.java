package com.labbuddy.catalog.dto.response;

import com.labbuddy.catalog.dto.DraftData.Definition;
import java.time.Instant;
import java.util.UUID;

public record ClinicalDraftResponse(UUID id, UUID testId, long revision, String reason, Definition definition,
                                    Instant createdAt) {}
