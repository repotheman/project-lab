package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.PackageMasterRules;
import com.labbuddy.catalog.dto.request.PackageDraftRequest.CreatePackage;
import com.labbuddy.catalog.dto.request.PackageDraftRequest.RevisePackage;
import com.labbuddy.catalog.dto.request.PackageDraftRequest.UpdateIdentity;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PackageDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.repository.PackageDraftMasterRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** Application service for independent draft-only Package and Profile Master workflows. */
@Service
public class PackageDraftMasterService {
    private static final List<String> ORG_MANAGE = List.of("package.read", "package.manage");

    private final TenantTransactions tx;
    private final PackageDraftMasterRepository repository;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;

    PackageDraftMasterService(TenantTransactions tx, PackageDraftMasterRepository repository,
                              IdempotencyService replay, AuditService audit, JsonMapper json) {
        this.tx = tx;
        this.repository = repository;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
    }

    public List<AvailableTest> availableTests(SessionAccess user, UUID rev) {
        return tx.executeReadOrOrganization(user, rev, "package.read", s -> repository.availableTests(s.organization()));
    }

    public List<AvailableParameter> availableParameters(SessionAccess user, UUID rev) {
        return tx.executeReadOrOrganization(user, rev, "package.read", s -> repository.availableParameters(s.organization()));
    }

    public CatalogPageResponse<Summary> list(SessionAccess user, UUID rev, String kind, Boolean active,
                                             String q, int page, int size, String sort) {
        checkPage(page, size, 100);
        if (q != null && q.length() > 160) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganization(user, rev, "package.read", s -> {
            try {
                return repository.search(s.organization(), kind, active, q, page, size, sort);
            } catch (IllegalArgumentException bad) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        });
    }

