package com.labbuddy.laboratory.domain;

import com.labbuddy.catalog.domain.FormulaPlan;
import com.labbuddy.laboratory.dto.ManualResults.Parameter;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import tools.jackson.databind.JsonNode;

public final class ResultValidation {
    private ResultValidation() {}

    public record Value(String value, String unit, String flag, String reference, boolean calculated,
                        boolean referenceUnresolved) {}
    public record Evaluation(Map<String,Value> values, Map<String,String> errors) {}
    private enum Applicability { MATCH, EXCLUDED, UNKNOWN }

    public static List<Parameter> parameters(JsonNode config) {
        List<Parameter> result=new ArrayList<>();
        for (var p:config.path("definition").path("parameters")) {
            List<String> options=new ArrayList<>();
            p.path("options").forEach(option->options.add(option.asText()));
            List<String> displays=new ArrayList<>();
            bands(config,p).forEach(band->displays.add(band.path("display").asText()));
            result.add(new Parameter(p.path("code").asText(),p.path("label").asText(),
                p.path("formula").isString()?"CALCULATED":p.path("kind").asText(),
                p.path("unit").path("code").asText(null),
                p.path("decimalPlaces").isInt()?p.path("decimalPlaces").asInt():null,
                options,p.path("required").asBoolean(true),displays));
        }
        return result;
    }

    public static Evaluation evaluate(UUID organization, UUID test, JsonNode config, Map<String,String> supplied,
                                      String observations, boolean submit) {
        Map<String,String> errors=new LinkedHashMap<>();
        Map<String,Value> values=new LinkedHashMap<>();
        List<Parameter> parameters=parameters(config);
        if (parameters.isEmpty() || parameters.size()>256) errors.put("_configuration","RESULT_CONFIGURATION_REQUIRED");
        if (observations!=null && (observations.length()>4000 || unsafe(observations)))
            errors.put("_observations","RESULT_INVALID_TEXT");
        Set<String> manual=new HashSet<>();
        List<FormulaPlan.Parameter> definition=new ArrayList<>();
        Map<String,BigDecimal> numeric=new LinkedHashMap<>();
        Map<String,JsonNode> configurations=new HashMap<>();
        for (var node:config.path("definition").path("parameters")) configurations.put(node.path("code").asText(),node);
        if (configurations.size()!=parameters.size()) errors.put("_configuration","RESULT_DUPLICATE_PARAMETER");

        for (var p:parameters) {
            JsonNode parameter=configurations.get(p.code());
            String input=supplied.get(p.code());
            if (!validParameter(parameter,p)) {
                manual.add(p.code());
                if (submit || input!=null) errors.put(p.code(),"RESULT_PARAMETER_CONFIGURATION_INVALID");
                continue;
            }
            if ("CALCULATED".equals(p.kind()) || ("NUMERIC".equals(p.kind()) && p.unit()!=null)) {
                definition.add(new FormulaPlan.Parameter(parameterId(test,p.code()),p.code(),
                    FormulaPlan.Kind.valueOf(p.kind()),p.unit(),parameter.path("formula").asText(null)));
            }
            if ("CALCULATED".equals(p.kind())) continue;
            manual.add(p.code());
            if (input==null) {
                if (submit && p.required()) errors.put(p.code(),"RESULT_VALUE_REQUIRED");
                continue;
            }
            try {
                if (input.isBlank() || input.length()>4000 || unsafe(input)) throw new IllegalArgumentException();
                if ("NUMERIC".equals(p.kind())) {
                    if (!input.matches("-?[0-9]{1,64}(?:[.][0-9]{1,64})?") || input.length()>66)
                        throw new IllegalArgumentException();
                    BigDecimal decimal=new BigDecimal(input);
                    if (decimal.precision()>64 || (p.decimalPlaces()!=null && decimal.scale()>p.decimalPlaces()))
                        throw new IllegalArgumentException();
                    numeric.put(p.code(),decimal);
                } else if (!"DESCRIPTIVE".equals(p.kind())
                        && !("QUALITATIVE".equals(p.kind()) && p.options().contains(input))) {
                    throw new IllegalArgumentException();
                }
                values.put(p.code(),interpret(config,parameter,p,input,false));
            } catch (IllegalArgumentException invalid) {
                errors.put(p.code(),"RESULT_INVALID_VALUE");
            }
        }
        if (!manual.containsAll(supplied.keySet())) errors.put("_values","RESULT_UNKNOWN_OR_CALCULATED_FIELD");
        try {
            if (definition.stream().anyMatch(p->p.kind()==FormulaPlan.Kind.CALCULATED)) {
                var scope=new FormulaPlan.Scope(organization,test);
                var plan=FormulaPlan.compile(scope,definition);
                var inputs=definition.stream().filter(p->numeric.containsKey(p.code())).map(p->
                    new FormulaPlan.Input(p.revision(),p.revision(),p.unit(),numeric.get(p.code()))).toList();
                var calculated=plan.simulate(scope,inputs).outputs();
                for (var p:parameters) {
                    BigDecimal output=calculated.get(parameterId(test,p.code()));
                    if (output==null) continue;
                    if (p.decimalPlaces()!=null && output.scale()>p.decimalPlaces())
                        errors.put(p.code(),"RESULT_CALCULATION_PRECISION");
                    else values.put(p.code(),interpret(config,configurations.get(p.code()),p,output.toPlainString(),true));
                }
            }
        } catch (FormulaPlan.Invalid invalid) {
            if (submit || invalid.code()!=FormulaPlan.ErrorCode.MISSING_INPUT)
                errors.put("_calculation","RESULT_CALCULATION_"+invalid.code().name());
        }
        if (submit) values.forEach((code,value)->{
            var p=configurations.get(code);
            var revision=p.path("referenceSourceRevision");
            var ranges=p.path("ranges");
            if (value.referenceUnresolved() && (supplied(revision) || (supplied(ranges) && (!ranges.isArray() || !ranges.isEmpty()))))
                errors.put(code,"RESULT_REFERENCE_UNRESOLVED");
        });
        return new Evaluation(values,errors);
    }

