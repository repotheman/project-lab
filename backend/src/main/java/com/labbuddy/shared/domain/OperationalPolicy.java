package com.labbuddy.shared.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

/** Resolves one domain's complete approved history, scoped by the server to one policy subject. */
public final class OperationalPolicy {
    private OperationalPolicy() {}

    public enum Family { TEST_PRICING, DISCOUNT_LIMITS, PAYMENT_METHODS, BILLING_WORKFLOWS,
        REPORT_TEMPLATES, TURNAROUND_TIMES, SPECIMEN_WORKFLOWS, CLINICAL_VERIFICATION }
    public enum Mode { LOCKED, TIGHTEN_ONLY, BOUNDED_REPLACEMENT }
    public enum Failure { MISSING, OVERLAP, WRONG_SCOPE, INVALID_PARENT, INVALID_FIELD, INVALID_COMBINATION }
    public static final class Unavailable extends RuntimeException {
        public final Failure reason;
        Unavailable(Failure reason) { super(reason.name()); this.reason=reason; }
    }

    public record Subject(UUID organization, Family family, UUID resource) {
        public Subject {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(family);
            Objects.requireNonNull(resource);
        }
    }
    public record Period(Instant from, Instant until) {
        public Period {
            if (from==null || (until!=null && !from.isBefore(until))) throw new IllegalArgumentException();
        }
        boolean contains(Instant at) {
            return !at.isBefore(from) && (until==null || at.isBefore(until));
        }
        boolean covers(Period other) {
            return !from.isAfter(other.from) && (until==null || (other.until!=null && !until.isBefore(other.until)));
        }
    }
    public sealed interface Value permits Quantity, Choices, Variant {}
    public record Quantity(BigDecimal amount, String unit) implements Value {
        public Quantity {
            Objects.requireNonNull(amount);
            if (unit==null || unit.isBlank()) throw new IllegalArgumentException();
        }
    }
    public record Choices(Set<String> items) implements Value {
        public Choices { items=Set.copyOf(items); }
    }
    public record Variant(UUID approvedRevision) implements Value {
        public Variant { Objects.requireNonNull(approvedRevision); }
    }
    public record Field(Value value, Mode mode) {
        public Field {
            Objects.requireNonNull(value);
            if (mode==null) mode=Mode.LOCKED;
        }
    }
    public record Defaults(Subject subject, UUID revision, Period period, Map<String,Field> fields) {
        public Defaults {
            Objects.requireNonNull(subject);
            Objects.requireNonNull(revision);
            Objects.requireNonNull(period);
            fields=Map.copyOf(fields);
        }
    }
    public record OverrideRevision(Subject subject, UUID revision, UUID parent, UUID branch, Period period,
                                   Map<String,Value> fields) {
        public OverrideRevision {
            Objects.requireNonNull(subject);
            Objects.requireNonNull(revision);
            Objects.requireNonNull(parent);
            Objects.requireNonNull(branch);
            Objects.requireNonNull(period);
            fields=Map.copyOf(fields);
            if (fields.isEmpty()) throw new IllegalArgumentException();
        }
    }
    public record Snapshot(Subject subject, UUID branch, Instant event, UUID parent, UUID override,
                           Map<String,Value> values) {
        public Snapshot { values=Map.copyOf(values); }
    }

    /** The owning domain must supply its approved schema, bounds and cross-field invariants. */
    public interface Validation {
        Set<String> fields(Subject subject);
        boolean permitted(Defaults base, String field, Value proposed);
        boolean tightens(Defaults base, String field, Value proposed);
        boolean valid(Subject subject, Map<String,Value> values);
    }

