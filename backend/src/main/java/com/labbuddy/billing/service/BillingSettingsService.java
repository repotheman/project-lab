package com.labbuddy.billing.service;

import com.labbuddy.audit.service.AuditService;
import com.labbuddy.billing.domain.BillingSettingsRules;
import com.labbuddy.billing.dto.request.BillingSettingsRequest.RestoreInheritance;
import com.labbuddy.billing.dto.request.BillingSettingsRequest.SaveBranchOverride;
import com.labbuddy.billing.dto.request.BillingSettingsRequest.SaveOrganization;
import com.labbuddy.billing.dto.request.BillingSettingsRequest.Simulate;
import com.labbuddy.billing.dto.response.BillingSettingsResponse.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.billing.repository.BillingSettingsRepository;
import com.labbuddy.shared.service.IdempotencyService;
import com.labbuddy.shared.tenancy.SessionAccess;
import com.labbuddy.shared.tenancy.TenantTransactions;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** Application service for draft-only Generic Billing Settings (Decision A: billing.settings.read / manage). */
@Service
public class BillingSettingsService {
    private static final List<String> READ_ANY = List.of("billing.settings.read", "billing.settings.manage");

    private final TenantTransactions tx;
    private final BillingSettingsRepository repository;
    private final IdempotencyService replay;
    private final AuditService audit;
    private final JsonMapper json;

    BillingSettingsService(TenantTransactions tx, BillingSettingsRepository repository,
                           IdempotencyService replay, AuditService audit, JsonMapper json) {
        this.tx = tx;
        this.repository = repository;
        this.replay = replay;
        this.audit = audit;
        this.json = json;
    }

