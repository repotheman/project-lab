package com.labbuddy.shared.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class HealthRepository {
    private final JdbcTemplate db;

    public HealthRepository(JdbcTemplate db) { this.db = db; }

    public boolean schemaReady() {
        return Integer.valueOf(1).equals(db.queryForObject("SELECT major FROM public.foundation_version", Integer.class));
    }
}
