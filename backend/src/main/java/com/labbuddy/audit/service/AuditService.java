package com.labbuddy.audit.service;

import com.labbuddy.audit.repository.AuditRepository;
import java.util.UUID;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class AuditService {
    private final AuditRepository db;
    public AuditService(AuditRepository db) { this.db = db; }

    @Transactional(propagation = Propagation.MANDATORY)
    public void append(Scope scope, String action, String entityType, UUID entityId) {
        String correlation = MDC.get("correlationId");
        db.insert(scope.organization(),scope.branch(),scope.actor(),action,entityType,entityId,
            correlation==null ? UUID.randomUUID() : UUID.fromString(correlation));
    }
}
