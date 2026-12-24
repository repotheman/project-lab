package com.labbuddy.identity.domain;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static com.labbuddy.identity.domain.AccessReview.*;
import static com.labbuddy.identity.domain.Delegation.*;
import static com.labbuddy.identity.domain.AuthorityDecision.Operation;
import static com.labbuddy.identity.domain.AuthorityDecision.Scope;
import static com.labbuddy.identity.domain.AuthorityDecision.Tier;

class AccessReviewTest {
    private final UUID org=UUID.randomUUID(), change=UUID.randomUUID(), owner=UUID.randomUUID(),
        branch=UUID.randomUUID(), staff=UUID.randomUUID(), first=UUID.randomUUID(), second=UUID.randomUUID();
    private final Instant now=Instant.parse("2026-12-01T12:00:00Z");
    private final Operation op=new Operation("patient.read",Scope.BRANCH,Tier.R1,true,true);
    private final Snapshot protectedRequest=snapshot(Request.PROTECTED,owner,staff,op,1,"a");
    private final Snapshot ordinary=snapshot(Request.ORDINARY_OWNER_GRANT,owner,owner,op,1,"a");

    private Snapshot snapshot(Request kind, UUID actor, UUID target, Operation operation, long version, String diff) {
        return new Snapshot(org,change,actor,target,branch,operation,kind,Mode.SOLE_ADMIN,owner,
            version,2,3,diff,now.plusSeconds(120));
    }

    private Evidence vote(Snapshot request, UUID person, boolean approve, Capacity role) {
        return new Evidence(request,person,approve,now,now.plusSeconds(60),
            new Authority(org,person,branch,op.code(),request.category(),role,now.plusSeconds(100)));
    }

    private Result check(Snapshot request, Evidence incoming, Evidence... earlier) {
        return evaluate(State.PENDING,request,request,now,List.of(earlier),incoming);
    }

    @Test void protectedEvenWhenOwnerEligibleCodeAndSoleAdmin() {
        var a=vote(protectedRequest,first,true,Capacity.CUSTODIAN);
        var b=vote(protectedRequest,second,true,Capacity.CUSTODIAN);
        assertEquals(Result.PENDING,check(protectedRequest,a));
        assertEquals(Result.READY,check(protectedRequest,b,a));
        assertEquals(Result.INVALID,check(protectedRequest,a,a));
        assertEquals(Result.INVALID,check(protectedRequest,b,a,b));
        assertEquals(Result.INVALID,check(protectedRequest,vote(protectedRequest,second,true,Capacity.REVIEWER),a));
        for (UUID conflict:List.of(owner,staff))
            assertEquals(Result.INVALID,check(protectedRequest,vote(protectedRequest,conflict,true,Capacity.CUSTODIAN),a));
        var no=vote(protectedRequest,second,false,Capacity.CUSTODIAN);
        assertEquals(Result.REJECTED,check(protectedRequest,no,a));
        assertEquals(Result.INVALID,check(protectedRequest,a,no));
        for (State terminal:State.values()) if (terminal!=State.PENDING)
            assertEquals(Result.INVALID,evaluate(terminal,protectedRequest,protectedRequest,now,List.of(a),b));
    }

    @Test void soleOwnerExceptionRequiresExactEligiblePersonAndCode() {
        var yes=vote(ordinary,first,true,Capacity.REVIEWER);
        assertEquals(Result.READY,check(ordinary,yes));
        assertEquals(Result.INVALID,check(ordinary,vote(ordinary,owner,true,Capacity.REVIEWER)));
        for (Snapshot bad:List.of(snapshot(ordinary.category(),staff,staff,op,1,"a"),
                snapshot(ordinary.category(),owner,staff,op,1,"a"),
                snapshot(ordinary.category(),owner,owner,new Operation(op.code(),Scope.BRANCH,Tier.R3,true,true),1,"a"),
                snapshot(ordinary.category(),owner,owner,new Operation(op.code(),Scope.BRANCH,Tier.R1,true,false),1,"a")))
            assertEquals(Result.INVALID,check(bad,vote(bad,first,true,Capacity.REVIEWER)));
    }

    @Test void changedDiffOrRevisionRequiresFreshReview() {
        var yes=vote(ordinary,first,true,Capacity.REVIEWER);
        for (Snapshot altered:List.of(snapshot(ordinary.category(),owner,owner,op,2,"a"),
                snapshot(ordinary.category(),owner,owner,op,1,"b"))) {
            assertEquals(Result.STALE,evaluate(State.PENDING,ordinary,altered,now,List.of(),yes));
            assertEquals(Result.INVALID,check(altered,yes));
        }
        assertEquals(Result.EXPIRED,evaluate(State.PENDING,ordinary,ordinary,ordinary.expires(),List.of(),yes));
    }

    @Test void ordinaryOwnerGrantCannotUseOrganizationScopeEvenForDualScopeCode() {
        var wide=new Snapshot(org,change,owner,owner,null,
            new Operation(op.code(),Scope.EITHER,Tier.R1,true,true),Request.ORDINARY_OWNER_GRANT,
            Mode.SOLE_ADMIN,owner,1,2,3,"a",now.plusSeconds(120));
        var authority=new Authority(org,first,null,op.code(),wide.category(),Capacity.REVIEWER,now.plusSeconds(100));
        var evidence=new Evidence(wide,first,true,now,now.plusSeconds(60),authority);
        assertEquals(Result.INVALID,check(wide,evidence));
    }

    @Test void revalidateEarlierVoteAtDecisionTime() {
        var a=vote(protectedRequest,first,true,Capacity.CUSTODIAN);
        var b=vote(protectedRequest,second,true,Capacity.CUSTODIAN);
        var fresh=new Evidence(protectedRequest,second,true,a.mfaExpires(),now.plusSeconds(110),b.authority());
        assertEquals(Result.INVALID,evaluate(State.PENDING,protectedRequest,protectedRequest,a.mfaExpires(),List.of(a),fresh));
        for (Authority invalid:List.of(
                new Authority(staff,first,branch,op.code(),Request.PROTECTED,Capacity.CUSTODIAN,a.mfaExpires()),
                new Authority(org,first,null,op.code(),Request.PROTECTED,Capacity.CUSTODIAN,a.mfaExpires()),
                new Authority(org,second,branch,op.code(),Request.PROTECTED,Capacity.CUSTODIAN,a.mfaExpires()),
                new Authority(org,first,branch,op.code(),Request.PROTECTED,Capacity.CUSTODIAN,now)))
            assertEquals(Result.INVALID,check(protectedRequest,b,
                new Evidence(protectedRequest,first,true,now,a.mfaExpires(),invalid)));
    }
}
