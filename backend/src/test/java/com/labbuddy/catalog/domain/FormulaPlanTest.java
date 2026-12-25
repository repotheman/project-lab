package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static com.labbuddy.catalog.domain.FormulaPlan.*;
import static com.labbuddy.catalog.domain.FormulaPlan.ErrorCode.*;
import static org.junit.jupiter.api.Assertions.*;

/** Artificial arithmetic and opaque unit names only. No clinical meaning or validated formulas. */
class FormulaPlanTest {
    private final Scope scope = new Scope(UUID.randomUUID(), UUID.randomUUID());
    private final Parameter raw = new Parameter(UUID.randomUUID(), "X-1", Kind.NUMERIC, "fixture", null);

    private Parameter calc(String name, String unit, String expression) {
        return new Parameter(UUID.randomUUID(), name, Kind.CALCULATED, unit, expression);
    }
    private Input value(Parameter parameter, String decimal) {
        return new Input(parameter.revision(), UUID.randomUUID(), parameter.unit(), new BigDecimal(decimal));
    }
    private void rejected(ErrorCode code, Runnable action) {
        assertEquals(code, assertThrows(Invalid.class, action::run).code());
    }
    private FormulaPlan scalar(String expression) {
        return compile(scope, List.of(calc("Z", SCALAR, expression)));
    }

    @Test void forwardReferencesRepeatedTermsAndExactDecimalProvenance() {
        var end = calc("END", SCALAR, "[SUM] / [X-1] + 2 * 3");
        var sum = calc("SUM", "fixture", "[X-1] + [X-1] * (3 - 2)");
        var definition = new ArrayList<>(List.of(end, sum, raw));
        var plan = compile(scope, definition);
        definition.clear();
        assertEquals(List.of(sum.revision(), end.revision()), plan.evaluationOrder());
        assertEquals(Set.of(raw.revision()), plan.dependencies(sum.revision()));
        var input = value(raw, "0.100000000000000000000000000001");
        var result = plan.simulate(scope, List.of(input));
        assertEquals(new BigDecimal("0.200000000000000000000000000002"), result.outputs().get(sum.revision()));
        assertEquals(0, BigDecimal.valueOf(8).compareTo(result.outputs().get(end.revision())));
        assertEquals(List.of(input), result.inputs());
        assertEquals(scope, result.scope());
        assertThrows(UnsupportedOperationException.class, () -> result.outputs().clear());
        assertThrows(UnsupportedOperationException.class, () -> plan.dependencies(sum.revision()).clear());
    }

    @Test void rejectsDirectAndTransitiveCyclesAndAmbiguousBindings() {
        rejected(CYCLE, () -> scalar("[Z]"));
        rejected(CYCLE, () -> compile(scope,List.of(calc("A",SCALAR,"[B]"),calc("B",SCALAR,"[C]"),
            calc("C",SCALAR,"[A]"))));
        rejected(DUPLICATE, () -> compile(scope,List.of(raw,calc(raw.code(),SCALAR,"1"))));
        rejected(DUPLICATE, () -> compile(scope,List.of(raw,
            new Parameter(raw.revision(),"Y",Kind.NUMERIC,SCALAR,null))));
        rejected(UNKNOWN_PARAMETER, () -> scalar("[MISSING]"));
        for (Kind kind : List.of(Kind.TEXT,Kind.QUALITATIVE))
            rejected(NON_NUMERIC, () -> compile(scope,List.of(
                new Parameter(UUID.randomUUID(),"T",kind,null,null),calc("A",SCALAR,"[T]"))));
    }

