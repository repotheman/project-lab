package com.labbuddy.billing.repository;

import com.labbuddy.billing.domain.DiscountPolicy;
import com.labbuddy.billing.dto.DiscountMasterData.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.shared.domain.EmployeePolicy;
import com.labbuddy.shared.domain.OperationalPolicy;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Private staging repository for self-service Discount Master workflows (V32).
 * Deliberately NOT a Spring bean and inaccessible to lab_runtime, lab_identity, and lab_resolver.
 * Delegates policy inheritance and employee narrowing to {@link OperationalPolicy} and {@link EmployeePolicy}.
 */
public final class DiscountMasterStagingRepository {
    private static final Set<String> ALLOWED_MODES = Set.of("LOCKED", "TIGHTEN_ONLY", "BOUNDED_REPLACEMENT");
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "code", "-code");

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final JsonMapper json = JsonMapper.builder().build();

    public DiscountMasterStagingRepository(DataSource staging) {
        this.db = new JdbcTemplate(staging);
        this.tx = new TransactionTemplate(new DataSourceTransactionManager(staging));
    }

    public UUID createDiscount(UUID org, UUID actor, UUID requestKey, CreateDiscountInput input) {
        UUID defId = input.definitionId() == null ? UUID.randomUUID() : input.definitionId();
        String code = DiscountPolicy.normalizeCode(input.code());
        if (!DiscountPolicy.validCode(code)) throw new IllegalArgumentException("Invalid discount code");
        var kind = DiscountPolicy.Kind.valueOf(Objects.requireNonNull(input.kind()));
        String name = DiscountPolicy.normalizeRequired(input.name(), DiscountPolicy.MAX_NAME);
        String reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
        BigDecimal maxValue = DiscountPolicy.parseNonNegativeDecimal(input.maxValue());
        String unit = DiscountPolicy.validateUnit(kind, input.unit(), maxValue);
        String overrideMode = requireMode(input.overrideMode());
        validateWindow(input.effectiveFrom(), input.effectiveUntil());
        Set<UUID> eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
        if ("LOCKED".equals(overrideMode) && !eligible.isEmpty()) {
            throw new IllegalArgumentException("LOCKED discount cannot list eligible branches");
        }
        Map<String, Object> createCanonical = new LinkedHashMap<>();
        createCanonical.put("defId", input.definitionId() == null ? "" : input.definitionId().toString());
        createCanonical.put("code", code);
        createCanonical.put("kind", kind.name());
        createCanonical.put("name", name);
        createCanonical.put("active", input.active());
        createCanonical.put("maxValue", maxValue.toPlainString());
        createCanonical.put("unit", unit);
        createCanonical.put("overrideMode", overrideMode);
        createCanonical.put("requiresReason", input.requiresReason());
        createCanonical.put("requiresApprovalRef", input.requiresApprovalRef());
        createCanonical.put("allowManualEntry", input.allowManualEntry());
        createCanonical.put("effectiveFrom", input.effectiveFrom().toString());
        createCanonical.put("effectiveUntil", input.effectiveUntil() == null ? "" : input.effectiveUntil().toString());
        createCanonical.put("eligibleBranches", new TreeSet<>(eligible).stream().map(UUID::toString).toList());
        createCanonical.put("reason", reason);
        String digest = sha256(createCanonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "DISCOUNT_CREATE", requestKey, digest);
            if (prior != null) return prior;
            if (exists("select 1 from discount_draft_definitions where organization_id=? and (code=? or id=?)",
                    org, code, defId)) {
                throw new BillingConflict("DISCOUNT_CODE_EXISTS");
            }
            for (UUID branch : eligible) {
                if (!exists("select 1 from branches where organization_id=? and id=? and active", org, branch)) {
                    throw new BillingConflict("DISCOUNT_BRANCH_NOT_FOUND");
                }
            }
            db.update("""
                insert into discount_draft_definitions(organization_id,id,code,kind,created_by)
                values(?,?,?,?,?)
                """, org, defId, code, kind.name(), actor);
            UUID revId = db.queryForObject("""
                insert into discount_draft_revisions(organization_id,definition_id,kind,branch_id,revision,
                    name,active,parent_revision,max_value,unit,override_mode,requires_reason,
                    requires_approval_ref,allow_manual_entry,effective_from,effective_until,reason,created_by)
                values(?,?,?,null,1,?,?,null,?,?,?,?,?,?,?,?,?,?) returning id
                """, UUID.class, org, defId, kind.name(), name, input.active(), maxValue, unit, overrideMode,
                input.requiresReason(), input.requiresApprovalRef(), input.allowManualEntry(),
                Timestamp.from(input.effectiveFrom()),
                input.effectiveUntil() == null ? null : Timestamp.from(input.effectiveUntil()), reason, actor);
            for (UUID branch : eligible) {
                db.update("insert into discount_draft_eligible_branches(organization_id,revision_id,branch_id) values(?,?,?)",
                    org, revId, branch);
            }
            audit(org, null, actor, "DISCOUNT_DRAFT_CREATED", "discount_draft", revId,
                Map.of("definitionId", defId, "code", code, "kind", kind.name(), "revision", 1,
                    "overrideMode", overrideMode, "maxValue", maxValue.toPlainString(), "unit", unit));
            saveReplay(org, actor, "DISCOUNT_CREATE", requestKey, digest, revId);
            return revId;
        });
    }

    public UUID appendRevision(UUID org, UUID actor, UUID requestKey, UUID definitionId, ReviseDiscountInput input) {
        if (input.expectedRevision() < 0) throw new IllegalArgumentException("expectedRevision must be >= 0");
        String name = DiscountPolicy.normalizeRequired(input.name(), DiscountPolicy.MAX_NAME);
        String reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
        BigDecimal maxValue = DiscountPolicy.parseNonNegativeDecimal(input.maxValue());
        String overrideMode = requireMode(input.overrideMode());
        validateWindow(input.effectiveFrom(), input.effectiveUntil());
        Set<UUID> eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
        boolean isBranch = input.branchId() != null;
        if (isBranch) {
            if (input.parentRevision() == null || !eligible.isEmpty() || !"LOCKED".equals(overrideMode)) {
                throw new IllegalArgumentException("Branch overrides require parentRevision, LOCKED mode, and no eligible branches");
            }
        } else {
            if (input.parentRevision() != null) {
                throw new IllegalArgumentException("Org revisions cannot specify parentRevision");
            }
            if ("LOCKED".equals(overrideMode) && !eligible.isEmpty()) {
                throw new IllegalArgumentException("LOCKED org revision cannot list eligible branches");
            }
        }
        Map<String, Object> reviseCanonical = new LinkedHashMap<>();
        reviseCanonical.put("definitionId", definitionId);
        reviseCanonical.put("expectedRevision", input.expectedRevision());
        reviseCanonical.put("branchId", isBranch ? input.branchId().toString() : "");
        reviseCanonical.put("parentRevision", input.parentRevision() == null ? "" : input.parentRevision().toString());
        reviseCanonical.put("name", name);
        reviseCanonical.put("active", input.active());
        reviseCanonical.put("maxValue", maxValue.toPlainString());
        reviseCanonical.put("unit", input.unit() == null ? "" : input.unit().trim());
        reviseCanonical.put("overrideMode", overrideMode);
        reviseCanonical.put("requiresReason", input.requiresReason());
        reviseCanonical.put("requiresApprovalRef", input.requiresApprovalRef());
        reviseCanonical.put("allowManualEntry", input.allowManualEntry());
        reviseCanonical.put("effectiveFrom", input.effectiveFrom().toString());
        reviseCanonical.put("effectiveUntil", input.effectiveUntil() == null ? "" : input.effectiveUntil().toString());
        reviseCanonical.put("eligibleBranches", new TreeSet<>(eligible).stream().map(UUID::toString).toList());
        reviseCanonical.put("reason", reason);
        String digest = sha256(reviseCanonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "DISCOUNT_REVISE", requestKey, digest);
            if (prior != null) return prior;
            var defRows = db.queryForList("""
                select code,kind from discount_draft_definitions where organization_id=? and id=?
                """, org, definitionId);
            if (defRows.isEmpty()) throw new BillingConflict("DISCOUNT_NOT_FOUND");
            String code = (String) defRows.getFirst().get("code");
            var kind = DiscountPolicy.Kind.valueOf((String) defRows.getFirst().get("kind"));
            String unit = DiscountPolicy.validateUnit(kind, input.unit(), maxValue);
            long latest = db.queryForObject("""
                select coalesce(max(revision),0) from discount_draft_revisions
                 where organization_id=? and definition_id=? and branch_id is not distinct from ?::uuid
                """, Long.class, org, definitionId, input.branchId());
            if (latest != input.expectedRevision()) throw new BillingConflict("DISCOUNT_STALE");

            if (!isBranch) {
                for (UUID branch : eligible) {
                    if (!exists("select 1 from branches where organization_id=? and id=? and active", org, branch)) {
                        throw new BillingConflict("DISCOUNT_BRANCH_NOT_FOUND");
                    }
                }
            } else {
                // Validate branch override against parent via OperationalPolicy before insert (DB trigger also guards).
                var parentRows = db.queryForList("""
                    select id,unit,override_mode,max_value,requires_reason,requires_approval_ref,
                           allow_manual_entry,effective_from,effective_until
                      from discount_draft_revisions
                     where organization_id=? and id=? and definition_id=? and branch_id is null
                    """, org, input.parentRevision(), definitionId);
                if (parentRows.isEmpty()) throw new BillingConflict("DISCOUNT_INVALID_PARENT");
                var p = parentRows.getFirst();
                var pEligible = loadEligibleBranches(org, input.parentRevision());
                if (!pEligible.contains(input.branchId())) throw new BillingConflict("DISCOUNT_INELIGIBLE_BRANCH");
                var subject = new OperationalPolicy.Subject(org, OperationalPolicy.Family.DISCOUNT_LIMITS, definitionId);
                var mode = OperationalPolicy.Mode.valueOf((String) p.get("override_mode"));
                Timestamp pUntil = (Timestamp) p.get("effective_until");
                var baseDefaults = new OperationalPolicy.Defaults(subject, input.parentRevision(),
                    new OperationalPolicy.Period(((Timestamp) p.get("effective_from")).toInstant(),
                        pUntil == null ? null : pUntil.toInstant()),
                    Map.of(
                        DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Field(
                            new OperationalPolicy.Quantity((BigDecimal) p.get("max_value"), (String) p.get("unit")), mode),
                        DiscountPolicy.FIELD_ENTRY_MODES, new OperationalPolicy.Field(
                            DiscountPolicy.entryModesValue((Boolean) p.get("allow_manual_entry")), mode),
                        DiscountPolicy.FIELD_REQUIRED_CHECKS, new OperationalPolicy.Field(
                            DiscountPolicy.requiredChecksValue((Boolean) p.get("requires_reason"),
                                (Boolean) p.get("requires_approval_ref")), mode)
                    ));
                var candidateOverride = new OperationalPolicy.OverrideRevision(subject, UUID.randomUUID(),
                    input.parentRevision(), input.branchId(),
                    new OperationalPolicy.Period(input.effectiveFrom(), input.effectiveUntil()),
                    Map.of(
                        DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Quantity(maxValue, unit),
                        DiscountPolicy.FIELD_ENTRY_MODES, DiscountPolicy.entryModesValue(input.allowManualEntry()),
                        DiscountPolicy.FIELD_REQUIRED_CHECKS, DiscountPolicy.requiredChecksValue(
                            input.requiresReason(), input.requiresApprovalRef())
                    ));
                try {
                    OperationalPolicy.validateTimeline(subject, List.of(baseDefaults), List.of(candidateOverride),
                        DiscountPolicy.rulesFor(kind, (String) p.get("unit")));
                } catch (OperationalPolicy.Unavailable denied) {
                    throw new BillingConflict("DISCOUNT_OVERRIDE_POLICY_" + denied.reason.name());
                }
            }

            UUID revId = db.queryForObject("""
                insert into discount_draft_revisions(organization_id,definition_id,kind,branch_id,revision,
                    name,active,parent_revision,max_value,unit,override_mode,requires_reason,
                    requires_approval_ref,allow_manual_entry,effective_from,effective_until,reason,created_by)
                values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
                """, UUID.class, org, definitionId, kind.name(), input.branchId(), latest + 1, name,
                input.active(), input.parentRevision(), maxValue, unit, overrideMode, input.requiresReason(),
                input.requiresApprovalRef(), input.allowManualEntry(),
                Timestamp.from(input.effectiveFrom()),
                input.effectiveUntil() == null ? null : Timestamp.from(input.effectiveUntil()), reason, actor);
            if (!isBranch) {
                for (UUID branch : eligible) {
                    db.update("insert into discount_draft_eligible_branches(organization_id,revision_id,branch_id) values(?,?,?)",
                        org, revId, branch);
                }
            }
            audit(org, input.branchId(), actor, isBranch ? "DISCOUNT_BRANCH_OVERRIDE_STAGED" : "DISCOUNT_DRAFT_REVISED",
                "discount_draft", revId,
                Map.of("definitionId", definitionId, "code", code, "revision", latest + 1,
                    "scope", isBranch ? "BRANCH" : "ORGANIZATION", "maxValue", maxValue.toPlainString(),
                    "unit", unit, "overrideMode", overrideMode));
            saveReplay(org, actor, "DISCOUNT_REVISE", requestKey, digest, revId);
            return revId;
        });
    }

    public UUID addRestriction(UUID org, UUID actor, UUID requestKey, UUID definitionId, AddRestrictionInput input) {
        String opCode = DiscountPolicy.normalizeRequired(input.operationCode(), 64);
        if (!DiscountPolicy.OPERATION_PATTERN.matcher(opCode).matches())
            throw new IllegalArgumentException("Invalid operationCode");
        String reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
        Objects.requireNonNull(input.membershipId(), "membershipId required");
        Objects.requireNonNull(input.approvedChangeRef(), "approvedChangeRef required");
        validateWindow(input.validFrom(), input.validUntil());
        var kind = EmployeePolicy.Kind.valueOf(Objects.requireNonNull(input.kind()));
        BigDecimal ceiling = null;
        String unit = null;
        Set<String> items = null;
        if (kind == EmployeePolicy.Kind.CEILING) {
            if (!DiscountPolicy.FIELD_MAX_VALUE.equals(input.fieldName()))
                throw new IllegalArgumentException("CEILING applies only to maxValue");
            ceiling = DiscountPolicy.parseNonNegativeDecimal(input.ceiling());
            unit = DiscountPolicy.normalizeRequired(input.unit(), DiscountPolicy.MAX_UNIT);
        } else {
            if (input.items() == null || input.items().isEmpty())
                throw new IllegalArgumentException("Nonempty items required");
            items = Set.copyOf(input.items());
            if (kind == EmployeePolicy.Kind.SUBSET && !DiscountPolicy.FIELD_ENTRY_MODES.equals(input.fieldName()))
                throw new IllegalArgumentException("SUBSET applies only to entryModes");
            if (kind == EmployeePolicy.Kind.ADD_CHECKS && !DiscountPolicy.FIELD_REQUIRED_CHECKS.equals(input.fieldName()))
                throw new IllegalArgumentException("ADD_CHECKS applies only to requiredChecks");
        }
        final BigDecimal finalCeiling = ceiling;
        final String finalUnit = unit;
        final Set<String> finalItems = items;
        Map<String, Object> restrictionCanonical = new LinkedHashMap<>();
        restrictionCanonical.put("definitionId", definitionId);
        restrictionCanonical.put("membershipId", input.membershipId());
        restrictionCanonical.put("branchId", input.branchId() == null ? "" : input.branchId().toString());
        restrictionCanonical.put("op", opCode);
        restrictionCanonical.put("field", input.fieldName());
        restrictionCanonical.put("kind", kind.name());
        restrictionCanonical.put("ceiling", ceiling == null ? "" : ceiling.toPlainString());
        restrictionCanonical.put("unit", unit == null ? "" : unit);
        restrictionCanonical.put("items", items == null ? List.of() : new TreeSet<>(items).stream().toList());
        restrictionCanonical.put("validFrom", input.validFrom().toString());
        restrictionCanonical.put("validUntil", input.validUntil() == null ? "" : input.validUntil().toString());
        restrictionCanonical.put("approvedChangeRef", input.approvedChangeRef().toString());
        restrictionCanonical.put("reason", reason);
        String digest = sha256(restrictionCanonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "DISCOUNT_RESTRICTION_ADD", requestKey, digest);
            if (prior != null) return prior;
            if (!exists("select 1 from discount_draft_definitions where organization_id=? and id=?", org, definitionId))
                throw new BillingConflict("DISCOUNT_NOT_FOUND");
            if (!exists("select 1 from memberships where organization_id=? and id=? and active",
                    org, input.membershipId()))
                throw new BillingConflict("DISCOUNT_MEMBERSHIP_NOT_FOUND");
            if (input.branchId() != null && !exists(
                    "select 1 from branch_memberships where organization_id=? and branch_id=? and membership_id=?",
                    org, input.branchId(), input.membershipId())) {
                throw new BillingConflict("DISCOUNT_BRANCH_MEMBERSHIP_NOT_FOUND");
            }
            if (kind == EmployeePolicy.Kind.CEILING) {
                var defRows = db.queryForList("""
                    select r.kind,r.unit from discount_draft_revisions r
                     where r.organization_id=? and r.definition_id=? and r.branch_id is null
                     order by r.revision desc limit 1
                    """, org, definitionId);
                if (!defRows.isEmpty()) {
                    var defKind = DiscountPolicy.Kind.valueOf((String) defRows.getFirst().get("kind"));
                    String defUnit = (String) defRows.getFirst().get("unit");
                    DiscountPolicy.validateUnit(defKind, finalUnit, finalCeiling);
                    if (!defUnit.equals(finalUnit)) throw new BillingConflict("DISCOUNT_UNIT_MISMATCH");
                }
            }
            UUID id = db.queryForObject("""
                insert into discount_draft_restrictions(organization_id,membership_id,branch_id,definition_id,
                    operation_code,field_name,kind,ceiling,unit,items,valid_from,valid_until,
                    approved_change_ref,reason,created_by)
                values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
                """, UUID.class, org, input.membershipId(), input.branchId(), definitionId, opCode,
                input.fieldName(), kind.name(), finalCeiling, finalUnit,
                finalItems == null ? null : finalItems.toArray(String[]::new),
                Timestamp.from(input.validFrom()),
                input.validUntil() == null ? null : Timestamp.from(input.validUntil()),
                input.approvedChangeRef(), reason, actor);
            audit(org, input.branchId(), actor, "DISCOUNT_RESTRICTION_ADDED", "discount_restriction", id,
                Map.of("definitionId", definitionId, "membershipId", input.membershipId(),
                    "field", input.fieldName(), "kind", kind.name(),
                    "changeRef", input.approvedChangeRef(),
                    "scope", input.branchId() == null ? "ORGANIZATION" : "BRANCH"));
            saveReplay(org, actor, "DISCOUNT_RESTRICTION_ADD", requestKey, digest, id);
            return id;
        });
    }

    public UUID revokeRestriction(UUID org, UUID actor, UUID requestKey, RevokeRestrictionInput input) {
        Objects.requireNonNull(input.restrictionId());
        Objects.requireNonNull(input.approvedChangeRef());
        String reason = DiscountPolicy.normalizeRequired(input.reason(), DiscountPolicy.MAX_REASON);
        String digest = sha256(Map.of(
            "restrictionId", input.restrictionId(),
            "approvedChangeRef", input.approvedChangeRef().toString(),
            "reason", reason
        ));
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "DISCOUNT_RESTRICTION_REVOKE", requestKey, digest);
            if (prior != null) return prior;
            var rows = db.queryForList("""
                select branch_id,definition_id from discount_draft_restrictions
                 where organization_id=? and id=?
                """, org, input.restrictionId());
            if (rows.isEmpty()) throw new BillingConflict("DISCOUNT_RESTRICTION_NOT_FOUND");
            if (exists("select 1 from discount_draft_restriction_revocations where organization_id=? and restriction_id=?",
                    org, input.restrictionId())) {
                throw new BillingConflict("DISCOUNT_RESTRICTION_ALREADY_REVOKED");
            }
            db.update("""
                insert into discount_draft_restriction_revocations(organization_id,restriction_id,
                    approved_change_ref,reason,created_by)
                values(?,?,?,?,?)
                """, org, input.restrictionId(), input.approvedChangeRef(), reason, actor);
            UUID branchId = (UUID) rows.getFirst().get("branch_id");
            audit(org, branchId, actor, "DISCOUNT_RESTRICTION_REVOKED", "discount_restriction", input.restrictionId(),
                Map.of("definitionId", rows.getFirst().get("definition_id"),
                    "changeRef", input.approvedChangeRef(),
                    "scope", branchId == null ? "ORGANIZATION" : "BRANCH"));
            saveReplay(org, actor, "DISCOUNT_RESTRICTION_REVOKE", requestKey, digest, input.restrictionId());
            return input.restrictionId();
        });
    }

    /**
     * Resolves a preview of the effective discount policy at {@code eventTime} and {@code databaseTime}
     * for one exact org revision, optional branch override revision, and optional employee membership.
     * Never calculates a billable invoice discount or resolves stacking across multiple discounts.
     */
    public EffectiveDiscountPreview previewEffective(UUID org, UUID definitionId, UUID branchId,
                                                     UUID orgRevisionId, UUID branchOverrideRevisionId,
                                                     UUID membershipId, String operationCode,
                                                     Instant eventTime, Instant databaseTime) {
        Objects.requireNonNull(branchId);
        Objects.requireNonNull(orgRevisionId);
        Objects.requireNonNull(eventTime);
        Objects.requireNonNull(databaseTime);
        return tx.execute(status -> {
            var baseRows = db.queryForList("""
                select r.*,d.code from discount_draft_revisions r
                  join discount_draft_definitions d on (d.organization_id,d.id)=(r.organization_id,r.definition_id)
                 where r.organization_id=? and r.definition_id=? and r.id=? and r.branch_id is null
                """, org, definitionId, orgRevisionId);
            if (baseRows.isEmpty()) throw new BillingConflict("DISCOUNT_NOT_FOUND");
            var b = baseRows.getFirst();
            var kind = DiscountPolicy.Kind.valueOf((String) b.get("kind"));
            String unit = (String) b.get("unit");
            String code = (String) b.get("code");
            var mode = OperationalPolicy.Mode.valueOf((String) b.get("override_mode"));
            var subject = new OperationalPolicy.Subject(org, OperationalPolicy.Family.DISCOUNT_LIMITS, definitionId);
            Timestamp bUntil = (Timestamp) b.get("effective_until");
            var defaults = List.of(new OperationalPolicy.Defaults(subject, orgRevisionId,
                new OperationalPolicy.Period(((Timestamp) b.get("effective_from")).toInstant(),
                    bUntil == null ? null : bUntil.toInstant()),
                Map.of(
                    DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Field(
                        new OperationalPolicy.Quantity((BigDecimal) b.get("max_value"), unit), mode),
                    DiscountPolicy.FIELD_ENTRY_MODES, new OperationalPolicy.Field(
                        DiscountPolicy.entryModesValue((Boolean) b.get("allow_manual_entry")), mode),
                    DiscountPolicy.FIELD_REQUIRED_CHECKS, new OperationalPolicy.Field(
                        DiscountPolicy.requiredChecksValue((Boolean) b.get("requires_reason"),
                            (Boolean) b.get("requires_approval_ref")), mode)
                )));

            var overrides = new ArrayList<OperationalPolicy.OverrideRevision>();
            if (branchOverrideRevisionId != null) {
                var oRows = db.queryForList("""
                    select * from discount_draft_revisions
                     where organization_id=? and definition_id=? and id=? and branch_id=?
                    """, org, definitionId, branchOverrideRevisionId, branchId);
                if (oRows.isEmpty()) throw new BillingConflict("DISCOUNT_INVALID_OVERRIDE");
                var o = oRows.getFirst();
                Timestamp oUntil = (Timestamp) o.get("effective_until");
                overrides.add(new OperationalPolicy.OverrideRevision(subject, branchOverrideRevisionId,
                    (UUID) o.get("parent_revision"), branchId,
                    new OperationalPolicy.Period(((Timestamp) o.get("effective_from")).toInstant(),
                        oUntil == null ? null : oUntil.toInstant()),
                    Map.of(
                        DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Quantity(
                            (BigDecimal) o.get("max_value"), (String) o.get("unit")),
                        DiscountPolicy.FIELD_ENTRY_MODES, DiscountPolicy.entryModesValue(
                            (Boolean) o.get("allow_manual_entry")),
                        DiscountPolicy.FIELD_REQUIRED_CHECKS, DiscountPolicy.requiredChecksValue(
                            (Boolean) o.get("requires_reason"), (Boolean) o.get("requires_approval_ref"))
                    )));
            }

            var rules = DiscountPolicy.rulesFor(kind, unit);
            Map<String, OperationalPolicy.Value> values;
            UUID appliedOverride;
            var sources = new ArrayList<AppliedRestrictionSource>();
            Instant nextChange = null;

            if (membershipId != null) {
                Objects.requireNonNull(operationCode, "operationCode required when membershipId is set");
                var target = new EmployeePolicy.Target(subject, membershipId, operationCode);
                var restrictions = db.query("""
                    select r.id,r.approved_change_ref,r.branch_id,r.field_name,r.kind,r.ceiling,r.unit,r.items,
                           r.valid_from,r.valid_until
                      from discount_draft_restrictions r
                     where r.organization_id=? and r.membership_id=? and r.definition_id=? and r.operation_code=?
                       and (r.branch_id is null or r.branch_id=?)
                       and not exists (
                           select 1 from discount_draft_restriction_revocations v
                            where v.organization_id=r.organization_id and v.restriction_id=r.id and v.revoked_at<=?
                       )
                     order by r.id
                    """, (rs, n) -> {
                        var rKind = EmployeePolicy.Kind.valueOf(rs.getString("kind"));
                        OperationalPolicy.Value val = rKind == EmployeePolicy.Kind.CEILING
                            ? new OperationalPolicy.Quantity(rs.getBigDecimal("ceiling"), rs.getString("unit"))
                            : new OperationalPolicy.Choices(readStringArray(rs, "items"));
                        Timestamp end = rs.getTimestamp("valid_until");
                        return new EmployeePolicy.Restriction(rs.getObject("id", UUID.class),
                            rs.getObject("approved_change_ref", UUID.class), target,
                            rs.getObject("branch_id", UUID.class),
                            new OperationalPolicy.Period(rs.getTimestamp("valid_from").toInstant(),
                                end == null ? null : end.toInstant()),
                            rs.getString("field_name"), rKind, val);
                    }, org, membershipId, definitionId, operationCode, branchId, Timestamp.from(databaseTime));
                var eff = EmployeePolicy.resolve(target, branchId, eventTime, databaseTime,
                    defaults, overrides, restrictions, rules);
                values = eff.values();
                appliedOverride = eff.baseline().override();
                nextChange = eff.nextRestrictionChange();
                for (var s : eff.sources()) {
                    sources.add(new AppliedRestrictionSource(s.restriction(), s.change(), s.branch(), s.field()));
                }
            } else {
                var snap = OperationalPolicy.resolve(subject, branchId, eventTime, defaults, overrides, rules);
                values = snap.values();
                appliedOverride = snap.override();
            }

            var maxVal = (OperationalPolicy.Quantity) values.get(DiscountPolicy.FIELD_MAX_VALUE);
            var modes = (OperationalPolicy.Choices) values.get(DiscountPolicy.FIELD_ENTRY_MODES);
            var checks = (OperationalPolicy.Choices) values.get(DiscountPolicy.FIELD_REQUIRED_CHECKS);
            String statusLabel = appliedOverride != null ? "OVERRIDDEN" : "INHERITED";
            return new EffectiveDiscountPreview(definitionId, code, kind.name(), branchId, membershipId,
                operationCode, eventTime, databaseTime, orgRevisionId, appliedOverride, statusLabel,
                mode.name(), maxVal.amount(), maxVal.unit(), modes.items(), checks.items(),
                List.copyOf(sources), nextChange);
        });
    }

    public DiscountPage<DiscountSummary> search(UUID org, String q, String kind, Boolean active,
                                                int page, int size, String sort) {
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("Invalid pagination");
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort: " + order);
        var where = new StringBuilder("d.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (kind != null) {
            DiscountPolicy.Kind.valueOf(kind);
            where.append(" and d.kind=?");
            params.add(kind);
        }
        if (active != null) { where.append(" and head.active=?"); params.add(active); }
        if (q != null && !q.isBlank()) {
            String prefix = escapeLike(q.trim().toLowerCase(Locale.ROOT)) + "%";
            where.append(" and (lower(d.code) like ? escape '\\' or lower(head.name) like ? escape '\\')");
            params.add(prefix);
            params.add(prefix);
        }
        String orderSql = switch (order) {
            case "createdAt" -> "d.created_at asc, d.id asc";
            case "code" -> "d.code asc, d.id asc";
            case "-code" -> "d.code desc, d.id desc";
            default -> "d.created_at desc, d.id desc";
        };
        return tx.execute(status -> {
            String fromSql = """
                  from discount_draft_definitions d
                  join lateral (
                      select revision,name,active,max_value,unit,override_mode,effective_from,effective_until
                        from discount_draft_revisions r
                       where r.organization_id=d.organization_id and r.definition_id=d.id and r.branch_id is null
                       order by r.revision desc limit 1
                  ) head on true
                 where """ + " " + where;
            long total = db.queryForObject("select count(*) " + fromSql, Long.class, params.toArray());
            var pageParams = new ArrayList<>(params);
            pageParams.add(size);
            pageParams.add((long) page * size);
            var items = db.query("""
                select d.id,d.code,d.kind,head.name,head.active,head.revision,head.max_value,head.unit,
                       head.override_mode,head.effective_from,head.effective_until,d.created_at
                """ + fromSql + " order by " + orderSql + " limit ? offset ?",
                (rs, n) -> {
                    Timestamp until = rs.getTimestamp("effective_until");
                    return new DiscountSummary(rs.getObject("id", UUID.class), rs.getString("code"),
                        rs.getString("kind"), rs.getString("name"), rs.getBoolean("active"),
                        rs.getLong("revision"), rs.getBigDecimal("max_value"), rs.getString("unit"),
                        rs.getString("override_mode"), rs.getTimestamp("effective_from").toInstant(),
                        until == null ? null : until.toInstant(), rs.getTimestamp("created_at").toInstant());
                }, pageParams.toArray());
            return new DiscountPage<>(items, page, size, total);
        });
    }

    public DiscountPage<DiscountRevisionRecord> history(UUID org, UUID definitionId, UUID branchId,
                                                        int page, int size) {
        if (page < 0 || size < 1 || size > 25) throw new IllegalArgumentException("Invalid pagination");
        return tx.execute(status -> {
            long total = db.queryForObject("""
                select coalesce(max(revision),0) from discount_draft_revisions
                 where organization_id=? and definition_id=? and branch_id is not distinct from ?::uuid
                """, Long.class, org, definitionId, branchId);
            var items = db.query("""
                select r.*,d.code from discount_draft_revisions r
                  join discount_draft_definitions d on (d.organization_id,d.id)=(r.organization_id,r.definition_id)
                 where r.organization_id=? and r.definition_id=? and r.branch_id is not distinct from ?::uuid
                 order by r.revision desc limit ? offset ?
                """, (rs, n) -> {
                    UUID revId = rs.getObject("id", UUID.class);
                    Timestamp until = rs.getTimestamp("effective_until");
                    return new DiscountRevisionRecord(revId, definitionId, rs.getString("code"),
                        rs.getString("kind"), rs.getObject("branch_id", UUID.class), rs.getLong("revision"),
                        rs.getString("name"), rs.getBoolean("active"),
                        rs.getObject("parent_revision", UUID.class), rs.getBigDecimal("max_value"),
                        rs.getString("unit"), rs.getString("override_mode"),
                        rs.getBoolean("requires_reason"), rs.getBoolean("requires_approval_ref"),
                        rs.getBoolean("allow_manual_entry"), rs.getTimestamp("effective_from").toInstant(),
                        until == null ? null : until.toInstant(), loadEligibleBranches(org, revId),
                        rs.getString("reason"), rs.getObject("created_by", UUID.class),
                        rs.getTimestamp("created_at").toInstant());
                }, org, definitionId, branchId, size, (long) page * size);
            return new DiscountPage<>(items, page, size, total);
        });
    }

    public List<RestrictionRecord> listRestrictions(UUID org, UUID definitionId, UUID membershipId) {
        return tx.execute(status -> {
            var where = new StringBuilder("r.organization_id=? and r.definition_id=?");
            var params = new ArrayList<Object>();
            params.add(org);
            params.add(definitionId);
            if (membershipId != null) { where.append(" and r.membership_id=?"); params.add(membershipId); }
            return db.query("""
                select r.*,v.revoked_at from discount_draft_restrictions r
                  left join discount_draft_restriction_revocations v
                    on (v.organization_id,v.restriction_id)=(r.organization_id,r.id)
                 where """ + " " + where + " order by r.created_at desc, r.id desc",
                (rs, n) -> {
                    Timestamp until = rs.getTimestamp("valid_until");
                    Timestamp revoked = rs.getTimestamp("revoked_at");
                    return new RestrictionRecord(rs.getObject("id", UUID.class),
                        rs.getObject("membership_id", UUID.class), rs.getObject("branch_id", UUID.class),
                        definitionId, rs.getString("operation_code"), rs.getString("field_name"),
                        rs.getString("kind"), rs.getBigDecimal("ceiling"), rs.getString("unit"),
                        rs.getArray("items") == null ? null : readStringArray(rs, "items"),
                        rs.getTimestamp("valid_from").toInstant(), until == null ? null : until.toInstant(),
                        rs.getObject("approved_change_ref", UUID.class), rs.getString("reason"),
                        revoked != null, revoked == null ? null : revoked.toInstant(),
                        rs.getObject("created_by", UUID.class), rs.getTimestamp("created_at").toInstant());
                }, params.toArray());
        });
    }

    public List<DiscountAuditEntry> auditHistory(UUID org, UUID definitionId, int limit) {
        if (limit < 1 || limit > 100) throw new IllegalArgumentException("Invalid limit");
        return tx.execute(status -> db.query("""
            select id,branch_id,actor_kind,subject_user_id,action,entity_type,entity_id,
                   coalesce(changes::text,'{}') as changes_text,created_at
              from audit_events
             where organization_id=? and system_principal='discount-master-staging'
               and (changes->>'definitionId' = ?)
             order by created_at desc, id desc limit ?
            """, (rs, n) -> new DiscountAuditEntry(
                rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
                rs.getString("actor_kind"), rs.getObject("subject_user_id", UUID.class),
                rs.getString("action"), rs.getString("entity_type"),
                rs.getObject("entity_id", UUID.class), rs.getString("changes_text"),
                rs.getTimestamp("created_at").toInstant()),
            org, definitionId.toString(), limit));
    }

    // ---- Internal helpers ----

    private Set<UUID> loadEligibleBranches(UUID org, UUID revisionId) {
        return Set.copyOf(db.queryForList("""
            select branch_id from discount_draft_eligible_branches
             where organization_id=? and revision_id=? order by branch_id
            """, UUID.class, org, revisionId));
    }

    private void lockOrganizationAndActor(UUID org, UUID actor) {
        if (db.queryForList("select id from organizations where id=? and active for update", org).isEmpty())
            throw new BillingConflict("DISCOUNT_SCOPE");
        if (!exists("select 1 from memberships where organization_id=? and user_id=? and active", org, actor))
            throw new BillingConflict("DISCOUNT_ACTOR");
    }

    private UUID checkReplay(UUID org, UUID actor, String op, UUID key, String digest) {
        Objects.requireNonNull(key, "requestKey is required");
        var rows = db.queryForList("""
            select digest,entity_id from commercial_staging_receipts
             where organization_id=? and actor_id=? and operation=? and request_key=?
            """, org, actor, op, key);
        if (rows.isEmpty()) return null;
        if (!digest.equals(rows.getFirst().get("digest"))) throw new BillingConflict("STAGING_REPLAY_CONFLICT");
        return (UUID) rows.getFirst().get("entity_id");
    }

    private void saveReplay(UUID org, UUID actor, String op, UUID key, String digest, UUID entityId) {
        db.update("""
            insert into commercial_staging_receipts(organization_id,actor_id,operation,request_key,digest,entity_id)
            values(?,?,?,?,?,?)
            """, org, actor, op, key, digest, entityId);
    }

    private void audit(UUID org, UUID branch, UUID actor, String action, String entityType, UUID entityId,
                       Map<String, ?> changes) {
        db.update("""
            insert into audit_events(organization_id,branch_id,actor_kind,target_scope,system_principal,
                subject_user_id,action,entity_type,entity_id,correlation_id,changes)
            values(?,?,'SYSTEM',?,'discount-master-staging',?,?,?,?,?,?::jsonb)
            """, org, branch, branch == null ? "ORGANIZATION" : "BRANCH", actor, action, entityType, entityId,
            UUID.randomUUID(), json.writeValueAsString(changes));
    }

    private boolean exists(String sql, Object... args) {
        return !db.queryForList(sql, args).isEmpty();
    }

    private static String requireMode(String mode) {
        if (mode == null || !ALLOWED_MODES.contains(mode))
            throw new IllegalArgumentException("Invalid overrideMode: " + mode);
        return mode;
    }

    private static void validateWindow(Instant from, Instant until) {
        if (from == null) throw new IllegalArgumentException("effectiveFrom is required");
        if (until != null && !from.isBefore(until))
            throw new IllegalArgumentException("effectiveUntil must be strictly after effectiveFrom");
    }

    private static Set<String> readStringArray(ResultSet rs, String col) throws SQLException {
        Array arr = rs.getArray(col);
        try {
            return Set.copyOf(Arrays.asList((String[]) arr.getArray()));
        } finally {
            arr.free();
        }
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private String sha256(Object value) {
        try {
            byte[] bytes = json.writeValueAsString(value).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
