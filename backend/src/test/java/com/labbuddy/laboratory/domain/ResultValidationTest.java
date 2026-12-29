package com.labbuddy.laboratory.domain;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class ResultValidationTest {
    private final UUID org=UUID.randomUUID();
    private final UUID test=UUID.randomUUID();
    private final JsonMapper json=JsonMapper.builder().build();
    private static final String CONFIG="""
        {"birthDate":"2010-01-01","bookedAt":"2026-01-01T00:00:00Z","sex":"F","definition":{"parameters":[
          {"code":"VALUE","label":"Synthetic value","kind":"NUMERIC","unit":{"code":"1"},"decimalPlaces":2,
           "ranges":[{"display":"Synthetic range","lower":0,"includeLower":false,"upper":10,"includeUpper":true,
             "applicability":{"sex":"F","ageUnit":"YEARS","minAge":"15","maxAge":"17"}}]},
          {"code":"DOUBLE","label":"Synthetic double","kind":"NUMERIC","unit":{"code":"1"},"formula":"[VALUE] * 2"},
          {"code":"CHOICE","label":"Synthetic choice","kind":"QUALITATIVE","options":["A","B"]}
        ]}}
        """;

    @Test void preservesPrecisionAndBoundaryAndCalculatesWithPinnedInputs() {
        var result=ResultValidation.evaluate(org,test,json.readTree(CONFIG),Map.of("VALUE","0.00","CHOICE","A"),null,true);
        assertTrue(result.errors().isEmpty());
        assertEquals("0.00",result.values().get("VALUE").value());
        assertEquals("BELOW",result.values().get("VALUE").flag());
        assertEquals("0.00",result.values().get("DOUBLE").value());
        assertTrue(result.values().get("DOUBLE").calculated());
    }

    @Test void invalidValuesAndCalculatedOverridesAreRejected() {
        var result=ResultValidation.evaluate(org,test,json.readTree(CONFIG),
            Map.of("VALUE","1.234","DOUBLE","9","CHOICE","X"),"\u0000",false);
        assertEquals("RESULT_INVALID_VALUE",result.errors().get("VALUE"));
        assertEquals("RESULT_INVALID_VALUE",result.errors().get("CHOICE"));
        assertEquals("RESULT_UNKNOWN_OR_CALCULATED_FIELD",result.errors().get("_values"));
        assertEquals("RESULT_INVALID_TEXT",result.errors().get("_observations"));
    }

    @Test void unresolvedRangesCanBeDraftedButBlockSubmission() {
        var config=json.readTree(CONFIG.replace("\"sex\":\"F\",\"definition\"","\"sex\":\"M\",\"definition\""));
        var supplied=Map.of("VALUE","2.00","CHOICE","A");
        assertTrue(ResultValidation.evaluate(org,test,config,supplied,null,false).errors().isEmpty());
        assertEquals("RESULT_REFERENCE_UNRESOLVED",
            ResultValidation.evaluate(org,test,config,supplied,null,true).errors().get("VALUE"));
    }

    @Test void incompleteDraftsAreAllowedAndInvalidFormulaPlansFailClosed() {
        assertTrue(ResultValidation.evaluate(org,test,json.readTree(CONFIG),Map.of(),null,false).errors().isEmpty());
        assertEquals("RESULT_VALUE_REQUIRED",
            ResultValidation.evaluate(org,test,json.readTree(CONFIG),Map.of(),null,true).errors().get("CHOICE"));
        var unsafe=CONFIG.replace("[VALUE] * 2","[VALUE] / 0");
        assertEquals("RESULT_CALCULATION_ZERO_DIVISOR",ResultValidation.evaluate(org,test,json.readTree(unsafe),
            Map.of("VALUE","2","CHOICE","A"),null,true).errors().get("_calculation"));
    }

    @Test void explicitlyOptionalValuesCanBeOmitted() {
        var config=json.readTree(CONFIG.replace("\"code\":\"CHOICE\"","\"code\":\"CHOICE\",\"required\":false"));
        var result=ResultValidation.evaluate(org,test,config,Map.of("VALUE","2.00"),null,true);
        assertTrue(result.errors().isEmpty());
        assertFalse(result.values().containsKey("CHOICE"));
    }

    @Test void ambiguousReferenceDoesNotSuppressACriticalFlagOrPermitSubmission() {
        var config=json.readTree(CONFIG.replace("\"ranges\":[", """
            "ranges":[{"display":"Another reference","lower":1,"includeLower":true},
            {"purpose":"CRITICAL","display":"Critical band","lower":3,"includeLower":true},
            """));
        var values=Map.of("VALUE","4.00","CHOICE","B");
        var draft=ResultValidation.evaluate(org,test,config,values,null,false);
        assertTrue(draft.errors().isEmpty());
        assertEquals("CRITICAL",draft.values().get("VALUE").flag());
        assertTrue(draft.values().get("VALUE").referenceUnresolved());
        assertEquals("RESULT_REFERENCE_UNRESOLVED",
            ResultValidation.evaluate(org,test,config,values,null,true).errors().get("VALUE"));
    }

    @Test void missingDemographicsForAnApplicablePolicyBlockSubmission() {
        var config=json.readTree(CONFIG.replace("\"sex\":\"F\",\"definition\"","\"definition\""));
        var values=Map.of("VALUE","4.00","CHOICE","B");
        assertEquals("RESULT_REFERENCE_UNRESOLVED",
            ResultValidation.evaluate(org,test,config,values,null,true).errors().get("VALUE"));
    }
}
