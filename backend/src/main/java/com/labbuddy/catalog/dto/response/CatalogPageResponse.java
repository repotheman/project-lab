package com.labbuddy.catalog.dto.response;

import java.util.List;

public record CatalogPageResponse<T>(List<T> items, int page, int size, long total) {}