    public Workspace workspace(SessionAccess user, UUID rev, UUID branchId) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            UUID selectedBranch = branchId == null ? s.branch() : branchId;
            boolean hasOrg = hasOrgReadOrManage(user, rev);
            if (!hasOrg && !s.branch().equals(selectedBranch)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var orgHistory = repository.history(s.organization(), null, 25);
            var branchHistory = selectedBranch == null ? List.<Revision>of()
                : repository.history(s.organization(), selectedBranch, 25);
            Revision orgHead = orgHistory.isEmpty() ? null : orgHistory.getFirst();
            Revision brHead = branchHistory.isEmpty() ? null : branchHistory.getFirst();
            var orgCfg = orgHead == null || orgHead.settings() == null ? null : toDomain(orgHead.settings());
            boolean overrideAllowed = orgHead != null && Boolean.TRUE.equals(orgHead.branchOverrideAllowed());
            var brCfg = (brHead == null || brHead.inherited() || brHead.settings() == null || !overrideAllowed)
                ? null : toDomain(brHead.settings());
            var source = BillingSettingsRules.resolveSource(orgCfg, overrideAllowed, brCfg);
            var effPayload = source == BillingSettingsRules.Source.BRANCH_OVERRIDE ? brHead.settings()
                : source == BillingSettingsRules.Source.ORGANIZATION_DEFAULT ? orgHead.settings() : null;
            var effective = new Effective(source.name(), selectedBranch, overrideAllowed, effPayload, orgHead, brHead);
            return new Workspace(repository.activeBranches(), repository.referenceOptions(),
                effective, orgHistory, branchHistory,
                repository.auditHistory(hasOrg ? branchId : s.branch(), 50),
                BillingSettingsRules.UNRESOLVED_GATES);
        });
    }

    public Revision saveOrganization(SessionAccess user, UUID rev, UUID key, SaveOrganization input) {
        BillingSettingsRules.Config clean;
        String reason;
        try {
            clean = toDomain(input.settings());
            reason = BillingSettingsRules.normalizeRequired(input.reason(), BillingSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException | NullPointerException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        var payload = toResponse(clean);
        return tx.executeFreshTotp(user, rev, "billing.settings.manage", true, s -> {
            if (!tx.hasPermission(user, rev, "billing.settings.read", true)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var bytes = json.writeValueAsBytes(input);
            UUID saved = replay.onceOrganization(s, "POST /billing/settings/organization", key, bytes, () -> {
                repository.lockDomain(s.organization());
                validateLinks(clean);
                long latest = repository.latestRevision(s.organization(), null);
                if (latest != input.expectedRevision()) throw new BillingConflict("BILLING_SETTINGS_STALE");
                UUID id = repository.insertOrganization(s.organization(), s.actor(), latest + 1,
                    input.branchOverrideAllowed(), payload, reason);
                audit.append(s, "ORGANIZATION", "BILLING_SETTINGS_ORG_SAVED", "billing_settings", id,
                    json.writeValueAsString(Map.of(
                        "revision", latest + 1,
                        "branchOverrideAllowed", input.branchOverrideAllowed(),
                        "currencyCode", clean.currencyCode(),
                        "paymentMethodCount", clean.paymentMethods().size(),
                        "taxCategoryCount", clean.taxCategories().size())));
                return id;
            });
            return repository.find(s.organization(), saved).orElseThrow();
        });
    }

    public Revision saveBranchOverride(SessionAccess user, UUID rev, UUID key, SaveBranchOverride input) {
        BillingSettingsRules.Config clean;
        String reason;
        try {
            clean = toDomain(input.settings());
            reason = BillingSettingsRules.normalizeRequired(input.reason(), BillingSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException | NullPointerException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        var payload = toResponse(clean);
        return tx.executeFreshTotp(user, rev, "billing.settings.manage", false, s -> {
            if (!s.branch().equals(input.branchId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            if (!tx.hasPermission(user, rev, "billing.settings.read", true)
                && !tx.hasPermission(user, rev, "billing.settings.read", false)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var bytes = json.writeValueAsBytes(input);
            try {
                UUID saved = replay.once(s, "POST /billing/settings/branch", key, bytes, () -> {
                    repository.lockDomain(s.organization());
                    validateLinks(clean);
                    long latest = repository.latestRevision(s.organization(), input.branchId());
                    if (latest != input.expectedRevision()) throw new BillingConflict("BILLING_SETTINGS_STALE");
                    var requested = repository.find(s.organization(), input.parentRevisionId())
                        .orElseThrow(() -> new BillingConflict("BILLING_SETTINGS_PARENT_NOT_FOUND"));
                    if (requested.branchId() != null) {
                        throw new BillingConflict("BILLING_SETTINGS_PARENT_INVALID");
                    }
                    var currentOrg = repository.history(s.organization(), null, 1).stream().findFirst()
                        .orElseThrow(() -> new BillingConflict("BILLING_SETTINGS_PARENT_NOT_FOUND"));
                    if (!Boolean.TRUE.equals(currentOrg.branchOverrideAllowed())) {
                        throw new BillingConflict("BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED");
                    }
                    if (!currentOrg.id().equals(requested.id())) {
                        throw new BillingConflict("BILLING_SETTINGS_PARENT_STALE");
                    }
                    UUID id = repository.insertBranchOverride(s.organization(), s.actor(), input.branchId(),
                        latest + 1, currentOrg.id(), payload, reason);
                    audit.append(s, "BRANCH", "BILLING_SETTINGS_BRANCH_OVERRIDE_SAVED", "billing_settings", id,
                        json.writeValueAsString(Map.of(
                            "branchId", input.branchId().toString(),
                            "revision", latest + 1,
                            "parentRevisionId", currentOrg.id().toString(),
                            "currencyCode", clean.currencyCode())));
                    return id;
                });
                return repository.find(s.organization(), saved).orElseThrow();
            } catch (DataIntegrityViolationException denied) {
                String msg = denied.getMostSpecificCause().getMessage();
                if (msg != null) {
                    if (msg.contains("BILLING_SETTINGS_PARENT_STALE")) throw new BillingConflict("BILLING_SETTINGS_PARENT_STALE");
                    if (msg.contains("BILLING_SETTINGS_PARENT_NOT_FOUND")) throw new BillingConflict("BILLING_SETTINGS_PARENT_NOT_FOUND");
                    if (msg.contains("BILLING_SETTINGS_PARENT_INVALID")) throw new BillingConflict("BILLING_SETTINGS_PARENT_INVALID");
                    if (msg.contains("BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED")) throw new BillingConflict("BILLING_SETTINGS_OVERRIDE_NOT_ALLOWED");
                    if (msg.contains("BILLING_SETTINGS_BRANCH_INACTIVE")) throw new BillingConflict("BILLING_SETTINGS_BRANCH_INACTIVE");
                }
                throw denied;
            }
        });
    }

    public Revision restoreInheritance(SessionAccess user, UUID rev, UUID key, RestoreInheritance input) {
        String reason;
        try {
            reason = BillingSettingsRules.normalizeRequired(input.reason(), BillingSettingsRules.MAX_REASON);
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }
        return tx.executeFreshTotp(user, rev, "billing.settings.manage", false, s -> {
            if (!s.branch().equals(input.branchId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            if (!tx.hasPermission(user, rev, "billing.settings.read", true)
                && !tx.hasPermission(user, rev, "billing.settings.read", false)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var bytes = json.writeValueAsBytes(input);
            UUID saved = replay.once(s, "POST /billing/settings/branch/restore", key, bytes, () -> {
                repository.lockDomain(s.organization());
                long latest = repository.latestRevision(s.organization(), input.branchId());
                if (latest != input.expectedRevision()) throw new BillingConflict("BILLING_SETTINGS_STALE");
                UUID id = repository.insertRestoreInheritance(s.organization(), s.actor(), input.branchId(),
                    latest + 1, reason);
                audit.append(s, "BRANCH", "BILLING_SETTINGS_BRANCH_INHERITANCE_RESTORED", "billing_settings", id,
                    json.writeValueAsString(Map.of("branchId", input.branchId().toString(), "revision", latest + 1)));
                return id;
            });
            return repository.find(s.organization(), saved).orElseThrow();
        });
    }

    public Comparison compare(SessionAccess user, UUID rev, UUID branchId, long fromRev, long toRev) {
        if (fromRev < 1 || toRev < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            if (branchId != null && !hasOrgReadOrManage(user, rev) && !s.branch().equals(branchId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var prev = repository.findByRevision(s.organization(), branchId, fromRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var next = repository.findByRevision(s.organization(), branchId, toRev)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            var diffs = BillingSettingsRules.compare(
                prev.inherited(), prev.branchOverrideAllowed(),
                prev.settings() == null ? null : toDomain(prev.settings()),
                next.inherited(), next.branchOverrideAllowed(),
                next.settings() == null ? null : toDomain(next.settings()));
            return new Comparison(branchId, fromRev, toRev,
                diffs.stream().map(d -> new FieldChange(d.field(), d.previousValue(), d.nextValue(), d.change())).toList());
        });
    }

    public SimulationResult simulate(SessionAccess user, UUID rev, UUID branchId, Simulate input) {
        return tx.executeReadOrOrganizationAny(user, rev, READ_ANY, s -> {
            UUID selectedBranch = branchId == null ? s.branch() : branchId;
            if (!hasOrgReadOrManage(user, rev) && !s.branch().equals(selectedBranch)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            var orgHead = repository.history(s.organization(), null, 1).stream().findFirst().orElse(null);
            var brHead = selectedBranch == null ? null
                : repository.history(s.organization(), selectedBranch, 1).stream().findFirst().orElse(null);
            var orgCfg = orgHead == null || orgHead.settings() == null ? null : toDomain(orgHead.settings());
            boolean overrideAllowed = orgHead != null && Boolean.TRUE.equals(orgHead.branchOverrideAllowed());
            var brCfg = (brHead == null || brHead.inherited() || brHead.settings() == null || !overrideAllowed)
                ? null : toDomain(brHead.settings());
            var source = BillingSettingsRules.resolveSource(orgCfg, overrideAllowed, brCfg);
            var effective = source == BillingSettingsRules.Source.BRANCH_OVERRIDE ? brCfg
                : source == BillingSettingsRules.Source.ORGANIZATION_DEFAULT ? orgCfg : null;
            try {
                var out = BillingSettingsRules.simulate(source, effective,
                    input.paymentMethodCode(), input.taxCategoryCode(), input.sampleAmount());
                return new SimulationResult(out.operational(), out.source(), out.currencyCode(),
                    out.echoedSampleAmount(), out.paymentMethodFound(), out.paymentMethodEnabled(),
                    out.referenceRequired(), out.taxCategoryFound(), out.taxCategoryActive(),
                    out.unresolvedGates(), out.notes());
            } catch (IllegalArgumentException bad) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
            }
        });
    }

    private void validateLinks(BillingSettingsRules.Config clean) {
        if (clean.linkedRateCategoryIds().isEmpty() && clean.linkedDiscountDefinitionIds().isEmpty()) return;
        var opts = repository.referenceOptions();
        var validRates = new HashSet<UUID>();
        var validDiscounts = new HashSet<UUID>();
        for (var o : opts) {
            if ("RATE_CATEGORY".equals(o.kind())) validRates.add(o.id());
            else if ("DISCOUNT_DEFINITION".equals(o.kind())) validDiscounts.add(o.id());
        }
        if (!validRates.containsAll(clean.linkedRateCategoryIds())) {
            throw new BillingConflict("BILLING_SETTINGS_RATE_CATEGORY_NOT_FOUND");
        }
        if (!validDiscounts.containsAll(clean.linkedDiscountDefinitionIds())) {
            throw new BillingConflict("BILLING_SETTINGS_DISCOUNT_NOT_FOUND");
        }
    }

    private boolean hasOrgReadOrManage(SessionAccess user, UUID rev) {
        return tx.hasPermission(user, rev, "billing.settings.read", true)
            || tx.hasPermission(user, rev, "billing.settings.manage", true);
    }

    private static BillingSettingsRules.Config toDomain(com.labbuddy.billing.dto.request.BillingSettingsRequest.SettingsPayload p) {
        var estimate=p.billingWorkflow().estimateMetadata();
        return new BillingSettingsRules.Config(
            p.currencyCode(), p.currencyDisplayLabel(),
            p.paymentMethods().stream().map(m -> new BillingSettingsRules.PaymentMethod(
                m.code(), m.label(), m.enabled(), m.requiresReference())).toList(),
            new BillingSettingsRules.PaymentWorkflow(
                p.paymentWorkflow().allowSplitPaymentDraft(),
                p.paymentWorkflow().requireReferenceForNonCash(),
                p.paymentWorkflow().allowPartialPaymentDraft()),
            p.taxCategories().stream().map(t -> new BillingSettingsRules.TaxCategory(
                t.code(), t.label(), t.active(), t.description())).toList(),
            new BillingSettingsRules.BillingWorkflow(
                p.billingWorkflow().estimateNote(),
                p.billingWorkflow().receiptPrefixLabel(),
                p.billingWorkflow().allowDraftDiscountReference(),estimate==null ? null :
                    new BillingSettingsRules.EstimateMetadata(estimate.label(),estimate.validityDuration(),estimate.validityUnit(),
                        estimate.prefix(),estimate.numberingNote(),estimate.optionalContact(),estimate.terms(),
                        estimate.footer(),estimate.printNote())),
            p.linkedRateCategoryIds(), p.linkedDiscountDefinitionIds());
    }

    private static BillingSettingsRules.Config toDomain(SettingsPayload p) {
        var estimate=p.billingWorkflow().estimateMetadata();
        return new BillingSettingsRules.Config(
            p.currencyCode(), p.currencyDisplayLabel(),
            p.paymentMethods().stream().map(m -> new BillingSettingsRules.PaymentMethod(
                m.code(), m.label(), m.enabled(), m.requiresReference())).toList(),
            new BillingSettingsRules.PaymentWorkflow(
                p.paymentWorkflow().allowSplitPaymentDraft(),
                p.paymentWorkflow().requireReferenceForNonCash(),
                p.paymentWorkflow().allowPartialPaymentDraft()),
            p.taxCategories().stream().map(t -> new BillingSettingsRules.TaxCategory(
                t.code(), t.label(), t.active(), t.description())).toList(),
            new BillingSettingsRules.BillingWorkflow(
                p.billingWorkflow().estimateNote(),
                p.billingWorkflow().receiptPrefixLabel(),
                p.billingWorkflow().allowDraftDiscountReference(),estimate==null ? null :
                    new BillingSettingsRules.EstimateMetadata(estimate.label(),estimate.validityDuration(),estimate.validityUnit(),
                        estimate.prefix(),estimate.numberingNote(),estimate.optionalContact(),estimate.terms(),
                        estimate.footer(),estimate.printNote())),
            p.linkedRateCategoryIds(), p.linkedDiscountDefinitionIds());
    }

    private static SettingsPayload toResponse(BillingSettingsRules.Config c) {
        var estimate=c.billingWorkflow().estimateMetadata();
        return new SettingsPayload(
            c.currencyCode(), c.currencyDisplayLabel(),
            c.paymentMethods().stream().map(m -> new PaymentMethod(
                m.code(), m.label(), m.enabled(), m.requiresReference())).toList(),
            new PaymentWorkflow(
                c.paymentWorkflow().allowSplitPaymentDraft(),
                c.paymentWorkflow().requireReferenceForNonCash(),
                c.paymentWorkflow().allowPartialPaymentDraft()),
            c.taxCategories().stream().map(t -> new TaxCategory(
                t.code(), t.label(), t.active(), t.description())).toList(),
            new BillingWorkflow(
                c.billingWorkflow().estimateNote(),
                c.billingWorkflow().receiptPrefixLabel(),
                c.billingWorkflow().allowDraftDiscountReference(),estimate==null ? null :
                    new EstimateMetadata(estimate.label(),estimate.validityDuration(),estimate.validityUnit(),
                        estimate.prefix(),estimate.numberingNote(),estimate.optionalContact(),estimate.terms(),
                        estimate.footer(),estimate.printNote())),
            c.linkedRateCategoryIds(), c.linkedDiscountDefinitionIds());
    }
}
