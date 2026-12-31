package com.labbuddy.shared.exception;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class ApiErrorsTest {
    @Test
    void unavailableArchiveExposesOnlyRecoveryCode() {
        var error = new ApiErrors(new JsonMapper()).handle(new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"REPORT_UNAVAILABLE",
            new java.io.IOException("private location")),new org.springframework.mock.web.MockHttpServletResponse());
        assertEquals(503,error.getStatus());
        assertEquals("REPORT_UNAVAILABLE",error.getProperties().get("code"));
        assertFalse(error.toString().contains("private location"));
    }
    @Test
    void internalFailuresAreSanitized() {
        var error = new ApiErrors(new JsonMapper()).handle(new IllegalStateException("sensitive detail"),
            new org.springframework.mock.web.MockHttpServletResponse());
        assertEquals(500, error.getStatus());
        assertFalse(error.toString().contains("sensitive detail"));
    }
}