    @Test void previewIdentifiesRequiredInputsAndReturnsExactDecimalStrings() {
        var doubled=calc("D","fixture","[X-1] + [X-1]");
        var ratio=calc("R",SCALAR,"[D] / [X-1]");
        var plan=compile(scope,List.of(ratio,doubled,raw));
        assertEquals(List.of(new PreviewParameter("X-1","fixture",List.of())),plan.preview(null).inputs());
        assertEquals(List.of(new PreviewParameter("D","fixture",List.of("X-1")),
            new PreviewParameter("R",SCALAR,List.of("D","X-1"))),plan.preview(null).outputs());
        assertEquals("2.5000",plan.preview(Map.of("X-1","1.2500")).values().get("D"));
        rejected(MISSING_INPUT,()->plan.preview(Map.of()));
        rejected(UNEXPECTED_INPUT,()->plan.preview(Map.of("X-1","1","D","2")));
        rejected(PRECISION,()->plan.preview(Map.of("X-1","1e1")));
        rejected(ZERO_DIVISOR,()->plan.preview(Map.of("X-1","0")));
    }

    @ParameterizedTest
    @ValueSource(strings={"", " ", "1+","()","1 2","[not-valid]","1e4","NaN","1.2.3","abs(2)",
        "1;2","1/ /2","1^2","[X-1","[ ]","1\u0000","2(3)"})
    void syntaxIsClosed(String expression) { rejected(SYNTAX, () -> scalar(expression)); }

    @Test void rejectsMismatchedOrUnsupportedCompoundUnits() {
        for (String expression : List.of("[X-1] + 1","[X-1] * [X-1]","1 / [X-1]","[X-1]/[X-1]"))
            rejected(UNIT_MISMATCH, () -> compile(scope,List.of(raw,calc("A","fixture",expression))));
    }

    @Test void rejectsForeignScopeWrongRevisionAndCalculatedInjection() {
        var out = calc("Y","fixture","-[X-1] / 2");
        var plan = compile(scope,List.of(raw,out));
        var inputs = List.of(value(raw,"6"));
        assertEquals(new BigDecimal("-3"),plan.simulate(scope,inputs).outputs().get(out.revision()));
        rejected(WRONG_SCOPE, () -> plan.simulate(new Scope(UUID.randomUUID(),scope.definitionRevision()),inputs));
        rejected(WRONG_SCOPE, () -> plan.simulate(new Scope(scope.organization(),UUID.randomUUID()),inputs));
        rejected(MISSING_INPUT, () -> plan.simulate(scope,List.of()));
        rejected(UNEXPECTED_INPUT, () -> plan.simulate(scope,List.of(value(out,"5"))));
        rejected(UNEXPECTED_INPUT, () -> plan.simulate(scope,List.of(
            new Input(UUID.randomUUID(),UUID.randomUUID(),"fixture",BigDecimal.ONE))));
        rejected(UNIT_MISMATCH, () -> plan.simulate(scope,List.of(
            new Input(raw.revision(),UUID.randomUUID(),"other",BigDecimal.ONE))));
        rejected(DUPLICATE, () -> plan.simulate(scope,List.of(value(raw,"1"),value(raw,"2"))));
    }

    @Test void invalidArithmeticNeverRoundsOrPublishesPartialOutputs() {
        rejected(ZERO_DIVISOR, () -> scalar("1/(2-2)").simulate(scope,List.of()));
        rejected(INEXACT_DIVISION, () -> scalar("1/3").simulate(scope,List.of()));
        rejected(PRECISION, () -> scalar("9".repeat(64)+" * 9").simulate(scope,List.of()));
        rejected(PRECISION, () -> value(raw,"1E+99999"));
    }

    @Test void boundsApplyBeforeUnboundedParsingOrRecursion() {
        rejected(COMPLEXITY, () -> scalar(" ".repeat(1025)));
        rejected(COMPLEXITY, () -> scalar("(".repeat(25)+"1"+")".repeat(25)));
        rejected(COMPLEXITY, () -> scalar("-".repeat(25)+"1"));
        rejected(COMPLEXITY, () -> scalar("1+".repeat(65)+"1"));
        rejected(COMPLEXITY, () -> compile(scope,Collections.nCopies(257,raw)));
    }
}
