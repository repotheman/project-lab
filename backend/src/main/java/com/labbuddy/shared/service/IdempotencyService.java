package com.labbuddy.shared.service;

import com.labbuddy.shared.repository.ReplayRepository;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.function.Supplier;
import com.labbuddy.shared.tenancy.TenantTransactions.Scope;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
public class IdempotencyService {
    private final ReplayRepository db;
    public IdempotencyService(ReplayRepository db) { this.db = db; }

    /** Includes expired reservations so a key cannot be reassigned during a namespace change. */
    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public Optional<String> previousOperation(Scope scope, String prefix, UUID key) {
        var operations = db.operationsWithPrefix(scope,prefix,key);
        if (operations.size()>1) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return operations.stream().findFirst();
    }

    /** Call only after live authorization. Bind canonical bytes including target and expected version. */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID once(Scope scope, String operation, UUID key, byte[] canonical, Supplier<UUID> command) {
        String digest;
        try {
            digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
        if (!db.reserve(scope,operation,key,digest)) {
            var rows = db.results(scope,operation,key,digest);
            if (rows.size()!=1) throw new ResponseStatusException(HttpStatus.CONFLICT);
            return rows.getFirst();
        }
        UUID outcome = Objects.requireNonNull(command.get());
        if (!db.seal(scope,operation,key,outcome))
            throw new IllegalStateException("Replay record missing");
        return outcome;
    }

    /** Organization-scoped replay for organization-owned mutations (safe across branch switches). */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID onceOrganization(Scope scope, String operation, UUID key, byte[] canonical, Supplier<UUID> command) {
        String digest;
        try {
            digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
        if (!db.reserveOrganization(scope,operation,key,digest)) {
            var rows = db.resultsOrganization(scope,operation,key,digest);
            if (rows.size()!=1) throw new ResponseStatusException(HttpStatus.CONFLICT);
            return rows.getFirst();
        }
        UUID outcome = Objects.requireNonNull(command.get());
        if (!db.sealOrganization(scope,operation,key,outcome))
            throw new IllegalStateException("Organization replay record missing");
        return outcome;
    }
}
