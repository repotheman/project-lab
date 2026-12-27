package com.labbuddy.order.domain;

/** Future cancellation preconditions. Missing evidence blocks the transition. */
public final class OrderCancellation {
    private OrderCancellation() {}

    public enum Evidence { ABSENT, PRESENT, UNKNOWN }
    public enum Result { ELIGIBLE_FOR_REVIEW, AUTHORITY_REQUIRED, STATE_BLOCKED, DEPENDENCIES_UNRESOLVED }

    public record Dependencies(Evidence invoice, Evidence payment, Evidence collection, Evidence laboratoryProcessing,
                               Evidence clinicalAuthorization, Evidence releasedReport) {
        boolean clear() {
            return invoice==Evidence.ABSENT && payment==Evidence.ABSENT && collection==Evidence.ABSENT
                && laboratoryProcessing==Evidence.ABSENT && clinicalAuthorization==Evidence.ABSENT
                && releasedReport==Evidence.ABSENT;
        }
    }

    public static Result review(boolean protectedPermission, boolean freshMfa,
                                OrderItemStatus state, Dependencies evidence) {
        if (!protectedPermission || !freshMfa) return Result.AUTHORITY_REQUIRED;
        if (state!=OrderItemStatus.BOOKED) return Result.STATE_BLOCKED;
        if (evidence==null || !evidence.clear()) return Result.DEPENDENCIES_UNRESOLVED;
        return Result.ELIGIBLE_FOR_REVIEW;
    }
}
