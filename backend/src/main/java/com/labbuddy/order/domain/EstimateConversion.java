package com.labbuddy.order.domain;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

/** ADR-17 preflight for the future atomic command. Call while holding the estimate lock. */
public final class EstimateConversion {
    private EstimateConversion() {}

    public record Site(UUID organization, UUID branch) {}
    public record Selection(UUID configuration, UUID composition, UUID proposedPrice) {}
    public enum EstimateState { DRAFT, ISSUED, EXPIRED, CANCELLED, CONVERTED }
    public enum Result { VALIDATED, UNAVAILABLE, ALREADY_CONVERTED, STALE, CONFIRMATION_REQUIRED }

    public record Facts(UUID estimateId, UUID patientId, Site estimateSite, Site patientSite,
                        boolean eligiblePatient, EstimateState state, long estimateRevision,
                        boolean eligibleIssuedEstimate, UUID priorConversion, List<Selection> original,
                        List<Selection> current) {}
    public record Confirmation(UUID estimateId, UUID patientId, long estimateRevision, EstimateState estimateState,
                               List<Selection> original, List<Selection> current, boolean acceptedChangedTerms,
                               boolean acceptedExpiry) {}

    public static Result preflight(Site authorized, long expected, Facts facts, Confirmation confirmation) {
        if (authorized==null || facts==null || authorized.organization()==null || authorized.branch()==null
            || facts.estimateId()==null || facts.patientId()==null
            || !authorized.equals(facts.estimateSite()) || !authorized.equals(facts.patientSite()) || !facts.eligiblePatient())
            return Result.UNAVAILABLE;
        if (facts.state()==EstimateState.CONVERTED || facts.priorConversion()!=null) return Result.ALREADY_CONVERTED;
        boolean expired=facts.state()==EstimateState.EXPIRED;
        if ((!expired && facts.state()!=EstimateState.ISSUED) || !facts.eligibleIssuedEstimate())
            return Result.UNAVAILABLE;
        if (expected<1 || facts.estimateRevision()!=expected) return Result.STALE;
        if (!complete(facts.original()) || !complete(facts.current())) return Result.UNAVAILABLE;
        boolean changed=!Objects.equals(facts.original(),facts.current());
        var required=new Confirmation(facts.estimateId(),facts.patientId(),expected,facts.state(),facts.original(),
            facts.current(),changed,expired);
        if (!required.equals(confirmation))
            return Result.CONFIRMATION_REQUIRED;
        return Result.VALIDATED;
    }

    private static boolean complete(List<Selection> selections) {
        return selections!=null && !selections.isEmpty() && selections.stream()
            .allMatch(item->item!=null && item.configuration()!=null && item.proposedPrice()!=null);
    }
}
