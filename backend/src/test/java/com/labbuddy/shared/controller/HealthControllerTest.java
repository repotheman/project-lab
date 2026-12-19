package com.labbuddy.shared.controller;

import com.labbuddy.shared.dto.response.HealthResponse;
import com.labbuddy.shared.repository.HealthRepository;
import com.labbuddy.shared.service.HealthService;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class HealthControllerTest {
    @Test
    void missingSchemaOrConnectionFailsReadinessWithoutBreakingLiveness() {
        var database = mock(JdbcTemplate.class);
        when(database.queryForObject("SELECT major FROM public.foundation_version", Integer.class))
            .thenReturn(0).thenThrow(new DataAccessResourceFailureException("private host"));
        var controller = new HealthController(new HealthService(new HealthRepository(database)));
        for (int i = 0; i < 2; i++) {
            var result = controller.ready();
            assertEquals(503, result.getStatusCode().value());
            assertEquals(new HealthResponse("DOWN"), result.getBody());
            assertEquals("UP", controller.live().status());
        }
    }
}
