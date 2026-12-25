package com.labbuddy.catalog.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import static com.labbuddy.catalog.domain.CatalogDraft.*;
import static org.junit.jupiter.api.Assertions.*;

class CatalogDraftTest {
    @Test void turnaroundRetainsTheSelectedWholeDurationUnit() {
        assertEquals("45", new Timing("start", "end", "45").minutes());
        var hours = new Timing("start", "end", null, "2");
        assertEquals("2", hours.hours());
        assertNull(hours.minutes());
        assertThrows(IllegalArgumentException.class, () -> new Timing("start", "end", "60", "1"));
        assertThrows(IllegalArgumentException.class, () -> new Timing("start", "end", null, null));
        assertThrows(IllegalArgumentException.class, () -> new Timing("start", "end", null, "1.5"));
    }

    @Test void incompleteOrInvertedDraftCriteriaFailClosed() {
        assertThrows(IllegalArgumentException.class,()->new Specimen("fixture",null,null,"1",null));
        assertThrows(IllegalArgumentException.class,()->new Specimen("fixture",null,null,"0","unit"));
        assertThrows(IllegalArgumentException.class,()->new Specimen("fixture",null,null,"1e3","unit"));
        assertThrows(IllegalArgumentException.class,()->new Applicability(null,"YEARS","4","3"));
        assertThrows(IllegalArgumentException.class,()->new Applicability(null,null,"0",null));
        assertThrows(IllegalArgumentException.class,()->new Applicability("fixture","DAYS",null,null));
        assertThrows(IllegalArgumentException.class,()->new Applicability(null,"MONTHS","-1","3"));
        assertThrows(IllegalArgumentException.class,()->new Timing(" A ","a","1"));
        assertThrows(IllegalArgumentException.class,()->new Timing("A","B","0"));
        assertThrows(IllegalArgumentException.class,()->new Parameter("A","fixture",Kind.NUMERIC,null,
            List.of(),List.of(),"1"));
        assertDoesNotThrow(()->new Applicability("fixture",null,null,null));
        assertDoesNotThrow(()->new Applicability(null,"DAYS","0",null));
    }

    @Test void syntheticDraftCopiesAllInputsWithoutEvaluatingThem() {
        var range=new Range("synthetic group","example",BigDecimal.ZERO,false,BigDecimal.ONE,true,null);
        var value=new Parameter(" demo ","Example",Kind.NUMERIC,new Unit("u","fixture"),
            List.of(),List.of(range));
        var parameters=new ArrayList<>(List.of(value));
        var draft=new Definition("Example",UUID.randomUUID(),parameters,
            List.of(new Specimen("fixture","example")),"unreviewed");
        parameters.clear();
        assertEquals("DEMO",draft.parameters().getFirst().code());
        assertThrows(UnsupportedOperationException.class,()->draft.parameters().clear());
        assertThrows(IllegalArgumentException.class,()->new Definition("Example",draft.department(),
            List.of(value,value),List.of(),null));
    }

    @Test void explicitBoundsAndTypedOptions() {
        assertThrows(IllegalArgumentException.class,()->new Range("a","b",BigDecimal.ONE,null,null,null,null));
        assertThrows(IllegalArgumentException.class,()->new Range("a","b",BigDecimal.ONE,true,BigDecimal.ZERO,true,null));
        assertThrows(IllegalArgumentException.class,()->new Range("a","b",BigDecimal.ONE,false,BigDecimal.ONE,true,null));
        var text=new Range("a","b",null,null,null,null,null);
        assertThrows(IllegalArgumentException.class,()->new Parameter("T","test",Kind.QUALITATIVE,
            null,List.of("A"," A "),List.of()));
        assertEquals(2,new Parameter("T","test",Kind.QUALITATIVE,null,List.of("A","B"),List.of(text)).options().size());
        assertThrows(IllegalArgumentException.class,()->new Parameter("T","test",Kind.DESCRIPTIVE,null,List.of(),
            List.of(new Range("a","b",BigDecimal.ONE,true,null,null,null))));
    }

    @Test void syntheticPricePreservesPrecisionAndRejectsAmbiguousInput() {
        var ref=UUID.randomUUID();
        var entry=new Entry(ref,new BigDecimal("1.2345678900"));
        var date=Instant.EPOCH;
        var draft=new PriceList("fixture",date,null,List.of(entry));
        assertEquals("1.2345678900",draft.entries().getFirst().amount().toPlainString());
        assertThrows(IllegalArgumentException.class,()->new PriceList("fixture",date,date,List.of(entry)));
        assertThrows(IllegalArgumentException.class,()->new PriceList("fixture",date,null,List.of(entry,entry)));
        assertThrows(IllegalArgumentException.class,()->new Entry(ref,BigDecimal.ONE.negate()));
    }
}
