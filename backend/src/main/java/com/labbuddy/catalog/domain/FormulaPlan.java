package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.util.*;

/** Pure, definition-local simulation. No registry, shared cache, database, request or result-writing path. */
public final class FormulaPlan {
    public static final String SCALAR = "1";
    public static final String GRAMMAR = "draft-arithmetic-v1";
    public enum Kind { NUMERIC, TEXT, QUALITATIVE, CALCULATED }
    public enum ErrorCode {
        EMPTY, DUPLICATE, INVALID_PARAMETER, UNKNOWN_PARAMETER, NON_NUMERIC, UNIT_MISMATCH,
        SYNTAX, CYCLE, COMPLEXITY, MISSING_INPUT, WRONG_SCOPE, UNEXPECTED_INPUT,
        ZERO_DIVISOR, INEXACT_DIVISION, PRECISION
    }
    public static final class Invalid extends IllegalArgumentException {
        private final ErrorCode code;
        Invalid(ErrorCode code) {
            super(code.name());
            this.code = code;
        }
        public ErrorCode code() { return code; }
    }

    public record Scope(UUID organization, UUID definitionRevision) {
        public Scope {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(definitionRevision);
        }
    }
    public record Parameter(UUID revision, String code, Kind kind, String unit, String expression) {
        public Parameter {
            if (revision == null || code == null || !CatalogRules.CODE_PATTERN.matcher(code).matches()
                    || kind == null || (kind == Kind.CALCULATED) != (expression != null))
                throw new Invalid(ErrorCode.INVALID_PARAMETER);
            if ((kind == Kind.CALCULATED || kind == Kind.NUMERIC)
                    && (unit == null || unit.isBlank() || !unit.equals(unit.strip())))
                throw new Invalid(ErrorCode.INVALID_PARAMETER);
        }
    }
    public record Input(UUID parameterRevision, UUID valueRevision, String unit, BigDecimal value) {
        public Input {
            if (parameterRevision == null || valueRevision == null || unit == null || value == null)
                throw new Invalid(ErrorCode.MISSING_INPUT);
            bounded(value);
        }
    }
    public record Simulation(Scope scope, String grammar, List<Input> inputs, Map<UUID, BigDecimal> outputs) {
        public Simulation {
            inputs = List.copyOf(inputs);
            outputs = Map.copyOf(outputs);
        }
    }

    static BigDecimal bounded(BigDecimal value) {
        if (value.scale() < -64 || value.scale() > 64 || value.precision() > 64)
            throw new Invalid(ErrorCode.PRECISION);
        return value;
    }

    private final Scope scope;
    private final Map<UUID, Parameter> parameters;
    private final Map<UUID, DraftFormula.Parsed> formulas;
    private final List<UUID> order;

    private FormulaPlan(Scope scope, Map<UUID, Parameter> parameters,
                        Map<UUID, DraftFormula.Parsed> formulas, List<UUID> order) {
        this.scope = scope;
        this.parameters = Map.copyOf(parameters);
        this.formulas = Map.copyOf(formulas);
        this.order = List.copyOf(order);
    }

    /** The caller supplies one complete immutable definition from its verified tenant scope. */
    public static FormulaPlan compile(Scope scope, List<Parameter> definition) {
        Objects.requireNonNull(scope);
        if (definition.isEmpty()) throw new Invalid(ErrorCode.EMPTY);
        if (definition.size() > 256) throw new Invalid(ErrorCode.COMPLEXITY);
        Map<String, Parameter> symbols = new HashMap<>();
        Map<UUID, Parameter> parameters = new HashMap<>();
        for (Parameter p : definition) {
            if (symbols.put(p.code, p) != null || parameters.put(p.revision, p) != null)
                throw new Invalid(ErrorCode.DUPLICATE);
        }
        Map<UUID, DraftFormula.Parsed> formulas = new LinkedHashMap<>();
        Map<UUID, List<UUID>> dependents = new HashMap<>();
        Map<UUID, Integer> pending = new HashMap<>();
        Queue<UUID> ready = new ArrayDeque<>();
        for (Parameter p : definition) {
            if (p.kind != Kind.CALCULATED) continue;
            var parsed = new DraftFormula(p.expression, symbols).parse();
            if (!parsed.root().unit().equals(p.unit)) throw new Invalid(ErrorCode.UNIT_MISMATCH);
            formulas.put(p.revision, parsed);
            int count = 0;
            for (UUID ref : parsed.references()) {
                if (parameters.get(ref).kind == Kind.CALCULATED) {
                    dependents.computeIfAbsent(ref, key -> new ArrayList<>()).add(p.revision);
                    count++;
                }
            }
            pending.put(p.revision, count);
            if (count == 0) ready.add(p.revision);
        }
        List<UUID> order = new ArrayList<>();
        while (!ready.isEmpty()) {
            UUID id = ready.remove();
            order.add(id);
            for (UUID next : dependents.getOrDefault(id, List.of())) {
                if (pending.merge(next, -1, Integer::sum) == 0) ready.add(next);
            }
        }
        if (order.size() != formulas.size()) throw new Invalid(ErrorCode.CYCLE);
        return new FormulaPlan(scope, parameters, formulas, order);
    }

