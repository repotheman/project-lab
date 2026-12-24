package com.labbuddy.shared.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import static com.labbuddy.shared.domain.EmployeePolicy.*;
import static com.labbuddy.shared.domain.OperationalPolicy.*;
import static org.junit.jupiter.api.Assertions.*;

class EmployeePolicyTest {
    private final UUID org=UUID.randomUUID(), member=UUID.randomUUID(), branch=UUID.randomUUID();
    private final Instant event=Instant.EPOCH, now=event.plusSeconds(20);
    private final Period live=new Period(now,null);
    private final Target target=new Target(new Subject(org,Family.PAYMENT_METHODS,UUID.randomUUID()),member,"synthetic");
    private final Rules rules=new Rules() {
        public Set<String> fields(Subject s) {return Set.of("limit","methods","checks");}
        public boolean permitted(Defaults d,String f,Value v) {return true;}
        public boolean tightens(Defaults d,String f,Value v) {return false;}
        public boolean valid(Subject s,Map<String,Value> values) {return true;}
        public boolean supports(Target t,Snapshot b,Restriction r) {
            return switch(r.field()) {
                case "limit" -> r.kind()==Kind.CEILING;
                case "methods" -> r.kind()==Kind.SUBSET;
                case "checks" -> r.kind()==Kind.ADD_CHECKS;
                default -> false;
            };
        }
    };
    private Quantity q(int n) {return new Quantity(BigDecimal.valueOf(n),"synthetic");}
    private Restriction restriction(Target t,UUID site,Period period,String field,Kind kind,Value value) {
        return new Restriction(UUID.randomUUID(),UUID.randomUUID(),t,site,period,field,kind,value);
    }
    private Effective evaluate(Target t,List<Restriction> restrictions) {
        var base=new Defaults(t.subject(),org,new Period(event,null),Map.of(
            "limit",new Field(q(10),Mode.BOUNDED_REPLACEMENT),
            "methods",new Field(new Choices(Set.of("a","b")),Mode.LOCKED),
            "checks",new Field(new Choices(Set.of("base")),Mode.LOCKED)));
        var local=new OverrideRevision(t.subject(),member,org,branch,base.period(),Map.of("limit",q(7)));
        return EmployeePolicy.resolve(t,branch,event,now,List.of(base),List.of(local),restrictions,rules);
    }
    @ParameterizedTest @EnumSource(Family.class)
    void intersectionsNeverExpandBranchOptions(Family family) {
        var t=new Target(new Subject(org,family,UUID.randomUUID()),member,"synthetic");
        var rows=List.of(restriction(t,null,live,"limit",Kind.CEILING,q(8)),
            restriction(t,branch,live,"limit",Kind.CEILING,q(5)),
            restriction(t,branch,live,"methods",Kind.SUBSET,new Choices(Set.of("a","c"))),
            restriction(t,null,live,"checks",Kind.ADD_CHECKS,new Choices(Set.of("extra"))));
        var result=evaluate(t,rows);
        assertEquals(result,evaluate(t,rows.reversed()));
        assertEquals(q(5),result.values().get("limit"));
        assertEquals(q(7),result.baseline().values().get("limit"));
        assertEquals(new Choices(Set.of("a")),result.values().get("methods"));
        assertEquals(new Choices(Set.of("base","extra")),result.values().get("checks"));
        assertEquals(4,result.sources().size());
        assertThrows(UnsupportedOperationException.class,()->result.values().clear());
    }
    @Test void invalidScopeOrIncompatibleValuesFailClosed() {
        for (var r:List.of(
            restriction(target,UUID.randomUUID(),live,"limit",Kind.CEILING,q(1)),
            restriction(new Target(target.subject(),UUID.randomUUID(),"synthetic"),null,live,"limit",Kind.CEILING,q(1)),
            restriction(new Target(target.subject(),member,"other"),null,live,"limit",Kind.CEILING,q(1)),
            restriction(new Target(new Subject(UUID.randomUUID(),target.subject().family(),target.subject().resource()),
                member,"synthetic"),null,live,"limit",Kind.CEILING,q(1)),
            restriction(target,null,live,"methods",Kind.SUBSET,new Choices(Set.of("c"))),
            restriction(target,null,live,"methods",Kind.ADD_CHECKS,new Choices(Set.of("c"))),
            restriction(target,null,live,"limit",Kind.CEILING,new Quantity(BigDecimal.ONE,"wrong")),
            restriction(target,null,live,"unknown",Kind.CEILING,q(1))))
            assertThrows(Unavailable.class,()->evaluate(target,List.of(r)));
    }
    @Test void employeeChecksUseDatabaseTimeEvenForPastEvents() {
        var result=evaluate(target,List.of(
            restriction(target,null,new Period(event,now),"limit",Kind.CEILING,q(1)),
            restriction(target,null,new Period(now.plusSeconds(1),null),"limit",Kind.CEILING,q(2)),
            restriction(target,branch,new Period(now,now.plusSeconds(2)),"limit",Kind.CEILING,q(3))));
        assertEquals(q(3),result.values().get("limit"));
        assertEquals(now.plusSeconds(1),result.nextRestrictionChange());
        assertEquals(1,result.sources().size());
    }
}
