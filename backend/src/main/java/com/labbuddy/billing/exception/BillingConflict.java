package com.labbuddy.billing.exception;

/** Conflict error for private billing/discount draft staging operations. */
public final class BillingConflict extends RuntimeException {
    private final String code;

    public BillingConflict(String code) {
        super(code);
        this.code = code;
    }

    public String code() {
        return code;
    }
}
