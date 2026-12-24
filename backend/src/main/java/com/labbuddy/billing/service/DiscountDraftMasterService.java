package com.labbuddy.billing.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.billing.domain.DiscountPolicy;
import com.labbuddy.billing.dto.request.DiscountDraftRequest.*;
import com.labbuddy.billing.dto.response.DiscountDraftResponse.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.repository.DiscountDraftMasterRepository;
import com.labbuddy.shared.domain.EmployeePolicy;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Application service for draft-only Discount Master & employee discount restrictions.
 * Enforces MFA enrollment for discount writes, fresh TOTP + separation of duties for restriction add/revoke,
 * and configurable organization maxOverrideValue ceilings for BOUNDED_REPLACEMENT.
 */
@Service
public class DiscountDraftMasterService {
    private static final List<String> READ_OR_RESTRICT = List.of("discount.read", "discount.restrict");
    private static final List<String> ORG_MANAGE = List.of("discount.read", "discount.manage");

    private final TenantTransactions tx;
    private final DiscountDraftMasterRepository repository;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;
    private final Clock clock;

    DiscountDraftMasterService(TenantTransactions tx, DiscountDraftMasterRepository repository,
                               IdempotencyService replay, AuditService audit, JsonMapper json, Clock clock) {
        this.tx = tx;
        this.repository = repository;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
        this.clock = clock;
    }

