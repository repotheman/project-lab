package com.labbuddy.catalog.exception;

/** Domain conflict with an explicit stable RFC 9457 error code. */
public final class CatalogConflict extends RuntimeException {
    private final String code;

    public CatalogConflict(String code) {
        super(code);
        this.code = code;
    }

    public String code() {
        return code;
    }
}
