package com.labbuddy.identity.domain;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.identity.domain.AuthorityDecision.*;
import static com.labbuddy.identity.domain.Delegation.*;
import static com.labbuddy.identity.domain.SharedRoleReview.*;

class SharedRoleReviewTest {
    private final UUID org=UUID.randomUUID(), actor=UUID.randomUUID(), member=UUID.randomUUID(),
        branch=UUID.randomUUID(), role=UUID.randomUUID(), person=UUID.randomUUID();
    private final Instant now=Instant.EPOCH;
    private final Context ctx=new Context(org,actor,branch,now);
    private final Window open=new Window(now,null);
    private final Map<UUID,UUID> people=Map.of(actor,person,member,UUID.randomUUID());
    private final Impact edit=new Impact(org,role,3,List.of("old"),List.of("new"),
        List.of(new Binding(member,branch),new Binding(member,null)));
    private final Map<String,Operation> ops=Map.of("old",new Operation("old",Scope.EITHER,Tier.R2,true,false),
        "new",new Operation("new",Scope.EITHER,Tier.R2,true,false));

    private Mandate mandate(UUID site, String code, Action action) {
        return new Mandate(org,actor,member,site,code,action,new Bounds(Set.of(),null),open,null);
    }

    @Test void everySourceAndDirectionNeedsIndependentCoverage() {
        var all=List.of(mandate(null,"new",Action.GRANT),mandate(branch,"new",Action.GRANT),
            mandate(null,"old",Action.REVOKE),mandate(branch,"old",Action.REVOKE),
            mandate(null,"old",Action.EDIT_ROLE),mandate(branch,"old",Action.EDIT_ROLE),
            mandate(null,"new",Action.EDIT_ROLE),mandate(branch,"new",Action.EDIT_ROLE));
        assertTrue(coversSourceChanges(ctx,edit,edit,people,ops,all));
        for (var missing:all)
            assertFalse(coversSourceChanges(ctx,edit,edit,people,ops,all.stream().filter(m->m!=missing).toList()));
        assertFalse(coversSourceChanges(ctx,edit,edit,Map.of(actor,person,member,person),ops,all));
        assertFalse(coversSourceChanges(ctx,edit,edit,Map.of(actor,person),ops,all));
        assertFalse(coversSourceChanges(ctx,edit,edit,people,Map.of(),all));
        var wrongScope=new Operation("new",Scope.BRANCH,Tier.R2,true,false);
        assertFalse(coversSourceChanges(ctx,edit,edit,people,Map.of("new",wrongScope,"old",ops.get("old")),all));
        var unbound=new Impact(org,role,3,edit.before(),edit.after(),List.of());
        assertFalse(coversSourceChanges(ctx,unbound,unbound,people,ops,all));
        var unchanged=new Impact(org,role,3,edit.before(),edit.before(),edit.bindings());
        assertFalse(coversSourceChanges(ctx,unchanged,unchanged,people,ops,all));
        var stale=new Impact(org,role,4,edit.before(),edit.after(),edit.bindings());
        assertFalse(coversSourceChanges(ctx,edit,stale,people,ops,all));
        assertFalse(coversSourceChanges(new Context(UUID.randomUUID(),actor,branch,now),edit,edit,people,ops,all));
        var limited=new ArrayList<>(all);
        limited.set(0,new Mandate(org,actor,member,null,"new",Action.GRANT,new Bounds(Set.of(),null),open,Duration.ofDays(1)));
        assertFalse(coversSourceChanges(ctx,edit,edit,people,ops,limited));
        limited.set(0,new Mandate(org,actor,member,null,"new",Action.GRANT,
            new Bounds(Set.of(UUID.randomUUID()),null),open,null));
        assertFalse(coversSourceChanges(ctx,edit,edit,people,ops,limited));
        limited.set(0,new Mandate(org,actor,member,null,"new",Action.GRANT,
            new Bounds(Set.of(),null),new Window(now.minusSeconds(60),now),null));
        assertFalse(coversSourceChanges(ctx,edit,edit,people,ops,limited));
    }

    @Test void scheduledSuccessionMustCoverBothCapacitiesWithoutGaps() {
        Instant edge=now.plusSeconds(60);
        var admin=new Tenure(org,person,Capacity.ADMINISTRATOR,new Window(now,edge));
        var custodian=new Tenure(org,person,Capacity.CUSTODIAN,open);
        var next=new Tenure(org,member,Capacity.ADMINISTRATOR,new Window(edge,null));
        assertTrue(continuous(ctx,List.of(next,custodian,admin)));
        assertFalse(continuous(ctx,List.of(next,admin)));
        assertFalse(continuous(ctx,List.of(admin,custodian)));
        assertFalse(continuous(ctx,List.of(admin,custodian,new Tenure(UUID.randomUUID(),member,Capacity.ADMINISTRATOR,open))));
        assertFalse(continuous(ctx,List.of(admin,custodian,
            new Tenure(org,member,Capacity.ADMINISTRATOR,new Window(edge.plusNanos(1),null)))));
    }
}
