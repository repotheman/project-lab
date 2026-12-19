package com.labbuddy.shared.service;

import com.labbuddy.shared.repository.HealthRepository;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

@Service
public record HealthService(HealthRepository repository) {
    public boolean ready() {
        try {
            return repository.schemaReady();
        } catch (DataAccessException unavailable) {
            return false;
        }
    }
}
