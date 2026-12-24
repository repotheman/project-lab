package com.labbuddy.identity.domain;

import java.time.Instant;
import java.util.*;
import static com.labbuddy.identity.domain.AuthorityDecision.*;
import static com.labbuddy.identity.domain.Delegation.*;

/** Necessary checks for legacy role code edits. Does not grant authority or approve a change. */
public final class SharedRoleReview {
    private SharedRoleReview() {}

    public record Binding(UUID membership, UUID branch) {
        public Binding { Objects.requireNonNull(membership); }
    }

    public record Impact(UUID organization, UUID role, long authorityVersion, List<String> before,
                         List<String> after, List<Binding> bindings) {
        public Impact {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(role);
            before=List.copyOf(new TreeSet<>(before));
            after=List.copyOf(new TreeSet<>(after));
            bindings=List.copyOf(bindings);
        }
        public List<String> added() { return after.stream().filter(c->!before.contains(c)).toList(); }
        public List<String> removed() { return before.stream().filter(c->!after.contains(c)).toList(); }
    }

    // Each interval represents uninterrupted effective capacity for one verified person,
    // already intersected with eligibility, restrictions and all required branch coverage.
    public enum Capacity { ADMINISTRATOR, CUSTODIAN }
    public record Tenure(UUID organization, UUID person, Capacity capacity, Window validity) {
        public Tenure {
            Objects.requireNonNull(person);
            Objects.requireNonNull(validity);
            Objects.requireNonNull(capacity);
            Objects.requireNonNull(organization);
        }
    }

    public static boolean continuous(Context actor, List<Tenure> after) {
        for (var capacity:Capacity.values()) {
            Instant through=actor.now();
            var windows=after.stream().filter(t->t.capacity==capacity && actor.organization().equals(t.organization))
                .map(Tenure::validity).sorted(Comparator.comparing(Window::start)).toList();
            for (var window:windows) {
                if (window.start().isAfter(through)) return false;
                if (window.end()==null) {
                    through=null;
                    break;
                }
                if (window.end().isAfter(through)) through=window.end();
            }
            if (through!=null) return false;
        }
        return true;
    }

    /** Server projections only. Unbound roles require separate governance and cannot pass vacuously. */
    public static boolean coversSourceChanges(Context actor, Impact reviewed, Impact current,
            Map<UUID,UUID> verifiedPeople, Map<String,Operation> registry, List<Mandate> mandates) {
        if (current==null || !current.equals(reviewed) || !actor.organization().equals(current.organization)
                || current.bindings.isEmpty() || current.before.equals(current.after)) return false;
        UUID issuer=verifiedPeople.get(actor.membership());
        if (issuer==null) return false;
        var added=current.added();
        var removed=current.removed();
        var unrestricted=new Bounds(Set.of(),null);
        var validity=new Window(actor.now(),null);
        for (var target:current.bindings) {
            UUID person=verifiedPeople.get(target.membership);
            if (person==null || issuer.equals(person)) return false;
            for (var action:List.of(Action.GRANT,Action.REVOKE)) {
                for (String code:action==Action.GRANT?added:removed) {
                    var op=registry.get(code);
                    if (op==null || !code.equals(op.code())) return false;
                    var change=new Change(target.membership,target.branch,op,action,unrestricted,validity);
                    var edit=new Change(target.membership,target.branch,op,Action.EDIT_ROLE,unrestricted,validity);
                    if (!Delegation.coversDiff(actor,mandates,List.of(edit,change))) return false;
                }
            }
        }
        return true;
    }
}
