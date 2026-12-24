package com.labbuddy.identity.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import static com.labbuddy.identity.domain.AuthorityDecision.*;

/** Checks only the mandate part of a management decision. Inputs are server projections. */
public final class Delegation {
    private Delegation() {}
    public enum Action { GRANT, REVOKE, RESTRICT, RELAX, BIND_ROLE, EDIT_ROLE, BRANCH_ACCESS }
    public record RestoredGrant(UUID branch, Bounds bounds, Window validity) {
        public RestoredGrant {
            Objects.requireNonNull(bounds);
            Objects.requireNonNull(validity);
        }
    }
    public record Change(UUID beneficiary, UUID branch, Operation operation, Action action,
                         Bounds bounds, Window validity, List<RestoredGrant> restoredGrants) {
        public Change {
            Objects.requireNonNull(beneficiary);
            Objects.requireNonNull(action);
            Objects.requireNonNull(bounds);
            Objects.requireNonNull(validity);
            restoredGrants=List.copyOf(restoredGrants);
        }

        public Change(UUID beneficiary, UUID branch, Operation operation, Action action,
                      Bounds bounds, Window validity) {
            this(beneficiary,branch,operation,action,bounds,validity,List.of());
        }
    }
    public record Mandate(UUID org, UUID administrator, UUID target, UUID branch, String code,
                          Action action, Bounds maximum, Window validity, Duration maximumDuration) {
        public Mandate {
            Objects.requireNonNull(maximum);
            Objects.requireNonNull(validity);
            if (maximumDuration!=null && !maximumDuration.isPositive()) throw new IllegalArgumentException();
        }
        boolean covers(Context actor, Change change) {
            if (!actor.organization().equals(org) || !actor.membership().equals(administrator)
                    || !change.beneficiary.equals(target) || !Objects.equals(change.branch,branch)
                    || !change.operation.code().equals(code) || action!=change.action
                    || !validity.active(actor.now()) || !maximum.covers(change.bounds)) return false;
            return maximumDuration==null || (change.validity.end()!=null &&
                Duration.between(change.validity.start(),change.validity.end()).compareTo(maximumDuration)<=0);
        }
    }

    public static boolean coversDiff(Context actor, List<Mandate> mandates, List<Change> diff) {
        return !diff.isEmpty() && diff.stream().allMatch(change -> coveredChange(actor,mandates,change));
    }

    private static boolean coveredChange(Context actor, List<Mandate> mandates, Change change) {
        if (!coveredTuple(actor,mandates,change)) return false;
        if (change.action!=Action.RELAX) return change.restoredGrants.isEmpty();

        // The removed restriction can be narrower or shorter than the right it exposes.
        return !change.restoredGrants.isEmpty() && change.restoredGrants.stream().allMatch(grant ->
            (change.branch==null || change.branch.equals(grant.branch))
                && coveredTuple(actor,mandates,new Change(change.beneficiary,grant.branch,change.operation,
                    Action.GRANT,grant.bounds,grant.validity)));
    }

    private static boolean coveredTuple(Context actor, List<Mandate> mandates, Change change) {
        Operation operation=change.operation;
        return operation!=null && operation.enabled() && operation.tier()!=null
            && !actor.membership().equals(change.beneficiary)
            && (operation.scope()!=Scope.ORGANIZATION || change.branch==null)
            && (operation.scope()!=Scope.BRANCH || change.branch!=null
                || change.action==Action.RESTRICT || change.action==Action.RELAX)
            && mandates.stream().anyMatch(mandate -> mandate.covers(actor,change));
    }

    public enum Mode { STANDARD, SOLE_ADMIN }
    public enum Request { ORDINARY_OWNER_GRANT, ORDINARY_MANDATE, PROTECTED }
    public record Vote(UUID person, boolean approved, boolean authorized, boolean freshMfa) {}
    public enum Outcome { INVALID, PENDING, REJECTED, APPROVED, EXPIRED }

    /** Quorum only. Caller must bind the votes to a locked, current request and exact diff. */
    public static Outcome quorum(Mode mode, Request kind, Operation op, UUID requester, UUID beneficiary,
                                 Instant now, Instant expiry, List<Vote> votes) {
        if (mode==null || kind==null || requester==null || beneficiary==null || op==null
                || !op.enabled() || op.tier()==null) return Outcome.INVALID;
        if (!now.isBefore(expiry)) return Outcome.EXPIRED;
        boolean ordinary=mode==Mode.SOLE_ADMIN && kind!=Request.PROTECTED && op.ordinaryOwnerRequest();
        if (requester.equals(beneficiary) && !ordinary) return Outcome.INVALID;
        int required=ordinary?1:2;
        var reviewers=new java.util.HashSet<UUID>();
        boolean rejected=false;
        for (Vote vote:votes) {
            if (vote.person==null || !vote.authorized || !vote.freshMfa || vote.person.equals(requester)
                    || vote.person.equals(beneficiary) || !reviewers.add(vote.person)) return Outcome.INVALID;
            if (!vote.approved) rejected=true;
        }
        if (rejected) return Outcome.REJECTED;
        return reviewers.size()>=required?Outcome.APPROVED:Outcome.PENDING;
    }
}
