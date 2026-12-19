package com.labbuddy.shared.controller;

import com.labbuddy.shared.dto.response.HealthResponse;
import com.labbuddy.shared.service.HealthService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class HealthController {
    private final HealthService service;

    HealthController(HealthService service) {
        this.service = service;
    }

    @GetMapping("/internal/live")
    HealthResponse live() {
        return new HealthResponse("UP");
    }

    @GetMapping("/api/v1/health")
    ResponseEntity<HealthResponse> ready() {
        if (service.ready()) return ResponseEntity.ok(new HealthResponse("UP"));
        return ResponseEntity.status(503).body(new HealthResponse("DOWN"));
    }
}
