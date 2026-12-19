package com.labbuddy.organization.dto.response;

import java.util.UUID;

public record FileResponse(UUID id, String mime, long bytes, String sha256) {}
