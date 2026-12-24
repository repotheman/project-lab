package com.labbuddy.identity.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Candidate entitlement evaluation only. The caller must first authenticate the
 * ticket and load live, same-transaction records. This is not a domain approval.
 */
public final class AuthorityDecision {
    private AuthorityDecision() {}

    public enum Tier { R1, R2, R3, R4 }
    public enum Scope { BRANCH, ORGANIZATION, EITHER }
    public enum Effect { ALLOW, DENY, LIMIT }
    public enum Result { ALLOW, NO_GRANT, EXPLICIT_DENY, INVALID_SCOPE, LIMIT_EXCEEDED, NEEDS_CONTEXT }
    public record Operation(String code, Scope scope, Tier tier, boolean enabled, boolean ownerRequest) {
        public Operation {
            Objects.requireNonNull(scope);
            if (Objects.requireNonNull(code).isBlank()) throw new IllegalArgumentException();
        }
        public boolean ordinaryOwnerRequest() {
            return enabled && ownerRequest && (tier==Tier.R1 || tier==Tier.R2);
        }
    }
    public record Context(UUID organization, UUID membership, UUID branch, Instant now) {
        public Context {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(membership);
            Objects.requireNonNull(branch);
            Objects.requireNonNull(now);
        }
    }
    public record Window(Instant start, Instant end) {
        public Window {
            Objects.requireNonNull(start);
            if (end!=null && !end.isAfter(start)) throw new IllegalArgumentException();
        }
        public boolean active(Instant now) {
            return !now.isBefore(start) && (end==null || now.isBefore(end));
        }
    }

    public record Quantity(BigDecimal value, String unit) {
        public Quantity {
            if (Objects.requireNonNull(value).signum()<0 || Objects.requireNonNull(unit).isBlank())
                throw new IllegalArgumentException();
        }
        boolean covers(Quantity other) {
            return unit.equals(other.unit) && value.compareTo(other.value)>=0;
        }
    }
    public record Bounds(Set<UUID> resources, Quantity ceiling) {
        public Bounds {
            resources=Set.copyOf(resources);
        }
        // Empty resource set denotes unrestricted. Never construct from an empty intersection.
        boolean covers(Bounds requested) {
            return (resources.isEmpty() || (!requested.resources.isEmpty() && resources.containsAll(requested.resources)))
                && (ceiling==null || (requested.ceiling!=null && ceiling.covers(requested.ceiling)));
        }
        Result evaluate(UUID resource, Quantity amount) {
            if (!resources.isEmpty() && resource!=null && !resources.contains(resource)) return Result.LIMIT_EXCEEDED;
            if (ceiling!=null && amount!=null && !ceiling.covers(amount)) return Result.LIMIT_EXCEEDED;
            if ((!resources.isEmpty() && resource==null) || (ceiling!=null && amount==null)) return Result.NEEDS_CONTEXT;
            return Result.ALLOW;
        }
    }
    /** Null branch means organization scope. Role and individual sources share this projection. */
    public record Rule(UUID org, UUID member, UUID branch, String code, Effect effect, Window validity, Bounds bounds) {
        public Rule {
            Objects.requireNonNull(effect);
            Objects.requireNonNull(bounds);
            Objects.requireNonNull(validity);
            if (effect==Effect.LIMIT && bounds.ceiling()==null && bounds.resources().isEmpty())
                throw new IllegalArgumentException("Empty limit");
            if (effect==Effect.DENY && (bounds.ceiling()!=null || !bounds.resources().isEmpty()))
                throw new IllegalArgumentException("A denial applies to the whole code at its scope");
        }
    }

    public static Result evaluate(Context ctx, Operation op, List<Rule> rules, UUID resource, Quantity amount) {
        if (op==null || !op.enabled || op.tier==null) return Result.NO_GRANT;
        boolean invalid=false, denied=false, allowed=false, incomplete=false, matched=false, limited=false, missing=false;
        for (Rule r:rules) {
            if (!ctx.organization.equals(r.org) || !ctx.membership.equals(r.member) || !op.code.equals(r.code)
                    || !r.validity.active(ctx.now) || (r.branch!=null && !ctx.branch.equals(r.branch))) continue;
            if (r.effect==Effect.ALLOW) {
                if ((op.scope==Scope.ORGANIZATION && r.branch!=null)
                        || (op.scope==Scope.BRANCH && r.branch==null)) continue;
                matched=true;
                Result result=r.bounds.evaluate(resource,amount);
                allowed |= result==Result.ALLOW;
                incomplete |= result==Result.NEEDS_CONTEXT;
            } else {
                if (op.scope==Scope.ORGANIZATION && r.branch!=null) invalid=true;
                if (r.effect==Effect.DENY) denied=true;
                Result result=r.bounds.evaluate(resource,amount);
                limited |= result==Result.LIMIT_EXCEEDED;
                missing |= result==Result.NEEDS_CONTEXT;
            }
        }
        if (invalid) return Result.INVALID_SCOPE;
        if (denied) return Result.EXPLICIT_DENY;
        if (!matched) return Result.NO_GRANT;
        if (limited || (!allowed && !incomplete)) return Result.LIMIT_EXCEEDED;
        return allowed && !missing ? Result.ALLOW : Result.NEEDS_CONTEXT;
    }
}
