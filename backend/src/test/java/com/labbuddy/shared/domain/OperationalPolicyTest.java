package com.labbuddy.shared.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import static com.labbuddy.shared.domain.OperationalPolicy.*;
import static org.junit.jupiter.api.Assertions.*;

class OperationalPolicyTest {
    private final UUID org=UUID.randomUUID(), branch=UUID.randomUUID(), resource=UUID.randomUUID();
    private final Instant start=Instant.EPOCH, end=start.plusSeconds(20);
    private final Period whole=new Period(start,end);
    private final Subject subject=new Subject(org,Family.PAYMENT_METHODS,resource);
    private final Choices all=new Choices(Set.of("A","B")), one=new Choices(Set.of("A"));
    private final Validation synthetic=new Validation() {
        public Set<String> fields(Subject s) { return Set.of("items","limit","fixed"); }
        public boolean permitted(Defaults d,String key,Value value) {
            return !(value instanceof Quantity q) || q.amount().compareTo(BigDecimal.TEN)<=0;
        }
        public boolean tightens(Defaults d,String key,Value value) {
            return value instanceof Choices c && ((Choices)d.fields().get(key).value()).items().containsAll(c.items());
        }
        public boolean valid(Subject s,Map<String,Value> values) {
            return !((Choices)values.get("items")).items().isEmpty();
        }
    };
    private Defaults base(Subject s, Period period) {
        return new Defaults(s,UUID.randomUUID(),period,Map.of("items",new Field(all,Mode.TIGHTEN_ONLY),
            "limit",new Field(new Quantity(BigDecimal.ONE,"synthetic"),Mode.BOUNDED_REPLACEMENT),
            "fixed",new Field(new Variant(resource),null)));
    }
    private OverrideRevision override(Defaults d, UUID site, Period period, String field, Value value) {
        return new OverrideRevision(d.subject(),UUID.randomUUID(),d.revision(),site,period,Map.of(field,value));
    }

    @ParameterizedTest @EnumSource(Family.class)
    void inheritanceAndPinnedHistory(Family family) {
        var s=new Subject(org,family,resource);
        var d=base(s,whole);
        var local=override(d,branch,new Period(start.plusSeconds(1),end),"items",one);
        validateTimeline(s,List.of(d),List.of(local),synthetic);
        var inherited=resolve(s,branch,start,List.of(d),List.of(local),synthetic);
        assertEquals(all,inherited.values().get("items"));
        assertNull(inherited.override());
        var effective=resolve(s,branch,start.plusSeconds(1),List.of(d),List.of(local),synthetic);
        assertEquals(one,effective.values().get("items"));
        assertEquals(local.revision(),effective.override());
        assertEquals(d.revision(),effective.parent());
        assertThrows(UnsupportedOperationException.class,()->effective.values().clear());
        assertEquals(Failure.MISSING,assertThrows(Unavailable.class,
            ()->resolve(s,branch,end,List.of(d),List.of(local),synthetic)).reason);
    }

    @Test void rejectsUnknownLockedLooserAndInvalidCombinations() {
        var d=base(subject,whole);
        for (var local:List.of(override(d,branch,whole,"unknown",one),
                override(d,branch,whole,"fixed",new Variant(resource)),
                override(d,branch,whole,"items",new Choices(Set.of("C"))),
                override(d,branch,whole,"items",new Choices(Set.of())),
                override(d,branch,whole,"limit",new Quantity(BigDecimal.ONE,"other")),
                override(d,branch,whole,"limit",new Quantity(BigDecimal.valueOf(11),"synthetic")),
                override(d,branch,whole,"limit",one))) {
            assertThrows(Unavailable.class,()->resolve(subject,branch,start,List.of(d),List.of(local),synthetic));
            assertThrows(Unavailable.class,()->validateTimeline(subject,List.of(d),List.of(local),synthetic));
        }
        var cap=new Quantity(BigDecimal.TEN,"synthetic");
        assertEquals(cap,resolve(subject,branch,start,List.of(d),
            List.of(override(d,branch,whole,"limit",cap)),synthetic).values().get("limit"));
    }

    @Test void rejectsAmbiguityAndForeignScopes() {
        var d=base(subject,whole);
        var a=override(d,branch,whole,"items",one);
        var b=override(d,UUID.randomUUID(),whole,"items",all);
        validateTimeline(subject,List.of(d),List.of(a,b),synthetic);
        assertThrows(Unavailable.class,()->resolve(subject,branch,start,List.of(d),List.of(b),synthetic));
        assertThrows(Unavailable.class,()->resolve(new Subject(UUID.randomUUID(),subject.family(),resource),
            branch,start,List.of(d),List.of(),synthetic));
        assertThrows(Unavailable.class,()->resolve(subject,branch,start,List.of(d,d),List.of(),synthetic));
        assertThrows(Unavailable.class,()->resolve(subject,branch,start,List.of(d),List.of(a,a),synthetic));
        assertThrows(Unavailable.class,()->validateTimeline(subject,List.of(d),List.of(a,a),synthetic));
    }

    @Test void parentTransitionRequiresExplicitRevalidation() {
        var old=base(subject,whole);
        var next=base(subject,new Period(end,null));
        validateTimeline(subject,List.of(next,old),List.of(),synthetic);
        assertEquals(next.revision(),resolve(subject,branch,end,List.of(old,next),List.of(),synthetic).parent());
        var stale=override(old,branch,new Period(start,null),"items",one);
        assertThrows(Unavailable.class,()->validateTimeline(subject,List.of(old,next),List.of(stale),synthetic));
        assertThrows(Unavailable.class,()->resolve(subject,branch,end,List.of(old,next),List.of(stale),synthetic));
        assertThrows(Unavailable.class,()->validateTimeline(subject,List.of(old,base(subject,whole)),List.of(),synthetic));
    }
}
