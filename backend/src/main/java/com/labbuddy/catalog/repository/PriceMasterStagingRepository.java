package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.PriceMasterRules;
import com.labbuddy.catalog.dto.PriceMasterData.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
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
 * Private staging repository for self-service Price Master workflows (V21/V31/V32).
 * Deliberately NOT a Spring bean and inaccessible to lab_runtime, lab_identity, and lab_resolver.
 * Never resolves billable prices, taxes, discounts, rounding, or currency conversions.
 */
public final class PriceMasterStagingRepository {
    private static final Set<String> ALLOWED_KINDS = Set.of("CUSTOMER", "CORPORATE");
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "name", "-name", "code", "-code");

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final JsonMapper json = JsonMapper.builder().build();

    public PriceMasterStagingRepository(DataSource staging) {
        this.db = new JdbcTemplate(staging);
        this.tx = new TransactionTemplate(new DataSourceTransactionManager(staging));
    }

    // ---- Categories ----

    public UUID createCategory(UUID org, UUID actor, UUID requestKey, CategoryInput input) {
        String kind = requireKind(input.kind());
        String code = PriceMasterRules.normalizeCode(input.code());
        String name = PriceMasterRules.normalizeText(input.name());
        if (!PriceMasterRules.validCode(code) || name.isEmpty() || name.length() > PriceMasterRules.MAX_CATEGORY_NAME) {
            throw new IllegalArgumentException("Invalid category code or name");
        }
        String digest = sha256(Map.of("op", "createCategory", "kind", kind, "code", code, "name", name));
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PRICE_CATEGORY_CREATE", requestKey, digest);
            if (prior != null) return prior;
            if (exists("select 1 from price_draft_categories where organization_id=? and code=?", org, code)) {
                throw new CatalogConflict("PRICE_CATEGORY_CODE_EXISTS");
            }
            UUID id = db.queryForObject("""
                insert into price_draft_categories(organization_id,kind,code,name,created_by)
                values(?,?,?,?,?) returning id
                """, UUID.class, org, kind, code, name, actor);
            audit(org, null, actor, "PRICE_CATEGORY_CREATED", "price_category", id,
                Map.of("kind", kind, "code", code, "active", true));
            saveReplay(org, actor, "PRICE_CATEGORY_CREATE", requestKey, digest, id);
            return id;
        });
    }

    public UUID updateCategory(UUID org, UUID actor, UUID requestKey, UUID categoryId, CategoryUpdateInput input) {
        if (input.name() == null && input.active() == null) {
            throw new IllegalArgumentException("At least one field must be supplied");
        }
        String nextName = input.name() == null ? null : PriceMasterRules.normalizeText(input.name());
        if (nextName != null && (nextName.isEmpty() || nextName.length() > PriceMasterRules.MAX_CATEGORY_NAME)) {
            throw new IllegalArgumentException("Invalid category name");
        }
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("categoryId", categoryId);
        canonical.put("expectedVersion", input.expectedVersion());
        canonical.put("name", nextName);
        canonical.put("active", input.active());
        String digest = sha256(canonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PRICE_CATEGORY_UPDATE", requestKey, digest);
            if (prior != null) return prior;
            var rows = db.queryForList("""
                select version,name,active from price_draft_categories
                where organization_id=? and id=? for update
                """, org, categoryId);
            if (rows.isEmpty()) throw new CatalogConflict("PRICE_CATEGORY_NOT_FOUND");
            long currentVersion = ((Number) rows.getFirst().get("version")).longValue();
            if (currentVersion != input.expectedVersion()) throw new CatalogConflict("PRICE_CATEGORY_STALE");
            String finalName = nextName != null ? nextName : (String) rows.getFirst().get("name");
            boolean finalActive = input.active() != null ? input.active() : (Boolean) rows.getFirst().get("active");
            db.update("""
                update price_draft_categories
                   set name=?, active=?, version=version+1, updated_at=clock_timestamp()
                 where organization_id=? and id=?
                """, finalName, finalActive, org, categoryId);
            audit(org, null, actor, "PRICE_CATEGORY_UPDATED", "price_category", categoryId,
                Map.of("previousVersion", currentVersion, "newVersion", currentVersion + 1, "active", finalActive));
            saveReplay(org, actor, "PRICE_CATEGORY_UPDATE", requestKey, digest, categoryId);
            return categoryId;
        });
    }

    public SchedulePage<CategoryRecord> listCategories(UUID org, String kind, String q, Boolean active,
                                                       int page, int size) {
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("Invalid pagination");
        if (kind != null && !ALLOWED_KINDS.contains(kind)) throw new IllegalArgumentException("Invalid kind");
        var where = new StringBuilder("organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (kind != null) { where.append(" and kind=?"); params.add(kind); }
        if (active != null) { where.append(" and active=?"); params.add(active); }
        if (q != null && !q.isBlank()) {
            String prefix = escapeLike(q.trim().toLowerCase(Locale.ROOT)) + "%";
            where.append(" and (lower(code) like ? escape '\\' or lower(name) like ? escape '\\')");
            params.add(prefix);
            params.add(prefix);
        }
        return tx.execute(status -> {
            long total = db.queryForObject("select count(*) from price_draft_categories where " + where,
                Long.class, params.toArray());
            var pageParams = new ArrayList<>(params);
            pageParams.add(size);
            pageParams.add((long) page * size);
            var items = db.query("""
                select id,kind,code,name,active,version,created_at,updated_at
                  from price_draft_categories
                 where """ + " " + where + " order by code, id limit ? offset ?",
                (rs, n) -> new CategoryRecord(rs.getObject("id", UUID.class), rs.getString("kind"),
                    rs.getString("code"), rs.getString("name"), rs.getBoolean("active"),
                    rs.getLong("version"), rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("updated_at").toInstant()),
                pageParams.toArray());
            return new SchedulePage<>(items, page, size, total);
        });
    }

    // ---- Schedule identity metadata ----

    public UUID createSchedule(UUID org, UUID actor, UUID requestKey, ScheduleInput input) {
        UUID listId = input.listId() == null ? UUID.randomUUID() : input.listId();
        String code = PriceMasterRules.normalizeCode(input.code());
        String name = PriceMasterRules.normalizeText(input.name());
        String desc = PriceMasterRules.normalizeOptionalText(input.description(), PriceMasterRules.MAX_DESCRIPTION);
        String kind = requireKind(input.categoryKind());
        String currency = PriceMasterRules.normalizeCurrency(input.currency());
        Objects.requireNonNull(input.categoryId(), "categoryId is required");
        if (!PriceMasterRules.validCode(code) || name.isEmpty() || name.length() > PriceMasterRules.MAX_LIST_NAME) {
            throw new IllegalArgumentException("Invalid schedule code or name");
        }
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("listId", input.listId() == null ? "" : input.listId().toString());
        canonical.put("code", code);
        canonical.put("name", name);
        canonical.put("description", desc);
        canonical.put("branchId", input.branchId());
        canonical.put("categoryKind", kind);
        canonical.put("categoryId", input.categoryId());
        canonical.put("currency", currency);
        String digest = sha256(canonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PRICE_SCHEDULE_CREATE", requestKey, digest);
            if (prior != null) return prior;
            if (exists("select 1 from price_draft_list_meta where organization_id=? and code=?", org, code)
                    || exists("select 1 from price_draft_lists where organization_id=? and id=?", org, listId)) {
                throw new CatalogConflict("PRICE_SCHEDULE_EXISTS");
            }
            if (!exists("select 1 from price_draft_categories where organization_id=? and id=? and kind=? and active",
                    org, input.categoryId(), kind)) {
                throw new CatalogConflict("PRICE_CATEGORY_NOT_FOUND");
            }
            if (input.branchId() != null && !exists(
                    "select 1 from branches where organization_id=? and id=? and active", org, input.branchId())) {
                throw new CatalogConflict("PRICE_BRANCH_NOT_FOUND");
            }
            db.update("insert into price_draft_lists(organization_id,id,branch_id) values(?,?,?)",
                org, listId, input.branchId());
            db.update("""
                insert into price_draft_list_meta(organization_id,list_id,code,name,description,branch_id,
                    category_kind,category_id,currency,created_by)
                values(?,?,?,?,?,?,?,?,?,?)
                """, org, listId, code, name, desc, input.branchId(), kind, input.categoryId(), currency, actor);
            audit(org, input.branchId(), actor, "PRICE_SCHEDULE_CREATED", "price_schedule", listId,
                Map.of("code", code, "categoryKind", kind, "currency", currency,
                    "scope", input.branchId() == null ? "ORGANIZATION" : "BRANCH"));
            saveReplay(org, actor, "PRICE_SCHEDULE_CREATE", requestKey, digest, listId);
            return listId;
        });
    }

    public UUID updateSchedule(UUID org, UUID actor, UUID requestKey, UUID listId, ScheduleUpdateInput input) {
        if (input.name() == null && input.description() == null && input.active() == null) {
            throw new IllegalArgumentException("At least one field must be supplied");
        }
        String nextName = input.name() == null ? null : PriceMasterRules.normalizeText(input.name());
        if (nextName != null && (nextName.isEmpty() || nextName.length() > PriceMasterRules.MAX_LIST_NAME)) {
            throw new IllegalArgumentException("Invalid schedule name");
        }
        String nextDesc = input.description() == null ? null
            : PriceMasterRules.normalizeOptionalText(input.description(), PriceMasterRules.MAX_DESCRIPTION);
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("listId", listId);
        canonical.put("expectedVersion", input.expectedVersion());
        canonical.put("name", nextName);
        canonical.put("description", nextDesc);
        canonical.put("active", input.active());
        String digest = sha256(canonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PRICE_SCHEDULE_UPDATE", requestKey, digest);
            if (prior != null) return prior;
            var rows = db.queryForList("""
                select branch_id,version,name,description,active from price_draft_list_meta
                 where organization_id=? and list_id=? for update
                """, org, listId);
            if (rows.isEmpty()) throw new CatalogConflict("PRICE_SCHEDULE_NOT_FOUND");
            long currentVersion = ((Number) rows.getFirst().get("version")).longValue();
            if (currentVersion != input.expectedVersion()) throw new CatalogConflict("PRICE_SCHEDULE_STALE");
            String finalName = nextName != null ? nextName : (String) rows.getFirst().get("name");
            String finalDesc = input.description() != null ? nextDesc : (String) rows.getFirst().get("description");
            boolean finalActive = input.active() != null ? input.active() : (Boolean) rows.getFirst().get("active");
            UUID branchId = (UUID) rows.getFirst().get("branch_id");
            db.update("""
                update price_draft_list_meta
                   set name=?, description=?, active=?, version=version+1, updated_at=clock_timestamp()
                 where organization_id=? and list_id=?
                """, finalName, finalDesc, finalActive, org, listId);
            audit(org, branchId, actor, "PRICE_SCHEDULE_UPDATED", "price_schedule", listId,
                Map.of("previousVersion", currentVersion, "newVersion", currentVersion + 1, "active", finalActive));
            saveReplay(org, actor, "PRICE_SCHEDULE_UPDATE", requestKey, digest, listId);
            return listId;
        });
    }

    public SchedulePage<ScheduleSummary> searchSchedules(UUID org, UUID branchId, boolean orgOnly,
                                                         String categoryKind, UUID categoryId,
                                                         String currency, Boolean active, String q,
                                                         int page, int size, String sort) {
        if (page < 0 || size < 1 || size > 100) throw new IllegalArgumentException("Invalid pagination");
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort: " + order);
        if (categoryKind != null && !ALLOWED_KINDS.contains(categoryKind)) {
            throw new IllegalArgumentException("Invalid categoryKind");
        }
        var where = new StringBuilder("m.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (orgOnly) {
            where.append(" and m.branch_id is null");
        } else if (branchId != null) {
            where.append(" and m.branch_id=?");
            params.add(branchId);
        }
        if (categoryKind != null) { where.append(" and m.category_kind=?"); params.add(categoryKind); }
        if (categoryId != null) { where.append(" and m.category_id=?"); params.add(categoryId); }
        if (currency != null && !currency.isBlank()) {
            where.append(" and m.currency=?");
            params.add(currency.trim());
        }
        if (active != null) { where.append(" and m.active=?"); params.add(active); }
        if (q != null && !q.isBlank()) {
            String prefix = escapeLike(q.trim().toLowerCase(Locale.ROOT)) + "%";
            where.append(" and (lower(m.code) like ? escape '\\' or lower(m.name) like ? escape '\\')");
            params.add(prefix);
            params.add(prefix);
        }
        String orderSql = switch (order) {
            case "createdAt" -> "m.created_at asc, m.list_id asc";
            case "name" -> "lower(m.name) asc, m.list_id asc";
            case "-name" -> "lower(m.name) desc, m.list_id desc";
            case "code" -> "m.code asc, m.list_id asc";
            case "-code" -> "m.code desc, m.list_id desc";
            default -> "m.created_at desc, m.list_id desc";
        };
        return tx.execute(status -> {
            long total = db.queryForObject("select count(*) from price_draft_list_meta m where " + where,
                Long.class, params.toArray());
            var pageParams = new ArrayList<>(params);
            pageParams.add(size);
            pageParams.add((long) page * size);
            var items = db.query("""
                select m.list_id,m.code,m.name,m.description,m.branch_id,m.category_kind,m.category_id,
                       c.code as cat_code,c.name as cat_name,m.currency,m.active,m.version,
                       coalesce(head.revision,0) as latest_revision,
                       head.effective_from as latest_from,head.effective_until as latest_until,
                       m.created_at,m.updated_at
                  from price_draft_list_meta m
                  join price_draft_categories c
                    on (c.organization_id,c.id,c.kind)=(m.organization_id,m.category_id,m.category_kind)
                  left join lateral (
                      select r.revision,r.effective_from,r.effective_until
                        from price_draft_revisions r
                       where r.organization_id=m.organization_id and r.list_id=m.list_id
                       order by r.revision desc limit 1
                  ) head on true
                 where """ + " " + where + " order by " + orderSql + " limit ? offset ?",
                this::mapSummary, pageParams.toArray());
            return new SchedulePage<>(items, page, size, total);
        });
    }

    // ---- Bulk preview & atomic revision append ----

    public BulkPreview previewBulkRevision(UUID org, UUID listId, BulkRevisionInput input) {
        var parsed = parseBulkInput(input);
        return tx.execute(status -> {
            var meta = loadMeta(org, listId);
            if (!meta.currency().equals(parsed.currency())
                    || !meta.categoryKind().equals(parsed.categoryKind())
                    || !meta.categoryId().equals(parsed.categoryId())) {
                throw new CatalogConflict("PRICE_SCHEDULE_SCOPE_MISMATCH");
            }
            long latest = latestRevision(org, listId);
            var previousTestMap = latest == 0 ? Map.<UUID, BigDecimal>of() : loadRevisionTestAmounts(org, listId, latest);
            var previousPkgMap = latest == 0 ? Map.<UUID, BigDecimal>of() : loadRevisionPackageAmounts(org, listId, latest);
            var overlapping = findOverlappingLists(org, meta.branchId(), listId, parsed.categoryKind(),
                parsed.categoryId(), parsed.currency(), parsed.effectiveFrom(), parsed.effectiveUntil());
            var labels = loadItemLabels(org,
                union(previousTestMap.keySet(), parsed.tests().keySet()),
                union(previousPkgMap.keySet(), parsed.packages().keySet()));
            var rows = new ArrayList<BulkDiffRow>();
            for (var diff : PriceMasterRules.computeDiff("TEST", previousTestMap, parsed.tests())) {
                var label = labels.getOrDefault(diff.itemRevision(), new String[]{"", ""});
                rows.add(new BulkDiffRow("TEST", diff.itemRevision(), label[0], label[1],
                    diff.previousAmount(), diff.proposedAmount(), diff.action().name()));
            }
            for (var diff : PriceMasterRules.computeDiff("PACKAGE", previousPkgMap, parsed.packages())) {
                var label = labels.getOrDefault(diff.itemRevision(), new String[]{"", ""});
                rows.add(new BulkDiffRow("PACKAGE", diff.itemRevision(), label[0], label[1],
                    diff.previousAmount(), diff.proposedAmount(), diff.action().name()));
            }
            return new BulkPreview(listId, latest, latest + 1, !overlapping.isEmpty(), overlapping, List.copyOf(rows));
        });
    }

    public UUID appendBulkRevision(UUID org, UUID actor, UUID requestKey, UUID listId, BulkRevisionInput input) {
        var parsed = parseBulkInput(input);
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("listId", listId);
        canonical.put("expectedRevision", input.expectedRevision());
        canonical.put("currency", parsed.currency());
        canonical.put("effectiveFrom", parsed.effectiveFrom().toString());
        canonical.put("effectiveUntil", parsed.effectiveUntil() == null ? "" : parsed.effectiveUntil().toString());
        canonical.put("reason", parsed.reason());
        canonical.put("categoryKind", parsed.categoryKind());
        canonical.put("categoryId", parsed.categoryId());
        canonical.put("parentRevision", parsed.parentRevision() == null ? "" : parsed.parentRevision().toString());
        canonical.put("eligibleBranches", new TreeSet<>(parsed.eligibleBranches()).stream().map(UUID::toString).toList());
        canonical.put("tests", new TreeMap<>(parsed.tests()).entrySet().stream()
            .map(e -> e.getKey() + "=" + e.getValue().toPlainString()).toList());
        canonical.put("packages", new TreeMap<>(parsed.packages()).entrySet().stream()
            .map(e -> e.getKey() + "=" + e.getValue().toPlainString()).toList());
        String digest = sha256(canonical);
        return tx.execute(status -> {
            lockOrganizationAndActor(org, actor);
            UUID prior = checkReplay(org, actor, "PRICE_BULK_REVISION", requestKey, digest);
            if (prior != null) return prior;
            var meta = loadMeta(org, listId);
            if (!meta.currency().equals(parsed.currency())
                    || !meta.categoryKind().equals(parsed.categoryKind())
                    || !meta.categoryId().equals(parsed.categoryId())) {
                throw new CatalogConflict("PRICE_SCHEDULE_SCOPE_MISMATCH");
            }
            if ((meta.branchId() == null) != (parsed.parentRevision() == null)) {
                throw new CatalogConflict("PRICE_DRAFT_SCOPE");
            }
            long latest = latestRevision(org, listId);
            if (latest != input.expectedRevision()) throw new CatalogConflict("PRICE_DRAFT_STALE");
            var overlapping = findOverlappingLists(org, meta.branchId(), listId, parsed.categoryKind(),
                parsed.categoryId(), parsed.currency(), parsed.effectiveFrom(), parsed.effectiveUntil());
            if (!overlapping.isEmpty()) throw new CatalogConflict("PRICE_DRAFT_OVERLAP");

            UUID revisionId = db.queryForObject("""
                insert into price_draft_revisions(organization_id,list_id,revision,currency,effective_from,
                    effective_until,reason,created_by,category_kind,category_id,parent_revision)
                values(?,?,?,?,?,?,?,?,?,?,?) returning id
                """, UUID.class, org, listId, latest + 1, parsed.currency(),
                Timestamp.from(parsed.effectiveFrom()),
                parsed.effectiveUntil() == null ? null : Timestamp.from(parsed.effectiveUntil()),
                parsed.reason(), actor, parsed.categoryKind(), parsed.categoryId(), parsed.parentRevision());
            if (meta.branchId() == null) {
                for (UUID branchId : parsed.eligibleBranches()) {
                    db.update("insert into price_draft_eligible_branches(organization_id,revision_id,branch_id) values(?,?,?)",
                        org, revisionId, branchId);
                }
            }
            for (var entry : parsed.tests().entrySet()) {
                db.update("""
                    insert into price_draft_entries(organization_id,revision_id,definition_revision,amount)
                    values(?,?,?,?)
                    """, org, revisionId, entry.getKey(), entry.getValue());
            }
            for (var entry : parsed.packages().entrySet()) {
                db.update("""
                    insert into price_draft_packages(organization_id,revision_id,package_revision,amount)
                    values(?,?,?,?)
                    """, org, revisionId, entry.getKey(), entry.getValue());
            }
            audit(org, meta.branchId(), actor, "PRICE_DRAFT_BULK_STAGED", "price_draft", revisionId,
                Map.of("listId", listId, "revision", latest + 1,
                    "testCount", parsed.tests().size(), "packageCount", parsed.packages().size(),
                    "scope", meta.branchId() == null ? "ORGANIZATION" : "BRANCH"));
            saveReplay(org, actor, "PRICE_BULK_REVISION", requestKey, digest, revisionId);
            return revisionId;
        });
    }

    /**
     * Builds an explicit inherited vs overridden view comparing an org baseline revision
     * with an optional branch override revision for one target branch.
     * Supports search prefix on item code/name and department filter.
     */
    public List<InheritedEntryRow> inspectInheritedAndOverridden(UUID org, UUID branchId,
                                                                 UUID orgRevisionId, UUID branchRevisionId,
                                                                 String q, UUID departmentId) {
        Objects.requireNonNull(branchId);
        Objects.requireNonNull(orgRevisionId);
        return tx.execute(status -> {
            var baseHead = db.queryForList("""
                select r.id,r.currency,r.effective_from,r.effective_until,r.category_kind,r.category_id,l.branch_id
                  from price_draft_revisions r
                  join price_draft_lists l on (l.organization_id,l.id)=(r.organization_id,r.list_id)
                 where r.organization_id=? and r.id=?
                """, org, orgRevisionId);
            if (baseHead.isEmpty() || baseHead.getFirst().get("branch_id") != null) {
                throw new CatalogConflict("PRICE_DRAFT_SCOPE");
            }
            boolean branchEligible = exists("""
                select 1 from price_draft_eligible_branches
                 where organization_id=? and revision_id=? and branch_id=?
                """, org, orgRevisionId, branchId);
            String baseCurrency = (String) baseHead.getFirst().get("currency");
            Instant orgFrom = ((Timestamp) baseHead.getFirst().get("effective_from")).toInstant();
            Timestamp orgUntilTs = (Timestamp) baseHead.getFirst().get("effective_until");
            Instant orgUntil = orgUntilTs == null ? null : orgUntilTs.toInstant();

            Instant branchFrom = null, branchUntil = null;
            Map<UUID, BigDecimal> branchTests = Map.of();
            Map<UUID, BigDecimal> branchPackages = Map.of();
            if (branchRevisionId != null) {
                var childHead = db.queryForList("""
                    select r.parent_revision,r.currency,r.effective_from,r.effective_until,l.branch_id
                      from price_draft_revisions r
                      join price_draft_lists l on (l.organization_id,l.id)=(r.organization_id,r.list_id)
                     where r.organization_id=? and r.id=?
                    """, org, branchRevisionId);
                if (childHead.isEmpty()
                        || !branchId.equals(childHead.getFirst().get("branch_id"))
                        || !orgRevisionId.equals(childHead.getFirst().get("parent_revision"))
                        || !baseCurrency.equals(childHead.getFirst().get("currency"))) {
                    throw new CatalogConflict("PRICE_DRAFT_SCOPE");
                }
                branchFrom = ((Timestamp) childHead.getFirst().get("effective_from")).toInstant();
                Timestamp untilTs = (Timestamp) childHead.getFirst().get("effective_until");
                branchUntil = untilTs == null ? null : untilTs.toInstant();
                branchTests = loadAmountsByRevisionId("price_draft_entries", "definition_revision", org, branchRevisionId);
                branchPackages = loadAmountsByRevisionId("price_draft_packages", "package_revision", org, branchRevisionId);
            }

            Map<UUID, BigDecimal> baseTests = loadAmountsByRevisionId("price_draft_entries", "definition_revision", org, orgRevisionId);
            Map<UUID, BigDecimal> basePackages = loadAmountsByRevisionId("price_draft_packages", "package_revision", org, orgRevisionId);

            String filterPrefix = q == null || q.isBlank() ? null : q.trim().toLowerCase(Locale.ROOT);
            var rows = new ArrayList<InheritedEntryRow>();

            var testIds = union(baseTests.keySet(), branchTests.keySet());
            if (!testIds.isEmpty()) {
                var testMeta = db.query("""
                    select c.id,t.id as test_id,t.code,t.name,d.id as dept_id,d.name as dept_name
                      from clinical_draft_revisions c
                      join tests t on (t.organization_id,t.id)=(c.organization_id,c.test_id)
                      join departments d on (d.organization_id,d.id)=(c.organization_id,c.department_id)
                     where c.organization_id=? and c.id=any(?::uuid[])
                     order by t.code
                    """, (rs, n) -> new Object[]{
                        rs.getObject("id", UUID.class),
                        rs.getObject("test_id", UUID.class),
                        rs.getString("code"),
                        rs.getString("name"),
                        rs.getObject("dept_id", UUID.class),
                        rs.getString("dept_name")
                    }, org, testIds.toArray(UUID[]::new));
                for (var m : testMeta) {
                    UUID revId = (UUID) m[0];
                    String code = (String) m[2];
                    String name = (String) m[3];
                    UUID deptId = (UUID) m[4];
                    if (departmentId != null && !departmentId.equals(deptId)) continue;
                    if (filterPrefix != null && !code.toLowerCase(Locale.ROOT).startsWith(filterPrefix)
                            && !name.toLowerCase(Locale.ROOT).startsWith(filterPrefix)) continue;
                    BigDecimal orgAmt = baseTests.get(revId);
                    BigDecimal brAmt = branchTests.get(revId);
                    var statusLabel = PriceMasterRules.classifyEntry(orgAmt != null, branchEligible, brAmt != null, false);
                    rows.add(new InheritedEntryRow("TEST", (UUID) m[1], code, name, (String) m[5], revId,
                        baseCurrency, orgRevisionId, orgAmt, brAmt == null ? null : branchRevisionId, brAmt,
                        orgFrom, orgUntil, brAmt == null ? null : branchFrom, brAmt == null ? null : branchUntil,
                        statusLabel.name()));
                }
            }

            var pkgIds = union(basePackages.keySet(), branchPackages.keySet());
            if (!pkgIds.isEmpty() && departmentId == null) {
                var pkgMeta = db.query("""
                    select r.id,r.group_id,coalesce(i.code,'') as code,r.name
                      from composition_draft_revisions r
                      left join composition_draft_identities i
                        on (i.organization_id,i.group_id)=(r.organization_id,r.group_id)
                     where r.organization_id=? and r.id=any(?::uuid[])
                     order by i.code nulls last, r.name
                    """, (rs, n) -> new Object[]{
                        rs.getObject("id", UUID.class),
                        rs.getObject("group_id", UUID.class),
                        rs.getString("code"),
                        rs.getString("name")
                    }, org, pkgIds.toArray(UUID[]::new));
                for (var m : pkgMeta) {
                    UUID revId = (UUID) m[0];
                    String code = (String) m[2];
                    String name = (String) m[3];
                    if (filterPrefix != null && !code.toLowerCase(Locale.ROOT).startsWith(filterPrefix)
                            && !name.toLowerCase(Locale.ROOT).startsWith(filterPrefix)) continue;
                    BigDecimal orgAmt = basePackages.get(revId);
                    BigDecimal brAmt = branchPackages.get(revId);
                    var statusLabel = PriceMasterRules.classifyEntry(orgAmt != null, branchEligible, brAmt != null, false);
                    rows.add(new InheritedEntryRow("PACKAGE", (UUID) m[1], code, name, "Package", revId,
                        baseCurrency, orgRevisionId, orgAmt, brAmt == null ? null : branchRevisionId, brAmt,
                        orgFrom, orgUntil, brAmt == null ? null : branchFrom, brAmt == null ? null : branchUntil,
                        statusLabel.name()));
                }
            }
            return List.copyOf(rows);
        });
    }

    // ---- Helpers ----

    private record MetaRow(UUID branchId, String categoryKind, UUID categoryId, String currency) {}
    private record ParsedBulk(String currency, Instant effectiveFrom, Instant effectiveUntil, String reason,
                              String categoryKind, UUID categoryId, UUID parentRevision,
                              Set<UUID> eligibleBranches, Map<UUID, BigDecimal> tests,
                              Map<UUID, BigDecimal> packages) {}

    private ParsedBulk parseBulkInput(BulkRevisionInput input) {
        Objects.requireNonNull(input);
        if (input.expectedRevision() < 0) throw new IllegalArgumentException("expectedRevision must be >= 0");
        String currency = PriceMasterRules.normalizeCurrency(input.currency());
        PriceMasterRules.validatePeriod(input.effectiveFrom(), input.effectiveUntil());
        String reason = PriceMasterRules.normalizeText(input.reason());
        if (reason.isEmpty() || reason.length() > PriceMasterRules.MAX_REASON)
            throw new IllegalArgumentException("Reason must be 1-500 characters");
        String kind = requireKind(input.categoryKind());
        Objects.requireNonNull(input.categoryId(), "categoryId is required");
        Set<UUID> eligible = input.eligibleBranches() == null ? Set.of() : Set.copyOf(input.eligibleBranches());
        if (input.parentRevision() != null && !eligible.isEmpty())
            throw new IllegalArgumentException("Branch overrides cannot specify eligible branches");
        var tests = new LinkedHashMap<UUID, BigDecimal>();
        if (input.testEntries() != null) {
            for (var item : input.testEntries()) {
                Objects.requireNonNull(item.definitionRevision(), "definitionRevision required");
                if (tests.putIfAbsent(item.definitionRevision(), PriceMasterRules.parseNonNegativeDecimal(item.amount())) != null) {
                    throw new IllegalArgumentException("Duplicate test revision: " + item.definitionRevision());
                }
            }
        }
        var pkgs = new LinkedHashMap<UUID, BigDecimal>();
        if (input.packageEntries() != null) {
            for (var item : input.packageEntries()) {
                Objects.requireNonNull(item.packageRevision(), "packageRevision required");
                if (pkgs.putIfAbsent(item.packageRevision(), PriceMasterRules.parseNonNegativeDecimal(item.amount())) != null) {
                    throw new IllegalArgumentException("Duplicate package revision: " + item.packageRevision());
                }
            }
        }
        if (tests.isEmpty() && pkgs.isEmpty()) {
            throw new IllegalArgumentException("At least one test or package entry is required");
        }
        if (tests.size() + pkgs.size() > PriceMasterRules.MAX_BULK_ITEMS) {
            throw new IllegalArgumentException("Bulk revision exceeds " + PriceMasterRules.MAX_BULK_ITEMS + " items");
        }
        PriceMasterRules.validateEntries(tests);
        PriceMasterRules.validateEntries(pkgs);
        return new ParsedBulk(currency, input.effectiveFrom(), input.effectiveUntil(), reason,
            kind, input.categoryId(), input.parentRevision(), eligible, tests, pkgs);
    }

    private MetaRow loadMeta(UUID org, UUID listId) {
        var rows = db.query("""
            select branch_id,category_kind,category_id,currency from price_draft_list_meta
             where organization_id=? and list_id=?
            """, (rs, n) -> new MetaRow(rs.getObject("branch_id", UUID.class),
                rs.getString("category_kind"), rs.getObject("category_id", UUID.class),
                rs.getString("currency")), org, listId);
        if (rows.isEmpty()) throw new CatalogConflict("PRICE_SCHEDULE_NOT_FOUND");
        return rows.getFirst();
    }

    private long latestRevision(UUID org, UUID listId) {
        return db.queryForObject("""
            select coalesce(max(revision),0) from price_draft_revisions where organization_id=? and list_id=?
            """, Long.class, org, listId);
    }

    private List<UUID> findOverlappingLists(UUID org, UUID branchId, UUID selfListId,
                                            String categoryKind, UUID categoryId, String currency,
                                            Instant from, Instant until) {
        // Check active latest revision of every OTHER list in the exact same scope/category/currency.
        var rows = db.query("""
            select m.list_id,r.effective_from,r.effective_until
              from price_draft_list_meta m
              join lateral (
                  select effective_from,effective_until from price_draft_revisions
                   where organization_id=m.organization_id and list_id=m.list_id
                   order by revision desc limit 1
              ) r on true
             where m.organization_id=? and m.active and m.list_id<>?
               and m.branch_id is not distinct from ?::uuid
               and m.category_kind=? and m.category_id=? and m.currency=?
             order by m.list_id
            """, (rs, n) -> new Object[]{
                rs.getObject("list_id", UUID.class),
                rs.getTimestamp("effective_from").toInstant(),
                rs.getTimestamp("effective_until") == null ? null : rs.getTimestamp("effective_until").toInstant()
            }, org, selfListId, branchId, categoryKind, categoryId, currency);
        var conflicts = new ArrayList<UUID>();
        for (var row : rows) {
            if (PriceMasterRules.windowsOverlap(from, until, (Instant) row[1], (Instant) row[2])) {
                conflicts.add((UUID) row[0]);
            }
        }
        return List.copyOf(conflicts);
    }

    private Map<UUID, BigDecimal> loadRevisionTestAmounts(UUID org, UUID listId, long rev) {
        UUID revId = db.queryForObject("""
            select id from price_draft_revisions where organization_id=? and list_id=? and revision=?
            """, UUID.class, org, listId, rev);
        return loadAmountsByRevisionId("price_draft_entries", "definition_revision", org, revId);
    }

    private Map<UUID, BigDecimal> loadRevisionPackageAmounts(UUID org, UUID listId, long rev) {
        UUID revId = db.queryForObject("""
            select id from price_draft_revisions where organization_id=? and list_id=? and revision=?
            """, UUID.class, org, listId, rev);
        return loadAmountsByRevisionId("price_draft_packages", "package_revision", org, revId);
    }

    private Map<UUID, BigDecimal> loadAmountsByRevisionId(String table, String col, UUID org, UUID revId) {
        var map = new LinkedHashMap<UUID, BigDecimal>();
        db.query("select " + col + ", amount from " + table + " where organization_id=? and revision_id=? order by " + col,
            rs -> { map.put(rs.getObject(1, UUID.class), rs.getBigDecimal(2)); }, org, revId);
        return map;
    }

    private Map<UUID, String[]> loadItemLabels(UUID org, Set<UUID> testRevs, Set<UUID> pkgRevs) {
        var labels = new HashMap<UUID, String[]>();
        if (!testRevs.isEmpty()) {
            db.query("""
                select c.id,t.code,t.name from clinical_draft_revisions c
                  join tests t on (t.organization_id,t.id)=(c.organization_id,c.test_id)
                 where c.organization_id=? and c.id=any(?::uuid[])
                """, rs -> {
                    labels.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)});
                }, org, testRevs.toArray(UUID[]::new));
        }
        if (!pkgRevs.isEmpty()) {
            db.query("""
                select r.id,coalesce(i.code,''),r.name from composition_draft_revisions r
                  left join composition_draft_identities i
                    on (i.organization_id,i.group_id)=(r.organization_id,r.group_id)
                 where r.organization_id=? and r.id=any(?::uuid[])
                """, rs -> {
                    labels.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)});
                }, org, pkgRevs.toArray(UUID[]::new));
        }
        return labels;
    }

    private ScheduleSummary mapSummary(ResultSet rs, int n) throws SQLException {
        Timestamp from = rs.getTimestamp("latest_from");
        Timestamp until = rs.getTimestamp("latest_until");
        return new ScheduleSummary(
            rs.getObject("list_id", UUID.class), rs.getString("code"), rs.getString("name"),
            rs.getString("description"), rs.getObject("branch_id", UUID.class),
            rs.getString("category_kind"), rs.getObject("category_id", UUID.class),
            rs.getString("cat_code"), rs.getString("cat_name"), rs.getString("currency"),
            rs.getBoolean("active"), rs.getLong("version"), rs.getLong("latest_revision"),
            from == null ? null : from.toInstant(), until == null ? null : until.toInstant(),
            rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
    }

    private void lockOrganizationAndActor(UUID org, UUID actor) {
        if (db.queryForList("select id from organizations where id=? and active for update", org).isEmpty())
            throw new CatalogConflict("PRICE_DRAFT_SCOPE");
        if (!exists("select 1 from memberships where organization_id=? and user_id=? and active", org, actor))
            throw new CatalogConflict("PRICE_DRAFT_ACTOR");
    }

    private UUID checkReplay(UUID org, UUID actor, String op, UUID key, String digest) {
        Objects.requireNonNull(key, "requestKey is required");
        var rows = db.queryForList("""
            select digest,entity_id from commercial_staging_receipts
             where organization_id=? and actor_id=? and operation=? and request_key=?
            """, org, actor, op, key);
        if (rows.isEmpty()) return null;
        if (!digest.equals(rows.getFirst().get("digest"))) throw new CatalogConflict("STAGING_REPLAY_CONFLICT");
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
            values(?,?,'SYSTEM',?,'price-master-staging',?,?,?,?,?,?::jsonb)
            """, org, branch, branch == null ? "ORGANIZATION" : "BRANCH", actor, action, entityType, entityId,
            UUID.randomUUID(), json.writeValueAsString(changes));
    }

    private boolean exists(String sql, Object... args) {
        return !db.queryForList(sql, args).isEmpty();
    }

    private static String requireKind(String kind) {
        if (kind == null || !ALLOWED_KINDS.contains(kind))
            throw new IllegalArgumentException("Kind must be CUSTOMER or CORPORATE");
        return kind;
    }

    private static Set<UUID> union(Set<UUID> a, Set<UUID> b) {
        var out = new LinkedHashSet<UUID>(a);
        out.addAll(b);
        return out;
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
