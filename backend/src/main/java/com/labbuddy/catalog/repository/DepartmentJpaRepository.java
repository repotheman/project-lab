package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.entity.Department;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DepartmentJpaRepository extends JpaRepository<Department, UUID> {
    Optional<Department> findByOrganizationIdAndId(UUID organizationId, UUID id);
}