    public Saved create(SessionAccess user, UUID rev, UUID key, CreatePackage input) {
        String code = PackageMasterRules.normalizeCode(input.code());
        String name, desc, reason;
        List<UUID> testRevs = input.definitionRevisions();
        List<UUID> paramRevs = input.parameterRevisions() == null ? List.of() : input.parameterRevisions();
        Presentation pres;
        try {
            if (!PackageMasterRules.validCode(code)) throw new IllegalArgumentException("Invalid code");
            name = PackageMasterRules.normalizeRequiredText(input.name(), PackageMasterRules.MAX_NAME);
            desc = PackageMasterRules.normalizeOptionalText(input.description(), PackageMasterRules.MAX_DESCRIPTION);
            reason = PackageMasterRules.normalizeRequiredText(input.reason(), PackageMasterRules.MAX_REASON);
            if ("PACKAGE".equals(input.kind())) {
                if (!paramRevs.isEmpty() || input.presentation() != null)
                    throw new IllegalArgumentException("Packages cannot contain independent parameters or profile presentation");
                PackageMasterRules.validateMemberList(testRevs);
                pres = null;
            } else {
                validateProfileMembers(testRevs, paramRevs);
                pres = normalizeAndValidatePresentation(input.presentation(), testRevs, paramRevs);
            }
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("kind", input.kind());
            canonical.put("code", code);
            canonical.put("name", name);
            canonical.put("description", desc);
            canonical.put("reason", reason);
            canonical.put("definitionRevisions", testRevs);
            if (!paramRevs.isEmpty()) canonical.put("parameterRevisions", paramRevs);
            if (pres != null) canonical.put("presentation", pres);
            UUID revId = replay.onceOrganization(s, "POST /catalog/package-drafts", key,
                json.writeValueAsBytes(canonical), () -> {
                    repository.lockDomain(s.organization());
                    if (repository.codeExists(s.organization(), code)) throw new CatalogConflict("PACKAGE_CODE_EXISTS");
                    var components = testRevs.isEmpty() ? List.<com.labbuddy.catalog.domain.DraftComposition.Component>of()
                        : repository.resolveAndCheckDuplicates(s.organization(), testRevs);
                    var pinnedParams = repository.resolveAndCheckProfileParameters(s.organization(), paramRevs);
                    UUID created = repository.insertIdentityAndFirstRevision(s.organization(), s.actor(),
                        input.kind(), code, name, desc, reason, components, pinnedParams, pres);
                    var detail = repository.readRevisionSummary(s.organization(), created, false);
                    audit.append(s, "ORGANIZATION", "PACKAGE_DRAFT_CREATED", "composition_draft", created,
                        json.writeValueAsString(Map.of("groupId", detail.groupId(), "code", code,
                            "kind", input.kind(), "revision", 1,
                            "componentCount", components.size() + pinnedParams.size())));
                    return created;
                });
            var detail = repository.readRevisionSummary(s.organization(), revId, false);
            return new Saved(revId, detail.groupId(), detail.revision());
        });
    }

    public Saved revise(SessionAccess user, UUID rev, UUID key, UUID groupId, RevisePackage input) {
        String name, reason;
        List<UUID> testRevs = input.definitionRevisions();
        List<UUID> paramRevs = input.parameterRevisions() == null ? List.of() : input.parameterRevisions();
        try {
            name = PackageMasterRules.normalizeRequiredText(input.name(), PackageMasterRules.MAX_NAME);
            reason = PackageMasterRules.normalizeRequiredText(input.reason(), PackageMasterRules.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("groupId", groupId);
            canonical.put("expectedRevision", input.expectedRevision());
            canonical.put("name", name);
            canonical.put("reason", reason);
            canonical.put("definitionRevisions", testRevs);
            if (!paramRevs.isEmpty()) canonical.put("parameterRevisions", paramRevs);
            if (input.presentation() != null) canonical.put("presentation", input.presentation());
            UUID revId = replay.onceOrganization(s, "POST /catalog/package-drafts/" + groupId + "/revisions", key,
                json.writeValueAsBytes(canonical), () -> {
                    repository.lockDomain(s.organization());
                    var identity = repository.lockIdentity(s.organization(), groupId);
                    Presentation pres;
                    try {
                        if ("PACKAGE".equals(identity.kind())) {
                            if (!paramRevs.isEmpty() || input.presentation() != null)
                                throw new IllegalArgumentException("Packages cannot contain independent parameters or profile presentation");
                            PackageMasterRules.validateMemberList(testRevs);
                            pres = null;
                        } else {
                            validateProfileMembers(testRevs, paramRevs);
                            pres = normalizeAndValidatePresentation(input.presentation(), testRevs, paramRevs);
                        }
                    } catch (IllegalArgumentException bad) {
                        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
                    }
                    long latest = repository.latestRevision(s.organization(), groupId);
                    if (latest != input.expectedRevision()) throw new CatalogConflict("COMPOSITION_STALE");
                    var components = testRevs.isEmpty() ? List.<com.labbuddy.catalog.domain.DraftComposition.Component>of()
                        : repository.resolveAndCheckDuplicates(s.organization(), testRevs);
                    var pinnedParams = repository.resolveAndCheckProfileParameters(s.organization(), paramRevs);
                    UUID created = repository.insertRevision(s.organization(), s.actor(), groupId, latest + 1,
                        identity.kind(), name, reason, components, pinnedParams, pres);
                    repository.touchIdentity(s.organization(), groupId);
                    audit.append(s, "ORGANIZATION", "PACKAGE_DRAFT_REVISED", "composition_draft", created,
                        json.writeValueAsString(Map.of("groupId", groupId, "code", identity.code(),
                            "kind", identity.kind(), "revision", latest + 1,
                            "componentCount", components.size() + pinnedParams.size())));
                    return created;
                });
            var detail = repository.readRevisionSummary(s.organization(), revId, false);
            return new Saved(revId, groupId, detail.revision());
        });
    }

    private static void validateProfileMembers(List<UUID> testRevs, List<UUID> paramRevs) {
        if (testRevs.isEmpty() && paramRevs.isEmpty())
            throw new IllegalArgumentException("Profile requires at least one test or reusable parameter");
        if (testRevs.size() + paramRevs.size() > PackageMasterRules.MAX_COMPONENTS)
            throw new IllegalArgumentException("Profile exceeds max member count");
        if (new HashSet<>(testRevs).size() != testRevs.size() || testRevs.stream().anyMatch(Objects::isNull))
            throw new IllegalArgumentException("Duplicate or null test revision");
        if (new HashSet<>(paramRevs).size() != paramRevs.size() || paramRevs.stream().anyMatch(Objects::isNull))
            throw new IllegalArgumentException("Duplicate or null parameter revision");
    }

    private static Presentation normalizeAndValidatePresentation(com.labbuddy.catalog.dto.request.PackageDraftRequest.Presentation input,
                                                                  List<UUID> testRevs, List<UUID> paramRevs) {
        if (input == null) return null;
        String heading = PackageMasterRules.normalizeOptionalText(input.heading(), 160);
        String reportingTitle = PackageMasterRules.normalizeOptionalText(input.reportingTitle(), 160);
        String reportNote = PackageMasterRules.normalizeOptionalText(input.reportNote(), 500);
        var validTests = new HashSet<>(testRevs);
        var validParams = new HashSet<>(paramRevs);
        var placed = new HashSet<String>();
        var sections = new ArrayList<ProfileSection>();
        if (input.sections() != null) {
            for (var sec : input.sections()) {
                String title = PackageMasterRules.normalizeRequiredText(sec.title(), 120);
                var entries = new ArrayList<SectionEntry>();
                for (var e : sec.entries()) {
                    boolean ok = "TEST".equals(e.kind()) ? validTests.contains(e.revisionId())
                        : "PARAMETER".equals(e.kind()) && validParams.contains(e.revisionId());
                    if (!ok) throw new IllegalArgumentException("Section entry does not match profile pins");
                    if (!placed.add(e.kind() + ":" + e.revisionId()))
                        throw new IllegalArgumentException("Duplicate entry across profile sections");
                    entries.add(new SectionEntry(e.kind(), e.revisionId()));
                }
                sections.add(new ProfileSection(title, List.copyOf(entries)));
            }
        }
        return new Presentation(heading, reportingTitle, reportNote, List.copyOf(sections));
    }

    public Summary updateIdentity(SessionAccess user, UUID rev, UUID key, UUID groupId, UpdateIdentity input) {
        if (input.description() == null && input.active() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextDesc;
        try {
            nextDesc = input.description() == null ? null
                : PackageMasterRules.normalizeOptionalText(input.description(), PackageMasterRules.MAX_DESCRIPTION);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("groupId", groupId);
            canonical.put("expectedVersion", input.expectedVersion());
            canonical.put("description", nextDesc);
            canonical.put("active", input.active());
            replay.onceOrganization(s, "PATCH /catalog/package-drafts/" + groupId, key,
                json.writeValueAsBytes(canonical), () -> {
                    repository.lockDomain(s.organization());
                    var identity = repository.lockIdentity(s.organization(), groupId);
                    if (identity.version() != input.expectedVersion()) throw new CatalogConflict("PACKAGE_IDENTITY_STALE");
                    String finalDesc = input.description() != null ? nextDesc : identity.description();
                    boolean finalActive = input.active() != null ? input.active() : identity.active();
                    repository.updateIdentity(s.organization(), groupId, finalDesc, finalActive);
                    audit.append(s, "ORGANIZATION", "PACKAGE_IDENTITY_UPDATED", "composition_identity", groupId,
                        json.writeValueAsString(Map.of("previousVersion", identity.version(),
                            "newVersion", identity.version() + 1, "active", finalActive)));
                    return groupId;
                });
            var identity = repository.lockIdentity(s.organization(), groupId);
            var page = repository.search(s.organization(), identity.kind(), null, identity.code(), 0, 10, "code");
            return page.items().stream().filter(i -> i.groupId().equals(groupId)).findFirst()
                .orElseThrow(() -> new CatalogConflict("PACKAGE_NOT_FOUND"));
        });
    }

    public CatalogPageResponse<RevisionDetail> history(SessionAccess user, UUID rev, UUID groupId, int page, int size) {
        checkPage(page, size, 25);
        return tx.executeReadOrOrganization(user, rev, "package.read", s ->
            repository.history(s.organization(), groupId, page, size, hasPriceRead(user, rev)));
    }

    public RevisionDetail preview(SessionAccess user, UUID rev, UUID revisionId, List<UUID> standalone) {
        return tx.executeReadOrOrganization(user, rev, "package.read", s ->
            repository.preview(s.organization(), revisionId, standalone == null ? List.of() : standalone,
                hasPriceRead(user, rev)));
    }

    public List<ComponentDiff> diff(SessionAccess user, UUID rev, UUID groupId, long from, long to) {
        if (from < 1 || to < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganization(user, rev, "package.read", s ->
            repository.diff(s.organization(), groupId, from, to));
    }

    public ProfileDiff profileDiff(SessionAccess user, UUID rev, UUID groupId, long from, long to) {
        if (from < 1 || to < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganization(user, rev, "package.read", s ->
            repository.profileDiff(s.organization(), groupId, from, to));
    }

    private boolean hasPriceRead(SessionAccess user, UUID rev) {
        return tx.hasPermission(user, rev, "price.read", true) || tx.hasPermission(user, rev, "price.read", false);
    }

    private static void checkPage(int page, int size, int maxSize) {
        if (page < 0 || size < 1 || size > maxSize) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
