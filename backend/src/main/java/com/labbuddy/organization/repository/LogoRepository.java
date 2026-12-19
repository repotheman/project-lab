package com.labbuddy.organization.repository;

import com.labbuddy.organization.entity.LogoFile;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.repository.Repository;

public interface LogoRepository extends Repository<LogoFile, UUID> {
    Optional<LogoFile> findByIdAndOrganizationIdAndPurpose(UUID id, UUID organizationId, String purpose);
}
