package com.labbuddy.catalog.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.catalog.domain.PriceMasterRules;
import com.labbuddy.catalog.dto.request.PriceDraftRequest.*;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PriceMasterDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import com.labbuddy.catalog.repository.PriceDraftMasterRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** Application service for draft-only Price Master workflows (no live billing/tax/rounding math). */
@Service
public class PriceDraftMasterService {
    private static final List<String> ORG_MANAGE = List.of("price.read", "price.manage");

    private final TenantTransactions tx;
    private final PriceDraftMasterRepository repository;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;

    PriceDraftMasterService(TenantTransactions tx, PriceDraftMasterRepository repository,
                            IdempotencyService replay, AuditService audit, JsonMapper json) {
        this.tx = tx;
        this.repository = repository;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
    }

    public List<BranchOption> branches(SessionAccess user, UUID rev) {
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> repository.activeBranches());
    }

    public List<PriceableItem> items(SessionAccess user, UUID rev) {
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            boolean includePackages = hasPackageRead(user, rev);
            return repository.priceableItems(s.organization(), includePackages);
        });
    }

    public CatalogPageResponse<Category> listCategories(SessionAccess user, UUID rev, String kind,
                                                        String q, Boolean active, int page, int size) {
        checkPage(page, size, 100);
        return tx.executeReadOrOrganization(user, rev, "price.read", s ->
            repository.listCategories(s.organization(), kind, q, active, page, size));
    }

    public Category createCategory(SessionAccess user, UUID rev, UUID key, CreateCategory input) {
        String code = PriceMasterRules.normalizeCode(input.code());
        String name = PriceMasterRules.normalizeText(input.name());
        if (!PriceMasterRules.validCode(code) || name.isEmpty() || name.length() > PriceMasterRules.MAX_CATEGORY_NAME) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            requireMfa();
            byte[] canonical = json.writeValueAsBytes(Map.of("kind", input.kind(), "code", code, "name", name));
            UUID id = replay.onceOrganization(s, "POST /catalog/price-drafts/categories", key, canonical, () -> {
                repository.lockDomain(s.organization());
                if (repository.categoryCodeExists(s.organization(), code)) {
                    throw new CatalogConflict("PRICE_CATEGORY_CODE_EXISTS");
                }
                UUID created = repository.insertCategory(s.organization(), s.actor(), input.kind(), code, name);
                audit.append(s, "ORGANIZATION", "PRICE_CATEGORY_CREATED", "price_category", created,
                    json.writeValueAsString(Map.of("kind", input.kind(), "code", code, "active", true)));
                return created;
            });
            return repository.readCategory(s.organization(), id);
        });
    }

    public Category updateCategory(SessionAccess user, UUID rev, UUID key, UUID id, UpdateCategory input) {
        if (input.name() == null && input.active() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextName = input.name() == null ? null : PriceMasterRules.normalizeText(input.name());
        if (nextName != null && (nextName.isEmpty() || nextName.length() > PriceMasterRules.MAX_CATEGORY_NAME)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            requireMfa();
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("id", id);
            payload.put("expectedVersion", input.expectedVersion());
            payload.put("name", nextName);
            payload.put("active", input.active());
            UUID savedId = replay.onceOrganization(s, "PATCH /catalog/price-drafts/categories/" + id, key,
                json.writeValueAsBytes(payload), () -> {
                    repository.lockDomain(s.organization());
                    var updated = repository.updateCategory(s.organization(), id, input.expectedVersion(), nextName, input.active());
                    audit.append(s, "ORGANIZATION", "PRICE_CATEGORY_UPDATED", "price_category", id,
                        json.writeValueAsString(Map.of("version", updated.version(), "active", updated.active())));
                    return id;
                });
            return repository.readCategory(s.organization(), savedId);
        });
    }

    public CatalogPageResponse<Schedule> listSchedules(SessionAccess user, UUID rev, UUID branchId, boolean orgOnly,
                                                       String categoryKind, UUID categoryId, String currency,
                                                       Boolean active, String q, int page, int size, String sort) {
        checkPage(page, size, 100);
        if (q != null && q.length() > 160) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            try {
                return repository.searchSchedules(s.organization(), branchId, orgOnly, categoryKind, categoryId,
                    currency, active, q, page, size, sort);
            } catch (IllegalArgumentException bad) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        });
    }

    public Schedule createSchedule(SessionAccess user, UUID rev, UUID key, CreateSchedule input) {
        String code = PriceMasterRules.normalizeCode(input.code());
        String name = PriceMasterRules.normalizeText(input.name());
        String desc;
        String currency;
        try {
            desc = PriceMasterRules.normalizeOptionalText(input.description(), PriceMasterRules.MAX_DESCRIPTION);
            currency = PriceMasterRules.normalizeCurrency(input.currency());
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        if (!PriceMasterRules.validCode(code) || name.isEmpty() || name.length() > PriceMasterRules.MAX_LIST_NAME) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        boolean orgScope = input.branchId() == null;
        if (orgScope) {
            return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
                requireMfa();
                return createScheduleInScope(s, key, code, name, desc, null, input.categoryKind(), input.categoryId(), currency, true);
            });
        }
        return tx.execute(user, rev, "price.manage", false, s -> {
            requireBranchRead(user, rev);
            requireMfa();
            if (!s.branch().equals(input.branchId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            return createScheduleInScope(s, key, code, name, desc, input.branchId(), input.categoryKind(), input.categoryId(), currency, false);
        });
    }

    private Schedule createScheduleInScope(TenantTransactions.Scope s, UUID key, String code, String name,
                                             String desc, UUID branchId, String categoryKind, UUID categoryId,
                                             String currency, boolean orgScope) {
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("code", code);
        canonical.put("name", name);
        canonical.put("description", desc);
        canonical.put("branchId", branchId == null ? "" : branchId.toString());
        canonical.put("categoryKind", categoryKind);
        canonical.put("categoryId", categoryId.toString());
        canonical.put("currency", currency);
        byte[] bytes = json.writeValueAsBytes(canonical);
        String op = "POST /catalog/price-drafts/schedules";
        UUID listId = orgScope
            ? replay.onceOrganization(s, op, key, bytes, () -> doCreateSchedule(s, code, name, desc, null, categoryKind, categoryId, currency))
            : replay.once(s, op, key, bytes, () -> doCreateSchedule(s, code, name, desc, branchId, categoryKind, categoryId, currency));
        return repository.readSchedule(s.organization(), listId);
    }

    private UUID doCreateSchedule(TenantTransactions.Scope s, String code, String name, String desc,
                                  UUID branchId, String categoryKind, UUID categoryId, String currency) {
        repository.lockDomain(s.organization());
        if (repository.scheduleCodeExists(s.organization(), code)) throw new CatalogConflict("PRICE_SCHEDULE_EXISTS");
        if (!repository.activeCategoryExists(s.organization(), categoryId, categoryKind)) {
            throw new CatalogConflict("PRICE_CATEGORY_NOT_FOUND");
        }
        if (branchId != null && !repository.isActiveBranch(branchId)) {
            throw new CatalogConflict("PRICE_BRANCH_NOT_FOUND");
        }
        UUID id = repository.insertSchedule(s.organization(), s.actor(), branchId, code, name, desc, categoryKind, categoryId, currency);
        audit.append(s, branchId == null ? "ORGANIZATION" : "BRANCH", "PRICE_SCHEDULE_CREATED", "price_schedule", id,
            json.writeValueAsString(Map.of("code", code, "categoryKind", categoryKind, "currency", currency,
                "scope", branchId == null ? "ORGANIZATION" : "BRANCH")));
        return id;
    }

    public Schedule updateSchedule(SessionAccess user, UUID rev, UUID key, UUID listId, UpdateSchedule input) {
        if (input.name() == null && input.description() == null && input.active() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextName = input.name() == null ? null : PriceMasterRules.normalizeText(input.name());
        if (nextName != null && (nextName.isEmpty() || nextName.length() > PriceMasterRules.MAX_LIST_NAME)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        String nextDesc;
        try {
            nextDesc = input.description() == null ? null
                : PriceMasterRules.normalizeOptionalText(input.description(), PriceMasterRules.MAX_DESCRIPTION);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            var meta = repository.readScheduleMeta(s.organization(), listId);
            boolean orgScope = meta.branchId() == null;
            authorizeManage(user, rev, s, meta.branchId());
            requireMfa();
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("listId", listId);
            payload.put("expectedVersion", input.expectedVersion());
            payload.put("name", nextName);
            payload.put("description", nextDesc);
            payload.put("active", input.active());
            byte[] bytes = json.writeValueAsBytes(payload);
            String op = "PATCH /catalog/price-drafts/schedules/" + listId;
            var action = (java.util.function.Supplier<UUID>) () -> {
                repository.lockDomain(s.organization());
                var locked = repository.lockScheduleMeta(s.organization(), listId);
                if (locked.version() != input.expectedVersion()) throw new CatalogConflict("PRICE_SCHEDULE_STALE");
                String finalName = nextName != null ? nextName : locked.name();
                String finalDesc = input.description() != null ? nextDesc : locked.description();
                boolean finalActive = input.active() != null ? input.active() : locked.active();
                repository.updateScheduleMeta(s.organization(), listId, finalName, finalDesc, finalActive);
                audit.append(s, orgScope ? "ORGANIZATION" : "BRANCH", "PRICE_SCHEDULE_UPDATED", "price_schedule", listId,
                    json.writeValueAsString(Map.of("previousVersion", locked.version(), "newVersion", locked.version() + 1, "active", finalActive)));
                return listId;
            };
            UUID saved = orgScope ? replay.onceOrganization(s, op, key, bytes, action) : replay.once(s, op, key, bytes, action);
            return repository.readSchedule(s.organization(), saved);
        });
    }

    public BulkPreview previewBulk(SessionAccess user, UUID rev, UUID listId, BulkRevision input) {
        var parsed = parseBulk(input);
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            var meta = repository.readScheduleMeta(s.organization(), listId);
            authorizeManage(user, rev, s, meta.branchId());
            if (!meta.currency().equals(parsed.currency())
                    || !meta.categoryKind().equals(parsed.categoryKind())
                    || !meta.categoryId().equals(parsed.categoryId())) {
                throw new CatalogConflict("PRICE_SCHEDULE_SCOPE_MISMATCH");
            }
            return repository.preview(s.organization(), listId, meta, parsed.currency(),
                parsed.from(), parsed.until(), parsed.categoryKind(), parsed.categoryId(),
                parsed.tests(), parsed.packages(), hasPackageRead(user, rev));
        });
    }

    public Saved appendBulkRevision(SessionAccess user, UUID rev, UUID key, UUID listId, BulkRevision input) {
        var parsed = parseBulk(input);
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            var meta = repository.readScheduleMeta(s.organization(), listId);
            boolean orgScope = meta.branchId() == null;
            authorizeManage(user, rev, s, meta.branchId());
            requireMfa();
            if (!meta.currency().equals(parsed.currency())
                    || !meta.categoryKind().equals(parsed.categoryKind())
                    || !meta.categoryId().equals(parsed.categoryId())) {
                throw new CatalogConflict("PRICE_SCHEDULE_SCOPE_MISMATCH");
            }
            if (orgScope != (parsed.parentRevision() == null)) throw new CatalogConflict("PRICE_DRAFT_SCOPE");
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("listId", listId);
            canonical.put("expectedRevision", input.expectedRevision());
            canonical.put("currency", parsed.currency());
            canonical.put("effectiveFrom", parsed.from().toString());
            canonical.put("effectiveUntil", parsed.until() == null ? "" : parsed.until().toString());
            canonical.put("reason", parsed.reason());
            canonical.put("categoryKind", parsed.categoryKind());
            canonical.put("categoryId", parsed.categoryId());
            canonical.put("parentRevision", parsed.parentRevision() == null ? "" : parsed.parentRevision().toString());
            canonical.put("eligibleBranches", new TreeSet<>(parsed.eligibleBranches()).stream().map(UUID::toString).toList());
            canonical.put("tests", new TreeMap<>(parsed.tests()).entrySet().stream()
                .map(e -> e.getKey() + "=" + e.getValue().toPlainString()).toList());
            canonical.put("packages", new TreeMap<>(parsed.packages()).entrySet().stream()
                .map(e -> e.getKey() + "=" + e.getValue().toPlainString()).toList());
            byte[] bytes = json.writeValueAsBytes(canonical);
            String op = "POST /catalog/price-drafts/schedules/" + listId + "/revisions";
            var action = (java.util.function.Supplier<UUID>) () -> {
                repository.lockDomain(s.organization());
                long latest = repository.latestRevision(s.organization(), listId);
                if (latest != input.expectedRevision()) throw new CatalogConflict("PRICE_DRAFT_STALE");
                if (!repository.overlappingLists(s.organization(), meta.branchId(), listId,
                        parsed.categoryKind(), parsed.categoryId(), parsed.currency(),
                        parsed.from(), parsed.until()).isEmpty()) {
                    throw new CatalogConflict("PRICE_DRAFT_OVERLAP");
                }
                if (orgScope) {
                    var activeIds = repository.activeBranches().stream().map(BranchOption::id)
                        .collect(java.util.stream.Collectors.toSet());
                    if (!activeIds.containsAll(parsed.eligibleBranches())) {
                        throw new CatalogConflict("PRICE_BRANCH_NOT_FOUND");
                    }
                }
                UUID revId = repository.insertRevision(s.organization(), s.actor(), listId, latest + 1,
                    parsed.currency(), parsed.from(), parsed.until(), parsed.reason(),
                    parsed.categoryKind(), parsed.categoryId(), parsed.parentRevision(),
                    parsed.eligibleBranches(), parsed.tests(), parsed.packages(), orgScope);
                audit.append(s, orgScope ? "ORGANIZATION" : "BRANCH", "PRICE_DRAFT_BULK_STAGED", "price_draft", revId,
                    json.writeValueAsString(Map.of("listId", listId, "revision", latest + 1,
                        "testCount", parsed.tests().size(), "packageCount", parsed.packages().size(),
                        "scope", orgScope ? "ORGANIZATION" : "BRANCH")));
                return revId;
            };
            UUID revId = orgScope ? replay.onceOrganization(s, op, key, bytes, action) : replay.once(s, op, key, bytes, action);
            return new Saved(revId, listId, repository.revisionNumber(s.organization(), listId, revId));
        });
    }

    public CatalogPageResponse<Revision> history(SessionAccess user, UUID rev, UUID listId, int page, int size) {
        checkPage(page, size, 25);
        return tx.executeReadOrOrganization(user, rev, "price.read", s ->
            repository.history(s.organization(), listId, page, size));
    }

    public List<InheritedEntry> compare(SessionAccess user, UUID rev, UUID branchId, UUID orgRevisionId,
                                        UUID branchRevisionId, String q, UUID departmentId) {
        return tx.executeReadOrOrganization(user, rev, "price.read", s -> {
            if (!tx.hasPermission(user, rev, "price.read", true) && !s.branch().equals(branchId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            return repository.compare(s.organization(), branchId, orgRevisionId, branchRevisionId,
                q, departmentId, hasPackageRead(user, rev));
        });
    }

    private void authorizeManage(SessionAccess user, UUID rev, TenantTransactions.Scope s, UUID targetBranch) {
        if (targetBranch == null) {
            if (!tx.hasPermission(user, rev, "price.manage", true)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        } else {
            if (!s.branch().equals(targetBranch) || !tx.hasPermission(user, rev, "price.manage", false)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
        }
    }

    private void requireBranchRead(SessionAccess user, UUID rev) {
        if (!tx.hasPermission(user, rev, "price.read", true) && !tx.hasPermission(user, rev, "price.read", false)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    private void requireMfa() {
        if (!tx.hasEnrolledMfa()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "MFA_REQUIRED");
    }

    private boolean hasPackageRead(SessionAccess user, UUID rev) {
        return tx.hasPermission(user, rev, "package.read", true) || tx.hasPermission(user, rev, "package.read", false);
    }

    private record ParsedBulk(String currency, java.time.Instant from, java.time.Instant until, String reason,
                              String categoryKind, UUID categoryId, UUID parentRevision,
                              Set<UUID> eligibleBranches, Map<UUID, BigDecimal> tests, Map<UUID, BigDecimal> packages) {}

    private static ParsedBulk parseBulk(BulkRevision input) {
        try {
            String currency = PriceMasterRules.normalizeCurrency(input.currency());
            PriceMasterRules.validatePeriod(input.effectiveFrom(), input.effectiveUntil());
            String reason = PriceMasterRules.normalizeText(input.reason());
            if (reason.isEmpty() || reason.length() > PriceMasterRules.MAX_REASON) {
                throw new IllegalArgumentException("Invalid reason");
            }
            Set<UUID> eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
            if (input.parentRevision() != null && !eligible.isEmpty()) {
                throw new IllegalArgumentException("Branch overrides cannot specify eligible branches");
            }
            var tests = new LinkedHashMap<UUID, BigDecimal>();
            if (input.testEntries() != null) {
                for (var item : input.testEntries()) {
                    if (tests.putIfAbsent(item.definitionRevision(), PriceMasterRules.parseNonNegativeDecimal(item.amount())) != null) {
                        throw new IllegalArgumentException("Duplicate test revision");
                    }
                }
            }
            var pkgs = new LinkedHashMap<UUID, BigDecimal>();
            if (input.packageEntries() != null) {
                for (var item : input.packageEntries()) {
                    if (pkgs.putIfAbsent(item.packageRevision(), PriceMasterRules.parseNonNegativeDecimal(item.amount())) != null) {
                        throw new IllegalArgumentException("Duplicate package revision");
                    }
                }
            }
            if (tests.isEmpty() && pkgs.isEmpty()) throw new IllegalArgumentException("At least one entry required");
            if (tests.size() + pkgs.size() > PriceMasterRules.MAX_BULK_ITEMS) {
                throw new IllegalArgumentException("Too many entries");
            }
            PriceMasterRules.validateEntries(tests);
            PriceMasterRules.validateEntries(pkgs);
            return new ParsedBulk(currency, input.effectiveFrom(), input.effectiveUntil(), reason,
                input.categoryKind(), input.categoryId(), input.parentRevision(), eligible, tests, pkgs);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
    }

    private static void checkPage(int page, int size, int maxSize) {
        if (page < 0 || size < 1 || size > maxSize) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
