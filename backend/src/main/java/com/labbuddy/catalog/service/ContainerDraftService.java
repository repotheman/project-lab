package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.CatalogRules;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.request.ContainerDraftRequest;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse.Comparison;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse.FieldChange;
import com.labbuddy.catalog.dto.response.ContainerDraftResponse.Usage;
import com.labbuddy.catalog.repository.ContainerDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ContainerDraftService(TenantTransactions tx, ContainerDraftRepository repository,
                                    IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED = List.of("catalog.read", "catalog.manage");
    private static final int PAGE_SIZE = 25;

    public List<ContainerDraftResponse> list(SessionAccess user, UUID revision, String search, int page) {
        if (search.length() > 160) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user, revision, REQUIRED, s ->
            repository.list(s.organization(), search.strip().toLowerCase(Locale.ROOT), offset(page), PAGE_SIZE));
    }

    public List<ContainerDraftResponse> history(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s ->
            repository.history(s.organization(), id, offset(page), PAGE_SIZE));
    }

    public Usage usage(SessionAccess user, UUID revision, UUID id) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            var latest = repository.latest(s.organization(), id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            return repository.usage(s.organization(), latest);
        });
    }

    public Comparison compare(SessionAccess user, UUID revision, UUID id, long fromRev, long toRev) {
        if (fromRev < 1 || toRev < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            var prev = repository.findByRevision(s.organization(), id, fromRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next = repository.findByRevision(s.organization(), id, toRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            return new Comparison(id, next.code(), fromRev, toRev, diff(prev.definition(), next.definition()));
        });
    }

    public ContainerDraftResponse save(SessionAccess user, UUID revision, UUID id, UUID key,
                                       ContainerDraftRequest input) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            String code = input.code().strip().toUpperCase(Locale.ROOT);
            DraftData.ContainerDefinition clean;
            try {
                clean = validate(code, input.definition());
            } catch (IllegalArgumentException | NullPointerException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            var bytes = json.writeValueAsBytes(input);
            if (bytes.length > 49152) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            try {
                UUID result = replay.onceOrganization(s, "POST /catalog/containers" + (id == null ? "" : "/" + id), key, bytes, () -> {
                    UUID containerId = id;
                    long current = 0;
                    if (containerId == null) {
                        if (input.expectedRevision() != 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
                        containerId = repository.create(s.organization(), code);
                    } else {
                        repository.serialize(s.organization(), containerId);
                        var head = repository.history(s.organization(), containerId, 0, 1).stream().findFirst()
                            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
                        current = head.revision();
                        if (current != input.expectedRevision() || !head.code().equals(code))
                            throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    UUID saved = repository.append(s.organization(), s.actor(), containerId, current + 1,
                        input.reason().strip(), clean);
                    audit.append(s, "ORGANIZATION", "CONTAINER_DRAFT_SAVED", "container_draft", saved,
                        json.writeValueAsString(Map.of("containerId", containerId, "code", code, "revision", current + 1)));
                    return saved;
                });
                return repository.find(s.organization(), result).orElseThrow();
            } catch (DuplicateKeyException duplicate) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
        });
    }

    public static DraftData.ContainerDefinition validate(String code, DraftData.ContainerDefinition input) {
        if (!CatalogRules.CODE_PATTERN.matcher(code).matches()) throw new IllegalArgumentException("Invalid code");
        Objects.requireNonNull(input);
        String name = required(input.name(), 160);
        String description = optional(input.description(), 500);
        String material = optional(input.material(), 120);
        String cap = optional(input.nominalCapacity(), 32);
        String capUnit = optional(input.capacityUnit(), 64);
        if ((cap == null) != (capUnit == null)) throw new IllegalArgumentException("Incomplete capacity");
        if (cap != null && (!cap.matches("[0-9]+(?:[.][0-9]+)?") || new BigDecimal(cap).signum() <= 0))
            throw new IllegalArgumentException("Invalid capacity");
        String closure = optional(input.closureLabel(), 120);
        String storage = optional(input.storageLabel(), 120);
        String handling = optional(input.handlingNote(), 500);
        return new DraftData.ContainerDefinition(name, description, material, cap, capUnit, closure, storage, handling);
    }

    static List<FieldChange> diff(DraftData.ContainerDefinition prev, DraftData.ContainerDefinition next) {
        var out = new ArrayList<FieldChange>();
        cmp(out, "name", prev.name(), next.name());
        cmp(out, "description", prev.description(), next.description());
        cmp(out, "material", prev.material(), next.material());
        cmp(out, "nominalCapacity", prev.nominalCapacity(), next.nominalCapacity());
        cmp(out, "capacityUnit", prev.capacityUnit(), next.capacityUnit());
        cmp(out, "closureLabel", prev.closureLabel(), next.closureLabel());
        cmp(out, "storageLabel", prev.storageLabel(), next.storageLabel());
        cmp(out, "handlingNote", prev.handlingNote(), next.handlingNote());
        return List.copyOf(out);
    }

    private static void cmp(List<FieldChange> out, String field, String before, String after) {
        if (!Objects.equals(before, after)) {
            out.add(new FieldChange(field, before, after,
                before == null ? "ADDED" : after == null ? "REMOVED" : "CHANGED"));
        }
    }

    private static String required(String value, int maxLen) {
        if (value == null || value.isBlank() || value.strip().length() > maxLen)
            throw new IllegalArgumentException("Required value");
        return value.strip();
    }

    private static String optional(String value, int maxLen) {
        if (value == null || value.isBlank()) return null;
        String trimmed = value.strip();
        if (trimmed.length() > maxLen) throw new IllegalArgumentException("Value too long");
        return trimmed;
    }

    private static int offset(int page) {
        if (page < 0 || page > 10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return page * PAGE_SIZE;
    }
}
