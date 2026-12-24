package com.labbuddy.billing.domain;

import com.labbuddy.shared.domain.EmployeePolicy;
import com.labbuddy.shared.domain.OperationalPolicy;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class DiscountPolicyTest {
    private final UUID org = UUID.randomUUID(), branch = UUID.randomUUID(), def = UUID.randomUUID(), emp = UUID.randomUUID();
    private final Instant t0 = Instant.parse("2027-01-01T00:00:00Z");
    private final Instant t1 = Instant.parse("2027-06-01T00:00:00Z");
    private final OperationalPolicy.Subject subject =
        new OperationalPolicy.Subject(org, OperationalPolicy.Family.DISCOUNT_LIMITS, def);

    @Test void validatesUnitsAndCeilingsForBothKinds() {
        assertEquals("PERCENT", DiscountPolicy.validateUnit(DiscountPolicy.Kind.PERCENTAGE, "PERCENT", new BigDecimal("100")));
        assertThrows(IllegalArgumentException.class,
            () -> DiscountPolicy.validateUnit(DiscountPolicy.Kind.PERCENTAGE, "PERCENT", new BigDecimal("100.01")));
        assertThrows(IllegalArgumentException.class,
            () -> DiscountPolicy.validateUnit(DiscountPolicy.Kind.PERCENTAGE, "SYN", new BigDecimal("10")));
        assertThrows(IllegalArgumentException.class,
            () -> DiscountPolicy.validateUnit(DiscountPolicy.Kind.FIXED_AMOUNT, "PERCENT", new BigDecimal("10")));
        assertEquals("SYN", DiscountPolicy.validateUnit(DiscountPolicy.Kind.FIXED_AMOUNT, "SYN", new BigDecimal("250.0000")));
    }

    @Test void enforcesTightenOnlyAndEmployeeRestrictionIntersection() {
        var rules = DiscountPolicy.rulesFor(DiscountPolicy.Kind.PERCENTAGE, "PERCENT");
        var base = new OperationalPolicy.Defaults(subject, UUID.randomUUID(), new OperationalPolicy.Period(t0, t1),
            Map.of(
                DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Field(
                    new OperationalPolicy.Quantity(new BigDecimal("20.00"), "PERCENT"), OperationalPolicy.Mode.TIGHTEN_ONLY),
                DiscountPolicy.FIELD_ENTRY_MODES, new OperationalPolicy.Field(
                    DiscountPolicy.entryModesValue(true), OperationalPolicy.Mode.TIGHTEN_ONLY),
                DiscountPolicy.FIELD_REQUIRED_CHECKS, new OperationalPolicy.Field(
                    DiscountPolicy.requiredChecksValue(true, false), OperationalPolicy.Mode.TIGHTEN_ONLY)
            ));
        var validOverride = new OperationalPolicy.OverrideRevision(subject, UUID.randomUUID(), base.revision(),
            branch, new OperationalPolicy.Period(t0, t1),
            Map.of(DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Quantity(new BigDecimal("12.50"), "PERCENT")));
        var looseningOverride = new OperationalPolicy.OverrideRevision(subject, UUID.randomUUID(), base.revision(),
            branch, new OperationalPolicy.Period(t0, t1),
            Map.of(DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Quantity(new BigDecimal("25.00"), "PERCENT")));
        assertThrows(OperationalPolicy.Unavailable.class,
            () -> OperationalPolicy.resolve(subject, branch, t0, List.of(base), List.of(looseningOverride), rules));

        var target = new EmployeePolicy.Target(subject, emp, "discount.apply");
        var cap = new EmployeePolicy.Restriction(UUID.randomUUID(), UUID.randomUUID(), target, branch,
            new OperationalPolicy.Period(t0, null), DiscountPolicy.FIELD_MAX_VALUE, EmployeePolicy.Kind.CEILING,
            new OperationalPolicy.Quantity(new BigDecimal("5.00"), "PERCENT"));
        var extraCheck = new EmployeePolicy.Restriction(UUID.randomUUID(), UUID.randomUUID(), target, null,
            new OperationalPolicy.Period(t0, null), DiscountPolicy.FIELD_REQUIRED_CHECKS, EmployeePolicy.Kind.ADD_CHECKS,
            new OperationalPolicy.Choices(Set.of("APPROVAL_REF")));
        var eff = EmployeePolicy.resolve(target, branch, t0, t0, List.of(base), List.of(validOverride),
            List.of(cap, extraCheck), rules);
        assertEquals(new BigDecimal("5.00"),
            ((OperationalPolicy.Quantity) eff.values().get(DiscountPolicy.FIELD_MAX_VALUE)).amount());
        assertTrue(((OperationalPolicy.Choices) eff.values().get(DiscountPolicy.FIELD_REQUIRED_CHECKS)).items()
            .containsAll(Set.of("BASELINE", "REASON", "APPROVAL_REF")));

        var badUnit = new EmployeePolicy.Restriction(UUID.randomUUID(), UUID.randomUUID(), target, branch,
            new OperationalPolicy.Period(t0, null), DiscountPolicy.FIELD_MAX_VALUE, EmployeePolicy.Kind.CEILING,
            new OperationalPolicy.Quantity(new BigDecimal("1.00"), "SYN"));
        assertThrows(OperationalPolicy.Unavailable.class,
            () -> EmployeePolicy.resolve(target, branch, t0, t0, List.of(base), List.of(), List.of(badUnit), rules));
    }
}