    private static boolean unsafe(String value) {
        return value.codePoints().anyMatch(c->Character.isISOControl(c) && c!='\n' && c!='\r' && c!='\t');
    }

    private static boolean validParameter(JsonNode definition,Parameter parameter) {
        String kind=definition.path("kind").asText();
        if (!Set.of("NUMERIC","DESCRIPTIVE","QUALITATIVE").contains(kind)) return false;
        var formula=definition.path("formula");
        if (!formula.isMissingNode() && !formula.isNull()
                && (!formula.isString() || formula.asText().isBlank() || !"NUMERIC".equals(kind)
                    || parameter.unit()==null || parameter.unit().isBlank())) return false;
        var precision=definition.path("decimalPlaces");
        if (!precision.isMissingNode() && !precision.isNull()
                && (!"NUMERIC".equals(kind) || !precision.isInt() || precision.asInt()<0 || precision.asInt()>18)) return false;
        var options=definition.path("options");
        if ("QUALITATIVE".equals(kind)) {
            if (!options.isArray() || options.isEmpty() || new HashSet<>(parameter.options()).size()!=options.size()) return false;
            for (var option:options) if (!option.isString() || option.asText().isBlank()) return false;
        } else if (supplied(options) && (!options.isArray() || !options.isEmpty())) return false;
        return true;
    }

    private static UUID parameterId(UUID test,String code) {
        return UUID.nameUUIDFromBytes((test+":"+code).getBytes(StandardCharsets.UTF_8));
    }

    private static JsonNode bands(JsonNode config,JsonNode p) {
        if (!p.path("referenceSourceRevision").isString()) return p.path("ranges");
        var reference=config.path("references").path(p.path("referenceSourceRevision").asText());
        if (!reference.path("parameterKind").asText().equals(p.path("kind").asText())
                || !Objects.equals(reference.path("unit").path("code").asText(null),p.path("unit").path("code").asText(null)))
            return tools.jackson.databind.node.MissingNode.getInstance();
        return reference.path("ranges");
    }

    private static Value interpret(JsonNode config,JsonNode p,Parameter parameter,String value,boolean calculated) {
        List<JsonNode> normal=new ArrayList<>();
        List<JsonNode> matchingCritical=new ArrayList<>();
        boolean numeric=Set.of("NUMERIC","CALCULATED").contains(parameter.kind());
        var configured=bands(config,p);
        var revision=p.path("referenceSourceRevision");
        boolean unresolved=(supplied(configured) && !configured.isArray())
            || (supplied(revision) && (!revision.isString() || configured.isEmpty()));
        boolean declaredReference=false;
        for (var band:configured) {
            boolean critical="CRITICAL".equals(band.path("purpose").asText());
            declaredReference|=!critical;
            Applicability applicability=applicable(config,band.path("applicability"));
            if (applicability==Applicability.UNKNOWN) unresolved=true;
            if (applicability!=Applicability.MATCH) continue;
            if (critical) {
                String outcome=flag(band,value,parameter,numeric);
                if ("WITHIN".equals(outcome)) matchingCritical.add(band);
                if ("UNRESOLVED".equals(outcome)) unresolved=true;
            } else normal.add(band);
        }
        String referenceFlag=normal.size()==1?flag(normal.getFirst(),value,parameter,numeric):"UNRESOLVED";
        unresolved|=normal.size()>1 || matchingCritical.size()>1 || (declaredReference && "UNRESOLVED".equals(referenceFlag));
        if (!matchingCritical.isEmpty()) {
            String display=unresolved?"Applicable reference configuration needs review.":matchingCritical.getFirst().path("display").asText();
            return new Value(value,parameter.unit(),"CRITICAL",display,calculated,unresolved);
        }
        if (normal.size()==1 && !unresolved)
            return new Value(value,parameter.unit(),referenceFlag,normal.getFirst().path("display").asText(),calculated,false);
        return new Value(value,parameter.unit(),"UNRESOLVED",null,calculated,true);
    }

