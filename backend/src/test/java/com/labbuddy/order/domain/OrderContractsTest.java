package com.labbuddy.order.domain;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.labbuddy.order.domain.EstimateConversion.*;
import static com.labbuddy.order.domain.OrderCancellation.Evidence.*;
import static com.labbuddy.order.domain.OrderItemStatus.*;

class OrderContractsTest {
    private final Site site=new Site(UUID.randomUUID(),UUID.randomUUID());
    private final UUID estimate=UUID.randomUUID();
    private final UUID patient=UUID.randomUUID();
    private final Selection original=new Selection(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
    private final Selection current=new Selection(original.configuration(),original.composition(),UUID.randomUUID());

    @Test void estimateConversionRequiresExactAcknowledgment() {
        var facts=facts(site,EstimateState.ISSUED,null,true);
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,facts,null));
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,facts,
            new Confirmation(estimate,patient,1,EstimateState.ISSUED,List.of(original),List.of(current),true,false)));
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,facts,
            new Confirmation(estimate,patient,2,EstimateState.ISSUED,List.of(current),List.of(current),false,false)));
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,facts,
            new Confirmation(estimate,UUID.randomUUID(),2,EstimateState.ISSUED,List.of(original),List.of(current),true,false)));
        assertEquals(Result.VALIDATED,preflight(site,2,facts,
            new Confirmation(estimate,patient,2,EstimateState.ISSUED,List.of(original),List.of(current),true,false)));
        assertEquals(Result.STALE,preflight(site,1,facts,null));
    }

    @Test void estimateConversionRequiresAgreementForUnchangedTermsAndSeparateAcceptanceOfExpiry() {
        var terms=List.of(original);
        var issued=new Facts(estimate,patient,site,site,true,EstimateState.ISSUED,2,true,null,terms,terms);
        var expired=new Facts(estimate,patient,site,site,true,EstimateState.EXPIRED,2,true,null,terms,terms);
        var issuedAgreement=new Confirmation(estimate,patient,2,EstimateState.ISSUED,terms,terms,false,false);
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,issued,null));
        assertEquals(Result.VALIDATED,preflight(site,2,issued,issuedAgreement));
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,expired,issuedAgreement));
        assertEquals(Result.CONFIRMATION_REQUIRED,preflight(site,2,expired,
            new Confirmation(estimate,patient,2,EstimateState.EXPIRED,terms,terms,false,false)));
        assertEquals(Result.VALIDATED,preflight(site,2,expired,
            new Confirmation(estimate,patient,2,EstimateState.EXPIRED,terms,terms,false,true)));
    }

    @Test void estimateConversionRejectsUnavailableScopeStateAndDuplicateConversion() {
        assertEquals(Result.UNAVAILABLE,preflight(site,2,facts(new Site(site.organization(),UUID.randomUUID()),
            EstimateState.ISSUED,null,true),null));
        assertEquals(Result.UNAVAILABLE,preflight(site,2,facts(site,EstimateState.DRAFT,null,true),null));
        assertEquals(Result.UNAVAILABLE,preflight(site,2,facts(site,EstimateState.CANCELLED,null,true),null));
        assertEquals(Result.UNAVAILABLE,preflight(site,2,facts(site,EstimateState.ISSUED,null,false),null));
        assertEquals(Result.ALREADY_CONVERTED,preflight(site,2,facts(site,EstimateState.ISSUED,UUID.randomUUID(),true),null));
    }

    private Facts facts(Site estimateSite,EstimateState state,UUID prior,boolean eligible) {
        return new Facts(estimate,patient,estimateSite,site,true,state,2,eligible,prior,List.of(original),List.of(current));
    }

    @Test void statusCannotSkipRepeatOrReverse() {
        assertEquals(IN_PROGRESS,BOOKED.advanceTo(IN_PROGRESS));
        assertEquals(COMPLETED,IN_PROGRESS.advanceTo(COMPLETED));
        assertThrows(IllegalArgumentException.class,()->BOOKED.advanceTo(COMPLETED));
        assertThrows(IllegalArgumentException.class,()->IN_PROGRESS.advanceTo(IN_PROGRESS));
        assertThrows(IllegalArgumentException.class,()->COMPLETED.advanceTo(IN_PROGRESS));
    }

    @Test void cancellationRequiresAuthorityAndKnownClearDependencies() {
        var clear=new OrderCancellation.Dependencies(ABSENT,ABSENT,ABSENT,ABSENT,ABSENT,ABSENT);
        assertEquals(OrderCancellation.Result.ELIGIBLE_FOR_REVIEW,OrderCancellation.review(true,true,BOOKED,clear));
        assertEquals(OrderCancellation.Result.AUTHORITY_REQUIRED,OrderCancellation.review(true,false,BOOKED,clear));
        assertEquals(OrderCancellation.Result.AUTHORITY_REQUIRED,OrderCancellation.review(false,true,BOOKED,clear));
        assertEquals(OrderCancellation.Result.STATE_BLOCKED,OrderCancellation.review(true,true,IN_PROGRESS,clear));
        assertEquals(OrderCancellation.Result.DEPENDENCIES_UNRESOLVED,OrderCancellation.review(true,true,BOOKED,null));
        for (int dependency=0;dependency<6;dependency++) {
            for (var evidence:List.of(PRESENT,UNKNOWN)) {
                var values=new OrderCancellation.Evidence[]{ABSENT,ABSENT,ABSENT,ABSENT,ABSENT,ABSENT};
                values[dependency]=evidence;
                var blocked=new OrderCancellation.Dependencies(values[0],values[1],values[2],values[3],values[4],values[5]);
                assertEquals(OrderCancellation.Result.DEPENDENCIES_UNRESOLVED,OrderCancellation.review(true,true,BOOKED,blocked));
            }
        }
    }
}
