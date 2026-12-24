package com.labbuddy.identity.domain;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static com.labbuddy.identity.domain.AuthorityDecision.*;
import static com.labbuddy.identity.domain.Delegation.*;
import static org.junit.jupiter.api.Assertions.*;

class AuthorityDecisionTest {
    private final UUID org=UUID.randomUUID(), actor=UUID.randomUUID(), site=UUID.randomUUID(), target=UUID.randomUUID();
    private final Instant now=Instant.parse("2026-01-01T00:00:00Z");
    private final Context ctx=new Context(org,actor,site,now);
    private final Window live=new Window(now,now.plusSeconds(60));
    private final Bounds all=new Bounds(Set.of(),null);
    private final Operation read=new Operation("catalog.read",Scope.EITHER,Tier.R1,true,true);
    private final Operation manage=new Operation("catalog.manage",Scope.ORGANIZATION,Tier.R2,true,false);
    private final Vote one=new Vote(UUID.randomUUID(),true,true,true);
    private final Vote two=new Vote(UUID.randomUUID(),true,true,true);

    private Rule rule(UUID branch, Effect effect, Bounds bounds) {
        return new Rule(org,actor,branch,read.code(),effect,live,bounds);
    }

    @Test void denyPrecedesDirectAndInheritedSourcesInEitherOrder() {
        var wide=rule(null,Effect.ALLOW,all);
        var local=rule(site,Effect.ALLOW,all);
        var deny=rule(site,Effect.DENY,all);
        for (var rows:List.of(List.of(local,wide,deny),List.of(deny,wide,local),
                List.of(local,rule(null,Effect.DENY,all))))
            assertEquals(Result.EXPLICIT_DENY,evaluate(ctx,read,rows,null,null));
        var elsewhere=new Context(org,actor,UUID.randomUUID(),now);
        assertEquals(Result.ALLOW,evaluate(elsewhere,read,List.of(deny,wide),null,null));
        assertEquals(Result.NO_GRANT,evaluate(new Context(UUID.randomUUID(),actor,site,now),read,List.of(wide),null,null));
    }

    @Test void branchCannotPromoteAndManageNeverImpliesRead() {
        var local=new Rule(org,actor,site,manage.code(),Effect.ALLOW,live,all);
        assertEquals(Result.NO_GRANT,evaluate(ctx,manage,List.of(local),null,null));
        assertEquals(Result.NO_GRANT,evaluate(ctx,read,List.of(local),null,null));
        var wide=rule(null,Effect.ALLOW,all);
        assertEquals(Result.NO_GRANT,evaluate(new Context(org,actor,site,live.end()),read,List.of(wide),null,null));
        assertEquals(Result.NO_GRANT,evaluate(ctx,new Operation(read.code(),Scope.EITHER,null,true,true),List.of(wide),null,null));
    }

    @Test void noCombiningPartialGrantsOrIgnoringRestrictions() {
        var small=new Quantity(BigDecimal.ONE,"TEST");
        var large=new Quantity(BigDecimal.TEN,"TEST");
        var local=rule(site,Effect.ALLOW,new Bounds(Set.of(target),small));
        var other=rule(site,Effect.ALLOW,new Bounds(Set.of(actor),large));
        assertEquals(Result.LIMIT_EXCEEDED,evaluate(ctx,read,List.of(local,other),target,large));
        assertEquals(Result.NEEDS_CONTEXT,evaluate(ctx,read,List.of(local),target,null));
        var limit=rule(null,Effect.LIMIT,new Bounds(Set.of(),small));
        assertEquals(Result.NO_GRANT,evaluate(ctx,read,List.of(limit),target,small));
        assertEquals(Result.LIMIT_EXCEEDED,evaluate(ctx,read,List.of(rule(site,Effect.ALLOW,all),limit),target,large));
        assertEquals(Result.ALLOW,evaluate(ctx,read,List.of(local,limit),target,small));
    }

    private Mandate mandate(Action action) {
        return new Mandate(org,actor,target,site,read.code(),action,all,live,Duration.ofMinutes(1));
    }

    @Test void mandatesAreIndependentAndMustCoverEntireDiff() {
        var grant=new Change(target,site,read,Action.GRANT,all,live);
        var relax=new Change(target,site,read,Action.RELAX,all,live,List.of(new RestoredGrant(site,all,live)));
        assertEquals(Result.NO_GRANT,evaluate(ctx,read,List.of(),null,null));
        assertTrue(coversDiff(ctx,List.of(mandate(Action.GRANT)),List.of(grant)));
        assertFalse(coversDiff(ctx,List.of(),List.of(grant)));
        assertFalse(coversDiff(ctx,List.of(mandate(Action.RELAX)),List.of(relax)));
        assertTrue(coversDiff(ctx,List.of(mandate(Action.GRANT),mandate(Action.RELAX)),List.of(relax)));
        for (var bad:List.of(new Change(actor,site,read,Action.GRANT,all,live),
                new Change(target,null,read,Action.GRANT,all,live),
                new Change(target,site,read,Action.GRANT,all,new Window(now,null))))
            assertFalse(coversDiff(ctx,List.of(mandate(Action.GRANT)),List.of(grant,bad)));
        assertFalse(coversDiff(new Context(org,actor,site,live.end()),List.of(mandate(Action.GRANT)),List.of(grant)));
    }

