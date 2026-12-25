package com.labbuddy.organization.exception;

import org.springframework.http.HttpStatus;

public class AccessException extends RuntimeException {
    private final HttpStatus status;
    private final String code;

    public AccessException(HttpStatus status, String code) {
        super(code);
        this.status = status;
        this.code = code;
    }

    public HttpStatus status() { return status; }
    public String code() { return code; }
}