    public List<BranchOption> branches(SessionAccess user, UUID rev) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s -> repository.activeBranches());
    }

    public Page<Summary> list(SessionAccess user, UUID rev, String q, String kind, Boolean active,
                              int page, int size, String sort) {
        checkPage(page, size, 100);
        if (q != null && q.length() > 160) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s -> {
            try {
                return repository.search(s.organization(), q, kind, active, page, size, sort);
            } catch (IllegalArgumentException bad) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        });
    }

    public Saved create(SessionAccess user, UUID rev, UUID key, CreateDiscount input) {
        String code = DiscountPolicy.normalizeCode(input.code());
        DiscountPolicy.Kind kind;
        String name, reason, unit;
        BigDecimal maxValue, maxOverride;
        Set<UUID> eligible;
        try {
            if (!DiscountPolicy.validCode(code)) throw new IllegalArgumentException("Invalid code");
            kind = DiscountPolicy.Kind.valueOf(input.kind());
            name = DiscountPolicy.normalizeRequired(input.name(), DiscountPolicy.MAX_NAME);
            reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
            maxValue = DiscountPolicy.parseNonNegativeDecimal(input.maxValue());
            unit = DiscountPolicy.validateUnit(kind, input.unit(), maxValue);
            maxOverride = parseOrgMaxOverride(kind, input.overrideMode(), maxValue, input.maxOverrideValue());
            validateWindow(input.effectiveFrom(), input.effectiveUntil());
            eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
            if ("LOCKED".equals(input.overrideMode()) && !eligible.isEmpty()) {
                throw new IllegalArgumentException("LOCKED revision cannot list eligible branches");
            }
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeOrganizationAll(user, rev, ORG_MANAGE, s -> {
            requireMfa();
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("code", code);
            canonical.put("kind", kind.name());
            canonical.put("name", name);
            canonical.put("active", input.active());
            canonical.put("maxValue", maxValue.toPlainString());
            canonical.put("maxOverrideValue", maxOverride == null ? "" : maxOverride.toPlainString());
            canonical.put("unit", unit);
            canonical.put("overrideMode", input.overrideMode());
            canonical.put("requiresReason", input.requiresReason());
            canonical.put("requiresApprovalRef", input.requiresApprovalRef());
            canonical.put("allowManualEntry", input.allowManualEntry());
            canonical.put("effectiveFrom", input.effectiveFrom().toString());
            canonical.put("effectiveUntil", input.effectiveUntil() == null ? "" : input.effectiveUntil().toString());
            canonical.put("eligibleBranches", new TreeSet<>(eligible).stream().map(UUID::toString).toList());
            canonical.put("reason", reason);
            UUID revId = replay.onceOrganization(s, "POST /billing/discount-drafts", key,
                json.writeValueAsBytes(canonical), () -> {
                    repository.lockDomain(s.organization());
                    if (repository.codeExists(s.organization(), code)) throw new BillingConflict("DISCOUNT_CODE_EXISTS");
                    requireActiveBranches(eligible);
                    UUID created = repository.insertDefinitionAndFirstRevision(s.organization(), s.actor(),
                        code, kind.name(), name, input.active(), maxValue, maxOverride, unit, input.overrideMode(),
                        input.requiresReason(), input.requiresApprovalRef(), input.allowManualEntry(),
                        input.effectiveFrom(), input.effectiveUntil(), eligible, reason);
                    var rec = repository.readRevision(s.organization(), created);
                    var details = new LinkedHashMap<String, Object>();
                    details.put("definitionId", rec.definitionId().toString());
                    details.put("code", code);
                    details.put("kind", kind.name());
                    details.put("revision", 1);
                    details.put("overrideMode", input.overrideMode());
                    details.put("maxValue", maxValue.toPlainString());
                    if (maxOverride != null) details.put("maxOverrideValue", maxOverride.toPlainString());
                    details.put("unit", unit);
                    audit.append(s, "ORGANIZATION", "DISCOUNT_DRAFT_CREATED", "discount_draft", created,
                        json.writeValueAsString(details));
                    return created;
                });
            var rec = repository.readRevision(s.organization(), revId);
            return new Saved(revId, rec.definitionId(), rec.revision());
        });
    }

    public Saved revise(SessionAccess user, UUID rev, UUID key, UUID definitionId, ReviseDiscount input) {
        String name, reason;
        BigDecimal maxValue;
        Set<UUID> eligible;
        boolean isBranch = input.branchId() != null;
        try {
            name = DiscountPolicy.normalizeRequired(input.name(), DiscountPolicy.MAX_NAME);
            reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
            maxValue = DiscountPolicy.parseNonNegativeDecimal(input.maxValue());
            validateWindow(input.effectiveFrom(), input.effectiveUntil());
            eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
            if (isBranch) {
                if (input.parentRevision() == null || !eligible.isEmpty()
                        || !"LOCKED".equals(input.overrideMode()) || input.maxOverrideValue() != null) {
                    throw new IllegalArgumentException("Invalid branch override");
                }
            } else {
                if (input.parentRevision() != null) throw new IllegalArgumentException("Org revision cannot set parentRevision");
                if ("LOCKED".equals(input.overrideMode()) && !eligible.isEmpty()) {
                    throw new IllegalArgumentException("LOCKED revision cannot list eligible branches");
                }
            }
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeReadOrOrganization(user, rev, "discount.read", s -> {
            if (isBranch) {
                if (!s.branch().equals(input.branchId()) || !tx.hasPermission(user, rev, "discount.manage", false)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
            } else {
                if (!tx.hasPermission(user, rev, "discount.read", true) || !tx.hasPermission(user, rev, "discount.manage", true)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
            }
            requireMfa();
            var def = repository.findDefinition(s.organization(), definitionId);
            String unit;
            BigDecimal maxOverride;
            try {
                unit = DiscountPolicy.validateUnit(def.kind(), input.unit(), maxValue);
                maxOverride = isBranch ? null : parseOrgMaxOverride(def.kind(), input.overrideMode(), maxValue, input.maxOverrideValue());
            } catch (IllegalArgumentException bad) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
            }
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("definitionId", definitionId);
            canonical.put("expectedRevision", input.expectedRevision());
            canonical.put("branchId", isBranch ? input.branchId().toString() : "");
            canonical.put("parentRevision", input.parentRevision() == null ? "" : input.parentRevision().toString());
            canonical.put("name", name);
            canonical.put("active", input.active());
            canonical.put("maxValue", maxValue.toPlainString());
            canonical.put("maxOverrideValue", maxOverride == null ? "" : maxOverride.toPlainString());
            canonical.put("unit", unit);
            canonical.put("overrideMode", input.overrideMode());
            canonical.put("requiresReason", input.requiresReason());
            canonical.put("requiresApprovalRef", input.requiresApprovalRef());
            canonical.put("allowManualEntry", input.allowManualEntry());
            canonical.put("effectiveFrom", input.effectiveFrom().toString());
            canonical.put("effectiveUntil", input.effectiveUntil() == null ? "" : input.effectiveUntil().toString());
            canonical.put("eligibleBranches", new TreeSet<>(eligible).stream().map(UUID::toString).toList());
            canonical.put("reason", reason);
            byte[] bytes = json.writeValueAsBytes(canonical);
            String op = "POST /billing/discount-drafts/" + definitionId + "/revisions";
            var action = (java.util.function.Supplier<UUID>) () -> {
                repository.lockDomain(s.organization());
                long latest = repository.latestRevision(s.organization(), definitionId, input.branchId());
                if (latest != input.expectedRevision()) throw new BillingConflict("DISCOUNT_STALE");
                if (!isBranch) {
                    requireActiveBranches(eligible);
                } else {
                    repository.validateBranchOverride(s.organization(), definitionId, def.kind(),
                        input.branchId(), input.parentRevision(), maxValue, unit,
                        input.requiresReason(), input.requiresApprovalRef(), input.allowManualEntry(),
                        input.effectiveFrom(), input.effectiveUntil());
                }
                UUID created = repository.insertRevision(s.organization(), s.actor(), definitionId,
                    def.kind().name(), input.branchId(), latest + 1, name, input.active(),
                    input.parentRevision(), maxValue, maxOverride, unit, input.overrideMode(),
                    input.requiresReason(), input.requiresApprovalRef(), input.allowManualEntry(),
                    input.effectiveFrom(), input.effectiveUntil(), eligible, reason);
                var details = new LinkedHashMap<String, Object>();
                details.put("definitionId", definitionId.toString());
                details.put("code", def.code());
                details.put("revision", latest + 1);
                details.put("scope", isBranch ? "BRANCH" : "ORGANIZATION");
                details.put("maxValue", maxValue.toPlainString());
                if (maxOverride != null) details.put("maxOverrideValue", maxOverride.toPlainString());
                details.put("unit", unit);
                details.put("overrideMode", input.overrideMode());
                audit.append(s, isBranch ? "BRANCH" : "ORGANIZATION",
                    isBranch ? "DISCOUNT_BRANCH_OVERRIDE_STAGED" : "DISCOUNT_DRAFT_REVISED",
                    "discount_draft", created, json.writeValueAsString(details));
                return created;
            };
            UUID revId = isBranch ? replay.once(s, op, key, bytes, action) : replay.onceOrganization(s, op, key, bytes, action);
            var rec = repository.readRevision(s.organization(), revId);
            return new Saved(revId, definitionId, rec.revision());
        });
    }

    public Page<Revision> history(SessionAccess user, UUID rev, UUID definitionId, UUID branchId, int page, int size) {
        checkPage(page, size, 25);
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s -> {
            if (branchId != null && !hasOrgReadOrRestrict(user, rev) && !s.branch().equals(branchId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            return repository.history(s.organization(), definitionId, branchId, page, size);
        });
    }

    public List<AuditEntry> auditHistory(SessionAccess user, UUID rev, UUID definitionId, int limit) {
        if (limit < 1 || limit > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s ->
            repository.auditHistory(s.organization(), definitionId, limit));
    }

    public EffectivePreview preview(SessionAccess user, UUID rev, UUID definitionId, PreviewEffective input) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s -> {
            if (!hasOrgReadOrRestrict(user, rev) && !s.branch().equals(input.branchId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            return repository.previewEffective(s.organization(), definitionId, input.branchId(),
                input.orgRevisionId(), input.branchOverrideRevisionId(), input.membershipId(),
                input.operationCode(), input.eventTime(), clock.instant());
        });
    }

    public List<Restriction> listRestrictions(SessionAccess user, UUID rev, UUID definitionId, UUID membershipId) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_OR_RESTRICT, s ->
            repository.listRestrictions(s.organization(), definitionId, membershipId));
    }

    public Saved addRestriction(SessionAccess user, UUID rev, UUID key, UUID definitionId, AddRestriction input) {
        String opCode, reason;
        EmployeePolicy.Kind rKind;
        BigDecimal ceiling = null;
        String unit = null;
        Set<String> items = null;
        try {
            opCode = DiscountPolicy.normalizeRequired(input.operationCode(), 64);
            if (!DiscountPolicy.OPERATION_PATTERN.matcher(opCode).matches()) throw new IllegalArgumentException("Bad op");
            reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
            validateWindow(input.validFrom(), input.validUntil());
            rKind = EmployeePolicy.Kind.valueOf(input.kind());
            if (rKind == EmployeePolicy.Kind.CEILING) {
                if (!DiscountPolicy.FIELD_MAX_VALUE.equals(input.fieldName())) throw new IllegalArgumentException("Bad field");
                ceiling = DiscountPolicy.parseNonNegativeDecimal(input.ceiling());
                unit = DiscountPolicy.normalizeRequired(input.unit(), DiscountPolicy.MAX_UNIT);
            } else {
                if (input.items() == null || input.items().isEmpty()) throw new IllegalArgumentException("Items required");
                items = Set.copyOf(input.items());
                if (rKind == EmployeePolicy.Kind.SUBSET && !DiscountPolicy.FIELD_ENTRY_MODES.equals(input.fieldName()))
                    throw new IllegalArgumentException("Bad field");
                if (rKind == EmployeePolicy.Kind.ADD_CHECKS && !DiscountPolicy.FIELD_REQUIRED_CHECKS.equals(input.fieldName()))
                    throw new IllegalArgumentException("Bad field");
            }
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        boolean orgScope = input.branchId() == null;
        final BigDecimal finalCeiling = ceiling;
        final String finalUnit = unit;
        final Set<String> finalItems = items;
        return tx.executeFreshTotp(user, rev, "discount.restrict", orgScope, s -> {
            if (!orgScope && !s.branch().equals(input.branchId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("definitionId", definitionId);
            canonical.put("membershipId", input.membershipId());
            canonical.put("branchId", orgScope ? "" : input.branchId().toString());
            canonical.put("op", opCode);
            canonical.put("field", input.fieldName());
            canonical.put("kind", rKind.name());
            canonical.put("ceiling", finalCeiling == null ? "" : finalCeiling.toPlainString());
            canonical.put("unit", finalUnit == null ? "" : finalUnit);
            canonical.put("items", finalItems == null ? List.of() : new TreeSet<>(finalItems).stream().toList());
            canonical.put("validFrom", input.validFrom().toString());
            canonical.put("validUntil", input.validUntil() == null ? "" : input.validUntil().toString());
            canonical.put("approvedChangeRef", input.approvedChangeRef().toString());
            canonical.put("reason", reason);
            byte[] bytes = json.writeValueAsBytes(canonical);
            String op = "POST /billing/discount-drafts/" + definitionId + "/restrictions";
            var action = (java.util.function.Supplier<UUID>) () -> {
                repository.lockDomain(s.organization());
                var def = repository.findDefinition(s.organization(), definitionId);
                UUID memberUser = repository.membershipUser(s.organization(), input.membershipId())
                    .orElseThrow(() -> new BillingConflict("DISCOUNT_MEMBERSHIP_NOT_FOUND"));
                if (memberUser.equals(s.actor())) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "SELF_TARGET_FORBIDDEN");
                }
                if (!orgScope && !repository.branchMembershipExists(s.organization(), input.branchId(), input.membershipId())) {
                    throw new BillingConflict("DISCOUNT_BRANCH_MEMBERSHIP_NOT_FOUND");
                }
                if (rKind == EmployeePolicy.Kind.CEILING) {
                    try {
                        DiscountPolicy.validateUnit(def.kind(), finalUnit, finalCeiling);
                    } catch (IllegalArgumentException bad) {
                        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
                    }
                    String orgUnit = repository.latestOrgUnit(s.organization(), definitionId);
                    if (orgUnit != null && !orgUnit.equals(finalUnit)) throw new BillingConflict("DISCOUNT_UNIT_MISMATCH");
                }
                UUID id = repository.insertRestriction(s.organization(), s.actor(), definitionId,
                    input.membershipId(), input.branchId(), opCode, input.fieldName(), rKind.name(),
                    finalCeiling, finalUnit, finalItems, input.validFrom(), input.validUntil(),
                    input.approvedChangeRef(), reason);
                audit.append(s, orgScope ? "ORGANIZATION" : "BRANCH", "DISCOUNT_RESTRICTION_ADDED",
                    "discount_restriction", id, json.writeValueAsString(Map.of(
                        "definitionId", definitionId.toString(), "membershipId", input.membershipId().toString(),
                        "field", input.fieldName(), "kind", rKind.name(),
                        "changeRef", input.approvedChangeRef().toString(),
                        "scope", orgScope ? "ORGANIZATION" : "BRANCH")));
                return id;
            };
            UUID id = orgScope ? replay.onceOrganization(s, op, key, bytes, action) : replay.once(s, op, key, bytes, action);
            return new Saved(id, definitionId, 1);
        });
    }

    public Saved revokeRestriction(SessionAccess user, UUID rev, UUID key, UUID restrictionId, RevokeRestriction input) {
        String reason;
        try {
            reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeReadOrOrganizationAny(user, rev, List.of("discount.restrict"), s -> {
            if (!tx.hasFreshTotp()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FRESH_MFA_REQUIRED");
            var meta = repository.findRestrictionMeta(s.organization(), restrictionId);
            boolean orgScope = meta.branchId() == null;
            if (orgScope) {
                if (!tx.hasPermission(user, rev, "discount.restrict", true)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
            } else {
                if (!s.branch().equals(meta.branchId()) || !tx.hasPermission(user, rev, "discount.restrict", false)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
            }
            if (meta.memberUserId().equals(s.actor())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "SELF_TARGET_FORBIDDEN");
            }
            byte[] bytes = json.writeValueAsBytes(Map.of(
                "restrictionId", restrictionId.toString(),
                "approvedChangeRef", input.approvedChangeRef().toString(),
                "reason", reason
            ));
            String op = "POST /billing/discount-drafts/restrictions/" + restrictionId + "/revoke";
            var action = (java.util.function.Supplier<UUID>) () -> {
                repository.lockDomain(s.organization());
                var fresh = repository.findRestrictionMeta(s.organization(), restrictionId);
                if (fresh.revoked()) throw new BillingConflict("DISCOUNT_RESTRICTION_ALREADY_REVOKED");
                repository.insertRevocation(s.organization(), s.actor(), restrictionId, input.approvedChangeRef(), reason);
                audit.append(s, orgScope ? "ORGANIZATION" : "BRANCH", "DISCOUNT_RESTRICTION_REVOKED",
                    "discount_restriction", restrictionId, json.writeValueAsString(Map.of(
                        "definitionId", fresh.definitionId().toString(),
                        "membershipId", fresh.membershipId().toString(),
                        "changeRef", input.approvedChangeRef().toString(),
                        "scope", orgScope ? "ORGANIZATION" : "BRANCH")));
                return restrictionId;
            };
            UUID id = orgScope ? replay.onceOrganization(s, op, key, bytes, action) : replay.once(s, op, key, bytes, action);
            return new Saved(id, meta.definitionId(), 1);
        });
    }

    private BigDecimal parseOrgMaxOverride(DiscountPolicy.Kind kind, String mode, BigDecimal maxValue, String raw) {
        if ("BOUNDED_REPLACEMENT".equals(mode)) {
            if (raw == null || raw.isBlank()) {
                throw new IllegalArgumentException("maxOverrideValue is required for BOUNDED_REPLACEMENT");
            }
            BigDecimal bound = DiscountPolicy.parseNonNegativeDecimal(raw);
            if (bound.compareTo(maxValue) < 0) {
                throw new IllegalArgumentException("maxOverrideValue cannot be lower than org maxValue");
            }
            if (kind == DiscountPolicy.Kind.PERCENTAGE && bound.compareTo(DiscountPolicy.HUNDRED) > 0) {
                throw new IllegalArgumentException("PERCENTAGE maxOverrideValue cannot exceed 100");
            }
            return bound;
        }
        if (raw != null && !raw.isBlank()) {
            throw new IllegalArgumentException("maxOverrideValue applies only to BOUNDED_REPLACEMENT");
        }
        return null;
    }

    private void requireActiveBranches(Set<UUID> branchIds) {
        if (branchIds.isEmpty()) return;
        var active = repository.activeBranches().stream().map(BranchOption::id)
            .collect(java.util.stream.Collectors.toSet());
        if (!active.containsAll(branchIds)) throw new BillingConflict("DISCOUNT_BRANCH_NOT_FOUND");
    }

    private boolean hasOrgReadOrRestrict(SessionAccess user, UUID rev) {
        return tx.hasPermission(user, rev, "discount.read", true) || tx.hasPermission(user, rev, "discount.restrict", true);
    }

    private void requireMfa() {
        if (!tx.hasEnrolledMfa()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "MFA_REQUIRED");
    }

    private static void validateWindow(java.time.Instant from, java.time.Instant until) {
        if (from == null || (until != null && !from.isBefore(until))) {
            throw new IllegalArgumentException("Invalid effective window");
        }
    }

    private static void checkPage(int page, int size, int maxSize) {
        if (page < 0 || size < 1 || size > maxSize) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
