package com.labbuddy.organization.repository;

import com.labbuddy.organization.entity.LogoFile;
import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;

@Repository
public class LogoWriter {
    private final EntityManager manager;

    public LogoWriter(EntityManager manager) { this.manager = manager; }

    @Transactional(propagation = Propagation.MANDATORY)
    public void insert(LogoFile file) {
        manager.persist(file);
        manager.flush();
    }
}
