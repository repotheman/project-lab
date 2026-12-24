package com.labbuddy.catalog.domain;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Pure catalog validation and locale-independent code normalization rules (Phase 5A). */
public final class CatalogRules {
    public static final Pattern CODE_PATTERN = Pattern.compile("^[A-Z0-9_-]{1,24}$");
    public static final int MAX_DEPARTMENT_NAME = 120;
    public static final int MAX_TEST_NAME = 160;
    public static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "name", "-name");

    private CatalogRules() {}

    public static String normalizeCode(String raw) {
        if (raw == null) return "";
        return raw.trim().toUpperCase(Locale.ROOT);
    }

    public static boolean validCode(String normalized) {
        return normalized != null && CODE_PATTERN.matcher(normalized).matches();
    }

    public static String normalizeName(String raw) {
        if (raw == null) return "";
        return raw.trim();
    }

    public static boolean validDepartmentName(String normalized) {
        return normalized != null && !normalized.isEmpty() && normalized.length() <= MAX_DEPARTMENT_NAME;
    }

    public static boolean validTestName(String normalized) {
        return normalized != null && !normalized.isEmpty() && normalized.length() <= MAX_TEST_NAME;
    }

    public static String validateSort(String sort) {
        if (sort == null || sort.isBlank()) return "-createdAt";
        if (!ALLOWED_SORTS.contains(sort)) return null;
        return sort;
    }

    public static boolean validPage(int page, int size) {
        return page >= 0 && size >= 1 && size <= 100;
    }
}
