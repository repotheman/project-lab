package com.labbuddy.shared.exception;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class ApiErrorsTest {
    @Test
    void internalFailuresAreSanitized() {
        var error = new ApiErrors(new JsonMapper()).handle(new IllegalStateException("sensitive detail"),
            new org.springframework.mock.web.MockHttpServletResponse());
        assertEquals(500, error.getStatus());
        assertFalse(error.toString().contains("sensitive detail"));
    }
}
