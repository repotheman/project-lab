package com.labbuddy.identity.domain;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import static com.labbuddy.identity.domain.Delegation.*;
import static com.labbuddy.identity.domain.AuthorityDecision.*;

/**
 * Candidate single-operation review. Inputs must be rebuilt from locked records,
 * including independently verified person IDs (never login or membership IDs).
 * READY requires atomic application and audit before persisting APPLIED.
 */
public final class AccessReview {
    private AccessReview() {}

    public enum State { PENDING, APPLIED, EXPIRED, REJECTED, STALE }
    public enum Result { INVALID, PENDING, READY, EXPIRED, REJECTED, STALE }
    public enum Capacity { REVIEWER, CUSTODIAN }

    public record Snapshot(UUID organization, UUID change, UUID requester, UUID beneficiary,
                           UUID branch, Operation operation, Request category, Mode mode, UUID soleAdmin,
                           long authorityVersion, long policyVersion, long resourceVersion,
                           String normalizedDiff, Instant expires) {
        public Snapshot {
            Objects.requireNonNull(organization);
            Objects.requireNonNull(change);
            Objects.requireNonNull(requester);
            Objects.requireNonNull(beneficiary);
            Objects.requireNonNull(operation);
            Objects.requireNonNull(category);
            Objects.requireNonNull(mode);
            Objects.requireNonNull(expires);
            if (authorityVersion<0 || policyVersion<0 || resourceVersion<0 ||
                    Objects.requireNonNull(normalizedDiff).isBlank()) throw new IllegalArgumentException();
        }

        private boolean valid() {
            if ((mode==Mode.SOLE_ADMIN)!=(soleAdmin!=null)
                    || (operation.scope()==Scope.BRANCH && branch==null)
                    || (operation.scope()==Scope.ORGANIZATION && branch!=null)) return false;
            if (category==Request.PROTECTED) return true;
            return mode==Mode.SOLE_ADMIN && requester.equals(soleAdmin) && operation.ordinaryOwnerRequest()
                && (category!=Request.ORDINARY_OWNER_GRANT || (branch!=null && beneficiary.equals(soleAdmin)));
        }
    }

    /** Authority is reloaded for each vote, including earlier votes. Null branch is exact. */
    public record Authority(UUID organization, UUID person, UUID branch, String code, Request category,
                            Capacity capacity, Instant validUntil) {}
    public record Evidence(Snapshot reviewed, UUID person, boolean approve, Instant verifiedAt,
                           Instant mfaExpires, Authority authority) {
        private Vote verify(Snapshot expected, Instant now) {
            if (!expected.equals(reviewed) || authority==null || person==null
                    || !person.equals(authority.person) || !expected.organization.equals(authority.organization)
                    || !Objects.equals(expected.branch,authority.branch)
                    || !expected.operation.code().equals(authority.code)
                    || expected.category!=authority.category
                    || authority.capacity!=(expected.category==Request.PROTECTED ? Capacity.CUSTODIAN : Capacity.REVIEWER)
                    || authority.validUntil==null || !now.isBefore(authority.validUntil)
                    || verifiedAt==null || now.isBefore(verifiedAt) || mfaExpires==null
                    || !now.isBefore(mfaExpires)) return null;
            return new Vote(person,approve,true,true);
        }
    }

    public static Result evaluate(State state, Snapshot pending, Snapshot current, Instant databaseTime,
                                  List<Evidence> previous, Evidence incoming) {
        if (state!=State.PENDING || pending==null || databaseTime==null || !pending.valid()
                || previous==null || incoming==null) return Result.INVALID;
        if (!databaseTime.isBefore(pending.expires)) return Result.EXPIRED;
        if (!pending.equals(current)) return Result.STALE;
        var votes=new ArrayList<Vote>();
        for (Evidence evidence:previous) {
            Vote vote=evidence==null ? null : evidence.verify(pending,databaseTime);
            if (vote==null || !vote.approved()) return Result.INVALID;
            votes.add(vote);
            if (decision(pending,databaseTime,votes)!=Outcome.PENDING) return Result.INVALID;
        }
        Vote next=incoming.verify(pending,databaseTime);
        if (next==null) return Result.INVALID;
        votes.add(next);
        return switch (decision(pending,databaseTime,votes)) {
            case APPROVED -> Result.READY;
            case REJECTED -> Result.REJECTED;
            case PENDING -> Result.PENDING;
            case INVALID -> Result.INVALID;
            case EXPIRED -> Result.EXPIRED;
        };
    }

    private static Outcome decision(Snapshot s, Instant now, List<Vote> votes) {
        return Delegation.quorum(s.mode,s.category,s.operation,s.requester,s.beneficiary,now,s.expires,votes);
    }
}
