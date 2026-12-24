package com.labbuddy.shared.domain;

import java.time.Instant;
import java.util.*;
import static com.labbuddy.shared.domain.OperationalPolicy.*;

/** Final policy narrowing only. No result from this class grants exercise or assignment. */
public final class EmployeePolicy {
    private EmployeePolicy() {}

    public enum Kind { CEILING, SUBSET, ADD_CHECKS }

    public record Target(Subject subject, UUID membership, String operation) {
        public Target {
            Objects.requireNonNull(subject);
            Objects.requireNonNull(membership);
            if (operation==null || operation.isBlank()) throw new IllegalArgumentException();
        }
    }

    /** Null branch means organization-wide. One immutable row per approved restriction. */
    public record Restriction(UUID id, UUID change, Target target, UUID branch, Period validity,
                              String field, Kind kind, Value value) {
        public Restriction {
            Objects.requireNonNull(id);
            Objects.requireNonNull(change);
            Objects.requireNonNull(target);
            Objects.requireNonNull(validity);
            Objects.requireNonNull(kind);
            if (field==null || field.isBlank()) throw new IllegalArgumentException();
            if (kind==Kind.CEILING) {
                if (!(value instanceof Quantity q) || q.amount().signum()<0) throw new IllegalArgumentException();
            } else if (!(value instanceof Choices c) || c.items().isEmpty() || c.items().stream().anyMatch(String::isBlank))
                throw new IllegalArgumentException();
        }
    }

    public interface Rules extends Validation {
        /** Domain allowlist must verify field, mode, units, alternatives and check identities. */
        boolean supports(Target target, Snapshot baseline, Restriction restriction);
    }
    public record Source(UUID restriction, UUID change, UUID branch, String field) {}
    public record Effective(Target target, Snapshot baseline, Instant checkedAt, Map<String,Value> values,
                            List<Source> sources, Instant nextRestrictionChange) {
        public Effective {
            values=Map.copyOf(values);
            sources=List.copyOf(sources);
        }
    }

    /** Supply the exact scoped history, including future restrictions, from the locked transaction.
     * Event time selects policy revisions. Database time determines live employee restrictions.
     */
    public static Effective resolve(Target target, UUID branch, Instant event, Instant databaseTime,
                                    List<Defaults> defaults, List<OverrideRevision> overrides,
                                    List<Restriction> history, Rules rules) {
        Objects.requireNonNull(databaseTime);
        var baseline=OperationalPolicy.resolve(target.subject,branch,event,defaults,overrides,rules);
        var effective=new HashMap<>(baseline.values());
        var sources=new ArrayList<Source>();
        Instant next=null;
        var seen=new HashSet<UUID>();
        Map<String,Kind> kinds=new HashMap<>();
        for (var r:history.stream().sorted(Comparator.comparing(Restriction::id)).toList()) {
            if (!r.target.equals(target) || (r.branch!=null && !branch.equals(r.branch)))
                throw new Unavailable(Failure.WRONG_SCOPE);
            if (!seen.add(r.id)) throw new Unavailable(Failure.OVERLAP);
            if (databaseTime.isBefore(r.validity.from())) {
                next=earlier(next,r.validity.from());
                continue;
            }
            if (!r.validity.contains(databaseTime)) continue;
            next=earlier(next,r.validity.until());
            var current=effective.get(r.field);
            Kind prior=kinds.putIfAbsent(r.field,r.kind);
            if (current==null || (prior!=null && prior!=r.kind) || !rules.supports(target,baseline,r))
                throw new Unavailable(Failure.INVALID_FIELD);
            effective.put(r.field,narrow(current,r));
            sources.add(new Source(r.id,r.change,r.branch,r.field));
        }
        if (!rules.valid(target.subject,Map.copyOf(effective))) throw new Unavailable(Failure.INVALID_COMBINATION);
        return new Effective(target,baseline,databaseTime,effective,sources,next);
    }

    private static Instant earlier(Instant a, Instant b) {
        return a==null || (b!=null && b.isBefore(a))?b:a;
    }

    private static Value narrow(Value current, Restriction r) {
        if (r.kind==Kind.CEILING && current instanceof Quantity base && r.value instanceof Quantity cap
                && base.unit().equals(cap.unit()))
            return new Quantity(base.amount().min(cap.amount()),base.unit());
        if (!(current instanceof Choices base) || !(r.value instanceof Choices constraint))
            throw new Unavailable(Failure.INVALID_FIELD);
        var items=new HashSet<>(base.items());
        if (r.kind==Kind.SUBSET) items.retainAll(constraint.items());
        else items.addAll(constraint.items());
        if (items.isEmpty()) throw new Unavailable(Failure.INVALID_COMBINATION);
        return new Choices(items);
    }
}
