package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.CatalogDraft;
import com.labbuddy.catalog.domain.CatalogRules;
import com.labbuddy.catalog.domain.DraftBands;
import com.labbuddy.catalog.dto.DraftData;
import com.labbuddy.catalog.dto.request.ReferenceRangeDraftRequest;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse.Comparison;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse.FieldChange;
import com.labbuddy.catalog.dto.response.ReferenceRangeDraftResponse.Impact;
import com.labbuddy.catalog.repository.ReferenceRangeDraftRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public record ReferenceRangeDraftService(TenantTransactions tx, ReferenceRangeDraftRepository repository,
                                         IdempotencyService replay, AuditService audit, JsonMapper json) {
    private static final List<String> REQUIRED = List.of("catalog.read", "catalog.manage");
    private static final int PAGE_SIZE = 25;

    public List<ReferenceRangeDraftResponse> list(SessionAccess user, UUID revision, String search, String kind, int page) {
        if (search.length() > 160 || (!kind.isEmpty() && !Set.of("NUMERIC", "QUALITATIVE", "DESCRIPTIVE").contains(kind)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user, revision, REQUIRED, s ->
            repository.list(s.organization(), search.strip().toLowerCase(Locale.ROOT), kind, offset(page), PAGE_SIZE));
    }

    public List<ReferenceRangeDraftResponse> history(SessionAccess user, UUID revision, UUID id, int page) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s ->
            repository.history(s.organization(), id, offset(page), PAGE_SIZE));
    }

    public Impact impact(SessionAccess user, UUID revision, UUID id) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            var latest = repository.latest(s.organization(), id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            return repository.impact(s.organization(), latest);
        });
    }

    public Comparison compare(SessionAccess user, UUID revision, UUID id, long fromRev, long toRev) {
        if (fromRev < 1 || toRev < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            var prev = repository.findByRevision(s.organization(), id, fromRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next = repository.findByRevision(s.organization(), id, toRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            return new Comparison(id, next.code(), fromRev, toRev, diffDefinitions(prev.definition(), next.definition()));
        });
    }

    public ReferenceRangeDraftResponse save(SessionAccess user, UUID revision, UUID id, UUID key,
                                            ReferenceRangeDraftRequest input) {
        return tx.executeOrganizationAll(user, revision, REQUIRED, s -> {
            String code = input.code().strip().toUpperCase(Locale.ROOT);
            DraftData.ReferenceDefinition clean;
            CatalogDraft.Parameter probe;
            try {
                clean = validate(code, input.definition());
                probe = toProbeParameter(code, clean);
            } catch (IllegalArgumentException | NullPointerException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            var bytes = json.writeValueAsBytes(input);
            if (bytes.length > 49152) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            try {
                UUID result = replay.onceOrganization(s, "POST /catalog/references" + (id == null ? "" : "/" + id), key, bytes, () -> {
                    UUID referenceId = id;
                    long current = 0;
                    if (referenceId == null) {
                        if (input.expectedRevision() != 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
                        referenceId = repository.create(s.organization(), code);
                    } else {
                        repository.serialize(s.organization(), referenceId);
                        var head = repository.history(s.organization(), referenceId, 0, 1).stream().findFirst()
                            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
                        current = head.revision();
                        if (current != input.expectedRevision() || !head.code().equals(code))
                            throw new ResponseStatusException(HttpStatus.CONFLICT);
                    }
                    UUID saved = repository.append(s.organization(), s.actor(), referenceId, current + 1,
                        input.reason().strip(), clean);
                    try {
                        DraftBands.verifyStructuredReferences(s.organization(), saved, probe);
                    } catch (IllegalArgumentException overlap) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "REFERENCE_INTERVAL_OVERLAP");
                    }
                    audit.append(s, "ORGANIZATION", "REFERENCE_RANGE_DRAFT_SAVED", "reference_range_draft", saved,
                        json.writeValueAsString(Map.of("referenceId", referenceId, "code", code, "revision", current + 1)));
                    return saved;
                });
                return repository.find(s.organization(), result).orElseThrow();
            } catch (DuplicateKeyException duplicate) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
        });
    }

    public static DraftData.ReferenceDefinition validate(String code, DraftData.ReferenceDefinition input) {
        if (!CatalogRules.CODE_PATTERN.matcher(code).matches()) throw new IllegalArgumentException("Invalid code");
        Objects.requireNonNull(input);
        String name = required(input.name(), 160);
        String description = optional(input.description(), 500);
        CatalogDraft.Kind kind = CatalogDraft.Kind.valueOf(input.parameterKind());
        DraftData.Unit unit = input.unit() == null ? null
            : new DraftData.Unit(required(input.unit().code(), 32), required(input.unit().label(), 64));
        if (kind == CatalogDraft.Kind.NUMERIC && unit == null)
            throw new IllegalArgumentException("Unit required for numeric reference");
        if (kind != CatalogDraft.Kind.NUMERIC && unit != null)
            throw new IllegalArgumentException("Unit only allowed for numeric reference");
        List<String> options = input.options() == null ? List.of()
            : input.options().stream().map(o -> required(o, 120)).toList();
        if (input.ranges() == null || input.ranges().isEmpty() || input.ranges().size() > 100)
            throw new IllegalArgumentException("Provide 1..100 reference rows");
        return new DraftData.ReferenceDefinition(name, description, kind.name(), unit, options, List.copyOf(input.ranges()));
    }

    public static CatalogDraft.Parameter toProbeParameter(String code, DraftData.ReferenceDefinition def) {
        return new CatalogDraft.Parameter(code, def.name(), CatalogDraft.Kind.valueOf(def.parameterKind()),
            def.unit() == null ? null : new CatalogDraft.Unit(def.unit().code(), def.unit().label()),
            def.options(),
            def.ranges().stream().map(r -> new CatalogDraft.Range(
                r.criteria(), r.display(), r.lower(), r.includeLower(), r.upper(), r.includeUpper(),
                r.criticalReviewNote(), r.purpose(),
                r.applicability() == null ? null : new CatalogDraft.Applicability(
                    r.applicability().sex(), r.applicability().ageUnit(),
                    r.applicability().minAge(), r.applicability().maxAge()),
                r.qualitativeValue())).toList(),
            null, null, null, null, null, null);
    }

    static List<FieldChange> diffDefinitions(DraftData.ReferenceDefinition prev, DraftData.ReferenceDefinition next) {
        var changes = new ArrayList<FieldChange>();
        compareField(changes, "name", prev.name(), next.name());
        compareField(changes, "description", prev.description(), next.description());
        compareField(changes, "parameterKind", prev.parameterKind(), next.parameterKind());
        compareField(changes, "unit", formatUnit(prev.unit()), formatUnit(next.unit()));
        compareField(changes, "options", String.join(", ", prev.options()), String.join(", ", next.options()));
        int max = Math.max(prev.ranges().size(), next.ranges().size());
        for (int i = 0; i < max; i++) {
            String before = i < prev.ranges().size() ? formatRange(prev.ranges().get(i)) : null;
            String after = i < next.ranges().size() ? formatRange(next.ranges().get(i)) : null;
            if (!Objects.equals(before, after)) {
                changes.add(new FieldChange("range[" + (i + 1) + "]", before, after,
                    before == null ? "ADDED" : after == null ? "REMOVED" : "CHANGED"));
            }
        }
        return List.copyOf(changes);
    }

    private static void compareField(List<FieldChange> out, String name, String before, String after) {
        if (!Objects.equals(before, after)) {
            out.add(new FieldChange(name, before, after,
                before == null ? "ADDED" : after == null ? "REMOVED" : "CHANGED"));
        }
    }

    private static String formatUnit(DraftData.Unit u) {
        return u == null ? null : u.code() + " (" + u.label() + ")";
    }

    public static String formatRange(DraftData.Range r) {
        var sb = new StringBuilder();
        sb.append(r.purpose() == null ? "DRAFT" : r.purpose()).append(": ").append(r.criteria()).append(" -> ").append(r.display());
        if (r.applicability() != null) {
            var a = r.applicability();
            sb.append(" [");
            if (a.sex() != null) sb.append("sex=").append(a.sex()).append(" ");
            if (a.ageUnit() != null) sb.append("age=").append(a.minAge() == null ? "" : a.minAge())
                .append("-").append(a.maxAge() == null ? "" : a.maxAge()).append(" ").append(a.ageUnit());
            sb.append("]");
        }
        if (r.lower() != null || r.upper() != null) {
            sb.append(" ")
                .append(Boolean.TRUE.equals(r.includeLower()) ? "[" : "(")
                .append(r.lower() == null ? "" : r.lower().toPlainString()).append("..")
                .append(r.upper() == null ? "" : r.upper().toPlainString())
                .append(Boolean.TRUE.equals(r.includeUpper()) ? "]" : ")");
        }
        if (r.qualitativeValue() != null) sb.append(" value=").append(r.qualitativeValue());
        if (r.criticalReviewNote() != null && !r.criticalReviewNote().isBlank())
            sb.append(" note=").append(r.criticalReviewNote());
        return sb.toString();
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