    private static String flag(JsonNode band,String value,Parameter parameter,boolean numeric) {
        var purpose=band.path("purpose");
        if (!purpose.isMissingNode() && !purpose.isNull() && !Set.of("REFERENCE","CRITICAL").contains(purpose.asText()))
            return "UNRESOLVED";
        if (!numeric) {
            var expected=band.path("qualitativeValue");
            return expected.isString() && parameter.options().contains(expected.asText())
                ?(expected.asText().equals(value)?"WITHIN":"OUTSIDE"):"UNRESOLVED";
        }
        var lower=band.path("lower");
        var upper=band.path("upper");
        if ((!lower.isNumber() && !upper.isNumber()) || !validBoundary(lower,band.path("includeLower"))
                || !validBoundary(upper,band.path("includeUpper"))) return "UNRESOLVED";
        if (lower.isNumber() && upper.isNumber()) {
            int bounds=lower.decimalValue().compareTo(upper.decimalValue());
            if (bounds>0 || (bounds==0 && !(band.path("includeLower").asBoolean() && band.path("includeUpper").asBoolean())))
                return "UNRESOLVED";
        }
        BigDecimal amount=new BigDecimal(value);
        if (lower.isNumber()) {
            int comparison=amount.compareTo(lower.decimalValue());
            if (comparison<0 || (comparison==0 && !band.path("includeLower").asBoolean())) return "BELOW";
        }
        if (upper.isNumber()) {
            int comparison=amount.compareTo(upper.decimalValue());
            if (comparison>0 || (comparison==0 && !band.path("includeUpper").asBoolean())) return "ABOVE";
        }
        return "WITHIN";
    }

    private static boolean validBoundary(JsonNode number,JsonNode inclusion) {
        return number.isMissingNode() || number.isNull()
            ? inclusion.isMissingNode() || inclusion.isNull() : number.isNumber() && inclusion.isBoolean();
    }

    private static Applicability applicable(JsonNode config,JsonNode condition) {
        if (condition.isMissingNode() || condition.isNull()) return Applicability.MATCH;
        if (!condition.isObject() || condition.isEmpty()) return Applicability.UNKNOWN;
        var sex=condition.path("sex");
        if (!sex.isMissingNode() && !sex.isNull() && (!sex.isString() || sex.asText().isBlank())) return Applicability.UNKNOWN;
        var ageUnit=condition.path("ageUnit");
        var lower=condition.path("minAge");
        var upper=condition.path("maxAge");
        if (!validAgeBound(lower) || !validAgeBound(upper)) return Applicability.UNKNOWN;
        boolean ages=lower.isString() || upper.isString();
        if ((!ageUnit.isMissingNode() && !ageUnit.isNull()) != ages
                || (ages && !Set.of("DAYS","MONTHS","YEARS").contains(ageUnit.asText()))
                || lower.asLong(0)>upper.asLong(Long.MAX_VALUE)) return Applicability.UNKNOWN;
        if (condition.path("sex").isString()) {
            if (!config.path("sex").isString() || config.path("sex").asText().isBlank()) return Applicability.UNKNOWN;
            if (!condition.path("sex").asText().equalsIgnoreCase(config.path("sex").asText())) return Applicability.EXCLUDED;
        }
        if (!ages) return sex.isString()?Applicability.MATCH:Applicability.UNKNOWN;
        if (!config.path("birthDate").isString()) return Applicability.UNKNOWN;
        LocalDate birth=LocalDate.parse(config.path("birthDate").asText());
        LocalDate booked=LocalDate.parse(config.path("bookedAt").asText().substring(0,10));
        long age=ChronoUnit.valueOf(ageUnit.asText()).between(birth,booked);
        if (age<0) return Applicability.UNKNOWN;
        return age>=lower.asLong(0) && age<=upper.asLong(Long.MAX_VALUE)
            ?Applicability.MATCH:Applicability.EXCLUDED;
    }

    private static boolean validAgeBound(JsonNode bound) {
        return bound.isMissingNode() || bound.isNull() || (bound.isString() && bound.asText().matches("[0-9]{1,9}"));
    }

    private static boolean supplied(JsonNode node) {
        return !node.isMissingNode() && !node.isNull();
    }
}
