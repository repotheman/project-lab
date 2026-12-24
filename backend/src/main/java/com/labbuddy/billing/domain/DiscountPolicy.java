package com.labbuddy.billing.domain;

import com.labbuddy.shared.domain.EmployeePolicy;
import com.labbuddy.shared.domain.OperationalPolicy;
import java.math.BigDecimal;
import java.util.*;
import java.util.regex.Pattern;

import static com.labbuddy.shared.domain.OperationalPolicy.*;

/**
 * Pure domain validation and policy rules for Discount Master configuration (DISCOUNT_LIMITS).
 * Reuses {@link OperationalPolicy} and {@link EmployeePolicy} without inventing tax ordering,
 * discount stacking, allocation, rounding, or automatic eligibility rules (Q08/Q09 remain open).
 */
public final class DiscountPolicy {
    public static final Pattern CODE_PATTERN = Pattern.compile("^[A-Z0-9_-]{1,24}$");
    public static final Pattern OPERATION_PATTERN = Pattern.compile("^[a-z][a-z0-9._-]{1,63}$");
    private static final Pattern PLAIN_DECIMAL = Pattern.compile("^(?:0|[1-9]\\d*)(?:\\.\\d+)?$");
    public static final BigDecimal HUNDRED = new BigDecimal("100");
    public static final int MAX_NAME = 160;
    public static final int MAX_REASON = 500;
    public static final int MAX_UNIT = 16;

    public static final String FIELD_MAX_VALUE = "maxValue";
    public static final String FIELD_ENTRY_MODES = "entryModes";
    public static final String FIELD_REQUIRED_CHECKS = "requiredChecks";
    public static final String UNIT_PERCENT = "PERCENT";
    public static final String MODE_MANUAL = "ALLOW_MANUAL";
    public static final String MODE_RESTRICTED = "RESTRICTED_ONLY";
    public static final String CHECK_BASE = "BASELINE";
    public static final String CHECK_REASON = "REASON";
    public static final String CHECK_APPROVAL_REF = "APPROVAL_REF";

    private static final Set<String> FIELDS = Set.of(FIELD_MAX_VALUE, FIELD_ENTRY_MODES, FIELD_REQUIRED_CHECKS);
    private static final Set<String> ALLOWED_MODES = Set.of(MODE_MANUAL, MODE_RESTRICTED);
    private static final Set<String> ALLOWED_CHECKS = Set.of(CHECK_BASE, CHECK_REASON, CHECK_APPROVAL_REF,
        "SUPERVISOR_REVIEW", "DUAL_CONFIRMATION");

    private DiscountPolicy() {}

    public enum Kind { PERCENTAGE, FIXED_AMOUNT }

    public static String normalizeCode(String raw) {
        return raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
    }

    public static boolean validCode(String code) {
        return code != null && CODE_PATTERN.matcher(code).matches();
    }

    public static String normalizeRequired(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Required text is blank");
        String trimmed = raw.trim();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Text exceeds max length " + maxLen);
        return trimmed;
    }

    public static BigDecimal parseNonNegativeDecimal(String raw) {
        if (raw == null || !PLAIN_DECIMAL.matcher(raw.trim()).matches())
            throw new IllegalArgumentException("Value must be a nonnegative plain decimal string");
        return new BigDecimal(raw.trim());
    }

    public static String validateUnit(Kind kind, String rawUnit, BigDecimal maxValue) {
        Objects.requireNonNull(kind);
        Objects.requireNonNull(maxValue);
        if (maxValue.signum() < 0) throw new IllegalArgumentException("maxValue cannot be negative");
        String unit = normalizeRequired(rawUnit, MAX_UNIT);
        if (kind == Kind.PERCENTAGE) {
            if (!UNIT_PERCENT.equals(unit)) throw new IllegalArgumentException("PERCENTAGE discount must use unit PERCENT");
            if (maxValue.compareTo(HUNDRED) > 0) throw new IllegalArgumentException("PERCENTAGE maxValue cannot exceed 100");
        } else if (UNIT_PERCENT.equals(unit)) {
            throw new IllegalArgumentException("FIXED_AMOUNT discount cannot use unit PERCENT");
        }
        return unit;
    }

    public static Choices entryModesValue(boolean allowManualEntry) {
        return allowManualEntry ? new Choices(Set.of(MODE_MANUAL, MODE_RESTRICTED)) : new Choices(Set.of(MODE_RESTRICTED));
    }

