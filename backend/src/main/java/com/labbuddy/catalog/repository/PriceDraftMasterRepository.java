package com.labbuddy.catalog.repository;

import com.labbuddy.catalog.domain.PriceMasterRules;
import com.labbuddy.catalog.dto.response.CatalogPageResponse;
import com.labbuddy.catalog.dto.response.PriceMasterDraftResponse.*;
import com.labbuddy.catalog.exception.CatalogConflict;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Runtime ticket-bound RLS repository for draft-only Price Master workflows. */
@Repository
public class PriceDraftMasterRepository {
    private static final Set<String> ALLOWED_KINDS = Set.of("CUSTOMER", "CORPORATE");
    private static final Set<String> ALLOWED_SORTS = Set.of("createdAt", "-createdAt", "name", "-name", "code", "-code");

    private final JdbcTemplate db;

    PriceDraftMasterRepository(JdbcTemplate db) {
        this.db = db;
    }

    public void lockDomain(UUID org) {
        db.queryForObject("select pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, org + ":price-draft");
    }

    public List<BranchOption> activeBranches() {
        return db.query("select id, code, name from commercial_active_branches()",
            (rs, n) -> new BranchOption(rs.getObject("id", UUID.class), rs.getString("code"), rs.getString("name")));
    }

    public boolean isActiveBranch(UUID branchId) {
        return activeBranches().stream().anyMatch(b -> b.id().equals(branchId));
    }

    public List<PriceableItem> priceableItems(UUID org, boolean includePackages) {
        var items = new ArrayList<PriceableItem>();
        items.addAll(db.query("""
            select t.id as item_id, head.id as item_rev, t.code, t.name, d.name as group_label, head.revision
              from tests t
              join departments d on (d.organization_id, d.id) = (t.organization_id, t.department_id)
              join lateral (
                  select id, revision from clinical_draft_revisions r
                   where r.organization_id = t.organization_id and r.test_id = t.id
                   order by r.revision desc limit 1
              ) head on true
             where t.organization_id = ?
             order by t.code, t.id
            """, (rs, n) -> new PriceableItem("TEST", rs.getObject("item_id", UUID.class),
                rs.getObject("item_rev", UUID.class), rs.getString("code"), rs.getString("name"),
                rs.getString("group_label"), rs.getLong("revision")), org));
        if (includePackages) {
            items.addAll(db.query("""
                select i.group_id as item_id, head.id as item_rev, i.code, head.name, 'Package' as group_label, head.revision
                  from composition_draft_identities i
                  join lateral (
                      select id, name, revision from composition_draft_revisions r
                       where r.organization_id = i.organization_id and r.group_id = i.group_id
                       order by r.revision desc limit 1
                  ) head on true
                 where i.organization_id = ? and i.kind = 'PACKAGE' and i.active
                 order by i.code, i.group_id
                """, (rs, n) -> new PriceableItem("PACKAGE", rs.getObject("item_id", UUID.class),
                    rs.getObject("item_rev", UUID.class), rs.getString("code"), rs.getString("name"),
                    rs.getString("group_label"), rs.getLong("revision")), org));
        }
        return List.copyOf(items);
    }

    // ---- Categories ----

    public boolean categoryCodeExists(UUID org, String code) {
        return !db.queryForList("select 1 from price_draft_categories where organization_id=? and code=?", org, code).isEmpty();
    }

    public boolean activeCategoryExists(UUID org, UUID categoryId, String kind) {
        return !db.queryForList("""
            select 1 from price_draft_categories where organization_id=? and id=? and kind=? and active
            """, org, categoryId, kind).isEmpty();
    }

    public UUID insertCategory(UUID org, UUID actor, String kind, String code, String name) {
        return db.queryForObject("""
            insert into price_draft_categories(organization_id, kind, code, name, created_by)
            values(?,?,?,?,?) returning id
            """, UUID.class, org, kind, code, name, actor);
    }

    public Category updateCategory(UUID org, UUID id, long expectedVersion, String nextName, Boolean nextActive) {
        var rows = db.queryForList("""
            select version, name, active from price_draft_categories
             where organization_id=? and id=? for update
            """, org, id);
        if (rows.isEmpty()) throw new CatalogConflict("PRICE_CATEGORY_NOT_FOUND");
        long current = ((Number) rows.getFirst().get("version")).longValue();
        if (current != expectedVersion) throw new CatalogConflict("PRICE_CATEGORY_STALE");
        String name = nextName != null ? nextName : (String) rows.getFirst().get("name");
        boolean active = nextActive != null ? nextActive : (Boolean) rows.getFirst().get("active");
        db.update("""
            update price_draft_categories
               set name=?, active=?, version=version+1, updated_at=clock_timestamp()
             where organization_id=? and id=?
            """, name, active, org, id);
        return readCategory(org, id);
    }

    public Category readCategory(UUID org, UUID id) {
        return db.query("""
            select id, kind, code, name, active, version, created_at, updated_at
              from price_draft_categories where organization_id=? and id=?
            """, (rs, n) -> mapCategory(rs), org, id).stream().findFirst()
            .orElseThrow(() -> new CatalogConflict("PRICE_CATEGORY_NOT_FOUND"));
    }

    public CatalogPageResponse<Category> listCategories(UUID org, String kind, String q, Boolean active, int page, int size) {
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
        long total = db.queryForObject("select count(*) from price_draft_categories where " + where,
            Long.class, params.toArray());
        var pageParams = new ArrayList<>(params);
        pageParams.add(size);
        pageParams.add((long) page * size);
        var items = db.query("""
            select id, kind, code, name, active, version, created_at, updated_at
              from price_draft_categories
             where """ + " " + where + " order by code, id limit ? offset ?",
            (rs, n) -> mapCategory(rs), pageParams.toArray());
        return new CatalogPageResponse<>(items, page, size, total);
    }

    // ---- Schedules ----

    public record ScheduleMeta(UUID listId, UUID branchId, String categoryKind, UUID categoryId,
                               String currency, boolean active, long version, String name, String description) {}

    public boolean scheduleCodeExists(UUID org, String code) {
        return !db.queryForList("select 1 from price_draft_list_meta where organization_id=? and code=?", org, code).isEmpty();
    }

    public UUID insertSchedule(UUID org, UUID actor, UUID branchId, String code, String name,
                               String description, String categoryKind, UUID categoryId, String currency) {
        UUID listId = UUID.randomUUID();
        db.update("insert into price_draft_lists(organization_id, id, branch_id) values(?,?,?)", org, listId, branchId);
        db.update("""
            insert into price_draft_list_meta(organization_id, list_id, code, name, description, branch_id,
                category_kind, category_id, currency, created_by)
            values(?,?,?,?,?,?,?,?,?,?)
            """, org, listId, code, name, description, branchId, categoryKind, categoryId, currency, actor);
        return listId;
    }

    public ScheduleMeta lockScheduleMeta(UUID org, UUID listId) {
        return db.query("""
            select list_id, branch_id, category_kind, category_id, currency, active, version, name, description
              from price_draft_list_meta where organization_id=? and list_id=? for update
            """, (rs, n) -> new ScheduleMeta(rs.getObject("list_id", UUID.class),
                rs.getObject("branch_id", UUID.class), rs.getString("category_kind"),
                rs.getObject("category_id", UUID.class), rs.getString("currency"),
                rs.getBoolean("active"), rs.getLong("version"), rs.getString("name"),
                rs.getString("description")), org, listId)
            .stream().findFirst().orElseThrow(() -> new CatalogConflict("PRICE_SCHEDULE_NOT_FOUND"));
    }

    public ScheduleMeta readScheduleMeta(UUID org, UUID listId) {
        return db.query("""
            select list_id, branch_id, category_kind, category_id, currency, active, version, name, description
              from price_draft_list_meta where organization_id=? and list_id=?
            """, (rs, n) -> new ScheduleMeta(rs.getObject("list_id", UUID.class),
                rs.getObject("branch_id", UUID.class), rs.getString("category_kind"),
                rs.getObject("category_id", UUID.class), rs.getString("currency"),
                rs.getBoolean("active"), rs.getLong("version"), rs.getString("name"),
                rs.getString("description")), org, listId)
            .stream().findFirst().orElseThrow(() -> new CatalogConflict("PRICE_SCHEDULE_NOT_FOUND"));
    }

    public void updateScheduleMeta(UUID org, UUID listId, String name, String description, boolean active) {
        db.update("""
            update price_draft_list_meta
               set name=?, description=?, active=?, version=version+1, updated_at=clock_timestamp()
             where organization_id=? and list_id=?
            """, name, description, active, org, listId);
    }

    public Schedule readSchedule(UUID org, UUID listId) {
        return db.query(scheduleSelectSql() + " where m.organization_id=? and m.list_id=?",
            this::mapSchedule, org, listId).stream().findFirst()
            .orElseThrow(() -> new CatalogConflict("PRICE_SCHEDULE_NOT_FOUND"));
    }

    public CatalogPageResponse<Schedule> searchSchedules(UUID org, UUID branchId, boolean orgOnly,
                                                         String categoryKind, UUID categoryId,
                                                         String currency, Boolean active, String q,
                                                         int page, int size, String sort) {
        String order = sort == null || sort.isBlank() ? "-createdAt" : sort;
        if (!ALLOWED_SORTS.contains(order)) throw new IllegalArgumentException("Invalid sort");
        if (categoryKind != null && !ALLOWED_KINDS.contains(categoryKind)) throw new IllegalArgumentException("Invalid kind");
        var where = new StringBuilder("m.organization_id=?");
        var params = new ArrayList<Object>();
        params.add(org);
        if (orgOnly) where.append(" and m.branch_id is null");
        else if (branchId != null) { where.append(" and m.branch_id=?"); params.add(branchId); }
        if (categoryKind != null) { where.append(" and m.category_kind=?"); params.add(categoryKind); }
        if (categoryId != null) { where.append(" and m.category_id=?"); params.add(categoryId); }
        if (currency != null && !currency.isBlank()) { where.append(" and m.currency=?"); params.add(currency.trim()); }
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
        long total = db.queryForObject("select count(*) from price_draft_list_meta m where " + where,
            Long.class, params.toArray());
        var pageParams = new ArrayList<>(params);
        pageParams.add(size);
        pageParams.add((long) page * size);
        var items = db.query(scheduleSelectSql() + " where " + where + " order by " + orderSql + " limit ? offset ?",
            this::mapSchedule, pageParams.toArray());
        return new CatalogPageResponse<>(items, page, size, total);
    }

    // ---- Revisions, preview & comparison ----

    public long latestRevision(UUID org, UUID listId) {
        return db.queryForObject("""
            select coalesce(max(revision),0) from price_draft_revisions where organization_id=? and list_id=?
            """, Long.class, org, listId);
    }

    public List<UUID> overlappingLists(UUID org, UUID branchId, UUID selfListId,
                                       String categoryKind, UUID categoryId, String currency,
                                       Instant from, Instant until) {
        var rows = db.query("""
            select m.list_id, r.effective_from, r.effective_until
              from price_draft_list_meta m
              join lateral (
                  select effective_from, effective_until from price_draft_revisions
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

    public BulkPreview preview(UUID org, UUID listId, ScheduleMeta meta, String currency,
                               Instant from, Instant until, String categoryKind, UUID categoryId,
                               Map<UUID, BigDecimal> tests, Map<UUID, BigDecimal> packages, boolean includePackages) {
        long latest = latestRevision(org, listId);
        var prevTests = latest == 0 ? Map.<UUID, BigDecimal>of() : loadRevisionAmounts(org, listId, latest, "price_draft_entries", "definition_revision");
        var prevPkgs = latest == 0 ? Map.<UUID, BigDecimal>of() : loadRevisionAmounts(org, listId, latest, "price_draft_packages", "package_revision");
        var overlaps = overlappingLists(org, meta.branchId(), listId, categoryKind, categoryId, currency, from, until);
        var labels = loadLabels(org, union(prevTests.keySet(), tests.keySet()),
            union(prevPkgs.keySet(), packages.keySet()), includePackages);
        var rows = new ArrayList<DiffRow>();
        for (var d : PriceMasterRules.computeDiff("TEST", prevTests, tests)) {
            var lbl = labels.getOrDefault(d.itemRevision(), new String[]{"", "Test revision"});
            rows.add(new DiffRow("TEST", d.itemRevision(), lbl[0], lbl[1],
                plain(d.previousAmount()), plain(d.proposedAmount()), d.action().name()));
        }
        for (var d : PriceMasterRules.computeDiff("PACKAGE", prevPkgs, packages)) {
            var lbl = labels.getOrDefault(d.itemRevision(), new String[]{"", includePackages ? "Package revision" : "Restricted"});
            rows.add(new DiffRow("PACKAGE", d.itemRevision(), lbl[0], lbl[1],
                plain(d.previousAmount()), plain(d.proposedAmount()), d.action().name()));
        }
        return new BulkPreview(listId, latest, latest + 1, !overlaps.isEmpty(), overlaps, List.copyOf(rows));
    }

    public UUID insertRevision(UUID org, UUID actor, UUID listId, long revision, String currency,
                               Instant from, Instant until, String reason, String categoryKind,
                               UUID categoryId, UUID parentRevision, Set<UUID> eligibleBranches,
                               Map<UUID, BigDecimal> tests, Map<UUID, BigDecimal> packages, boolean isOrgList) {
        UUID revId = db.queryForObject("""
            insert into price_draft_revisions(organization_id, list_id, revision, currency, effective_from,
                effective_until, reason, created_by, category_kind, category_id, parent_revision)
            values(?,?,?,?,?,?,?,?,?,?,?) returning id
            """, UUID.class, org, listId, revision, currency, Timestamp.from(from),
            until == null ? null : Timestamp.from(until), reason, actor, categoryKind, categoryId, parentRevision);
        if (isOrgList) {
            for (UUID branchId : eligibleBranches) {
                db.update("insert into price_draft_eligible_branches(organization_id, revision_id, branch_id) values(?,?,?)",
                    org, revId, branchId);
            }
        }
        for (var entry : tests.entrySet()) {
            db.update("insert into price_draft_entries(organization_id, revision_id, definition_revision, amount) values(?,?,?,?)",
                org, revId, entry.getKey(), entry.getValue());
        }
        for (var entry : packages.entrySet()) {
            db.update("insert into price_draft_packages(organization_id, revision_id, package_revision, amount) values(?,?,?,?)",
                org, revId, entry.getKey(), entry.getValue());
        }
        return revId;
    }

    public CatalogPageResponse<Revision> history(UUID org, UUID listId, int page, int size) {
        readScheduleMeta(org, listId);
        long total = latestRevision(org, listId);
        var items = db.query("""
            select r.id, r.list_id, r.revision, r.currency, r.effective_from, r.effective_until, r.reason,
                   r.category_kind, r.category_id, r.parent_revision, r.created_by, r.created_at,
                   (select count(*)::int from price_draft_entries e where e.organization_id=r.organization_id and e.revision_id=r.id) as test_count,
                   (select count(*)::int from price_draft_packages p where p.organization_id=r.organization_id and p.revision_id=r.id) as pkg_count
              from price_draft_revisions r
             where r.organization_id=? and r.list_id=?
             order by r.revision desc limit ? offset ?
            """, (rs, n) -> {
                UUID revId = rs.getObject("id", UUID.class);
                Timestamp until = rs.getTimestamp("effective_until");
                return new Revision(revId, rs.getObject("list_id", UUID.class), rs.getLong("revision"),
                    rs.getString("currency"), rs.getTimestamp("effective_from").toInstant(),
                    until == null ? null : until.toInstant(), rs.getString("reason"),
                    rs.getString("category_kind"), rs.getObject("category_id", UUID.class),
                    rs.getObject("parent_revision", UUID.class), loadEligibleBranches(org, revId),
                    rs.getInt("test_count"), rs.getInt("pkg_count"),
                    rs.getObject("created_by", UUID.class), rs.getTimestamp("created_at").toInstant());
            }, org, listId, size, (long) page * size);
        return new CatalogPageResponse<>(items, page, size, total);
    }

    public long revisionNumber(UUID org, UUID listId, UUID revisionId) {
        return db.queryForObject("""
            select revision from price_draft_revisions where organization_id=? and list_id=? and id=?
            """, Long.class, org, listId, revisionId);
    }

    public List<InheritedEntry> compare(UUID org, UUID branchId, UUID orgRevisionId, UUID branchRevisionId,
                                        String q, UUID departmentId, boolean includePackages) {
        var baseHead = db.queryForList("""
            select r.id, r.currency, r.effective_from, r.effective_until, l.branch_id
              from price_draft_revisions r
              join price_draft_lists l on (l.organization_id, l.id) = (r.organization_id, r.list_id)
             where r.organization_id=? and r.id=?
            """, org, orgRevisionId);
        if (baseHead.isEmpty() || baseHead.getFirst().get("branch_id") != null) {
            throw new CatalogConflict("PRICE_DRAFT_SCOPE");
        }
        boolean branchEligible = !db.queryForList("""
            select 1 from price_draft_eligible_branches
             where organization_id=? and revision_id=? and branch_id=?
            """, org, orgRevisionId, branchId).isEmpty();
        String baseCurrency = (String) baseHead.getFirst().get("currency");
        Instant orgFrom = ((Timestamp) baseHead.getFirst().get("effective_from")).toInstant();
        Timestamp orgUntilTs = (Timestamp) baseHead.getFirst().get("effective_until");
        Instant orgUntil = orgUntilTs == null ? null : orgUntilTs.toInstant();

        Instant branchFrom = null, branchUntil = null;
        Map<UUID, BigDecimal> branchTests = Map.of();
        Map<UUID, BigDecimal> branchPackages = Map.of();
        if (branchRevisionId != null) {
            var childHead = db.queryForList("""
                select r.parent_revision, r.currency, r.effective_from, r.effective_until, l.branch_id
                  from price_draft_revisions r
                  join price_draft_lists l on (l.organization_id, l.id) = (r.organization_id, r.list_id)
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
            branchTests = loadAmountsByRevision("price_draft_entries", "definition_revision", org, branchRevisionId);
            branchPackages = loadAmountsByRevision("price_draft_packages", "package_revision", org, branchRevisionId);
        }

        Map<UUID, BigDecimal> baseTests = loadAmountsByRevision("price_draft_entries", "definition_revision", org, orgRevisionId);
        Map<UUID, BigDecimal> basePackages = loadAmountsByRevision("price_draft_packages", "package_revision", org, orgRevisionId);
        String filterPrefix = q == null || q.isBlank() ? null : q.trim().toLowerCase(Locale.ROOT);
        var rows = new ArrayList<InheritedEntry>();

        var testIds = union(baseTests.keySet(), branchTests.keySet());
        if (!testIds.isEmpty()) {
            var testMeta = db.query("""
                select c.id, t.id as test_id, t.code, t.name, d.id as dept_id, d.name as dept_name
                  from clinical_draft_revisions c
                  join tests t on (t.organization_id, t.id) = (c.organization_id, c.test_id)
                  join departments d on (d.organization_id, d.id) = (c.organization_id, c.department_id)
                 where c.organization_id=? and c.id=any(?::uuid[])
                 order by t.code
                """, (rs, n) -> new Object[]{
                    rs.getObject("id", UUID.class), rs.getObject("test_id", UUID.class),
                    rs.getString("code"), rs.getString("name"),
                    rs.getObject("dept_id", UUID.class), rs.getString("dept_name")
                }, org, testIds.toArray(UUID[]::new));
            for (var m : testMeta) {
                UUID revId = (UUID) m[0];
                String code = (String) m[2];
                String name = (String) m[3];
                if (departmentId != null && !departmentId.equals(m[4])) continue;
                if (filterPrefix != null && !code.toLowerCase(Locale.ROOT).startsWith(filterPrefix)
                        && !name.toLowerCase(Locale.ROOT).startsWith(filterPrefix)) continue;
                BigDecimal orgAmt = baseTests.get(revId);
                BigDecimal brAmt = branchTests.get(revId);
                var statusLabel = PriceMasterRules.classifyEntry(orgAmt != null, branchEligible, brAmt != null, false);
                rows.add(new InheritedEntry("TEST", (UUID) m[1], code, name, (String) m[5], revId,
                    baseCurrency, orgRevisionId, plain(orgAmt), brAmt == null ? null : branchRevisionId, plain(brAmt),
                    orgFrom, orgUntil, brAmt == null ? null : branchFrom, brAmt == null ? null : branchUntil,
                    statusLabel.name()));
            }
        }

        var pkgIds = union(basePackages.keySet(), branchPackages.keySet());
        if (!pkgIds.isEmpty() && departmentId == null) {
            if (includePackages) {
                var pkgMeta = db.query("""
                    select r.id, r.group_id, coalesce(i.code,'') as code, r.name
                      from composition_draft_revisions r
                      left join composition_draft_identities i on (i.organization_id, i.group_id) = (r.organization_id, r.group_id)
                     where r.organization_id=? and r.id=any(?::uuid[])
                     order by i.code nulls last, r.name
                    """, (rs, n) -> new Object[]{
                        rs.getObject("id", UUID.class), rs.getObject("group_id", UUID.class),
                        rs.getString("code"), rs.getString("name")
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
                    rows.add(new InheritedEntry("PACKAGE", (UUID) m[1], code, name, "Package", revId,
                        baseCurrency, orgRevisionId, plain(orgAmt), brAmt == null ? null : branchRevisionId, plain(brAmt),
                        orgFrom, orgUntil, brAmt == null ? null : branchFrom, brAmt == null ? null : branchUntil,
                        statusLabel.name()));
                }
            } else {
                for (UUID revId : pkgIds) {
                    if (filterPrefix != null) continue;
                    BigDecimal orgAmt = basePackages.get(revId);
                    BigDecimal brAmt = branchPackages.get(revId);
                    var statusLabel = PriceMasterRules.classifyEntry(orgAmt != null, branchEligible, brAmt != null, false);
                    rows.add(new InheritedEntry("PACKAGE", revId, "RESTRICTED", "Package (requires package.read)",
                        "Package", revId, baseCurrency, orgRevisionId, plain(orgAmt), brAmt == null ? null : branchRevisionId, plain(brAmt),
                        orgFrom, orgUntil, brAmt == null ? null : branchFrom, brAmt == null ? null : branchUntil,
                        statusLabel.name()));
                }
            }
        }
        return List.copyOf(rows);
    }

    // ---- Helpers ----

    private static String plain(BigDecimal value) {
        return value == null ? null : value.toPlainString();
    }

    private Set<UUID> loadEligibleBranches(UUID org, UUID revisionId) {
        return Set.copyOf(db.queryForList("""
            select branch_id from price_draft_eligible_branches
             where organization_id=? and revision_id=? order by branch_id
            """, UUID.class, org, revisionId));
    }

    private Map<UUID, BigDecimal> loadRevisionAmounts(UUID org, UUID listId, long rev, String table, String col) {
        UUID revId = db.queryForObject("""
            select id from price_draft_revisions where organization_id=? and list_id=? and revision=?
            """, UUID.class, org, listId, rev);
        return loadAmountsByRevision(table, col, org, revId);
    }

    private Map<UUID, BigDecimal> loadAmountsByRevision(String table, String col, UUID org, UUID revId) {
        var map = new LinkedHashMap<UUID, BigDecimal>();
        db.query("select " + col + ", amount from " + table + " where organization_id=? and revision_id=? order by " + col,
            rs -> { map.put(rs.getObject(1, UUID.class), rs.getBigDecimal(2)); }, org, revId);
        return map;
    }

    private Map<UUID, String[]> loadLabels(UUID org, Set<UUID> testRevs, Set<UUID> pkgRevs, boolean includePackages) {
        var labels = new HashMap<UUID, String[]>();
        if (!testRevs.isEmpty()) {
            db.query("""
                select c.id, t.code, t.name from clinical_draft_revisions c
                  join tests t on (t.organization_id, t.id) = (c.organization_id, c.test_id)
                 where c.organization_id=? and c.id=any(?::uuid[])
                """, rs -> {
                    labels.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)});
                }, org, testRevs.toArray(UUID[]::new));
        }
        if (!pkgRevs.isEmpty() && includePackages) {
            db.query("""
                select r.id, coalesce(i.code,''), r.name from composition_draft_revisions r
                  left join composition_draft_identities i on (i.organization_id, i.group_id) = (r.organization_id, r.group_id)
                 where r.organization_id=? and r.id=any(?::uuid[])
                """, rs -> {
                    labels.put(rs.getObject(1, UUID.class), new String[]{rs.getString(2), rs.getString(3)});
                }, org, pkgRevs.toArray(UUID[]::new));
        }
        return labels;
    }

    private static String scheduleSelectSql() {
        return """
            select m.list_id, m.code, m.name, m.description, m.branch_id, m.category_kind, m.category_id,
                   c.code as cat_code, c.name as cat_name, m.currency, m.active, m.version,
                   coalesce(head.revision,0) as latest_revision, head.id as latest_rev_id,
                   head.effective_from as latest_from, head.effective_until as latest_until,
                   m.created_at, m.updated_at
              from price_draft_list_meta m
              join price_draft_categories c
                on (c.organization_id, c.id, c.kind) = (m.organization_id, m.category_id, m.category_kind)
              left join lateral (
                  select r.id, r.revision, r.effective_from, r.effective_until
                    from price_draft_revisions r
                   where r.organization_id=m.organization_id and r.list_id=m.list_id
                   order by r.revision desc limit 1
              ) head on true
            """;
    }

    private static Category mapCategory(ResultSet rs) throws SQLException {
        return new Category(rs.getObject("id", UUID.class), rs.getString("kind"),
            rs.getString("code"), rs.getString("name"), rs.getBoolean("active"),
            rs.getLong("version"), rs.getTimestamp("created_at").toInstant(),
            rs.getTimestamp("updated_at").toInstant());
    }

    private Schedule mapSchedule(ResultSet rs, int n) throws SQLException {
        Timestamp from = rs.getTimestamp("latest_from");
        Timestamp until = rs.getTimestamp("latest_until");
        return new Schedule(rs.getObject("list_id", UUID.class), rs.getString("code"),
            rs.getString("name"), rs.getString("description"), rs.getObject("branch_id", UUID.class),
            rs.getString("category_kind"), rs.getObject("category_id", UUID.class),
            rs.getString("cat_code"), rs.getString("cat_name"), rs.getString("currency"),
            rs.getBoolean("active"), rs.getLong("version"), rs.getLong("latest_revision"),
            rs.getObject("latest_rev_id", UUID.class),
            from == null ? null : from.toInstant(), until == null ? null : until.toInstant(),
            rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
    }

    private static Set<UUID> union(Set<UUID> a, Set<UUID> b) {
        var set = new LinkedHashSet<>(a);
        set.addAll(b);
        return set;
    }

    private static String escapeLike(String raw) {
        return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
