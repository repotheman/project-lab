package com.labbuddy.patient.domain;

import com.labbuddy.patient.dto.request.PatientRequest;
import com.labbuddy.patient.dto.request.PatientRequest.*;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.patient.domain.PatientRules.*;

class PatientRulesTest {
    private final LocalDate today=LocalDate.of(2026,1,1);
    private PatientRequest request(LocalDate dob,Age age,Contact... contacts) {
        return new PatientRequest("Synthetic",dob,age,null,List.of(contacts),null,null,null,null,null);
    }

    @Test void dateOrObservedAge() {
        var newborn=new Age(0,Unit.DAYS,today);
        assertTrue(valid(request(null,newborn),today,false));
        assertFalse(valid(request(today,newborn),today,false));
        assertFalse(valid(request(null,null),today,false));
        assertFalse(valid(request(today.plusDays(1),null),today,false));
        assertFalse(valid(request(null,new Age(1,Unit.MONTHS,today.plusDays(1))),today,false));
    }

    @Test void mobilePolicyAndContactNormalization() {
        Contact mobile=new Contact(Kind.MOBILE,"+1 (555) 010-1010");
        assertEquals("15550101010",normalize(mobile));
        assertTrue(valid(request(today,null,mobile),today,true));
        assertFalse(valid(request(today,null),today,true));
        assertFalse(valid(request(today,null,mobile,new Contact(Kind.MOBILE,"15550101010")),today,false));
        assertFalse(valid(request(today,null,new Contact(Kind.EMAIL,"invalid")),today,false));
    }
}
