package com.labbuddy.catalog.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tests")
public class TestDefinition {
    @Id
    @Column(nullable = false, updatable = false)
    private UUID id;

    @Column(name = "organization_id", nullable = false, updatable = false)
    private UUID organizationId;

    @Column(nullable = false, updatable = false)
    private String code;

    @Column(nullable = false)
    private String name;

    @Column(name = "department_id", nullable = false)
    private UUID departmentId;

    // Phase 5A strictly enforces inactive state (DB CHECK + column grant also forbid activation).
    @Column(nullable = false, updatable = false)
    private boolean active;

    @Version
    @Column(nullable = false)
    private long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "created_by", nullable = false, updatable = false)
    private UUID createdBy;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected TestDefinition() {}

    public TestDefinition(UUID id, UUID organizationId, String code, String name, UUID departmentId,
                          UUID createdBy, Instant now) {
        this.id = id;
        this.organizationId = organizationId;
        this.code = code;
        this.name = name;
        this.departmentId = departmentId;
        this.active = false;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public String getCode() { return code; }
    public String getName() { return name; }
    public UUID getDepartmentId() { return departmentId; }
    public boolean isActive() { return active; }
    public long getVersion() { return version; }
    public Instant getCreatedAt() { return createdAt; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void update(String nextName, UUID nextDepartmentId, Instant now) {
        if (nextName != null) this.name = nextName;
        if (nextDepartmentId != null) this.departmentId = nextDepartmentId;
        this.updatedAt = now;
    }
}
