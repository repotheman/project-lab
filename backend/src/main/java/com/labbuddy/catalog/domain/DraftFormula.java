package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static com.labbuddy.catalog.domain.FormulaPlan.*;

/** Bounded draft expression parser. Brackets disambiguate parameter codes containing hyphens. */
final class DraftFormula {
    private static final int MAX_LENGTH = 1024;
    private static final int MAX_NODES = 128;
    private static final int MAX_DEPTH = 24;

    sealed interface Node permits Literal, Reference, Arithmetic {
        String unit();
        BigDecimal evaluate(Map<UUID, BigDecimal> values);
    }

    private record Literal(BigDecimal number) implements Node {
        public String unit() { return SCALAR; }
        public BigDecimal evaluate(Map<UUID, BigDecimal> values) { return number; }
    }

    private record Reference(UUID revision, String unit) implements Node {
        public BigDecimal evaluate(Map<UUID, BigDecimal> values) {
            BigDecimal result = values.get(revision);
            if (result == null) throw new Invalid(ErrorCode.MISSING_INPUT);
            return result;
        }
    }

    private record Arithmetic(char operator, Node left, Node right, String unit) implements Node {
        public BigDecimal evaluate(Map<UUID, BigDecimal> values) {
            BigDecimal a = left.evaluate(values);
            BigDecimal b = right.evaluate(values);
            return bounded(switch (operator) {
                case '+' -> a.add(b);
                case '-' -> a.subtract(b);
                case '*' -> a.multiply(b);
                case '/' -> divide(a, b);
                default -> throw new Invalid(ErrorCode.SYNTAX);
            });
        }

        private static BigDecimal divide(BigDecimal a, BigDecimal b) {
            if (b.signum() == 0) throw new Invalid(ErrorCode.ZERO_DIVISOR);
            try {
                return a.divide(b);
            } catch (ArithmeticException inexact) {
                throw new Invalid(ErrorCode.INEXACT_DIVISION);
            }
        }
    }

    private final String source;
    private final Map<String, Parameter> symbols;
    private final Set<UUID> references = new LinkedHashSet<>();
    private int position;
    private int nodes;

    record Parsed(Node root, Set<UUID> references) {}

    DraftFormula(String source, Map<String, Parameter> symbols) {
        if (source.length() > MAX_LENGTH) throw new Invalid(ErrorCode.COMPLEXITY);
        this.source = source;
        this.symbols = symbols;
    }

    Parsed parse() {
        Node root = expression(0);
        if (peek() != -1) throw new Invalid(ErrorCode.SYNTAX);
        return new Parsed(root, Set.copyOf(references));
    }

    private int peek() {
        while (position < source.length() && Character.isWhitespace(source.charAt(position))) position++;
        return position == source.length() ? -1 : source.charAt(position);
    }

    private Node expression(int depth) {
        Node result = product(depth);
        while (peek() == '+' || peek() == '-') {
            char op = source.charAt(position++);
            result = binary(op, result, product(depth));
        }
        return result;
    }

    private Node product(int depth) {
        Node result = atom(depth);
        while (peek() == '*' || peek() == '/') {
            char op = source.charAt(position++);
            result = binary(op, result, atom(depth));
        }
        return result;
    }

    private Node atom(int depth) {
        if (depth > MAX_DEPTH || ++nodes > MAX_NODES) throw new Invalid(ErrorCode.COMPLEXITY);
        int c = peek();
        if (c == '(') {
            position++;
            Node nested = expression(depth + 1);
            if (peek() != ')') throw new Invalid(ErrorCode.SYNTAX);
            position++;
            return nested;
        }
        if (c == '-') {
            position++;
            return binary('*', new Literal(BigDecimal.ONE.negate()), atom(depth + 1));
        }
        if (c == '[') {
            int end = source.indexOf(']', ++position);
            if (end < 0) throw new Invalid(ErrorCode.SYNTAX);
            String code = source.substring(position, end);
            position = end + 1;
            if (!CatalogRules.CODE_PATTERN.matcher(code).matches()) throw new Invalid(ErrorCode.SYNTAX);
            Parameter parameter = symbols.get(code);
            if (parameter == null) throw new Invalid(ErrorCode.UNKNOWN_PARAMETER);
            if (parameter.kind() == Kind.TEXT || parameter.kind() == Kind.QUALITATIVE)
                throw new Invalid(ErrorCode.NON_NUMERIC);
            references.add(parameter.revision());
            return new Reference(parameter.revision(), parameter.unit());
        }
        int start = position;
        digits();
        if (position < source.length() && source.charAt(position) == '.') {
            position++;
            digits();
        }
        return new Literal(bounded(new BigDecimal(source.substring(start, position))));
    }

    private void digits() {
        int start = position;
        while (position < source.length() && source.charAt(position) >= '0'
                && source.charAt(position) <= '9') position++;
        if (position == start) throw new Invalid(ErrorCode.SYNTAX);
    }

    private Node binary(char operator, Node left, Node right) {
        if (++nodes > MAX_NODES) throw new Invalid(ErrorCode.COMPLEXITY);
        String a = left.unit(), b = right.unit();
        String unit;
        if ((operator == '+' || operator == '-') && a.equals(b)) unit = a;
        else if (operator == '*' && a.equals(SCALAR)) unit = b;
        else if ((operator == '*' || operator == '/') && b.equals(SCALAR)) unit = a;
        else if (operator == '/' && a.equals(b)) unit = SCALAR;
        else throw new Invalid(ErrorCode.UNIT_MISMATCH);
        return new Arithmetic(operator, left, right, unit);
    }
}