    public static Snapshot resolve(Subject subject, UUID branch, Instant event, List<Defaults> defaults,
                                   List<OverrideRevision> overrides, Validation rules) {
        Objects.requireNonNull(branch);
        Objects.requireNonNull(event);
        Defaults base=null;
        for (var candidate:defaults) {
            if (!candidate.subject.equals(subject)) throw new Unavailable(Failure.WRONG_SCOPE);
            if (!candidate.period.contains(event)) continue;
            if (base!=null) throw new Unavailable(Failure.OVERLAP);
            base=candidate;
        }
        if (base==null) throw new Unavailable(Failure.MISSING);
        OverrideRevision selected=null;
        for (var candidate:overrides) {
            if (!candidate.subject.equals(subject) || !candidate.branch.equals(branch))
                throw new Unavailable(Failure.WRONG_SCOPE);
            if (!candidate.period.contains(event)) continue;
            if (selected!=null) throw new Unavailable(Failure.OVERLAP);
            selected=candidate;
        }
        return combine(base,selected,branch,event,rules);
    }

    private static Snapshot combine(Defaults base, OverrideRevision local, UUID branch, Instant event, Validation rules) {
        if (base.fields.isEmpty() || !base.fields.keySet().equals(rules.fields(base.subject)))
            throw new Unavailable(Failure.INVALID_FIELD);
        Map<String,Value> values=new HashMap<>();
        base.fields.forEach((key,field)->values.put(key,field.value));
        if (!rules.valid(base.subject,Map.copyOf(values))) throw new Unavailable(Failure.INVALID_COMBINATION);
        if (local!=null) {
            if (!local.parent.equals(base.revision) || !base.period.covers(local.period))
                throw new Unavailable(Failure.INVALID_PARENT);
            for (var entry:local.fields.entrySet()) {
                String key=entry.getKey();
                Value value=entry.getValue();
                Field field=base.fields.get(key);
                if (field==null || field.mode==Mode.LOCKED || field.value.getClass()!=value.getClass()
                        || (value instanceof Quantity q && !q.unit.equals(((Quantity) field.value).unit))
                        || !rules.permitted(base,key,value)
                        || (field.mode==Mode.TIGHTEN_ONLY && !rules.tightens(base,key,value)))
                    throw new Unavailable(Failure.INVALID_FIELD);
                values.put(key,value);
            }
            if (!rules.valid(base.subject,Map.copyOf(values))) throw new Unavailable(Failure.INVALID_COMBINATION);
        }
        return new Snapshot(base.subject,branch,event,base.revision,local==null?null:local.revision,values);
    }

    /** Validate the complete proposed timeline, including future overrides, before publication. */
    public static void validateTimeline(Subject subject, List<Defaults> defaults,
                                        List<OverrideRevision> overrides, Validation rules) {
        if (defaults.isEmpty()) throw new Unavailable(Failure.MISSING);
        Set<UUID> revisions=new HashSet<>();
        Map<UUID,Defaults> parents=new HashMap<>();
        Period last=null;
        for (var base:defaults.stream().sorted(Comparator.comparing(d->d.period.from)).toList()) {
            if (!base.subject.equals(subject)) throw new Unavailable(Failure.WRONG_SCOPE);
            if (!revisions.add(base.revision) || (last!=null && last.contains(base.period.from)))
                throw new Unavailable(Failure.OVERLAP);
            combine(base,null,null,base.period.from,rules);
            parents.put(base.revision,base);
            last=base.period;
        }
        Map<UUID,Period> branches=new HashMap<>();
        for (var local:overrides.stream().sorted(Comparator.comparing(d->d.period.from)).toList()) {
            if (!local.subject.equals(subject)) throw new Unavailable(Failure.WRONG_SCOPE);
            Period prior=branches.put(local.branch,local.period);
            if (!revisions.add(local.revision) || (prior!=null && prior.contains(local.period.from)))
                throw new Unavailable(Failure.OVERLAP);
            var base=parents.get(local.parent);
            if (base==null) throw new Unavailable(Failure.INVALID_PARENT);
            combine(base,local,local.branch,local.period.from,rules);
        }
    }
}