    @Test void relaxationChecksExactRestoredScopeBoundsAndDuration() {
        var low=new Bounds(Set.of(target),new Quantity(BigDecimal.ONE,"TEST"));
        var high=new Bounds(Set.of(target),new Quantity(BigDecimal.TEN,"TEST"));
        var longer=new Window(now,now.plusSeconds(120));
        var relaxMandate=new Mandate(org,actor,target,null,read.code(),Action.RELAX,low,live,Duration.ofMinutes(1));
        var grantNorth=new Mandate(org,actor,target,site,read.code(),Action.GRANT,high,live,Duration.ofMinutes(2));
        var south=UUID.randomUUID();
        var grantSouth=new Mandate(org,actor,target,south,read.code(),Action.GRANT,high,live,Duration.ofMinutes(2));
        var relaxation=new Change(target,null,read,Action.RELAX,low,live,List.of(
            new RestoredGrant(site,high,longer),new RestoredGrant(south,high,longer)));

        assertTrue(coversDiff(ctx,List.of(relaxMandate,grantNorth,grantSouth),List.of(relaxation)));
        assertFalse(coversDiff(ctx,List.of(relaxMandate,grantNorth),List.of(relaxation)));
        assertFalse(coversDiff(ctx,List.of(relaxMandate,grantNorth,grantSouth),
            List.of(new Change(target,null,read,Action.RELAX,low,live))));

        var lowSouth=new Mandate(org,actor,target,south,read.code(),Action.GRANT,low,live,Duration.ofMinutes(2));
        var shortSouth=new Mandate(org,actor,target,south,read.code(),Action.GRANT,high,live,Duration.ofMinutes(1));
        assertFalse(coversDiff(ctx,List.of(relaxMandate,grantNorth,lowSouth,shortSouth),List.of(relaxation)));

        var localRelaxation=new Change(target,site,read,Action.RELAX,low,live,
            List.of(new RestoredGrant(south,high,longer)));
        assertFalse(coversDiff(ctx,List.of(mandate(Action.RELAX),grantSouth),List.of(localRelaxation)));
    }

    @Test void personalRequestsNeedAnIndependentReviewerAndAnExplicitAllowlist() {
        assertFalse(manage.ordinaryOwnerRequest());
        for (Tier tier:Tier.values()) {
            var op=new Operation("synthetic",Scope.BRANCH,tier,true,true);
            assertEquals(tier==Tier.R1 || tier==Tier.R2,op.ordinaryOwnerRequest());
        }
        for (var vote:List.of(new Vote(actor,true,true,true),new Vote(target,true,false,true),new Vote(target,true,true,false)))
            assertEquals(Outcome.INVALID,quorum(Mode.SOLE_ADMIN,Request.ORDINARY_OWNER_GRANT,read,actor,actor,now,live.end(),List.of(vote)));
        assertEquals(Outcome.PENDING,quorum(Mode.SOLE_ADMIN,Request.ORDINARY_OWNER_GRANT,read,actor,actor,now,live.end(),List.of()));
        assertEquals(Outcome.APPROVED,quorum(Mode.SOLE_ADMIN,Request.ORDINARY_OWNER_GRANT,read,actor,actor,now,live.end(),List.of(one)));
        assertEquals(Outcome.INVALID,quorum(Mode.SOLE_ADMIN,Request.ORDINARY_OWNER_GRANT,manage,actor,actor,now,live.end(),List.of(one)));
    }

    @Test void protectedQuorumDoesNotDowngrade() {
        for (var mode:Mode.values()) {
            assertEquals(Outcome.PENDING,quorum(mode,Request.PROTECTED,manage,actor,target,now,live.end(),List.of(one)));
            assertEquals(Outcome.INVALID,quorum(mode,Request.PROTECTED,manage,actor,target,now,live.end(),List.of(one,one)));
            assertEquals(Outcome.APPROVED,quorum(mode,Request.PROTECTED,manage,actor,target,now,live.end(),List.of(one,two)));
            assertEquals(Outcome.EXPIRED,quorum(mode,Request.PROTECTED,manage,actor,target,now,now,List.of(one,two)));
            assertEquals(Outcome.REJECTED,quorum(mode,Request.PROTECTED,manage,actor,target,now,live.end(),
                List.of(one,new Vote(two.person(),false,true,true))));
        }
    }

    @Test void suspensionDoesNotConferRestorationPower() {
        var emergency=new MembershipLifecycle.Evidence(org,target,true,true,true,false,false,false,List.of());
        assertEquals(MembershipLifecycle.Decision.ELIGIBLE,MembershipLifecycle.check(ctx,
            MembershipLifecycle.Transition.SUSPEND,emergency,List.of()));
        assertEquals(MembershipLifecycle.Decision.DENIED,MembershipLifecycle.check(ctx,
            MembershipLifecycle.Transition.REACTIVATE,emergency,List.of()));
        var lastAdmin=new MembershipLifecycle.Evidence(org,target,true,false,true,true,true,true,List.of());
        for (var transition:MembershipLifecycle.Transition.values())
            assertEquals(MembershipLifecycle.Decision.DENIED,MembershipLifecycle.check(ctx,transition,lastAdmin,List.of()));
        var restore=new Change(target,null,manage,Action.GRANT,all,live);
        var reviewed=new MembershipLifecycle.Evidence(org,target,true,true,false,true,true,true,List.of(restore));
        assertEquals(MembershipLifecycle.Decision.MANDATE_REQUIRED,MembershipLifecycle.check(ctx,
            MembershipLifecycle.Transition.REACTIVATE,reviewed,List.of(mandate(Action.GRANT))));
        var scope=new Mandate(org,actor,target,null,manage.code(),Action.GRANT,all,live,null);
        assertEquals(MembershipLifecycle.Decision.ELIGIBLE,MembershipLifecycle.check(ctx,
            MembershipLifecycle.Transition.REACTIVATE,reviewed,List.of(scope)));
    }
}
