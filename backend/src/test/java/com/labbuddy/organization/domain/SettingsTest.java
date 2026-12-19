package com.labbuddy.organization.domain;

import com.labbuddy.organization.dto.Numbering;
import com.labbuddy.organization.dto.PeriodRule;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.organization.domain.AdministrationRules.validSettings;

class SettingsTest {
    @Test void validatesCurrenciesZonesAndSeries() {
        var visit=new Numbering("VISIT","V",PeriodRule.CONTINUOUS);
        var sample=new Numbering("SAMPLE","S",PeriodRule.YEARLY);
        assertTrue(validSettings("Asia/Kolkata","INR",List.of(visit,sample)));
        assertFalse(validSettings("Mars/West","INR",null));
        assertFalse(validSettings("UTC","XYZ",null));
        assertFalse(validSettings(null,null,List.of(visit,new Numbering("VISIT","B",PeriodRule.YEARLY))));
        assertFalse(validSettings(null,null,List.of(visit,new Numbering("SAMPLE","V",PeriodRule.MONTHLY))));
    }
}
