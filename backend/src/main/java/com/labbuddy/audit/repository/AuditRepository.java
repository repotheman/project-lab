package com.labbuddy.audit.repository;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AuditRepository {
    private final JdbcTemplate db;
    public AuditRepository(JdbcTemplate db) { this.db = db; }

    public void insert(UUID organization, UUID branch, UUID actor, String action,
                       String type, UUID entity, UUID correlation) {
        db.update("""
            insert into audit_events(organization_id,branch_id,actor_id,action,entity_type,entity_id,correlation_id)
            values(?,?,?,?,?,?,?)
            """,organization,branch,actor,action,type,entity,correlation);
    }
}
