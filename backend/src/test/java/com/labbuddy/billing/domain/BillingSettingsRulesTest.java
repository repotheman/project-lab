package com.labbuddy.billing.domain;

import static org.junit.jupiter.api.Assertions.*;

import com.labbuddy.billing.domain.BillingSettingsRules.BillingWorkflow;
import com.labbuddy.billing.domain.BillingSettingsRules.Config;
import com.labbuddy.billing.domain.BillingSettingsRules.EstimateMetadata;
import com.labbuddy.billing.domain.BillingSettingsRules.PaymentMethod;
import com.labbuddy.billing.domain.BillingSettingsRules.PaymentWorkflow;
import com.labbuddy.billing.domain.BillingSettingsRules.Source;
import com.labbuddy.billing.domain.BillingSettingsRules.TaxCategory;
import java.util.List;
import org.junit.jupiter.api.Test;

class BillingSettingsRulesTest {
    @Test void estimateValidityRequiresBothDurationAndUnits() {
        assertNull(sampleConfig().billingWorkflow().estimateMetadata());
        var metadata=new EstimateMetadata(" Synthetic estimate ",12,"HOURS","SYN",null,false,null,null,null);
        assertEquals("Synthetic estimate",metadata.label());
        assertEquals(12,metadata.validityDuration());
        assertThrows(IllegalArgumentException.class,
            ()->new EstimateMetadata(null,12,null,null,null,false,null,null,null));
        assertThrows(IllegalArgumentException.class,
            ()->new EstimateMetadata(null,0,"DAYS",null,null,false,null,null,null));
    }

    private static Config sampleConfig() {
        return new Config(
            "inr",
            "Indian Rupee label",
            List.of(
                new PaymentMethod("cash", "Cash", true, false),
                new PaymentMethod("upi", "UPI", true, true),
                new PaymentMethod("card", "Card", false, true)
            ),
            new PaymentWorkflow(true, true, false),
            List.of(new TaxCategory("exempt", "Generic exempt category", true, "Metadata only")),
            new BillingWorkflow("Synthetic note", "SYN-", true),
            List.of(),
            List.of()
        );
    }

    @Test
    void normalizesCodesAndRejectsDuplicates() {
        var cfg = sampleConfig();
        assertEquals("INR", cfg.currencyCode());
        assertEquals("CASH", cfg.paymentMethods().getFirst().code());
        assertThrows(IllegalArgumentException.class, () -> new Config(
            "INR", null,
            List.of(new PaymentMethod("UPI", "A", true, false), new PaymentMethod("upi", "B", true, false)),
            new PaymentWorkflow(false, false, false),
            List.of(),
            new BillingWorkflow(null, null, false),
            List.of(), List.of()));
        assertThrows(IllegalArgumentException.class, () -> BillingSettingsRules.parsePlainDecimalOrNull("1e5"));
        assertThrows(IllegalArgumentException.class, () -> BillingSettingsRules.parsePlainDecimalOrNull("-10.00"));
    }

    @Test
    void simulationNeverPerformsFinancialMathAndFlagsUnresolvedGates() {
        var cfg = sampleConfig();
        var res = BillingSettingsRules.simulate(Source.ORGANIZATION_DEFAULT, cfg, "UPI", "EXEMPT", "123.4500");
        assertFalse(res.operational());
        assertEquals("ORGANIZATION_DEFAULT", res.source());
        assertEquals("123.4500", res.echoedSampleAmount());
        assertTrue(res.paymentMethodFound());
        assertTrue(res.paymentMethodEnabled());
        assertTrue(res.referenceRequired());
        assertTrue(res.taxCategoryFound());
        assertTrue(res.taxCategoryActive());
        assertTrue(res.unresolvedGates().contains("Q08_TAX_BASIS_AND_INCLUSIVE_EXCLUSIVE_UNRESOLVED"));
        assertTrue(res.unresolvedGates().contains("Q09_PRICE_WINNER_PRECEDENCE_AND_ALLOCATION_UNRESOLVED"));

        var unresolved = BillingSettingsRules.simulate(Source.UNRESOLVED, null, "UPI", "EXEMPT", "10.00");
        assertFalse(unresolved.operational());
        assertEquals("UNRESOLVED", unresolved.source());
        assertEquals("10.00", unresolved.echoedSampleAmount());
    }

    @Test
    void resolvesBranchOverrideOnlyWhenAllowed() {
        var org = sampleConfig();
        assertEquals(Source.ORGANIZATION_DEFAULT, BillingSettingsRules.resolveSource(org, false, org));
        assertEquals(Source.BRANCH_OVERRIDE, BillingSettingsRules.resolveSource(org, true, org));
        assertEquals(Source.UNRESOLVED, BillingSettingsRules.resolveSource(null, true, null));
    }
}