    public static Choices requiredChecksValue(boolean requiresReason, boolean requiresApprovalRef) {
        var set = new LinkedHashSet<String>();
        set.add(CHECK_BASE);
        if (requiresReason) set.add(CHECK_REASON);
        if (requiresApprovalRef) set.add(CHECK_APPROVAL_REF);
        return new Choices(set);
    }

    public static EmployeePolicy.Rules rulesFor(Kind kind, String expectedUnit) {
        Objects.requireNonNull(kind);
        String unit = normalizeRequired(expectedUnit, MAX_UNIT);
        return new EmployeePolicy.Rules() {
            @Override
            public Set<String> fields(Subject subject) {
                return subject.family() == Family.DISCOUNT_LIMITS ? FIELDS : Set.of();
            }

            @Override
            public boolean permitted(Defaults base, String field, Value proposed) {
                return switch (field) {
                    case FIELD_MAX_VALUE -> proposed instanceof Quantity q
                        && unit.equals(q.unit())
                        && q.amount().signum() >= 0
                        && (kind != Kind.PERCENTAGE || q.amount().compareTo(HUNDRED) <= 0);
                    case FIELD_ENTRY_MODES -> proposed instanceof Choices c
                        && !c.items().isEmpty()
                        && ALLOWED_MODES.containsAll(c.items());
                    case FIELD_REQUIRED_CHECKS -> proposed instanceof Choices c
                        && c.items().contains(CHECK_BASE)
                        && ALLOWED_CHECKS.containsAll(c.items());
                    default -> false;
                };
            }

            @Override
            public boolean tightens(Defaults base, String field, Value proposed) {
                Value current = base.fields().get(field).value();
                return switch (field) {
                    case FIELD_MAX_VALUE -> current instanceof Quantity b && proposed instanceof Quantity p
                        && b.unit().equals(p.unit()) && p.amount().compareTo(b.amount()) <= 0;
                    case FIELD_ENTRY_MODES -> current instanceof Choices b && proposed instanceof Choices p
                        && b.items().containsAll(p.items());
                    case FIELD_REQUIRED_CHECKS -> current instanceof Choices b && proposed instanceof Choices p
                        && p.items().containsAll(b.items());
                    default -> false;
                };
            }

            @Override
            public boolean valid(Subject subject, Map<String, Value> values) {
                if (subject.family() != Family.DISCOUNT_LIMITS || !values.keySet().equals(FIELDS)) return false;
                if (!(values.get(FIELD_MAX_VALUE) instanceof Quantity q)
                        || !unit.equals(q.unit()) || q.amount().signum() < 0
                        || (kind == Kind.PERCENTAGE && q.amount().compareTo(HUNDRED) > 0)) return false;
                if (!(values.get(FIELD_ENTRY_MODES) instanceof Choices modes)
                        || modes.items().isEmpty() || !ALLOWED_MODES.containsAll(modes.items())) return false;
                return values.get(FIELD_REQUIRED_CHECKS) instanceof Choices checks
                    && checks.items().contains(CHECK_BASE) && ALLOWED_CHECKS.containsAll(checks.items());
            }

            @Override
            public boolean supports(EmployeePolicy.Target target, Snapshot baseline,
                                    EmployeePolicy.Restriction restriction) {
                if (target.subject().family() != Family.DISCOUNT_LIMITS) return false;
                return switch (restriction.field()) {
                    case FIELD_MAX_VALUE -> restriction.kind() == EmployeePolicy.Kind.CEILING
                        && restriction.value() instanceof Quantity q && unit.equals(q.unit());
                    case FIELD_ENTRY_MODES -> restriction.kind() == EmployeePolicy.Kind.SUBSET
                        && restriction.value() instanceof Choices c && ALLOWED_MODES.containsAll(c.items());
                    case FIELD_REQUIRED_CHECKS -> restriction.kind() == EmployeePolicy.Kind.ADD_CHECKS
                        && restriction.value() instanceof Choices c && ALLOWED_CHECKS.containsAll(c.items());
                    default -> false;
                };
            }
        };
    }

    public static boolean windowsOverlap(java.time.Instant fromA, java.time.Instant untilA,
                                         java.time.Instant fromB, java.time.Instant untilB) {
        boolean aBeforeBEnd = untilB == null || fromA.isBefore(untilB);
        boolean bBeforeAEnd = untilA == null || fromB.isBefore(untilA);
        return aBeforeBEnd && bBeforeAEnd;
    }
}
