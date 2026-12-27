package com.labbuddy.billing.repository;

import com.labbuddy.billing.domain.DiscountPolicy;
import com.labbuddy.billing.dto.response.DiscountDraftResponse.*;
import com.labbuddy.billing.exception.BillingConflict;
import com.labbuddy.shared.domain.EmployeePolicy;
import com.labbuddy.shared.domain.OperationalPolicy;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Runtime ticket-bound RLS repository for draft-only Discount Master & employee restrictions. */
@Repository
public class DiscountDraftMasterRepository {
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "code", "-code");

    private final JdbcTemplate db;

    DiscountDraftMasterRepository(JdbcTemplate db) {
        this.db = db;
    }

    public void lockDomain(UUID org) {
        db.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, org + ":discount-draft");
    }

    public List<BranchOption> activeBranches() {
        return db.query("select id, code, name from commercial_active_branches()",
            (rs, n) -> new BranchOption(rs.getObject("id", UUID.class), rs.getString("code"), rs.getString("name")));
    }

    public boolean isActiveBranch(UUID branchId) {
        return activeBranches().stream().anyMatch(b -> b.id().equals(branchId));
    }

    public boolean codeExists(UUID org, String code) {
        return !db.queryForList("select 1 from discount_draft_definitions where organization_id=? and code=?",
            org, code).isEmpty();
    }

    public record DefinitionHead(UUID id, String code, DiscountPolicy.Kind kind) {}

    public DefinitionHead findDefinition(UUID org, UUID definitionId) {
        return db.query("""
            select id, code, kind from discount_draft_definitions where organization_id=? and id=?
            """, (rs, n) -> new DefinitionHead(rs.getObject("id", UUID.class),
                rs.getString("code"), DiscountPolicy.Kind.valueOf(rs.getString("kind"))), org, definitionId)
            .stream().findFirst().orElseThrow(() -> new BillingConflict("DISCOUNT_NOT_FOUND"));
    }

    public UUID insertDefinitionAndFirstRevision(UUID org, UUID actor, String code, String kind,
                                                 String name, boolean active, BigDecimal maxValue,
                                                 BigDecimal maxOverrideValue, String unit, String overrideMode,
                                                 boolean requiresReason, boolean requiresApprovalRef,
                                                 boolean allowManualEntry, Instant from, Instant until,
                                                 Set<UUID> eligibleBranches, String reason) {
        UUID defId = UUID.randomUUID();
        db.update("""
            insert into discount_draft_definitions(organization_id, id, code, kind, created_by)
            values(?,?,?,?,?)
            """, org, defId, code, kind, actor);
        return insertRevision(org, actor, defId, kind, null, 1, name, active, null, maxValue, maxOverrideValue,
            unit, overrideMode, requiresReason, requiresApprovalRef, allowManualEntry, from, until, eligibleBranches, reason);
    }

    public long latestRevision(UUID org, UUID definitionId, UUID branchId) {
        return db.queryForObject("""
            select coalesce(max(revision),0) from discount_draft_revisions
             where organization_id=? and definition_id=? and branch_id is not distinct from ?::uuid
            """, Long.class, org, definitionId, branchId);
    }

    public void validateBranchOverride(UUID org, UUID definitionId, DiscountPolicy.Kind kind,
                                       UUID branchId, UUID parentRevision, BigDecimal maxValue,
                                       String unit, boolean requiresReason, boolean requiresApprovalRef,
                                       boolean allowManualEntry, Instant from, Instant until) {
        var rows = db.queryForList("""
            select id, unit, override_mode, max_value, max_override_value, requires_reason,
                   requires_approval_ref, allow_manual_entry, effective_from, effective_until
              from discount_draft_revisions
             where organization_id=? and id=? and definition_id=? and branch_id is null
            """, org, parentRevision, definitionId);
        if (rows.isEmpty()) throw new BillingConflict("DISCOUNT_INVALID_PARENT");
        var p = rows.getFirst();
        if (!loadEligibleBranches(org, parentRevision).contains(branchId)) {
            throw new BillingConflict("DISCOUNT_INELIGIBLE_BRANCH");
        }
        var mode = OperationalPolicy.Mode.valueOf((String) p.get("override_mode"));
        BigDecimal maxOverride = (BigDecimal) p.get("max_override_value");
        if (mode == OperationalPolicy.Mode.BOUNDED_REPLACEMENT && maxOverride != null && maxValue.compareTo(maxOverride) > 0) {
            throw new BillingConflict("DISCOUNT_OVERRIDE_EXCEEDS_ORG_CEILING");
        }
        var subject = new OperationalPolicy.Subject(org, OperationalPolicy.Family.DISCOUNT_LIMITS, definitionId);
        Timestamp pUntil = (Timestamp) p.get("effective_until");
        var baseDefaults = new OperationalPolicy.Defaults(subject, parentRevision,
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
        var candidate = new OperationalPolicy.OverrideRevision(subject, UUID.randomUUID(), parentRevision, branchId,
            new OperationalPolicy.Period(from, until),
            Map.of(
                DiscountPolicy.FIELD_MAX_VALUE, new OperationalPolicy.Quantity(maxValue, unit),
                DiscountPolicy.FIELD_ENTRY_MODES, DiscountPolicy.entryModesValue(allowManualEntry),
                DiscountPolicy.FIELD_REQUIRED_CHECKS, DiscountPolicy.requiredChecksValue(requiresReason, requiresApprovalRef)
            ));
        try {
            OperationalPolicy.validateTimeline(subject, List.of(baseDefaults), List.of(candidate),
                DiscountPolicy.rulesFor(kind, (String) p.get("unit")));
        } catch (OperationalPolicy.Unavailable denied) {
            throw new BillingConflict("DISCOUNT_OVERRIDE_POLICY_" + denied.reason.name());
        }
    }

    public UUID insertRevision(UUID org, UUID actor, UUID definitionId, String kind, UUID branchId,
                               long revision, String name, boolean active, UUID parentRevision,
                               BigDecimal maxValue, BigDecimal maxOverrideValue, String unit,
                               String overrideMode, boolean requiresReason, boolean requiresApprovalRef,
                               boolean allowManualEntry, Instant from, Instant until,
                               Set<UUID> eligibleBranches, String reason) {
        UUID revId = db.queryForObject("""
            insert into discount_draft_revisions(organization_id, definition_id, kind, branch_id, revision,
                name, active, parent_revision, max_value, max_override_value, unit, override_mode,
                requires_reason, requires_approval_ref, allow_manual_entry, effective_from, effective_until,
                reason, created_by)
            values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
            """, UUID.class, org, definitionId, kind, branchId, revision, name, active, parentRevision,
            maxValue, maxOverrideValue, unit, overrideMode, requiresReason, requiresApprovalRef,
            allowManualEntry, Timestamp.from(from), until == null ? null : Timestamp.from(until), reason, actor);
        if (branchId == null) {
            for (UUID eligible : eligibleBranches) {
                db.update("insert into discount_draft_eligible_branches(organization_id, revision_id, branch_id) values(?,?,?)",
                    org, revId, eligible);
            }
        }
        return revId;
    }

    public Revision readRevision(UUID org, UUID revisionId) {
        return db.query("""
            select r.*, d.code from discount_draft_revisions r
              join discount_draft_definitions d on (d.organization_id, d.id) = (r.organization_id, r.definition_id)
             where r.organization_id=? and r.id=?
            """, (rs, n) -> mapRevision(org, rs), org, revisionId)
            .stream().findFirst().orElseThrow(() -> new BillingConflict("DISCOUNT_NOT_FOUND"));
    }

    public Page<Summary> search(UUID org, String q, String kind, Boolean active, int page, int size, String sort) {
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort");
        var where = new StringBuilder("d.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (kind != null) { DiscountPolicy.Kind.valueOf(kind); where.append(" and d.kind=?"); params.add(kind); }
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
        String fromSql = """
              from discount_draft_definitions d
              join lateral (
                  select id, revision, name, active, max_value, max_override_value, unit, override_mode,
                         effective_from, effective_until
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
            select d.id, d.code, d.kind, head.id as rev_id, head.name, head.active, head.revision,
                   head.max_value, head.max_override_value, head.unit, head.override_mode,
                   head.effective_from, head.effective_until, d.created_at
            """ + fromSql + " order by " + orderSql + " limit ? offset ?",
            (rs, n) -> {
                UUID revId = rs.getObject("rev_id", UUID.class);
                Timestamp until = rs.getTimestamp("effective_until");
                return new Summary(rs.getObject("id", UUID.class), rs.getString("code"),
                    rs.getString("kind"), rs.getString("name"), rs.getBoolean("active"),
                    rs.getLong("revision"), revId, plain(rs.getBigDecimal("max_value")),
                    plain(rs.getBigDecimal("max_override_value")), rs.getString("unit"),
                    rs.getString("override_mode"), rs.getTimestamp("effective_from").toInstant(),
                    until == null ? null : until.toInstant(), loadEligibleBranches(org, revId),
                    rs.getTimestamp("created_at").toInstant());
            }, pageParams.toArray());
        return new Page<>(items, page, size, total);
    }

    public Page<Revision> history(UUID org, UUID definitionId, UUID branchId, int page, int size) {
        long total = db.queryForObject("""
            select coalesce(max(revision),0) from discount_draft_revisions
             where organization_id=? and definition_id=? and branch_id is not distinct from ?::uuid
            """, Long.class, org, definitionId, branchId);
        var items = db.query("""
            select r.*, d.code from discount_draft_revisions r
              join discount_draft_definitions d on (d.organization_id, d.id) = (r.organization_id, r.definition_id)
             where r.organization_id=? and r.definition_id=? and r.branch_id is not distinct from ?::uuid
             order by r.revision desc limit ? offset ?
            """, (rs, n) -> mapRevision(org, rs), org, definitionId, branchId, size, (long) page * size);
        return new Page<>(items, page, size, total);
    }

    // ---- Restrictions ----

    public Optional<UUID> membershipUser(UUID org, UUID membershipId) {
        return db.queryForList("""
            select user_id from memberships where organization_id=? and id=? and active
            """, UUID.class, org, membershipId).stream().findFirst();
    }

    public boolean branchMembershipExists(UUID org, UUID branchId, UUID membershipId) {
        return !db.queryForList("""
            select 1 from branch_memberships where organization_id=? and branch_id=? and membership_id=?
            """, org, branchId, membershipId).isEmpty();
    }

    public String latestOrgUnit(UUID org, UUID definitionId) {
        var rows = db.queryForList("""
            select unit from discount_draft_revisions
             where organization_id=? and definition_id=? and branch_id is null
             order by revision desc limit 1
            """, String.class, org, definitionId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public BigDecimal latestOrgMaxValue(UUID org, UUID definitionId) {
        var rows = db.queryForList("""
            select max_value from discount_draft_revisions
             where organization_id=? and definition_id=? and branch_id is null
             order by revision desc limit 1
            """, BigDecimal.class, org, definitionId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    public UUID insertRestriction(UUID org, UUID actor, UUID definitionId, UUID membershipId, UUID branchId,
                                  String operationCode, String fieldName, String kind, BigDecimal ceiling,
                                  String unit, Set<String> items, Instant validFrom, Instant validUntil,
                                  UUID approvedChangeRef, String reason) {
        return db.queryForObject("""
            insert into discount_draft_restrictions(organization_id, membership_id, branch_id, definition_id,
                operation_code, field_name, kind, ceiling, unit, items, valid_from, valid_until,
                approved_change_ref, reason, created_by)
            values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
            """, UUID.class, org, membershipId, branchId, definitionId, operationCode, fieldName, kind,
            ceiling, unit, items == null ? null : items.toArray(String[]::new),
            Timestamp.from(validFrom), validUntil == null ? null : Timestamp.from(validUntil),
            approvedChangeRef, reason, actor);
    }

    public record RestrictionMeta(UUID id, UUID definitionId, UUID membershipId, UUID memberUserId, UUID branchId,
                                  boolean revoked) {}

    public RestrictionMeta findRestrictionMeta(UUID org, UUID restrictionId) {
        return db.query("""
            select r.id, r.definition_id, r.membership_id, m.user_id, r.branch_id,
                   exists (select 1 from discount_draft_restriction_revocations v
                            where v.organization_id=r.organization_id and v.restriction_id=r.id) as revoked
              from discount_draft_restrictions r
              join memberships m on (m.organization_id, m.id) = (r.organization_id, r.membership_id)
             where r.organization_id=? and r.id=?
            """, (rs, n) -> new RestrictionMeta(rs.getObject("id", UUID.class),
                rs.getObject("definition_id", UUID.class), rs.getObject("membership_id", UUID.class),
                rs.getObject("user_id", UUID.class), rs.getObject("branch_id", UUID.class),
                rs.getBoolean("revoked")), org, restrictionId)
            .stream().findFirst().orElseThrow(() -> new BillingConflict("DISCOUNT_RESTRICTION_NOT_FOUND"));
    }

    public void insertRevocation(UUID org, UUID actor, UUID restrictionId, UUID approvedChangeRef, String reason) {
        db.update("""
            insert into discount_draft_restriction_revocations(organization_id, restriction_id,
                approved_change_ref, reason, created_by)
            values(?,?,?,?,?)
            """, org, restrictionId, approvedChangeRef, reason, actor);
    }

    public List<Restriction> listRestrictions(UUID org, UUID definitionId, UUID membershipId) {
        var where = new StringBuilder("r.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (definitionId != null) { where.append(" and r.definition_id=?"); params.add(definitionId); }
        if (membershipId != null) { where.append(" and r.membership_id=?"); params.add(membershipId); }
        return db.query("""
            select r.*, d.code as def_code, m.display_name as emp_name, v.revoked_at
              from discount_draft_restrictions r
              join discount_draft_definitions d on (d.organization_id, d.id) = (r.organization_id, r.definition_id)
              join memberships m on (m.organization_id, m.id) = (r.organization_id, r.membership_id)
              left join discount_draft_restriction_revocations v
                on (v.organization_id, v.restriction_id) = (r.organization_id, r.id)
             where """ + " " + where + " order by r.created_at desc, r.id desc",
            (rs, n) -> {
                Timestamp until = rs.getTimestamp("valid_until");
                Timestamp revoked = rs.getTimestamp("revoked_at");
                return new Restriction(rs.getObject("id", UUID.class),
                    rs.getObject("membership_id", UUID.class), rs.getString("emp_name"),
                    rs.getObject("branch_id", UUID.class), rs.getObject("definition_id", UUID.class),
                    rs.getString("def_code"), rs.getString("operation_code"), rs.getString("field_name"),
                    rs.getString("kind"), plain(rs.getBigDecimal("ceiling")), rs.getString("unit"),
                    rs.getArray("items") == null ? null : readStringArray(rs, "items"),
                    rs.getTimestamp("valid_from").toInstant(), until == null ? null : until.toInstant(),
                    rs.getObject("approved_change_ref", UUID.class), rs.getString("reason"),
                    revoked != null, revoked == null ? null : revoked.toInstant(),
                    rs.getObject("created_by", UUID.class), rs.getTimestamp("created_at").toInstant());
            }, params.toArray());
    }

    public Optional<UUID> currentFinancialRevision(UUID org, UUID definition, UUID branch, Instant now) {
        var rows=db.queryForList("""
            SELECT id FROM discount_draft_revisions
            WHERE organization_id=? AND definition_id=? AND branch_id IS NOT DISTINCT FROM ?::uuid
            AND active AND effective_from<=? AND (effective_until IS NULL OR effective_until>?)
            ORDER BY revision DESC LIMIT 2
            """,UUID.class,org,definition,branch,Timestamp.from(now),Timestamp.from(now));
        if (rows.size()>1) throw new BillingConflict("DISCOUNT_AMBIGUOUS");
        return rows.stream().findFirst();
    }

    public EffectivePreview previewEffective(UUID org, UUID definitionId, UUID branchId,
                                             UUID orgRevisionId, UUID branchOverrideRevisionId,
                                             UUID membershipId, String operationCode,
                                             Instant eventTime, Instant databaseTime) {
        var baseRows = db.queryForList("""
            select r.*, d.code from discount_draft_revisions r
              join discount_draft_definitions d on (d.organization_id, d.id) = (r.organization_id, r.definition_id)
             where r.organization_id=? and r.definition_id=? and r.id=? and r.branch_id is null
            """, org, definitionId, orgRevisionId);
        if (baseRows.isEmpty()) throw new BillingConflict("DISCOUNT_NOT_FOUND");
        var b = baseRows.getFirst();
        var kind = DiscountPolicy.Kind.valueOf((String) b.get("kind"));
        String unit = (String) b.get("unit");
        String code = (String) b.get("code");
        var mode = OperationalPolicy.Mode.valueOf((String) b.get("override_mode"));
        BigDecimal maxOverride = (BigDecimal) b.get("max_override_value");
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
                    DiscountPolicy.FIELD_ENTRY_MODES, DiscountPolicy.entryModesValue((Boolean) o.get("allow_manual_entry")),
                    DiscountPolicy.FIELD_REQUIRED_CHECKS, DiscountPolicy.requiredChecksValue(
                        (Boolean) o.get("requires_reason"), (Boolean) o.get("requires_approval_ref"))
                )));
        }

        var rules = DiscountPolicy.rulesFor(kind, unit);
        Map<String, OperationalPolicy.Value> values;
        UUID appliedOverride;
        var sources = new ArrayList<AppliedSource>();
        Instant nextChange = null;
        if (membershipId != null) {
            Objects.requireNonNull(operationCode, "operationCode required");
            var target = new EmployeePolicy.Target(subject, membershipId, operationCode);
            var restrictions = db.query("""
                select r.id, r.approved_change_ref, r.branch_id, r.field_name, r.kind, r.ceiling, r.unit, r.items,
                       r.valid_from, r.valid_until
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
                sources.add(new AppliedSource(s.restriction(), s.change(), s.branch(), s.field()));
            }
        } else {
            var snap = OperationalPolicy.resolve(subject, branchId, eventTime, defaults, overrides, rules);
            values = snap.values();
            appliedOverride = snap.override();
        }
        var maxVal = (OperationalPolicy.Quantity) values.get(DiscountPolicy.FIELD_MAX_VALUE);
        var modes = (OperationalPolicy.Choices) values.get(DiscountPolicy.FIELD_ENTRY_MODES);
        var checks = (OperationalPolicy.Choices) values.get(DiscountPolicy.FIELD_REQUIRED_CHECKS);
        return new EffectivePreview(definitionId, code, kind.name(), branchId, membershipId, operationCode,
            eventTime, databaseTime, orgRevisionId, appliedOverride, appliedOverride != null ? "OVERRIDDEN" : "INHERITED",
            mode.name(), plain(maxVal.amount()), plain(maxOverride), maxVal.unit(), modes.items(), checks.items(),
            List.copyOf(sources), nextChange);
    }

    public List<AuditEntry> auditHistory(UUID org, UUID definitionId, int limit) {
        return db.query("select * from discount_draft_audit(?, ?)",
            (rs, n) -> new AuditEntry(
                rs.getObject("id", UUID.class), rs.getObject("branch_id", UUID.class),
                rs.getString("actor_kind"), rs.getObject("actor_id", UUID.class),
                rs.getString("target_scope"), rs.getString("action"), rs.getString("entity_type"),
                rs.getObject("entity_id", UUID.class), rs.getString("changes_text"),
                rs.getTimestamp("created_at").toInstant()),
            definitionId, limit);
    }

    private Set<UUID> loadEligibleBranches(UUID org, UUID revisionId) {
        return Set.copyOf(db.queryForList("""
            select branch_id from discount_draft_eligible_branches
             where organization_id=? and revision_id=? order by branch_id
            """, UUID.class, org, revisionId));
    }

    private Revision mapRevision(UUID org, ResultSet rs) throws SQLException {
        UUID revId = rs.getObject("id", UUID.class);
        Timestamp until = rs.getTimestamp("effective_until");
        return new Revision(revId, rs.getObject("definition_id", UUID.class), rs.getString("code"),
            rs.getString("kind"), rs.getObject("branch_id", UUID.class), rs.getLong("revision"),
            rs.getString("name"), rs.getBoolean("active"), rs.getObject("parent_revision", UUID.class),
            plain(rs.getBigDecimal("max_value")), plain(rs.getBigDecimal("max_override_value")),
            rs.getString("unit"), rs.getString("override_mode"),
            rs.getBoolean("requires_reason"), rs.getBoolean("requires_approval_ref"),
            rs.getBoolean("allow_manual_entry"), rs.getTimestamp("effective_from").toInstant(),
            until == null ? null : until.toInstant(), loadEligibleBranches(org, revId),
            rs.getString("reason"), rs.getObject("created_by", UUID.class),
            rs.getTimestamp("created_at").toInstant());
    }

    private static Set<String> readStringArray(ResultSet rs, String col) throws SQLException {
        Array arr = rs.getArray(col);
        if (arr == null) return Set.of();
        return Set.copyOf(Arrays.asList((String[]) arr.getArray()));
    }

    private static String plain(BigDecimal value) {
        return value == null ? null : value.toPlainString();
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
