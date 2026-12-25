package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static com.labbuddy.catalog.domain.CatalogRules.*;

/** Draft data only. No executable expression, interpretation, tax, price selection or publication. */
public final class CatalogDraft {
    private CatalogDraft() {}

    public enum Kind { NUMERIC, QUALITATIVE, DESCRIPTIVE }
    public record Unit(String code, String label) {
        public Unit { code=required(code); label=required(label); }
    }
    public record Timing(String startEvent,String endEvent,String minutes,String hours) {
        public Timing(String startEvent,String endEvent,String minutes) {
            this(startEvent,endEvent,minutes,null);
        }
        public Timing {
            startEvent=required(startEvent);
            endEvent=required(endEvent);
            if (startEvent.equalsIgnoreCase(endEvent) || (minutes==null)==(hours==null)
                || !(minutes!=null ? minutes : hours).matches("[1-9][0-9]{0,8}"))
                throw new IllegalArgumentException("Invalid draft timing");
        }
    }
    public record Applicability(String sex,String ageUnit,String minAge,String maxAge) {
        public Applicability {
            if (sex!=null) sex=required(sex);
            boolean ages=minAge!=null || maxAge!=null;
            if ((!ages && sex==null) || ages!=(ageUnit!=null)
                    || (ages && !Set.of("DAYS","MONTHS","YEARS").contains(ageUnit)))
                throw new IllegalArgumentException("Incomplete applicability");
            if ((minAge!=null && !minAge.matches("[0-9]{1,9}")) || (maxAge!=null && !maxAge.matches("[0-9]{1,9}"))
                    || (minAge!=null && maxAge!=null && Integer.parseInt(minAge)>Integer.parseInt(maxAge)))
                throw new IllegalArgumentException("Invalid age bounds");
        }
    }
    /** Draft metadata only. Never interpreted as a patient match. */
    public record Range(String criteria, String display, BigDecimal lower, Boolean includeLower,
                        BigDecimal upper, Boolean includeUpper, String criticalReviewNote,
                        String purpose, Applicability applicability, String qualitativeValue) {
        public Range(String criteria,String display,BigDecimal lower,Boolean includeLower,
                     BigDecimal upper,Boolean includeUpper,String note) {
            this(criteria,display,lower,includeLower,upper,includeUpper,note,null,null,null);
        }
        public Range(String criteria,String display,BigDecimal lower,Boolean includeLower,
                     BigDecimal upper,Boolean includeUpper,String note,String purpose,Applicability applicability) {
            this(criteria,display,lower,includeLower,upper,includeUpper,note,purpose,applicability,null);
        }
        public Range {
            if (purpose!=null && !Set.of("REFERENCE","CRITICAL").contains(purpose))
                throw new IllegalArgumentException("Unknown band purpose");
            if (qualitativeValue!=null) qualitativeValue=required(qualitativeValue);
            criteria=required(criteria);
            display=required(display);
            if ((lower==null)!=(includeLower==null) || (upper==null)!=(includeUpper==null))
                throw new IllegalArgumentException("Specify each supplied boundary explicitly");
            if (lower!=null && upper!=null && (lower.compareTo(upper)>0 ||
                (lower.compareTo(upper)==0 && !(includeLower && includeUpper))))
                throw new IllegalArgumentException("Empty interval");
        }
    }
    public record Parameter(String code, String label, Kind kind, Unit unit,
                            List<String> options, List<Range> ranges, String formula, UUID sourceRevision,
                            String shortName, String reportLabel, Integer decimalPlaces, UUID referenceSourceRevision) {
        public Parameter(String code,String label,Kind kind,Unit unit,List<String> options,List<Range> ranges) {
            this(code,label,kind,unit,options,ranges,null);
        }
        public Parameter(String code,String label,Kind kind,Unit unit,List<String> options,List<Range> ranges,String formula) {
            this(code,label,kind,unit,options,ranges,formula,null,null,null,null,null);
        }
        public Parameter(String code,String label,Kind kind,Unit unit,List<String> options,List<Range> ranges,
                         String formula,UUID sourceRevision,String shortName,String reportLabel,Integer decimalPlaces) {
            this(code,label,kind,unit,options,ranges,formula,sourceRevision,shortName,reportLabel,decimalPlaces,null);
        }
        public Parameter {
            if (formula!=null && (kind!=Kind.NUMERIC || unit==null || formula.isBlank()))
                throw new IllegalArgumentException("Formula requires numeric output with explicit unit");
            code=identifier(code);
            label=required(label);
            if ((shortName!=null && (shortName.isBlank() || shortName.length()>64))
                || (reportLabel!=null && (reportLabel.isBlank() || reportLabel.length()>160)))
                throw new IllegalArgumentException("Invalid parameter labels");
            if (decimalPlaces!=null && (kind!=Kind.NUMERIC || decimalPlaces<0 || decimalPlaces>18))
                throw new IllegalArgumentException("Invalid numeric display precision");
            Objects.requireNonNull(kind);
            options=options.stream().map(CatalogDraft::required).toList();
            ranges=List.copyOf(ranges);
            if ((kind==Kind.QUALITATIVE)!=(!options.isEmpty()) || new HashSet<>(options).size()!=options.size())
                throw new IllegalArgumentException("Invalid options");
            if (kind!=Kind.NUMERIC && ranges.stream().anyMatch(r->r.lower!=null || r.upper!=null))
                throw new IllegalArgumentException("Numeric bounds require a numeric parameter");
            for (Range range : ranges) {
                if (range.qualitativeValue!=null && (kind!=Kind.QUALITATIVE || !options.contains(range.qualitativeValue)))
                    throw new IllegalArgumentException("Reference value must be an allowed qualitative option");
            }
        }
    }
    public record Specimen(String material, String instructions, String container, String quantity, String quantityUnit,
                           String handling, UUID sourceRevision, UUID containerSourceRevision) {
        public Specimen(String material,String instructions,String container,String quantity,String quantityUnit,
                        String handling,UUID sourceRevision) {
            this(material,instructions,container,quantity,quantityUnit,handling,sourceRevision,null);
        }
        public Specimen(String material,String instructions,String container,String quantity,String quantityUnit) {
            this(material,instructions,container,quantity,quantityUnit,null,null,null);
        }
        public Specimen(String material,String instructions) { this(material,instructions,null,null,null); }
        public Specimen {
            material=required(material);
            if (handling!=null) handling=required(handling);
            if (container!=null) container=required(container);
            if ((quantity==null)!=(quantityUnit==null)) throw new IllegalArgumentException("Incomplete quantity");
            if (quantity!=null) {
                quantityUnit=required(quantityUnit);
                if (!quantity.matches("[0-9]+(?:[.][0-9]+)?") || new BigDecimal(quantity).signum()<=0)
                    throw new IllegalArgumentException("Invalid quantity");
            }
        }
    }
    public record Definition(String name, UUID department, List<Parameter> parameters,
                             List<Specimen> specimens, String turnaroundReviewNote, Timing timing,
                             String shortName, String reportLabel) {
        public Definition(String name,UUID department,List<Parameter> parameters,List<Specimen> specimens,String note) {
            this(name,department,parameters,specimens,note,null,null,null);
        }
        public Optional<FormulaPlan> compile(UUID org,UUID revision) {
            if (parameters.stream().noneMatch(p->p.formula!=null)) return Optional.empty();
            var scope=new FormulaPlan.Scope(org,revision);
            var symbols=parameters.stream().filter(p->p.kind!=Kind.NUMERIC || p.unit!=null)
                .map(p->new FormulaPlan.Parameter(UUID.nameUUIDFromBytes((org+"/"+revision+"/"+p.code)
                    .getBytes(java.nio.charset.StandardCharsets.UTF_8)),p.code,
                    p.formula!=null?FormulaPlan.Kind.CALCULATED:switch (p.kind) {
                        case NUMERIC -> FormulaPlan.Kind.NUMERIC;
                        case DESCRIPTIVE -> FormulaPlan.Kind.TEXT;
                        case QUALITATIVE -> FormulaPlan.Kind.QUALITATIVE;
                    },p.unit==null?null:p.unit.code,p.formula)).toList();
            return Optional.of(FormulaPlan.compile(scope,symbols));
        }
        public Definition {
            if (shortName!=null) shortName=required(shortName);
            if (reportLabel!=null) reportLabel=required(reportLabel);
            if ((shortName!=null && shortName.length()>64) || (reportLabel!=null && reportLabel.length()>160))
                throw new IllegalArgumentException("Label too long");
            name=required(name);
            if (!validTestName(name)) throw new IllegalArgumentException("Invalid test name");
            Objects.requireNonNull(department);
            parameters=List.copyOf(parameters);
            specimens=List.copyOf(specimens);
            if (parameters.stream().map(Parameter::code).distinct().count()!=parameters.size())
                throw new IllegalArgumentException("Repeated parameter code");
        }
    }

    public record Entry(UUID definitionRevision, BigDecimal amount) {
        public Entry {
            Objects.requireNonNull(definitionRevision);
            Objects.requireNonNull(amount);
            if (amount.signum()<0) throw new IllegalArgumentException("Negative price");
        }
    }
    public record PriceList(String currency, Instant effectiveFrom, Instant effectiveUntil, List<Entry> entries) {
        public PriceList {
            currency=required(currency);
            Objects.requireNonNull(effectiveFrom);
            if (effectiveUntil!=null && !effectiveFrom.isBefore(effectiveUntil))
                throw new IllegalArgumentException("Invalid proposed period");
            entries=List.copyOf(entries);
            if (entries.stream().map(Entry::definitionRevision).distinct().count()!=entries.size())
                throw new IllegalArgumentException("Repeated definition revision");
        }
    }
    private static String required(String value) {
        if (value==null || value.isBlank()) throw new IllegalArgumentException("Required value");
        return value.strip();
    }
    private static String identifier(String value) {
        String result=required(value).toUpperCase(Locale.ROOT);
        if (!CODE_PATTERN.matcher(result).matches()) throw new IllegalArgumentException("Invalid code");
        return result;
    }
}
