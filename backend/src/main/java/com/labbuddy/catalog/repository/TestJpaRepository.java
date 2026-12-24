package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.entity.TestDefinition;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TestJpaRepository extends JpaRepository<TestDefinition, UUID> {
    Optional<TestDefinition> findByOrganizationIdAndId(UUID organizationId, UUID id);
    boolean existsByOrganizationIdAndDepartmentIdAndActiveTrue(UUID organizationId, UUID departmentId);
}
