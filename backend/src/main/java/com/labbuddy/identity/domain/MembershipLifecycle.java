package com.labbuddy.identity.domain;

import java.util.List;
import java.util.UUID;
import static com.labbuddy.identity.domain.AuthorityDecision.Context;
import static com.labbuddy.identity.domain.Delegation.*;

/** Candidate lifecycle checks. Evidence is a server-side projection of the locked before/after state. */
public final class MembershipLifecycle {
    private MembershipLifecycle() {}

    public enum Transition { SUSPEND, DEACTIVATE, REACTIVATE }
    public enum Decision { ELIGIBLE, DENIED, REVIEW_REQUIRED, MANDATE_REQUIRED }

    public record Evidence(UUID organization, UUID target, boolean freshMfa, boolean preservesAdministration,
                           boolean emergencySuspender, boolean employeeManager, boolean governanceSatisfied,
                           boolean fullRestorationReviewed, List<Change> restored) {
        public Evidence { restored=List.copyOf(restored); }
    }

    public static Decision check(Context actor, Transition transition, Evidence state, List<Mandate> mandates) {
        if (!actor.organization().equals(state.organization) || state.target==null ||
                actor.membership().equals(state.target) || !state.freshMfa || !state.preservesAdministration)
            return Decision.DENIED;
        if (transition==Transition.SUSPEND)
            return state.emergencySuspender?Decision.ELIGIBLE:Decision.DENIED;
        if (!state.employeeManager || !state.governanceSatisfied) return Decision.DENIED;
        if (transition==Transition.DEACTIVATE) return Decision.ELIGIBLE;
        if (transition!=Transition.REACTIVATE || !state.fullRestorationReviewed) return Decision.REVIEW_REQUIRED;
        // Governance/mandate restoration must be reviewed separately, never implied by a role bind.
        for (Change change:state.restored) {
            if (!state.target.equals(change.beneficiary()) || change.action()!=Action.GRANT)
                return Decision.REVIEW_REQUIRED;
        }
        if (!state.restored.isEmpty() && !coversDiff(actor,mandates,state.restored)) return Decision.MANDATE_REQUIRED;
        return Decision.ELIGIBLE;
    }
}