    public List<UUID> evaluationOrder() { return order; }

    public record PreviewParameter(String code, String unit, List<String> dependencies) {}
    public record Preview(List<PreviewParameter> inputs, List<PreviewParameter> outputs, Map<String,String> values) {}

    public Preview preview(Map<String,String> syntheticValues) {
        var required = new TreeMap<String,Parameter>();
        var outputs = order.stream().map(id -> {
            var parameter=parameters.get(id);
            var dependencies=dependencies(id).stream().map(parameters::get)
                .sorted(Comparator.comparing(Parameter::code)).toList();
            dependencies.stream().filter(p->p.kind==Kind.NUMERIC).forEach(p->required.put(p.code,p));
            return new PreviewParameter(parameter.code,parameter.unit,dependencies.stream().map(Parameter::code).toList());
        }).toList();
        var inputs=required.values().stream().map(p->new PreviewParameter(p.code,p.unit,List.of())).toList();
        if (syntheticValues==null) return new Preview(inputs,outputs,Map.of());
        if (!required.keySet().containsAll(syntheticValues.keySet())) throw new Invalid(ErrorCode.UNEXPECTED_INPUT);
        if (!syntheticValues.keySet().containsAll(required.keySet())) throw new Invalid(ErrorCode.MISSING_INPUT);
        var supplied=new ArrayList<Input>();
        for (Parameter parameter : required.values()) {
            String value=syntheticValues.get(parameter.code);
            if (value==null || value.length()>66 || !value.matches("-?[0-9]+(?:[.][0-9]+)?"))
                throw new Invalid(ErrorCode.PRECISION);
            supplied.add(new Input(parameter.revision,UUID.randomUUID(),parameter.unit,new BigDecimal(value)));
        }
        Map<String,String> values=new LinkedHashMap<>();
        var result=simulate(scope,supplied);
        for (UUID id : order) values.put(parameters.get(id).code,result.outputs().get(id).toPlainString());
        return new Preview(inputs,outputs,values);
    }

    public Set<UUID> dependencies(UUID calculatedRevision) {
        var parsed = formulas.get(calculatedRevision);
        if (parsed == null) throw new Invalid(ErrorCode.UNKNOWN_PARAMETER);
        return parsed.references();
    }

    public Simulation simulate(Scope current, List<Input> inputs) {
        if (!scope.equals(current)) throw new Invalid(ErrorCode.WRONG_SCOPE);
        if (inputs.size() > parameters.size()) throw new Invalid(ErrorCode.UNEXPECTED_INPUT);
        List<Input> snapshot = List.copyOf(inputs);
        Map<UUID, BigDecimal> values = new HashMap<>();
        Map<UUID, BigDecimal> outputs = new LinkedHashMap<>();
        for (Input input : snapshot) {
            Parameter p = parameters.get(input.parameterRevision);
            if (p == null || p.kind != Kind.NUMERIC) throw new Invalid(ErrorCode.UNEXPECTED_INPUT);
            if (!p.unit.equals(input.unit)) throw new Invalid(ErrorCode.UNIT_MISMATCH);
            if (values.put(p.revision, input.value) != null) throw new Invalid(ErrorCode.DUPLICATE);
        }
        for (UUID id : order) {
            BigDecimal result = formulas.get(id).root().evaluate(values);
            outputs.put(id, result);
            values.put(id, result);
        }
        return new Simulation(scope, GRAMMAR, snapshot, outputs);
    }
}
